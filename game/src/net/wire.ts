// What is said between pages, as bytes: the host's state (step, match, ball, cars, pads, what it has taken from
// each player, what has happened lately) and a player's inputs (the last several steps' controls, so a lost
// message costs nothing).
//
// The host LOADS WHAT IT SENT: after packing a state it unpacks the same bytes into its own world, so that what it
// plays on from is exactly what everyone else was told, to the last bit. Two kinds of number:
//  - continuous ones (positions, speeds, turns, boost) travel as 32-bit floats: the host's own value moves by less
//    than a ten-millionth each time;
//  - timers that the simulation counts up or down one step at a time and compares with thresholds (jump time,
//    dodge time, pad and demolition clocks, the match clock) travel as a count of steps and come back as exactly
//    the number the simulation itself would have reached after that many steps: these do not move at all.
// What a step works out afresh before it reads it (wheel contacts, suspension) and what only the picture uses
// (wheel spin) is not sent: each page keeps its own.

import type { Car, Controls } from '../sim/car.ts';
import * as K from '../sim/consts.ts';
import type { Body } from '../sim/rigid.ts';
import type { World, WorldEvent } from '../sim/world.ts';
import { type Match, type MatchPhase, type MatchState } from '../game/match.ts';
import { AWARD_KINDS } from '../game/stats.ts';
import type { Reader, Writer } from './bytes.ts';

export const WIRE_VERSION = 7; // 2: the match carries player stats and awards; 3: a longer clock; 4: what the mode remembers; 5: the neon arena; 6: the beach court, and Homing Ball that serves and turns round; 7: and eases into its curve
export const MAX_CARS = 8; // four a side

// ---- step-counted timers, exact both ways ----
const UP = new Float64Array(65536);
for (let n = 1; n < UP.length; n++) UP[n] = UP[n - 1] + K.DT;
function downTable(start: number): Float64Array {
  const out = [start];
  let v = start;
  while (v > 0) {
    v = Math.max(v - K.DT, 0);
    out.push(v);
  }
  return Float64Array.from(out);
}
const DOWN_DEMO = downTable(K.DEMO_RESPAWN_TIME);
const DOWN_BUMP = downTable(K.BUMP_COOLDOWN_TIME);
const DOWN_PAD_BIG = downTable(K.PAD.cooldownBig);
const DOWN_PAD_SMALL = downTable(K.PAD.cooldownSmall);
// the match clock, for each length of match (sim/rules.ts)
const clocks = new Map<number, Float64Array>();
function downClock(world: World): Float64Array {
  const start = world.rules.seconds;
  let t = clocks.get(start);
  if (!t) clocks.set(start, (t = downTable(start)));
  return t;
}

// How many values did not sit exactly on their table (and so were moved to the nearest step). Tests watch this.
export const wireStats = { inexact: 0 };

function upIndex(v: number): number {
  let n = Math.round(v * K.TICK_RATE);
  if (n < 0) n = 0;
  else if (n > 65535) return 65535;
  if (UP[n] !== v) {
    if (n > 0 && UP[n - 1] === v) return n - 1;
    if (n < 65535 && UP[n + 1] === v) return n + 1;
    wireStats.inexact++;
  }
  return n;
}
function downIndex(table: Float64Array, v: number): number {
  const last = table.length - 1;
  if (v <= 0) return last;
  let n = Math.round((table[0] - v) * K.TICK_RATE);
  if (n < 0) n = 0;
  else if (n > last) n = last;
  if (table[n] !== v) {
    if (n > 0 && table[n - 1] === v) return n - 1;
    if (n < last && table[n + 1] === v) return n + 1;
    wireStats.inexact++;
  }
  return n;
}

// ---- controls: six bytes ----
export const REC = 6;
const B_JUMP = 1, B_BOOST = 2, B_HANDBRAKE = 4, B_DODGE = 8;
const q8 = (v: number): number => Math.round((v < -1 ? -1 : v > 1 ? 1 : v) * 127);

