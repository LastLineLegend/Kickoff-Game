// The world: pitch, ball, cars and boost pads, advanced one fixed step at a time.

import { type Distance, arenaDistance, arenaNormal, arenaRaycast } from './arena.ts';
import { boxBoxContacts } from './boxbox.ts';
import { Car, type RayResult } from './car.ts';
import * as K from './consts.ts';
import { type Play, goalsOpen, courtOf, hoopsKickoff, landBall, makePlay, pullBall, resetPlay, scoredBy, startPos, startSpots, touchPlay } from './play.ts';
import { blockBall, bodyShape, kickBall } from './fighter.ts';
import { NORMAL, type Rules } from './rules.ts';
import { Body, type Contact, sphereInertia, stepBodies } from './rigid.ts';
import { hashWorld, loadWorld, saveWorld } from './state.ts';
import { type V3, add, addScaled, curve, dot, len, len2, m3MulV, m3TMulV, norm, quatIdentity, scale, sub, v3 } from './vec.ts';

const CONTACT_RANGE = 0.02;

export type WorldEvent =
  | { type: 'ballBounce'; speed: number; pos: V3; normal: V3 }
  | { type: 'ballHit'; car: number; speed: number; pos: V3 }
  | { type: 'carImpact'; car: number; speed: number; pos: V3 }
  | { type: 'bump'; car: number; other: number; speed: number; pos: V3 }
  | { type: 'demo'; car: number; other: number; pos: V3 }
  | { type: 'pad'; car: number; pad: number; big: boolean }
  | { type: 'tile'; tile: number; speed: number; pos: V3 } // Floor Break: a tile cracked or opened
  | { type: 'goal'; team: 0 | 1; pos: V3; speed: number };

export type Pad = { x: number; y: number; z: number; big: boolean; cooldown: number; active: boolean; lockedCar: number; prevLockedCar: number };

export class World {
  tick = 0;
  cars: Car[] = [];
  ball: Body;
  ballVelocityCache: V3 = v3();
  ballLastTouch = { car: -1, tick: -1 };
  pads: Pad[] = [];
  events: WorldEvent[] = [];
  goalsEnabled = true;
  ballGone = false; // after a goal the ball is out of play until the next kickoff
  demosEnabled = true; // off on a page that plays ahead of another's truth: demolitions are then that other page's to call
  readonly rules: Rules; // the mutators this match is played with (rules.ts)
  readonly play: Play; // what this match's mode adds: the pitch's shape and what it remembers (play.ts)
  serve: 0 | 1 = 0; // Volleyball and Homing Ball: whose side the ball starts on
  private gravity: V3;
  private wheelPitch: Distance; // what wheels roll on: the pitch, or the neon arena
  private extraImpulseTick = new Map<number, number>();

  constructor(rules: Rules = NORMAL) {
    this.rules = rules;
    this.play = makePlay(rules.mode);
    this.wheelPitch = courtOf(rules.mode)?.distance ?? arenaDistance;
    this.gravity = v3(0, 0, rules.gravity);
    this.ball = new Body(K.BALL.mass * rules.ballWeight, sphereInertia(K.BALL.mass * rules.ballWeight, rules.ballRadius));
    this.ball.linearDamping = K.BALL.drag;
    this.ball.isBall = true;
    this.resetBall();
    const usual = goalsOpen(rules.mode), beach = rules.mode === 'volleyball';
    for (const [x, y] of usual ? K.PADS_BIG : beach ? K.BEACH_PADS_BIG : K.OCTAGON_PADS_BIG) this.pads.push({ x: x * K.CM, y: y * K.CM, z: 73 * K.CM, big: true, cooldown: 0, active: true, lockedCar: -1, prevLockedCar: -1 });
    for (const [x, y] of usual ? K.PADS_SMALL : beach ? K.BEACH_PADS_SMALL : K.OCTAGON_PADS_SMALL) this.pads.push({ x: x * K.CM, y: y * K.CM, z: 70 * K.CM, big: false, cooldown: 0, active: true, lockedCar: -1, prevLockedCar: -1 });
  }

  addCar(team: 0 | 1, config: K.CarConfig = K.CAR_HATCH): Car {
    const car = new Car(this.cars.length, team, config, this.rules);
    this.cars.push(car);
    return car;
  }

