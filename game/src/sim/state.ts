// Saving and restoring the whole simulation: everything that the next step reads, and everything a step leaves
// behind for the picture (wheel contacts, suspension, spin), as one flat array of numbers. Restoring a save into
// a world with the same cars and stepping it with the same controls gives exactly the motion the saved world had.
//
// What is NOT in a save, because it never changes after the cars are added: each car's id, team, body shape and
// wheel layout, masses, and the pitch. Events (world.events, car.events) are what a step says happened, not state:
// they are left alone.

import type { Car, Controls } from './car.ts';
import type { Body } from './rigid.ts';
import type { Pad, World } from './world.ts';
import type { V3 } from './vec.ts';

const BODY_N = 26;
const CONTROLS_N = 10;
const WHEEL_N = 33;
const CAR_N = BODY_N + CONTROLS_N * 2 + 40 + 5 + WHEEL_N * 4 + 1;
const PAD_N = 4;
const WORLD_N = 10;
const PLAY_N = 5; // a mode's own memory (play.ts), then its floor tiles

export const stateLength = (cars: number, pads: number, tiles = 0): number => WORLD_N + BODY_N + cars * CAR_N + pads * PAD_N + PLAY_N + tiles;

let a: Float64Array = new Float64Array(0);
let i = 0;
const b2n = (v: boolean): number => (v ? 1 : 0);

function putV(v: V3): void {
  a[i++] = v.x; a[i++] = v.y; a[i++] = v.z;
}
// a fresh object each time: vectors in the simulation are shared freely (a wheel's contact normal may be the car's
// up vector, a contact's normal the car's last wall normal), so writing into one in place could change another
function getV(): V3 {
  const v = { x: a[i], y: a[i + 1], z: a[i + 2] };
  i += 3;
  return v;
}
function putBody(b: Body): void {
  putV(b.pos);
  a[i++] = b.quat.x; a[i++] = b.quat.y; a[i++] = b.quat.z; a[i++] = b.quat.w;
  putV(b.vel); putV(b.angVel); putV(b.force); putV(b.torque); putV(b.pushVel); putV(b.turnVel);
  a[i++] = b2n(b.active);
}
function getBody(b: Body): void {
  b.pos = getV();
  b.setRotation({ x: a[i], y: a[i + 1], z: a[i + 2], w: a[i + 3] });
  i += 4;
  b.vel = getV(); b.angVel = getV(); b.force = getV(); b.torque = getV(); b.pushVel = getV(); b.turnVel = getV();
  b.active = a[i++] === 1;
}
function putControls(c: Controls): void {
  a[i++] = c.throttle; a[i++] = c.steer; a[i++] = c.pitch; a[i++] = c.yaw; a[i++] = c.roll;
  a[i++] = b2n(c.jump); a[i++] = b2n(c.boost); a[i++] = b2n(c.handbrake);
  a[i++] = c.dodgeMag === undefined ? NaN : c.dodgeMag;
  a[i++] = c.kick === undefined ? NaN : c.kick;
}
function getControls(c: Controls): void {
  c.throttle = a[i++]; c.steer = a[i++]; c.pitch = a[i++]; c.yaw = a[i++]; c.roll = a[i++];
  c.jump = a[i++] === 1; c.boost = a[i++] === 1; c.handbrake = a[i++] === 1;
  const d = a[i++];
  c.dodgeMag = Number.isNaN(d) ? undefined : d;
  const k = a[i++];
  c.kick = Number.isNaN(k) ? undefined : k;
}