// Write controls as six bytes at `at`. `dodgeDeadzone` is the player's own setting: whether the stick is far enough
// over for a dodge is decided here, on the page that holds the stick.
export function quantise(c: Controls, dodgeDeadzone: number, out: Int8Array, at: number): void {
  out[at] = q8(c.throttle); out[at + 1] = q8(c.steer); out[at + 2] = q8(c.pitch); out[at + 3] = q8(c.yaw); out[at + 4] = q8(c.roll);
  const mag = c.dodgeMag ?? Math.abs(c.yaw) + Math.abs(c.pitch) + Math.abs(c.roll);
  out[at + 5] = (c.jump ? B_JUMP : 0) | (c.boost ? B_BOOST : 0) | (c.handbrake ? B_HANDBRAKE : 0) | (mag >= dodgeDeadzone ? B_DODGE : 0);
}
// Set controls from six bytes. Every car online has the stock dodge deadzone, and dodgeMag is 1 or 0 against it.
export function applyRec(rec: Int8Array, at: number, c: Controls): void {
  c.throttle = rec[at] / 127; c.steer = rec[at + 1] / 127; c.pitch = rec[at + 2] / 127; c.yaw = rec[at + 3] / 127; c.roll = rec[at + 4] / 127;
  const b = rec[at + 5];
  c.jump = (b & B_JUMP) !== 0; c.boost = (b & B_BOOST) !== 0; c.handbrake = (b & B_HANDBRAKE) !== 0;
  c.dodgeMag = b & B_DODGE ? 1 : 0;
}
export const recJump = (rec: Int8Array, at: number): boolean => (rec[at + 5] & B_JUMP) !== 0;
const scratchRec = new Int8Array(REC);

// ---- what has happened: one-shot events, told by the host so that no page misses one it did not foresee ----
export const EV = {
  ballBounce: 0, ballHit: 1, carImpact: 2, bump: 3, demo: 4, pad: 5, goal: 6,
  jump: 10, doubleJump: 11, dodge: 12, land: 13, supersonic: 14,
} as const;
export const CAR_EVENT_CODE: Record<string, number> = { jump: EV.jump, doubleJump: EV.doubleJump, dodge: EV.dodge, land: EV.land, supersonic: EV.supersonic };
const CAR_EVENT_NAME: Record<number, string> = { [EV.jump]: 'jump', [EV.doubleJump]: 'doubleJump', [EV.dodge]: 'dodge', [EV.land]: 'land', [EV.supersonic]: 'supersonic' };
// A one-shot event in one flat shape. `a` and `b` are who or what (car, other car, pad, team), -1 when unused.
export type NetEvent = { seq: number; tick: number; code: number; a: number; b: number; value: number; x: number; y: number; z: number; nx: number; ny: number; nz: number };
export const blankEvent = (): NetEvent => ({ seq: 0, tick: 0, code: 0, a: -1, b: -1, value: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 });

export function fromWorldEvent(e: WorldEvent, out: NetEvent): boolean {
  out.a = out.b = -1; out.value = 0; out.x = out.y = out.z = 0; out.nx = out.ny = out.nz = 0;
  switch (e.type) {
    case 'ballBounce': out.code = EV.ballBounce; out.value = e.speed; out.nx = e.normal.x; out.ny = e.normal.y; out.nz = e.normal.z; break;
    case 'ballHit': out.code = EV.ballHit; out.a = e.car; out.value = e.speed; break;
    case 'carImpact': out.code = EV.carImpact; out.a = e.car; out.value = e.speed; break;
    case 'bump': out.code = EV.bump; out.a = e.car; out.b = e.other; out.value = e.speed; break;
    case 'demo': out.code = EV.demo; out.a = e.car; out.b = e.other; break;
    case 'pad': out.code = EV.pad; out.a = e.car; out.b = e.pad; return true;
    case 'goal': out.code = EV.goal; out.a = e.team; out.value = e.speed; break;
    default: return false;
  }
  out.x = e.pos.x; out.y = e.pos.y; out.z = e.pos.z;
  return true;
}
export function toWorldEvent(e: NetEvent, world: World): WorldEvent | null {
  const pos = { x: e.x, y: e.y, z: e.z };
  switch (e.code) {
    case EV.ballBounce: return { type: 'ballBounce', speed: e.value, pos, normal: { x: e.nx, y: e.ny, z: e.nz } };
    case EV.ballHit: return { type: 'ballHit', car: e.a, speed: e.value, pos };
    case EV.carImpact: return { type: 'carImpact', car: e.a, speed: e.value, pos };
    case EV.bump: return { type: 'bump', car: e.a, other: e.b, speed: e.value, pos };
    case EV.demo: return { type: 'demo', car: e.a, other: e.b, pos };
    case EV.pad: return e.b >= 0 && e.b < world.pads.length ? { type: 'pad', car: e.a, pad: e.b, big: world.pads[e.b].big } : null;
    case EV.goal: return { type: 'goal', team: e.a === 1 ? 1 : 0, pos, speed: e.value };
    default: return null;
  }
}
export const carEventName = (code: number): string | null => CAR_EVENT_NAME[code] ?? null;

