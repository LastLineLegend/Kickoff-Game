// Rigid bodies and a small sequential-impulse contact solver.
// One step: gather contacts at the current positions, turn forces into velocity,
// solve contact and friction impulses, push overlapping bodies apart, then move.

import {
  type M3, type Quat, type V3,
  add, addScaled, cross, dot, len2, m3Identity, m3MulV, m3TMulV, quatIdentity, quatIntegrate, quatToM3, scale, sub, v3,
} from './vec.ts';

export class Body {
  pos: V3 = v3();
  quat: Quat = quatIdentity();
  rot: M3 = m3Identity();
  vel: V3 = v3();
  angVel: V3 = v3();
  isBall = false; // wheels on the ball count only when all four touch (flip resets)
  invMass: number;
  mass: number;
  inertia: V3; // local, diagonal
  invInertia: V3;
  force: V3 = v3();
  torque: V3 = v3();
  linearDamping = 0;
  // Position-only correction velocities for this step.
  pushVel: V3 = v3();
  turnVel: V3 = v3();
  active = true; // inactive bodies are skipped entirely

  constructor(mass: number, inertia: V3) {
    this.mass = mass;
    this.invMass = 1 / mass;
    this.inertia = inertia;
    this.invInertia = v3(1 / inertia.x, 1 / inertia.y, 1 / inertia.z);
  }

  setRotation(q: Quat): void {
    this.quat = q;
    this.rot = quatToM3(q);
  }
  invInertiaMul(v: V3): V3 {
    const l = m3TMulV(this.rot, v);
    return m3MulV(this.rot, v3(l.x * this.invInertia.x, l.y * this.invInertia.y, l.z * this.invInertia.z));
  }
  inertiaMul(v: V3): V3 {
    const l = m3TMulV(this.rot, v);
    return m3MulV(this.rot, v3(l.x * this.inertia.x, l.y * this.inertia.y, l.z * this.inertia.z));
  }
  velocityAt(r: V3): V3 {
    return add(this.vel, cross(this.angVel, r));
  }
  applyImpulse(j: V3, r: V3): void {
    this.vel = addScaled(this.vel, j, this.invMass);
    this.angVel = add(this.angVel, this.invInertiaMul(cross(r, j)));
  }
  applyCentralImpulse(j: V3): void {
    this.vel = addScaled(this.vel, j, this.invMass);
  }
  applyCentralForce(f: V3): void {
    this.force = add(this.force, f);
  }
  applyTorque(t: V3): void {
    this.torque = add(this.torque, t);
  }
  impulseDenominator(r: V3, n: V3): number {
    const c0 = cross(r, n);
    return this.invMass + dot(n, cross(this.invInertiaMul(c0), r));
  }
}

export const boxInertia = (mass: number, sx: number, sy: number, sz: number): V3 =>
  v3((mass / 12) * (sy * sy + sz * sz), (mass / 12) * (sx * sx + sz * sz), (mass / 12) * (sx * sx + sy * sy));
export const sphereInertia = (mass: number, r: number): V3 => {
  const i = 0.4 * mass * r * r;
  return v3(i, i, i);
};

export type Contact = {
  a: Body;
  b: Body | null; // null = the pitch
  point: V3; // on a
  pointB?: V3; // on b, when it differs
  normal: V3; // points from b towards a
  distance: number; // negative when overlapping
  friction: number;
  restitution: number;
  // filled in by the solver
  rA?: V3; rB?: V3;
  massN?: number; massT?: number;
  tangent?: V3;
  rhs?: number; rhsPush?: number; rhsT?: number;
  impulseN?: number; impulseT?: number; impulsePush?: number;
};

const ITERATIONS = 10;
const ERP_PUSH = 0.8;
const RESTITUTION_VEL_THRESHOLD = 0.2;

function relVel(c: Contact, dir: V3): number {
  let v = dot(dir, c.a.velocityAt(c.rA!));
  if (c.b) v -= dot(dir, c.b.velocityAt(c.rB!));
  return v;
}
function applyPair(c: Contact, dir: V3, j: number): void {
  c.a.applyImpulse(scale(dir, j), c.rA!);
  if (c.b) c.b.applyImpulse(scale(dir, -j), c.rB!);
}