  // ---- saving and restoring (see state.ts) ----
  // Everything that affects future steps, as a flat array. Pass an earlier save to write over it instead of making a new one.
  save(out?: Float64Array): Float64Array {
    return saveWorld(this, this.extraImpulseTick, out);
  }
  // Restore a save made by a world with the same cars.
  load(state: Float64Array): void {
    loadWorld(this, this.extraImpulseTick, state);
  }
  // A cheap number over the whole state, for comparing two worlds.
  hash(): number {
    return hashWorld(this, this.extraImpulseTick);
  }
  // Whether this car gave the ball its extra push on the step just made (it cannot again on the next).
  kickedLastStep(carId: number): boolean {
    return this.extraImpulseTick.get(carId) === this.tick - 1;
  }
  setKickedLastStep(carId: number, kicked: boolean): void {
    if (kicked) this.extraImpulseTick.set(carId, this.tick - 1);
    else this.extraImpulseTick.delete(carId);
  }

  resetBall(): void {
    const b = this.ball;
    b.pos = startPos(this.rules.mode, this.rules, this.serve);
    b.vel = v3();
    b.angVel = v3();
    b.setRotation(quatIdentity());
    this.ballVelocityCache = v3();
    this.ballGone = false;
    resetPlay(this.play);
  }
  // Play begins: a ball left hanging in the air falls, and Hoops does what play.ts says.
  release(): void {
    if (this.rules.mode === 'volleyball') this.ball.vel = v3(0, 0, -0.01);
    if (this.rules.mode === 'hoops') {
      const vel = v3();
      hoopsKickoff(vel);
      this.ball.vel = vel;
    }
  }

  resetPads(): void {
    for (const p of this.pads) {
      p.cooldown = 0;
      p.active = this.rules.boost !== 'none';
      p.lockedCar = p.prevLockedCar = -1;
    }
  }

  // Take a car off the pitch, or bring it back (a player has come to drive it).
  setOut(id: number, out: boolean): void {
    const car = this.cars[id];
    if (!car || car.out === out) return;
    car.out = out;
    if (!out) { car.respawn(id % K.RESPAWN_SPOTS.length); return; }
    car.isDemoed = true;
    car.demoRespawnTimer = K.DEMO_RESPAWN_TIME;
    car.body.active = false;
  }

  // Put every car on a kickoff spot. `order` picks which spots are used first.
  kickoff(order: number[] = [0, 1, 2, 3, 4]): void {
    const counts = [0, 0];
    const spots = startSpots(this.rules.mode);
    for (const car of this.cars) {
      const i = counts[car.team]++;
      const spot = spots[order[i % order.length] % spots.length];
      const flip = car.team === 0 ? 1 : -1;
      car.place(spot[0] * flip, spot[1] * flip, K.CAR_SPAWN_REST_Z * K.TO_CM, spot[2] + (car.team === 0 ? 0 : Math.PI));
      car.boost = this.rules.boost === 'none' ? 0 : K.BOOST_SPAWN_AMOUNT;
      car.isDemoed = car.out;
      car.body.active = !car.out;
    }
    this.resetBall();
    this.resetPads();
  }