const EVENT_BYTES = 19;
const clampI16 = (v: number): number => (v < -32768 ? -32768 : v > 32767 ? 32767 : v);
function putEvent(w: Writer, e: NetEvent, stateTick: number): void {
  w.u16(e.seq & 0xffff);
  w.u8(Math.min(255, Math.max(0, stateTick - e.tick)));
  w.u8(e.code);
  w.i8(e.a); w.i8(e.b);
  w.f32(e.value);
  w.i16(clampI16(Math.round(e.x * 100))); w.i16(clampI16(Math.round(e.y * 100))); w.i16(clampI16(Math.round(e.z * 100)));
  w.i8(Math.round(e.nx * 127)); w.i8(Math.round(e.ny * 127)); w.i8(Math.round(e.nz * 127));
}
function getEvent(r: Reader, e: NetEvent, stateTick: number): void {
  e.seq = r.u16();
  e.tick = stateTick - r.u8();
  e.code = r.u8();
  e.a = r.i8(); e.b = r.i8();
  e.value = r.f32();
  e.x = r.i16() / 100; e.y = r.i16() / 100; e.z = r.i16() / 100;
  e.nx = r.i8() / 127; e.ny = r.i8() / 127; e.nz = r.i8() / 127;
}

// ---- bodies ----
function putBody(w: Writer, b: Body): void {
  w.f32(b.pos.x); w.f32(b.pos.y); w.f32(b.pos.z);
  w.f32(b.quat.x); w.f32(b.quat.y); w.f32(b.quat.z); w.f32(b.quat.w);
  w.f32(b.vel.x); w.f32(b.vel.y); w.f32(b.vel.z);
  w.f32(b.angVel.x); w.f32(b.angVel.y); w.f32(b.angVel.z);
}
function getBody(r: Reader, b: Body): void {
  b.pos = { x: r.f32(), y: r.f32(), z: r.f32() };
  const x = r.f32(), y = r.f32(), z = r.f32(), w = r.f32();
  const l = Math.sqrt(x * x + y * y + z * z + w * w) || 1;
  b.setRotation({ x: x / l, y: y / l, z: z / l, w: w / l });
  b.vel = { x: r.f32(), y: r.f32(), z: r.f32() };
  b.angVel = { x: r.f32(), y: r.f32(), z: r.f32() };
}

// ---- a car ----
const F_GROUND = 1, F_JUMPED = 2, F_DOUBLE = 4, F_FLIPPED = 8, F_FLIPPING = 16, F_JUMPING = 32, F_BOOSTING = 64, F_SUPER = 128,
  F_AUTOFLIP = 256, F_DEMOED = 512, F_CONTACT = 1024, F_LASTJUMP = 2048, F_KICKED = 4096, F_IMPULSE = 8192, F_FLIPNEG = 16384;

