// A character on foot, where a car would be (Fantasy mode). He still drives as the car does: same box against the pitch
// and the other players, same wheels. Two things are his own:
//   the shape the BALL meets: car sized, but as tall as he is drawn, so the ball rests on him and not inside him;
//   kicks in the air: hold a direction to strike a pose, let go to kick. The striking leg is then a hitbox of its own;
//   a block in the air: while it is held he spreads out wide, and the ball that meets him is sent away from his goal.
// A car with no fighter (car.fighter === null) never comes here.
import type { Car } from './car.ts';
import * as K from './consts.ts';
import { type V3, add, addScaled, cross, dot, len, m3MulV, m3TMulV, norm, scale, sub, v3 } from './vec.ts';

export type BodyShape = 'car' | 'round' | 'tall';
export const KICKS = ['', 'flying', 'axe', 'left', 'right', 'block'] as const; // controls.kick: 1 up, 2 down, 3 left, 4 right, 5 block
export const BLOCK = 5, BLOCK_MAX = 1; // seconds he can hold a block
export type Fighter = {
  shape: BodyShape;
  stance: number; // 1 standing (the tall shape), 0 in the air (the car's own box)
  kick: number; // which kick, 0 none
  phase: 0 | 1 | 2 | 3; // none, posing, striking, recovering
  time: number; // seconds in this phase
  hit: boolean; // this kick has met the ball
};
export const makeFighter = (shape: BodyShape = 'round'): Fighter => ({ shape, stance: 1, kick: 0, phase: 0, time: 0, hit: false });

export const POSE_MIN = 0.09, POSE_MAX = 0.9, STRIKE = 0.2, RECOVER = 0.24;
const LEG = 22; // cm, how thick the striking leg is to the ball
// (measured off the drawn leg: scripts/panda/legs.mjs)
// cm in the car's axes (forward, right, up): where the foot starts and ends, and which way the ball is sent
const PATH: { from: V3; to: V3; send: V3 }[] = [
  { from: v3(), to: v3(), send: v3(1, 0, 0) },
  { from: v3(48, 17, 25), to: v3(82, 18, 46), send: v3(1, 0, 0.34) }, // flying kick
  { from: v3(50, 16, 58), to: v3(74, 17, 2), send: v3(1, 0, -0.5) }, // axe kick: down on the ball
  { from: v3(26, 42, 14), to: v3(76, -40, 41), send: v3(0.72, -0.8, 0.26) }, // roundhouse, sent to the left
  { from: v3(26, -42, 14), to: v3(76, 40, 41), send: v3(0.72, 0.8, 0.26) }, // and to the right
];
const HIP = v3(19, 0, 33);
const cm = (p: V3): V3 => scale(p, K.CM);

// a box with rounded edges, in the car's axes: centre, half sizes of its core, and how far it is rounded out
export type Round = { c: V3; he: V3; r: number };
const SHAPES: Record<BodyShape, { top: number; length: number; width: number; r: number }> = {
  car: { top: 40, length: 120.5, width: 86.7, r: 0 },
  round: { top: 84, length: 104, width: 86.7, r: 26 },
  tall: { top: 124, length: 84, width: 84, r: 40 },
};
// spread out: as wide as his arms, as tall as he is (cm, as drawn)
const WALL: Round = { c: cm(v3(8, 0, 52)), he: cm(v3(8, 60, 48)), r: 22 * K.CM };
export const blocking = (f: Fighter): boolean => f.kick === BLOCK && f.phase === 1;
export function bodyShape(car: Car): Round {
  const f = car.fighter!;
  if (blocking(f)) return WALL;
  const he = car.halfExtents, o = car.hitboxOffset;
  if (f.shape === 'car' || f.stance <= 0) return { c: o, he, r: 0 };
  const s = SHAPES[f.shape], k = f.stance;
  const mix = (a: number, b: number): number => a + (b - a) * k;
  const low = o.z - he.z, top = mix(o.z + he.z, s.top * K.CM), r = s.r * K.CM * k;
  const hz = Math.max(0.01, (top - low) / 2 - r);
  return {
    c: v3(mix(o.x, 6 * K.CM), 0, (top + low) / 2),
    he: v3(Math.max(0.01, mix(he.x, s.length * K.CM / 2) - r), Math.max(0.01, mix(he.y, s.width * K.CM / 2) - r), hz), r,
  };
}

// the striking leg just now, hip to foot, in the car's axes; null when he is not kicking
export function leg(f: Fighter): { a: V3; b: V3; r: number } | null {
  if (f.phase !== 2) return null;
  const p = PATH[f.kick], t = Math.min(1, f.time / (STRIKE * (f.kick === 2 ? 0.7 : 0.45))), e = 1 - (1 - t) * (1 - t);
  // a roundhouse swings round in front of him, not through him
  const bow = f.kick >= 3 ? Math.sin(Math.PI * e) * 32 : 0;
  return { a: cm(HIP), b: cm(v3(p.from.x + (p.to.x - p.from.x) * e + bow, p.from.y + (p.to.y - p.from.y) * e, p.from.z + (p.to.z - p.from.z) * e)), r: LEG * K.CM };
}