function putCar(world: World, car: Car): void {
  putBody(car.body);
  putControls(car.controls);
  putControls(car.lastControls);
  a[i++] = b2n(car.unlimitedBoost);
  a[i++] = b2n(car.isOnGround);
  for (let k = 0; k < 4; k++) a[i++] = b2n(car.wheelsWithContact[k]);
  a[i++] = b2n(car.hasJumped); a[i++] = b2n(car.hasDoubleJumped); a[i++] = b2n(car.hasFlipped);
  putV(car.flipRelTorque);
  a[i++] = car.jumpTime; a[i++] = car.flipTime;
  a[i++] = b2n(car.isFlipping); a[i++] = b2n(car.isJumping);
  a[i++] = car.airTime; a[i++] = car.airTimeSinceJump;
  a[i++] = car.boost; a[i++] = car.timeSinceBoosted;
  a[i++] = b2n(car.isBoosting); a[i++] = car.boostingTime;
  a[i++] = b2n(car.isSupersonic); a[i++] = car.supersonicTime;
  a[i++] = car.handbrakeVal;
  a[i++] = b2n(car.isAutoFlipping); a[i++] = car.autoFlipTimer; a[i++] = car.autoFlipTorqueScale;
  a[i++] = b2n(car.worldContact.hasContact); putV(car.worldContact.normal);
  a[i++] = car.carContact.otherId; a[i++] = car.carContact.cooldown;
  a[i++] = b2n(car.isDemoed); a[i++] = car.demoRespawnTimer;
  putV(car.velocityImpulseCache);
  a[i++] = car.lastBallHitTick;
  const f = car.fighter;
  a[i++] = f ? f.stance : 0; a[i++] = f ? f.kick : 0; a[i++] = f ? f.phase : 0; a[i++] = f ? f.time : 0; a[i++] = f && f.hit ? 1 : 0;
  for (const w of car.wheels) {
    a[i++] = w.steerAngle; a[i++] = w.engineForce; a[i++] = w.brake; a[i++] = w.latFriction; a[i++] = w.longFriction;
    putV(w.hardPoint); putV(w.contactPoint); putV(w.contactNormal);
    a[i++] = w.suspensionLength;
    a[i++] = b2n(w.inContact); a[i++] = b2n(w.inContactWithWorld);
    // what the wheel stands on: nothing, the pitch (-1), the ball (0) or a car (1 + its number)
    let g = -1;
    if (w.groundBody) {
      g = 0;
      if (w.groundBody !== world.ball) for (const other of world.cars) if (other.body === w.groundBody) g = 1 + other.id;
    }
    a[i++] = g;
    a[i++] = b2n(w.hasGround);
    a[i++] = w.suspensionRelVel; a[i++] = w.clippedInvContactDotSuspension; a[i++] = w.extraPushback; a[i++] = w.suspensionForce;
    putV(w.impulse); putV(w.axleDir); putV(w.forwardDir);
    a[i++] = w.spin;
  }
}
function getCar(world: World, car: Car): void {
  getBody(car.body);
  getControls(car.controls);
  getControls(car.lastControls);
  car.unlimitedBoost = a[i++] === 1;
  car.isOnGround = a[i++] === 1;
  for (let k = 0; k < 4; k++) car.wheelsWithContact[k] = a[i++] === 1;
  car.hasJumped = a[i++] === 1; car.hasDoubleJumped = a[i++] === 1; car.hasFlipped = a[i++] === 1;
  car.flipRelTorque = getV();
  car.jumpTime = a[i++]; car.flipTime = a[i++];
  car.isFlipping = a[i++] === 1; car.isJumping = a[i++] === 1;
  car.airTime = a[i++]; car.airTimeSinceJump = a[i++];
  car.boost = a[i++]; car.timeSinceBoosted = a[i++];
  car.isBoosting = a[i++] === 1; car.boostingTime = a[i++];
  car.isSupersonic = a[i++] === 1; car.supersonicTime = a[i++];
  car.handbrakeVal = a[i++];
  car.isAutoFlipping = a[i++] === 1; car.autoFlipTimer = a[i++]; car.autoFlipTorqueScale = a[i++];
  car.worldContact.hasContact = a[i++] === 1; car.worldContact.normal = getV();
  car.carContact.otherId = a[i++]; car.carContact.cooldown = a[i++];
  car.isDemoed = a[i++] === 1; car.demoRespawnTimer = a[i++];
  car.velocityImpulseCache = getV();
  car.lastBallHitTick = a[i++];
  if (car.fighter) Object.assign(car.fighter, { stance: a[i], kick: a[i + 1], phase: a[i + 2], time: a[i + 3], hit: a[i + 4] === 1 });
  i += 5;
  for (const w of car.wheels) {
    w.steerAngle = a[i++]; w.engineForce = a[i++]; w.brake = a[i++]; w.latFriction = a[i++]; w.longFriction = a[i++];
    w.hardPoint = getV(); w.contactPoint = getV(); w.contactNormal = getV();
    w.suspensionLength = a[i++];
    w.inContact = a[i++] === 1; w.inContactWithWorld = a[i++] === 1;
    const g = a[i++];
    w.groundBody = g < 0 ? null : g === 0 ? world.ball : world.cars[g - 1].body;
    w.hasGround = a[i++] === 1;
    w.suspensionRelVel = a[i++]; w.clippedInvContactDotSuspension = a[i++]; w.extraPushback = a[i++]; w.suspensionForce = a[i++];
    w.impulse = getV(); w.axleDir = getV(); w.forwardDir = getV();
    w.spin = a[i++];
  }
}
function putPad(p: Pad): void {
  a[i++] = p.cooldown; a[i++] = b2n(p.active); a[i++] = p.lockedCar; a[i++] = p.prevLockedCar;
}
function getPad(p: Pad): void {
  p.cooldown = a[i++]; p.active = a[i++] === 1; p.lockedCar = a[i++]; p.prevLockedCar = a[i++];
}