function putCar(w: Writer, world: World, car: Car): void {
  putBody(w, car.body);
  quantise(car.controls, K.CAR_HATCH.dodgeDeadzone, scratchRec, 0);
  for (let k = 0; k < REC; k++) w.i8(scratchRec[k]);
  const v = car.velocityImpulseCache;
  const impulse = v.x !== 0 || v.y !== 0 || v.z !== 0;
  w.u16(
    (car.isOnGround ? F_GROUND : 0) | (car.hasJumped ? F_JUMPED : 0) | (car.hasDoubleJumped ? F_DOUBLE : 0) | (car.hasFlipped ? F_FLIPPED : 0) |
    (car.isFlipping ? F_FLIPPING : 0) | (car.isJumping ? F_JUMPING : 0) | (car.isBoosting ? F_BOOSTING : 0) | (car.isSupersonic ? F_SUPER : 0) |
    (car.isAutoFlipping ? F_AUTOFLIP : 0) | (car.isDemoed ? F_DEMOED : 0) | (car.worldContact.hasContact ? F_CONTACT : 0) |
    (car.lastControls.jump ? F_LASTJUMP : 0) | (world.kickedLastStep(car.id) ? F_KICKED : 0) | (impulse ? F_IMPULSE : 0) |
    (car.isAutoFlipping && car.autoFlipTorqueScale < 0 ? F_FLIPNEG : 0),
  );
  w.u16(upIndex(car.jumpTime)); w.u16(upIndex(car.flipTime)); w.u16(upIndex(car.airTime)); w.u16(upIndex(car.airTimeSinceJump));
  w.u16(upIndex(car.timeSinceBoosted)); w.u16(upIndex(car.boostingTime)); w.u16(upIndex(car.supersonicTime));
  w.f32(car.boost); w.f32(car.handbrakeVal);
  const w0 = car.wheels[0];
  w.f32(w0.steerAngle); w.f32(w0.engineForce); w.f32(w0.brake);
  for (let k = 0; k < 4; k++) { w.f32(car.wheels[k].latFriction); w.f32(car.wheels[k].longFriction); }
  w.i8(car.carContact.otherId); w.u8(downIndex(DOWN_BUMP, car.carContact.cooldown));
  w.u16(Math.min(65535, Math.max(0, world.tick - car.lastBallHitTick)));
  if (car.isFlipping) { w.f32(car.flipRelTorque.x); w.f32(car.flipRelTorque.y); }
  if (car.worldContact.hasContact) { const n = car.worldContact.normal; w.f32(n.x); w.f32(n.y); w.f32(n.z); }
  if (car.isAutoFlipping) w.f64(car.autoFlipTimer);
  if (impulse) { w.f32(v.x); w.f32(v.y); w.f32(v.z); }
  if (car.isDemoed) w.u16(downIndex(DOWN_DEMO, car.demoRespawnTimer));
}
function getCar(r: Reader, world: World, car: Car): void {
  getBody(r, car.body);
  for (let k = 0; k < REC; k++) scratchRec[k] = r.i8();
  applyRec(scratchRec, 0, car.controls);
  const f = r.u16();
  car.isOnGround = (f & F_GROUND) !== 0; car.hasJumped = (f & F_JUMPED) !== 0; car.hasDoubleJumped = (f & F_DOUBLE) !== 0;
  car.hasFlipped = (f & F_FLIPPED) !== 0; car.isFlipping = (f & F_FLIPPING) !== 0; car.isJumping = (f & F_JUMPING) !== 0;
  car.isBoosting = (f & F_BOOSTING) !== 0; car.isSupersonic = (f & F_SUPER) !== 0; car.isAutoFlipping = (f & F_AUTOFLIP) !== 0;
  car.isDemoed = (f & F_DEMOED) !== 0; car.worldContact.hasContact = (f & F_CONTACT) !== 0;
  car.body.active = !car.isDemoed;
  applyRec(scratchRec, 0, car.lastControls);
  car.lastControls.jump = (f & F_LASTJUMP) !== 0;
  world.setKickedLastStep(car.id, (f & F_KICKED) !== 0);
  car.jumpTime = UP[r.u16()]; car.flipTime = UP[r.u16()]; car.airTime = UP[r.u16()]; car.airTimeSinceJump = UP[r.u16()];
  car.timeSinceBoosted = UP[r.u16()]; car.boostingTime = UP[r.u16()]; car.supersonicTime = UP[r.u16()];
  car.boost = r.f32(); car.handbrakeVal = r.f32();
  const steer = r.f32(), engine = r.f32(), brake = r.f32();
  car.wheels[0].steerAngle = steer; car.wheels[1].steerAngle = steer;
  for (let k = 0; k < 4; k++) {
    const wh = car.wheels[k];
    wh.engineForce = engine; wh.brake = brake;
    wh.latFriction = r.f32(); wh.longFriction = r.f32();
  }
  car.carContact.otherId = r.i8(); car.carContact.cooldown = DOWN_BUMP[Math.min(r.u8(), DOWN_BUMP.length - 1)];
  car.lastBallHitTick = world.tick - r.u16();
  if (car.isFlipping) car.flipRelTorque = { x: r.f32(), y: r.f32(), z: 0 };
  else car.flipRelTorque = { x: 0, y: 0, z: 0 };
  if (car.worldContact.hasContact) car.worldContact.normal = { x: r.f32(), y: r.f32(), z: r.f32() };
  if (car.isAutoFlipping) {
    car.autoFlipTimer = r.f64();
    car.autoFlipTorqueScale = f & F_FLIPNEG ? -1 : 1;
  }
  car.velocityImpulseCache = f & F_IMPULSE ? { x: r.f32(), y: r.f32(), z: r.f32() } : { x: 0, y: 0, z: 0 };
  if (car.isDemoed) car.demoRespawnTimer = DOWN_DEMO[Math.min(r.u16(), DOWN_DEMO.length - 1)];
}