export function stepBodies(bodies: Body[], contacts: Contact[], gravity: V3, dt: number): void {
  // Restitution and friction direction come from velocities before this step's forces.
  for (const c of contacts) {
    c.rA = sub(c.point, c.a.pos);
    c.rB = c.b ? sub(c.pointB ?? c.point, c.b.pos) : undefined;
    const vA = c.a.velocityAt(c.rA);
    const vB = c.b ? c.b.velocityAt(c.rB!) : v3();
    const v = sub(vA, vB);
    const vn = dot(v, c.normal);
    let rest = 0;
    if (Math.abs(vn) >= RESTITUTION_VEL_THRESHOLD) rest = Math.max(0, c.restitution * -vn);
    c.rhs = rest; // finished below, once forces are in
    const lat = addScaled(v, c.normal, -vn);
    const l2 = len2(lat);
    if (l2 > 1.1920929e-7) {
      c.tangent = scale(lat, 1 / Math.sqrt(l2));
    } else {
      // any direction in the contact plane
      const n = c.normal;
      if (Math.abs(n.z) > Math.SQRT1_2) {
        const a = n.y * n.y + n.z * n.z;
        const k = 1 / Math.sqrt(a);
        c.tangent = v3(0, -n.z * k, n.y * k);
      } else {
        const a = n.x * n.x + n.y * n.y;
        const k = 1 / Math.sqrt(a);
        c.tangent = v3(-n.y * k, n.x * k, 0);
      }
    }
  }

  // Forces -> velocities.
  for (const b of bodies) {
    if (!b.active) continue;
    if (b.linearDamping > 0) b.vel = scale(b.vel, Math.pow(1 - b.linearDamping, dt));
    b.vel = add(b.vel, addScaled(scale(gravity, dt), b.force, b.invMass * dt));
    b.angVel = addScaled(b.angVel, b.invInertiaMul(b.torque), dt);
    b.force = v3();
    b.torque = v3();
    b.pushVel = v3();
    b.turnVel = v3();
  }

  for (const c of contacts) {
    const dN = c.a.impulseDenominator(c.rA!, c.normal) + (c.b ? c.b.impulseDenominator(c.rB!, c.normal) : 0);
    const dT = c.a.impulseDenominator(c.rA!, c.tangent!) + (c.b ? c.b.impulseDenominator(c.rB!, c.tangent!) : 0);
    c.massN = 1 / dN;
    c.massT = 1 / dT;
    const vn = relVel(c, c.normal);
    let velError = c.rhs! - vn;
    let posError = 0;
    if (c.distance > 0) velError -= c.distance / dt;
    else posError = (-c.distance * ERP_PUSH) / dt;
    c.rhs = velError * c.massN;
    c.rhsPush = posError * c.massN;
    c.rhsT = -relVel(c, c.tangent!) * c.massT;
    c.impulseN = 0;
    c.impulseT = 0;
    c.impulsePush = 0;
  }

  for (let it = 0; it < ITERATIONS; it++) {
    for (const c of contacts) {
      // The target was set from the starting velocity, so each pass removes what is left of it.
      const delta0 = c.rhs! - (relVelDelta(c, c.normal) * c.massN!);
      let sum = c.impulseN! + delta0;
      let delta = delta0;
      if (sum < 0) {
        delta = -c.impulseN!;
        sum = 0;
      }
      c.impulseN = sum;
      if (delta !== 0) applyDelta(c, c.normal, delta);
    }
    for (const c of contacts) {
      if (c.impulseN! <= 0) continue;
      const limit = c.friction * c.impulseN!;
      const delta0 = c.rhsT! - relVelDelta(c, c.tangent!) * c.massT!;
      let sum = c.impulseT! + delta0;
      let delta = delta0;
      if (sum > limit) {
        delta = limit - c.impulseT!;
        sum = limit;
      } else if (sum < -limit) {
        delta = -limit - c.impulseT!;
        sum = -limit;
      }
      c.impulseT = sum;
      if (delta !== 0) applyDelta(c, c.tangent!, delta);
    }
  }
  // Write the solved velocity changes back.
  for (const b of bodies) {
    if (!b.active) continue;
    const d = deltas.get(b);
    if (d) {
      b.vel = add(b.vel, d.lin);
      b.angVel = add(b.angVel, d.ang);
    }
  }
  deltas.clear();

  // Overlap correction with position-only velocities.
  for (let it = 0; it < ITERATIONS; it++) {
    for (const c of contacts) {
      if (c.rhsPush === 0) continue;
      let v = dot(c.normal, add(c.a.pushVel, cross(c.a.turnVel, c.rA!)));
      if (c.b) v -= dot(c.normal, add(c.b.pushVel, cross(c.b.turnVel, c.rB!)));
      const delta0 = c.rhsPush! - v * c.massN!;
      let sum = c.impulsePush! + delta0;
      let delta = delta0;
      if (sum < 0) {
        delta = -c.impulsePush!;
        sum = 0;
      }
      c.impulsePush = sum;
      if (delta !== 0) {
        const j = scale(c.normal, delta);
        c.a.pushVel = addScaled(c.a.pushVel, j, c.a.invMass);
        c.a.turnVel = add(c.a.turnVel, c.a.invInertiaMul(cross(c.rA!, j)));
        if (c.b) {
          c.b.pushVel = addScaled(c.b.pushVel, j, -c.b.invMass);
          c.b.turnVel = sub(c.b.turnVel, c.b.invInertiaMul(cross(c.rB!, j)));
        }
      }
    }
  }

  for (const b of bodies) {
    if (!b.active) continue;
    b.pos = add(b.pos, scale(add(b.vel, b.pushVel), dt));
    b.setRotation(quatIntegrate(b.quat, add(b.angVel, b.turnVel), dt));
  }
}

// Velocity changes accumulated during the solve, kept apart from the starting velocities.
type Delta = { lin: V3; ang: V3 };
const deltas = new Map<Body, Delta>();
function deltaOf(b: Body): Delta {
  let d = deltas.get(b);
  if (!d) {
    d = { lin: v3(), ang: v3() };
    deltas.set(b, d);
  }
  return d;
}
function relVelDelta(c: Contact, dir: V3): number {
  const da = deltaOf(c.a);
  let v = dot(dir, add(da.lin, cross(da.ang, c.rA!)));
  if (c.b) {
    const db = deltaOf(c.b);
    v -= dot(dir, add(db.lin, cross(db.ang, c.rB!)));
  }
  return v;
}
function applyDelta(c: Contact, dir: V3, j: number): void {
  const da = deltaOf(c.a);
  da.lin = addScaled(da.lin, dir, j * c.a.invMass);
  da.ang = add(da.ang, c.a.invInertiaMul(cross(c.rA!, scale(dir, j))));
  if (c.b) {
    const db = deltaOf(c.b);
    db.lin = addScaled(db.lin, dir, -j * c.b.invMass);
    db.ang = sub(db.ang, c.b.invInertiaMul(cross(c.rB!, scale(dir, j))));
  }
}
// kept for callers that want an immediate impulse on a contact pair
export { applyPair };