// Knocked flat, a car waits for a jump to turn it over. A character gets up: a small hop that lands him on his feet.
function getUp(car: Car): void {
  if (car.isOnGround || car.isFlipping || car.worldContact.normal.z < 0.7) return;
  const up = car.up, angle = Math.acos(Math.max(-1, Math.min(1, up.z)));
  if (angle < 0.6) return;
  const axis = cross(up, v3(0, 0, 1)), l = len(axis);
  car.body.angVel = scale(l > 0.05 ? scale(axis, 1 / l) : car.forward, angle / 0.55);
  car.body.vel = v3(car.body.vel.x, car.body.vel.y, Math.max(car.body.vel.z, 210 * K.CM));
}

export function stepFighter(car: Car, dt: number, touching: boolean): void {
  const f = car.fighter!;
  f.stance = Math.max(0, Math.min(1, f.stance + (car.isOnGround ? 7 : -9) * dt));
  if (touching) getUp(car);
  const want = car.controls.kick ?? 0;
  f.time += dt;
  if (car.isOnGround && f.phase !== 0) { f.phase = 0; f.kick = 0; f.time = 0; return; }
  if (f.phase === 0) {
    if (want && !car.isOnGround && !(car.lastControls.kick ?? 0)) {
      f.kick = want; f.phase = 1; f.time = 0; f.hit = false;
      car.events.push({ type: 'pose', value: want });
    }
  } else if (f.phase === 1 && f.kick === BLOCK) {
    if ((f.time >= POSE_MIN && want !== BLOCK) || f.time >= BLOCK_MAX) { f.phase = 3; f.time = 0; }
  } else if (f.phase === 1) {
    if ((f.time >= POSE_MIN && want !== f.kick) || f.time >= POSE_MAX) {
      f.phase = 2; f.time = 0;
      car.events.push({ type: 'kick', value: f.kick });
    }
  } else if (f.phase === 2) {
    if (f.time >= STRIKE) { f.phase = 3; f.time = 0; }
  } else if (f.time >= RECOVER) { f.phase = 0; f.kick = 0; f.time = 0; }
}

export const kickDir = (car: Car, kick: number): V3 => norm(m3MulV(car.body.rot, PATH[kick].send));

// The leg meeting the ball: one clean strike, sent where the kick goes. Returns how hard, in m/s of the simulation, or 0.
export function kickBall(car: Car, ball: { pos: V3; vel: V3; angVel: V3 }): number {
  const f = car.fighter!, l = leg(f);
  if (!l || f.hit) return 0;
  const a = add(car.body.pos, m3MulV(car.body.rot, l.a)), b = add(car.body.pos, m3MulV(car.body.rot, l.b));
  const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(ball.pos, a), ab) / Math.max(1e-9, dot(ab, ab))));
  if (len(sub(ball.pos, addScaled(a, ab, t))) > car.rules.ballRadius + l.r) return 0;
  f.hit = true;
  const dir = norm(m3MulV(car.body.rot, PATH[f.kick].send));
  const along = dot(car.body.vel, dir);
  const speed = 1750 * K.CM + Math.max(0, along) * 0.75;
  const kept = addScaled(ball.vel, dir, -dot(ball.vel, dir)); // its sideways motion, most of which a clean kick takes away
  ball.vel = add(scale(kept, 0.25), scale(dir, speed));
  ball.angVel = scale(ball.angVel, 0.4);
  car.body.vel = addScaled(car.body.vel, dir, -140 * K.CM); // he feels it
  return speed;
}

// A block: what comes at him stops dead and goes back out, always away from the goal he defends. Returns how hard, or 0.
export function blockBall(car: Car, ball: { pos: V3; vel: V3; angVel: V3 }): number {
  const f = car.fighter!;
  if (!blocking(f)) return 0;
  const s = WALL, local = m3TMulV(car.body.rot, sub(ball.pos, add(car.body.pos, m3MulV(car.body.rot, s.c))));
  const near = v3(Math.max(-s.he.x, Math.min(s.he.x, local.x)), Math.max(-s.he.y, Math.min(s.he.y, local.y)), Math.max(-s.he.z, Math.min(s.he.z, local.z)));
  const out = sub(local, near);
  if (len(out) > car.rules.ballRadius + s.r + 0.04) return 0;
  f.hit = true; f.phase = 3; f.time = 0;
  const n = len(out) > 1e-6 ? norm(m3MulV(car.body.rot, out)) : norm(sub(ball.pos, car.body.pos));
  const home = car.team === 0 ? 1 : -1; // up the pitch
  const dir = norm(v3(n.x * 0.8, Math.abs(n.y) * home + 0.55 * home, Math.max(0.1, n.z * 0.4) + 0.2));
  const came = len(sub(ball.vel, car.body.vel)), speed = 850 * K.CM + came * 0.4;
  ball.vel = scale(dir, speed);
  ball.angVel = scale(ball.angVel, 0.3);
  car.body.vel = addScaled(car.body.vel, dir, -Math.min(260 * K.CM, came * 0.12));
  return speed;
}