// ---- the world ----
function putWorld(w: Writer, world: World): void {
  w.u8(world.ballGone ? 1 : 0);
  const lt = world.ballLastTouch;
  w.i8(lt.car);
  w.u16(lt.tick < 0 ? 65535 : Math.min(65534, Math.max(0, world.tick - lt.tick)));
  putBody(w, world.ball);
  for (const car of world.cars) putCar(w, world, car);
  // pads: a bit for each one that is not simply ready, then those in full
  const pads = world.pads;
  for (let base = 0; base < pads.length; base += 8) {
    let m = 0;
    for (let k = 0; k < 8 && base + k < pads.length; k++) {
      const p = pads[base + k];
      if (p.cooldown !== 0 || p.prevLockedCar !== -1) m |= 1 << k;
    }
    w.u8(m);
  }
  for (const p of pads) {
    if (p.cooldown === 0 && p.prevLockedCar === -1) continue;
    w.u16(downIndex(p.big ? DOWN_PAD_BIG : DOWN_PAD_SMALL, p.cooldown));
    w.i8(p.prevLockedCar);
  }
  putPlay(w, world);
}
// what the mode remembers (sim/play.ts): only what that mode uses
function putPlay(w: Writer, world: World): void {
  const p = world.play;
  if (p.mode === 'homing') { w.i8(p.chaser); w.u16(Math.min(65535, p.rally)); w.f32(p.eased); }
  if (p.mode === 'volleyball' || p.mode === 'homing') w.u8(world.serve);
  if (p.mode === 'floor') {
    w.u8(p.armed ? 1 : 0);
    for (let k = 0; k < p.tiles.length; k += 4) w.u8(p.tiles[k] | (p.tiles[k + 1] << 2) | (p.tiles[k + 2] << 4) | (p.tiles[k + 3] << 6));
  }
}
function getPlay(r: Reader, world: World): void {
  const p = world.play;
  if (p.mode === 'homing') { p.chaser = r.i8() as -1 | 0 | 1; p.rally = r.u16(); p.eased = r.f32(); }
  if (p.mode === 'volleyball' || p.mode === 'homing') world.serve = r.u8() === 1 ? 1 : 0;
  if (p.mode === 'floor') {
    p.armed = r.u8() === 1;
    for (let k = 0; k < p.tiles.length; k += 4) {
      const four = r.u8();
      for (let n = 0; n < 4; n++) p.tiles[k + n] = (four >> (n * 2)) & 3;
    }
  }
}
const padMask = new Uint8Array(16);
function getWorld(r: Reader, world: World): void {
  world.ballGone = r.u8() === 1;
  const car = r.i8();
  const ago = r.u16();
  world.ballLastTouch = { car, tick: ago === 65535 ? -1 : world.tick - ago };
  getBody(r, world.ball);
  for (const c of world.cars) getCar(r, world, c);
  const pads = world.pads;
  const nMask = Math.ceil(pads.length / 8);
  for (let k = 0; k < nMask; k++) padMask[k] = r.u8();
  for (let k = 0; k < pads.length; k++) {
    const p = pads[k];
    if (padMask[k >> 3] & (1 << (k & 7))) {
      const t = p.big ? DOWN_PAD_BIG : DOWN_PAD_SMALL;
      p.cooldown = t[Math.min(r.u16(), t.length - 1)];
      p.prevLockedCar = r.i8();
    } else {
      p.cooldown = 0;
      p.prevLockedCar = -1;
    }
    p.lockedCar = p.prevLockedCar;
    p.active = p.cooldown === 0 && world.rules.boost !== 'none';
  }
  getPlay(r, world);
}

// ---- the match ----
const PHASES: MatchPhase[] = ['warmup', 'countdown', 'playing', 'goal', 'replay', 'ended'];
const M_OVERTIME = 1, M_CLOCK = 2, M_WAITING = 4, M_GOAL = 8, M_REPLAYS = 16;