// `kicks` is the world's private note of the step on which each car last gave the ball its extra push.
export function saveWorld(world: World, kicks: Map<number, number>, out?: Float64Array): Float64Array {
  const n = stateLength(world.cars.length, world.pads.length, world.play.tiles.length);
  a = out && out.length === n ? out : new Float64Array(n);
  i = 0;
  a[i++] = world.cars.length;
  a[i++] = world.tick;
  a[i++] = b2n(world.ballGone); a[i++] = b2n(world.goalsEnabled); a[i++] = b2n(world.demosEnabled);
  a[i++] = world.ballLastTouch.car; a[i++] = world.ballLastTouch.tick;
  putV(world.ballVelocityCache);
  putBody(world.ball);
  for (const car of world.cars) {
    putCar(world, car);
    const k = kicks.get(car.id);
    a[i++] = k === undefined ? NaN : k;
  }
  for (const p of world.pads) putPad(p);
  a[i++] = world.play.chaser; a[i++] = world.play.rally; a[i++] = world.play.eased; a[i++] = b2n(world.play.armed); a[i++] = world.serve;
  for (const t of world.play.tiles) a[i++] = t;
  if (i !== n) throw new Error('save layout out of step with the simulation');
  return a;
}

export function loadWorld(world: World, kicks: Map<number, number>, s: Float64Array): void {
  if (s[0] !== world.cars.length || s.length !== stateLength(world.cars.length, world.pads.length, world.play.tiles.length)) {
    throw new Error(`a save of ${s[0]} cars cannot be loaded into a world of ${world.cars.length}`);
  }
  a = s;
  i = 1;
  world.tick = a[i++];
  world.ballGone = a[i++] === 1; world.goalsEnabled = a[i++] === 1; world.demosEnabled = a[i++] === 1;
  world.ballLastTouch = { car: a[i], tick: a[i + 1] };
  i += 2;
  world.ballVelocityCache = getV();
  getBody(world.ball);
  for (const car of world.cars) {
    getCar(world, car);
    const k = a[i++];
    if (Number.isNaN(k)) kicks.delete(car.id);
    else kicks.set(car.id, k);
  }
  for (const p of world.pads) getPad(p);
  const play = world.play;
  play.chaser = a[i++] as -1 | 0 | 1; play.rally = a[i++]; play.eased = a[i++]; play.armed = a[i++] === 1; play.popped = false; world.serve = a[i++] as 0 | 1;
  for (let k = 0; k < play.tiles.length; k++) play.tiles[k] = a[i++];
}

// A cheap number over a save, for telling two states apart. Equal states always give equal numbers.
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
export function hashState(s: Float64Array): number {
  let h = 0x811c9dc5;
  for (let k = 0; k < s.length; k++) {
    f64[0] = s[k];
    h = Math.imul(h ^ u32[0], 0x01000193);
    h = Math.imul(h ^ u32[1], 0x01000193);
    h ^= h >>> 15;
  }
  return h >>> 0;
}

let scratch = new Float64Array(0);
export function hashWorld(world: World, kicks: Map<number, number>): number {
  const n = stateLength(world.cars.length, world.pads.length, world.play.tiles.length);
  if (scratch.length !== n) scratch = new Float64Array(n);
  return hashState(saveWorld(world, kicks, scratch));
}