  // ---- rays for the wheels ----
  raycast = (origin: V3, dir: V3, maxDist: number, ignore: Body): RayResult | null => {
    let best: RayResult | null = null;
    const hit = arenaRaycast(origin, dir, maxDist, 0, this.wheelPitch);
    if (hit) best = { t: hit.t, point: hit.point, normal: hit.normal, body: null };
    // ball
    if (!this.ballGone) {
      const oc = sub(origin, this.ball.pos);
      const b = dot(oc, dir);
      const c = len2(oc) - this.rules.ballRadius * this.rules.ballRadius;
      const disc = b * b - c;
      if (disc >= 0) {
        const t = -b - Math.sqrt(disc);
        if (t >= 0 && t <= maxDist && (!best || t < best.t)) {
          const p = addScaled(origin, dir, t);
          best = { t, point: p, normal: norm(sub(p, this.ball.pos)), body: this.ball };
        }
      }
    }
    for (const car of this.cars) {
      if (car.body === ignore || car.isDemoed) continue;
      const lo = m3TMulV(car.body.rot, sub(origin, car.hitboxCenter));
      const ld = m3TMulV(car.body.rot, dir);
      const he = car.halfExtents;
      let tmin = 0;
      let tmax = maxDist;
      let axis = -1;
      let sign = 0;
      let ok = true;
      const o = [lo.x, lo.y, lo.z];
      const d = [ld.x, ld.y, ld.z];
      const h = [he.x, he.y, he.z];
      for (let i = 0; i < 3 && ok; i++) {
        if (Math.abs(d[i]) < 1e-9) {
          if (Math.abs(o[i]) > h[i]) ok = false;
        } else {
          let t1 = (-h[i] - o[i]) / d[i];
          let t2 = (h[i] - o[i]) / d[i];
          let s = -1;
          if (t1 > t2) {
            const tmp = t1; t1 = t2; t2 = tmp;
            s = 1;
          }
          if (t1 > tmin) {
            tmin = t1; axis = i; sign = s;
          }
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) ok = false;
        }
      }
      if (ok && axis >= 0 && (!best || tmin < best.t)) {
        const nl = v3(axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0);
        best = { t: tmin, point: addScaled(origin, dir, tmin), normal: m3MulV(car.body.rot, nl), body: car.body };
      }
    }
    return best;
  };

  // ---- one step ----
  step(): void {
    const dt = K.DT;
    for (const car of this.cars) car.preTick(dt, this.raycast, this.tick);
    for (const p of this.pads) {
      if (p.cooldown > 0) p.cooldown = Math.max(p.cooldown - dt, 0);
      p.active = p.cooldown === 0 && this.rules.boost !== 'none'; // no boost: the pads stay dark
      p.lockedCar = -1;
    }

    const contacts: Contact[] = [];
    const bodies: Body[] = [this.ball];
    let ballTouched = false;
    for (const car of this.cars) {
      if (car.isDemoed) continue;
      bodies.push(car.body);
      this.carArenaContacts(car, contacts);
      if (!this.ballGone && this.carBallContact(car, contacts)) ballTouched = true;
    }
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) this.carCarContacts(this.cars[i], this.cars[j], contacts);
    }
    if (!this.ballGone) this.ballArenaContact(contacts);
    // a ball lying perfectly still stays put until something touches it
    this.ball.active = !this.ballGone && (ballTouched || len2(this.ball.vel) !== 0 || len2(this.ball.angVel) !== 0);

    const wasZ = this.ball.pos.z;
    stepBodies(bodies, contacts, this.gravity, dt);

    for (const car of this.cars) {
      car.postTick(dt);
      car.finishTick();
      if (!car.isDemoed) this.checkPads(car);
    }
    for (let i = 0; i < this.pads.length; i++) {
      const p = this.pads[i];
      if (p.lockedCar >= 0 && p.active) {
        const car = this.cars[p.lockedCar];
        car.boost = Math.min(car.boost + (p.big ? K.PAD.amountBig : K.PAD.amountSmall), K.BOOST_MAX);
        p.active = false;
        p.cooldown = p.big ? K.PAD.cooldownBig : K.PAD.cooldownSmall;
        this.events.push({ type: 'pad', car: car.id, pad: i, big: p.big });
      }
      p.prevLockedCar = p.lockedCar;
    }

    // finish the ball
    const b = this.ball;
    if (len2(this.ballVelocityCache) > 0) {
      b.vel = add(b.vel, this.ballVelocityCache);
      this.ballVelocityCache = v3();
    }
    if (b.active && this.rules.mode !== 'soccer') {
      b.vel = { ...b.vel };
      pullBall(this.play, this.rules, b.pos, b.vel);
    }
    if (len2(b.vel) > this.rules.ballMaxSpeed * this.rules.ballMaxSpeed) b.vel = scale(norm(b.vel), this.rules.ballMaxSpeed);
    if (len2(b.angVel) > K.BALL.maxAngSpeed * K.BALL.maxAngSpeed) b.angVel = scale(norm(b.angVel), K.BALL.maxAngSpeed);

    const team = this.goalsEnabled && !this.ballGone ? scoredBy(this.play, this.rules, wasZ, b.pos) : -1;
    if (team >= 0) {
      this.events.push({ type: 'goal', team: team as 0 | 1, pos: { ...b.pos }, speed: len(b.vel) });
    }
    this.tick++;
  }

  // ---- contacts ----
  private carArenaContacts(car: Car, out: Contact[]): void {
    const shape = this.play.car(car.team);
    const c = car.hitboxCenter;
    const he = car.halfExtents;
    const rot = car.body.rot;
    // quick reject: far from every surface
    const reach = Math.sqrt(he.x * he.x + he.y * he.y + he.z * he.z) + K.ARENA.margin + CONTACT_RANGE;
    if (shape(c.x, c.y, c.z) > reach) return;
    let deepest = CONTACT_RANGE;
    let count = 0;
    for (let ix = -1; ix <= 1; ix++) {
      for (let iy = -1; iy <= 1; iy++) {
        for (let iz = -1; iz <= 1; iz++) {
          if (ix === 0 && iy === 0 && iz === 0) continue;
          const p = add(c, m3MulV(rot, v3(ix * he.x, iy * he.y, iz * he.z)));
          const d = shape(p.x, p.y, p.z) - K.ARENA.margin;
          if (d >= CONTACT_RANGE) continue;
          const n = arenaNormal(p.x, p.y, p.z, shape);
          out.push({ a: car.body, b: null, point: p, normal: n, distance: d, friction: K.CAR_WORLD_FRICTION, restitution: K.CAR_WORLD_RESTITUTION });
          count++;
          if (d < deepest) {
            deepest = d;
            car.worldContact.hasContact = true;
            car.worldContact.normal = n;
          }
        }
      }
    }
    if (count > 0) {
      const n = car.worldContact.normal;
      const vn = -dot(car.body.vel, n);
      if (vn > 2) this.events.push({ type: 'carImpact', car: car.id, speed: vn, pos: { ...car.body.pos } });
    }
  }

  private carBallContact(car: Car, out: Contact[]): boolean {
    const ball = this.ball;
    if (car.fighter) return this.fighterBallContact(car, out);
    const center = car.hitboxCenter;
    const he = car.halfExtents;
    const local = m3TMulV(car.body.rot, sub(ball.pos, center));
    const cl = v3(
      Math.max(-he.x, Math.min(he.x, local.x)),
      Math.max(-he.y, Math.min(he.y, local.y)),
      Math.max(-he.z, Math.min(he.z, local.z)),
    );
    const diff = sub(local, cl);
    const dist = len(diff);
    let nLocal: V3;
    let distance: number;
    if (dist > 1e-9) {
      nLocal = scale(diff, 1 / dist);
      distance = dist - this.rules.ballRadius;
    } else {
      // ball centre inside the box: push out through the nearest face
      const px = he.x - Math.abs(local.x);
      const py = he.y - Math.abs(local.y);
      const pz = he.z - Math.abs(local.z);
      if (px < py && px < pz) nLocal = v3(Math.sign(local.x) || 1, 0, 0);
      else if (py < pz) nLocal = v3(0, Math.sign(local.y) || 1, 0);
      else nLocal = v3(0, 0, Math.sign(local.z) || 1);
      distance = -(Math.min(px, py, pz) + this.rules.ballRadius);
    }
    if (distance >= CONTACT_RANGE) return false;
    const n = m3MulV(car.body.rot, nLocal);
    const onCar = add(center, m3MulV(car.body.rot, cl));
    const onBall = addScaled(ball.pos, n, -this.rules.ballRadius);
    out.push({ a: ball, b: car.body, point: onBall, pointB: onCar, normal: n, distance, friction: K.CAR_BALL_FRICTION, restitution: K.CAR_BALL_RESTITUTION });

    // The extra push that makes a hit feel like a kick. Never on two steps in a row.
    const last = this.extraImpulseTick.get(car.id) ?? -10;
    if (this.tick > last + 1 || last > this.tick) {
      this.extraImpulseTick.set(car.id, this.tick);
      const relPos = sub(ball.pos, car.body.pos);
      const relVel = sub(ball.vel, car.body.vel);
      // No dead band on purpose: measured against the reference, a ball set on a parked car's roof rolls off the
      // front within about a second and away at roughly 2 m/s, and this push is what does it (tests/dribble.ts).
      const relSpeed = Math.min(len(relVel) * K.TO_CM, K.BALL_CAR_EXTRA_IMPULSE_MAXDELTAVEL);
      if (relSpeed > 0) {
        const f = car.forward;
        let hitDir = norm(v3(relPos.x, relPos.y, relPos.z * K.BALL_CAR_EXTRA_IMPULSE_Z_SCALE));
        const adj = scale(f, dot(hitDir, f) * (1 - K.BALL_CAR_EXTRA_IMPULSE_FORWARD_SCALE));
        hitDir = norm(sub(hitDir, adj));
        const added = scale(hitDir, relSpeed * curve(K.BALL_CAR_EXTRA_IMPULSE_FACTOR, relSpeed) * K.CM * this.rules.ballHit);
        this.ballVelocityCache = add(this.ballVelocityCache, added);
      }
      if (this.tick - car.lastBallHitTick > 12) this.events.push({ type: 'ballHit', car: car.id, speed: len(relVel), pos: onBall });
      car.lastBallHitTick = this.tick;
    }
    this.touched(car);
    return true;
  }

  private touched(car: Car): void {
    const last = this.ballLastTouch;
    touchPlay(this.play, car.team, this.tick - last.tick > 12);
    this.ballLastTouch = { car: car.id, tick: this.tick };
  }

  // A character and the ball: his own rounded shape, and the leg he is kicking with.
  private fighterBallContact(car: Car, out: Contact[]): boolean {
    const ball = this.ball;
    const kicked = kickBall(car, ball) || blockBall(car, ball);
    if (kicked > 0) {
      this.events.push({ type: 'ballHit', car: car.id, speed: kicked, pos: { ...ball.pos } });
      car.events.push({ type: 'kickHit', value: kicked });
      car.lastBallHitTick = this.tick;
      this.touched(car);
      return true;
    }
    if (car.fighter!.hit && car.fighter!.phase >= 2) return false; // the ball is on its way: he does not get in its way
    const s = bodyShape(car);
    const center = add(car.body.pos, m3MulV(car.body.rot, s.c));
    const local = m3TMulV(car.body.rot, sub(ball.pos, center));
    const cl = v3(Math.max(-s.he.x, Math.min(s.he.x, local.x)), Math.max(-s.he.y, Math.min(s.he.y, local.y)), Math.max(-s.he.z, Math.min(s.he.z, local.z)));
    const diff = sub(local, cl);
    const dist = len(diff);
    const n = m3MulV(car.body.rot, dist > 1e-9 ? scale(diff, 1 / dist) : v3(0, 0, 1));
    const distance = dist > 1e-9 ? dist - s.r - this.rules.ballRadius : -(s.he.z - Math.abs(local.z) + s.r + this.rules.ballRadius);
    if (distance >= CONTACT_RANGE) return false;
    // It pushes on the middle of him, never on his head: however tall he is, a ball on top cannot tip him over.
    out.push({ a: ball, b: car.body, point: addScaled(ball.pos, n, -this.rules.ballRadius), pointB: { ...car.body.pos }, normal: n, distance, friction: K.CAR_BALL_FRICTION, restitution: K.CAR_BALL_RESTITUTION });
    const last = this.extraImpulseTick.get(car.id) ?? -10;
    if (this.tick > last + 1 || last > this.tick) {
      this.extraImpulseTick.set(car.id, this.tick);
      const relVel = sub(ball.vel, car.body.vel);
      const relSpeed = Math.min(len(relVel) * K.TO_CM, K.BALL_CAR_EXTRA_IMPULSE_MAXDELTAVEL);
      if (relSpeed > 0) {
        const f = car.forward, relPos = sub(ball.pos, car.body.pos);
        let hitDir = norm(v3(relPos.x, relPos.y, relPos.z * K.BALL_CAR_EXTRA_IMPULSE_Z_SCALE));
        hitDir = norm(sub(hitDir, scale(f, dot(hitDir, f) * (1 - K.BALL_CAR_EXTRA_IMPULSE_FORWARD_SCALE))));
        const soft = n.z > 0.75 ? 0.3 : 1; // resting on him it is let settle, not punched off again
        this.ballVelocityCache = add(this.ballVelocityCache, scale(hitDir, soft * relSpeed * curve(K.BALL_CAR_EXTRA_IMPULSE_FACTOR, relSpeed) * K.CM * this.rules.ballHit));
      }
      if (this.tick - car.lastBallHitTick > 12) this.events.push({ type: 'ballHit', car: car.id, speed: len(relVel), pos: addScaled(ball.pos, n, -this.rules.ballRadius) });
      car.lastBallHitTick = this.tick;
    }
    this.touched(car);
    return true;
  }

  private ballArenaContact(out: Contact[]): void {
    const p = this.ball.pos;
    const shape = this.play.ball;
    const d = shape(p.x, p.y, p.z) - this.rules.ballRadius - K.ARENA.margin;
    if (d >= CONTACT_RANGE) return;
    const n = arenaNormal(p.x, p.y, p.z, shape);
    out.push({
      a: this.ball, b: null, point: addScaled(p, n, -this.rules.ballRadius), normal: n, distance: d,
      friction: Math.min(K.BALL.friction, K.ARENA_FRICTION), restitution: Math.max(this.rules.ballBounce, K.ARENA_RESTITUTION),
    });
    const vn = -dot(this.ball.vel, n);
    if (n.z > 0.9 && this.ballLastTouch.car >= 0 && this.goalsEnabled) {
      const tile = landBall(this.play, p, vn, this.cars[this.ballLastTouch.car].team);
      if (tile >= 0) this.events.push({ type: 'tile', tile, speed: vn, pos: { ...p } });
    }
    if (vn > 1.5) this.events.push({ type: 'ballBounce', speed: vn, pos: addScaled(p, n, -this.rules.ballRadius), normal: n });
  }

  private carCarContacts(c1: Car, c2: Car, out: Contact[]): void {
    if (c1.isDemoed || c2.isDemoed) return;
    const reach = len(c1.halfExtents) + len(c2.halfExtents);
    if (len(sub(c1.hitboxCenter, c2.hitboxCenter)) > reach) return;
    const bc = boxBoxContacts(c1.hitboxCenter, c1.body.rot, c1.halfExtents, c2.hitboxCenter, c2.body.rot, c2.halfExtents);
    if (!bc) return;
    let touching = false;
    let firstPoint: V3 | null = null;
    for (const pt of bc.points) {
      out.push({ a: c1.body, b: c2.body, point: pt.p, normal: bc.normal, distance: -pt.depth, friction: K.CAR_CAR_FRICTION, restitution: K.CAR_CAR_RESTITUTION });
      touching = true;
      if (!firstPoint) firstPoint = pt.p;
    }
    if (!touching || !firstPoint) return;
    const point: V3 = firstPoint;
    // bumps and demolitions, checked both ways
    for (let i = 0; i < 2; i++) {
      const a = i === 0 ? c1 : c2;
      const b = i === 0 ? c2 : c1;
      if (a.carContact.otherId === b.id && a.carContact.cooldown > 0) continue;
      const deltaPos = sub(b.body.pos, a.body.pos);
      if (dot(a.body.vel, deltaPos) <= 0) continue;
      const velDir = norm(a.body.vel);
      const dirToOther = norm(deltaPos);
      const speedTowards = dot(a.body.vel, dirToOther);
      const otherAway = dot(b.body.vel, velDir);
      if (speedTowards <= otherAway) continue;
      const localPoint = m3TMulV(a.body.rot, sub(point, a.body.pos));
      if (localPoint.x * K.TO_CM <= K.BUMP_MIN_FORWARD_DIST) continue;
      const isDemo = a.isSupersonic && a.team !== b.team && this.demosEnabled;
      if (isDemo) {
        b.demolish(K.DEMO_RESPAWN_TIME);
        this.events.push({ type: 'demo', car: a.id, other: b.id, pos: { ...b.body.pos } });
      } else {
        const sp = speedTowards * K.TO_CM;
        const base = curve(b.isOnGround ? K.BUMP_VEL_GROUND : K.BUMP_VEL_AIR, sp);
        const hitUp = b.isOnGround ? b.up : v3(0, 0, 1);
        const impulse = add(scale(velDir, base), scale(hitUp, curve(K.BUMP_UPWARD_VEL, sp)));
        b.velocityImpulseCache = add(b.velocityImpulseCache, scale(impulse, K.CM));
        this.events.push({ type: 'bump', car: a.id, other: b.id, speed: speedTowards, pos: point });
      }
      a.carContact.otherId = b.id;
      a.carContact.cooldown = K.BUMP_COOLDOWN_TIME;
    }
  }

  private checkPads(car: Car): void {
    // A full car can't take a pad: it stays lit for whoever needs it. (Our rule, not the original game's.)
    if (car.boost >= K.BOOST_MAX || this.rules.boost === 'none') return;
    const pos = car.body.pos;
    for (let i = 0; i < this.pads.length; i++) {
      const p = this.pads[i];
      let colliding = false;
      if (p.prevLockedCar === car.id) {
        // stay locked while the car's box still overlaps the pad's box
        const r = p.big ? K.PAD.boxRadBig : K.PAD.boxRadSmall;
        const he = car.halfExtents;
        const ext = Math.sqrt(he.x * he.x + he.y * he.y);
        const c = car.hitboxCenter;
        colliding = Math.abs(c.x - p.x) < r + ext && Math.abs(c.y - p.y) < r + ext && c.z - he.z < p.z + K.PAD.boxHeight && c.z + he.z > p.z;
      } else {
        const r = p.big ? K.PAD.cylRadBig : K.PAD.cylRadSmall;
        const dx = pos.x - p.x;
        const dy = pos.y - p.y;
        if (dx * dx + dy * dy < r * r) colliding = Math.abs(pos.z - p.z) < K.PAD.cylHeight;
      }
      if (colliding) p.lockedCar = car.id;
    }
  }
}