function putMatch(w: Writer, match: Match, world: World): void {
  const s = match.save();
  const goalInfo = s.lastGoal !== null && (s.phase === 'goal' || s.phase === 'replay');
  w.u8(Math.max(0, PHASES.indexOf(s.phase)));
  w.u8((s.overtime ? M_OVERTIME : 0) | (s.clockRunning ? M_CLOCK : 0) | (s.waitingForGround ? M_WAITING : 0) | (goalInfo ? M_GOAL : 0) | (match.replaysEnabled ? M_REPLAYS : 0));
  w.u16(upIndex(s.phaseTime));
  const down = s.overtime ? 0 : downIndex(downClock(world), s.clock);
  w.u16(s.overtime ? upIndex(s.clock) : down & 0xffff);
  w.u8(down >> 16); // ten minutes is more steps than two bytes count
  w.u8(s.score[0]); w.u8(s.score[1]);
  w.u16(upIndex(s.sinceGo));
  w.u16(s.kickoffIndex & 0xffff);
  w.u16(s.order[0] | (s.order[1] << 3) | (s.order[2] << 6) | (s.order[3] << 9) | (s.order[4] << 12));
  let said = 0;
  for (const n of s.endAnnounced) said |= 1 << n;
  w.u16(said & 0xffff);
  if (goalInfo && s.lastGoal) {
    const g = s.lastGoal;
    w.u8(g.team); w.i8(g.scorer); w.u32(g.tick);
    w.f32(g.pos.x); w.f32(g.pos.y); w.f32(g.pos.z); w.f32(g.speedKph ?? 0);
  }
  let knocks = 0;
  for (const k of s.pendingKnock) if (k.at >= 0) knocks++;
  w.u8(knocks);
  for (const k of s.pendingKnock) {
    if (k.at < 0) continue;
    w.u8(k.car); w.f32(k.at); w.f32(k.dv.x); w.f32(k.dv.y); w.f32(k.dv.z);
  }
  // player stats, the newest awards (so every page pops up the same ones) and full time's most valuable player
  w.u8(s.players.length);
  for (const p of s.players) { w.u16(Math.min(65535, p.score)); w.u8(p.goals); w.u8(p.assists); w.u8(p.saves); w.u8(p.shots); w.u8(p.demos); }
  w.u16(s.awardSeq);
  const aw = s.awards.slice(-6);
  w.u8(aw.length);
  for (const a of aw) { w.u16(a.seq); w.u8(a.car); w.u8(Math.max(0, AWARD_KINDS.indexOf(a.kind))); }
  w.i8(s.mvp);
}
function getMatch(r: Reader, match: Match, world: World): void {
  const s: MatchState = match.save();
  s.mode = 'match';
  s.phase = PHASES[Math.min(r.u8(), PHASES.length - 1)];
  const f = r.u8();
  s.overtime = (f & M_OVERTIME) !== 0; s.clockRunning = (f & M_CLOCK) !== 0; s.waitingForGround = (f & M_WAITING) !== 0;
  match.replaysEnabled = (f & M_REPLAYS) !== 0;
  s.phaseTime = UP[r.u16()];
  const clock = r.u16() + r.u8() * 65536;
  const down = downClock(world);
  s.clock = s.overtime ? UP[clock & 0xffff] : down[Math.min(clock, down.length - 1)];
  s.score = [r.u8(), r.u8()];
  s.sinceGo = UP[r.u16()];
  s.kickoffIndex = r.u16();
  const o = r.u16();
  s.order = [o & 7, (o >> 3) & 7, (o >> 6) & 7, (o >> 9) & 7, (o >> 12) & 7];
  const said = r.u16();
  s.endAnnounced = [];
  for (let n = 0; n < 16; n++) if (said & (1 << n)) s.endAnnounced.push(n);
  if (f & M_GOAL) {
    const team = r.u8() === 1 ? 1 : 0;
    const scorer = r.i8();
    const tick = r.u32();
    s.lastGoal = { team, scorer, tick, pos: { x: r.f32(), y: r.f32(), z: r.f32() }, speedKph: r.f32() };
  }
  const knocks = r.u8();
  s.pendingKnock = [];
  for (let k = 0; k < knocks; k++) s.pendingKnock.push({ car: r.u8(), at: r.f32(), dv: { x: r.f32(), y: r.f32(), z: r.f32() } });
  const np = r.u8();
  s.players = [];
  for (let k = 0; k < np; k++) s.players.push({ score: r.u16(), goals: r.u8(), assists: r.u8(), saves: r.u8(), shots: r.u8(), demos: r.u8() });
  s.awardSeq = r.u16();
  const na = r.u8();
  s.awards = [];
  for (let k = 0; k < na; k++) s.awards.push({ seq: r.u16(), car: r.u8(), kind: AWARD_KINDS[Math.min(r.u8(), AWARD_KINDS.length - 1)] });
  s.mvp = r.i8();
  s.timeScale = 1;
  // cars are held where they stand through the countdown
  s.frozen = s.phase === 'warmup' || s.phase === 'countdown' ? world.cars.map((c) => ({ x: c.body.pos.x, y: c.body.pos.y })) : [];
  match.load(s);
}

// ---- a whole state ----
export type StateHead = {
  cars: number;
  tick: number;
  time: number; // the shared clock (ms) when the host had made this step
  held: boolean; // the host is not stepping (a goal replay is playing)
  ack: Int16Array; // per car: the newest input step the host holds, less this state's step (-32768: none, a bot's)
  margin: Int8Array; // per car: the least that lead has been at the moment each recent step was made (below 0: inputs came late)
  events: NetEvent[]; // what has happened lately (filled up to nEvents)
  nEvents: number;
};
export const newHead = (): StateHead => ({
  cars: 0, tick: 0, time: 0, held: false, ack: new Int16Array(MAX_CARS), margin: new Int8Array(MAX_CARS),
  events: Array.from({ length: 48 }, blankEvent), nEvents: 0,
});

export function packState(w: Writer, world: World, match: Match, head: StateHead): void {
  w.reset();
  w.u8(WIRE_VERSION);
  w.u8(world.cars.length | (head.held ? 128 : 0));
  w.u32(world.tick);
  w.f64(head.time);
  for (let k = 0; k < world.cars.length; k++) { w.i16(head.ack[k]); w.i8(head.margin[k]); }
  const n = Math.min(head.nEvents, head.events.length);
  w.u8(n);
  for (let k = 0; k < n; k++) putEvent(w, head.events[k], world.tick);
  putWorld(w, world);
  putMatch(w, match, world);
}

// Read the top of a state (step, time, acknowledgements, events) without touching any world. False if it is not one.
export function readHead(r: Reader, head: StateHead): boolean {
  if (r.left < 16 || r.u8() !== WIRE_VERSION) return false;
  const c = r.u8();
  head.cars = c & 127;
  head.held = (c & 128) !== 0;
  if (head.cars < 2 || head.cars > MAX_CARS) return false;
  head.tick = r.u32();
  head.time = r.f64();
  for (let k = 0; k < head.cars; k++) { head.ack[k] = r.i16(); head.margin[k] = r.i8(); }
  const n = r.u8();
  if (n > head.events.length || r.left < n * EVENT_BYTES) return false;
  head.nEvents = n;
  for (let k = 0; k < n; k++) getEvent(r, head.events[k], head.tick);
  return true;
}
// After readHead: set the world and match to the state. The world must have the same number of cars.
export function readBody(r: Reader, head: StateHead, world: World, match: Match): boolean {
  if (head.cars !== world.cars.length) return false;
  world.tick = head.tick;
  getWorld(r, world);
  getMatch(r, match, world);
  return r.n <= r.end;
}

// ---- a player's inputs ----
export type InputHead = { tick: number; count: number; skip: boolean; shown: number };
// `ring` holds six bytes per step at (step & mask) * 6. Sends steps tick-count+1 .. tick, oldest first.
// `shown` is the newest host state this page has put on screen (so the host can tell how far behind its truth each page sees).
export function packInput(w: Writer, ring: Int8Array, mask: number, tick: number, count: number, skip: boolean, shown: number): void {
  w.reset();
  w.u8(WIRE_VERSION);
  w.u32(tick);
  w.u32(shown);
  w.u8(count | (skip ? 128 : 0));
  for (let t = tick - count + 1; t <= tick; t++) {
    const at = (t & mask) * REC;
    for (let k = 0; k < REC; k++) w.i8(ring[at + k]);
  }
}
export function readInputHead(r: Reader, head: InputHead): boolean {
  if (r.left < 10 || r.u8() !== WIRE_VERSION) return false;
  head.tick = r.u32();
  head.shown = r.u32();
  const c = r.u8();
  head.count = c & 127;
  head.skip = (c & 128) !== 0;
  return r.left >= head.count * REC;
}
