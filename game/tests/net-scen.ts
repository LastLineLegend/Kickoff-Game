// Long repeatable runs of the simulation for the save/restore and netcode tests.
// A run is a list of "ops" per step (every car's controls, plus anything done to the world between steps),
// so the same run can be played again from any point without the drivers that made it.
import { type Controls, noControls } from '../src/sim/car.ts';
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
import { botControls, botSeed } from '../src/game/bot.ts';

export function rng(n: number): () => number {
  let seed = (n ^ 0x9e3779b1) >>> 0;
  return (): number => {
    let t = (seed = (seed + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Op = {
  controls: Controls[];
  kickoff?: number[]; // world.kickoff(order) before the step
  gone?: boolean; // a goal was scored on the step before: take the ball out of play
  place?: { car: number; x: number; y: number; yaw: number; boost: number }[];
  ball?: { x: number; y: number; z: number; vx: number; vy: number; vz: number };
};

export function applyOp(world: World, op: Op): void {
  if (op.kickoff) world.kickoff(op.kickoff);
  if (op.gone) {
    world.ballGone = true;
    world.ball.vel = { x: 0, y: 0, z: 0 };
    world.ball.angVel = { x: 0, y: 0, z: 0 };
  }
  if (op.place) {
    for (const p of op.place) {
      world.cars[p.car].place(p.x, p.y, 17, p.yaw);
      world.cars[p.car].boost = p.boost;
    }
  }
  if (op.ball) {
    world.ball.pos = { x: op.ball.x * K.CM, y: op.ball.y * K.CM, z: op.ball.z * K.CM };
    world.ball.vel = { x: op.ball.vx * K.CM, y: op.ball.vy * K.CM, z: op.ball.vz * K.CM };
  }
  for (let i = 0; i < world.cars.length; i++) Object.assign(world.cars[i].controls, noControls(), op.controls[i]);
}

export type Counts = Record<string, number>;
export function drain(world: World, counts: Counts): boolean {
  let goal = false;
  for (const e of world.events) {
    counts[e.type] = (counts[e.type] ?? 0) + 1;
    if (e.type === 'goal') goal = true;
  }
  world.events.length = 0;
  for (const car of world.cars) {
    for (const e of car.events) counts[e.type] = (counts[e.type] ?? 0) + 1;
    car.events.length = 0;
  }
  return goal;
}

// A scenario decides each step's op from the world as it stands.
export type Scenario = { name: string; world: World; ticks: number; next(tick: number, goal: boolean): Op };

const copyControls = (c: Partial<Controls>): Controls => ({ ...noControls(), ...c });

function flow(world: World, rnd: () => number): (op: Op, goal: boolean) => void {
  let wait = 0;
  const order = [0, 1, 2, 3, 4];
  return (op, goal) => {
    if (wait > 0) {
      if (--wait === 0) {
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(rnd() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
        op.kickoff = [...order];
      }
    } else if (goal && !world.ballGone) {
      op.gone = true;
      wait = 120;
    }
  };
}

// Random hands on every car: segments of held controls with jump taps, half of the cars chasing the ball.
export function scripted(size: 1 | 2 | 3, seconds: number, seed: number): Scenario {
  const rnd = rng(seed);
  const world = new World();
  for (let i = 0; i < size; i++) world.addCar(0);
  for (let i = 0; i < size; i++) world.addCar(1);
  world.kickoff([0, 1, 2, 3, 4]);
  const n = world.cars.length;
  const held: Controls[] = world.cars.map(() => noControls());
  const until = world.cars.map(() => 0);
  const jumpUntil = world.cars.map(() => 0);
  const doFlow = flow(world, rnd);
  return {
    name: `scripted ${size}v${size}`, world, ticks: Math.round(seconds * K.TICK_RATE),
    next(tick, goal) {
      const op: Op = { controls: [] };
      doFlow(op, goal);
      if (tick > 0 && tick % (20 * K.TICK_RATE) === 0 && !op.kickoff && !world.ballGone) op.kickoff = [1, 0, 3, 2, 4];
      for (let i = 0; i < n; i++) {
        const car = world.cars[i];
        if (tick >= until[i]) {
          until[i] = tick + 8 + Math.floor(rnd() * 70);
          const h = held[i];
          const r = rnd();
          h.throttle = r < 0.7 ? 1 : r < 0.8 ? -1 : r < 0.9 ? 0 : rnd() * 2 - 1;
          h.steer = rnd() < 0.3 ? 0 : rnd() * 2 - 1;
          h.pitch = rnd() < 0.4 ? 0 : rnd() * 2 - 1;
          h.yaw = rnd() < 0.5 ? 0 : rnd() * 2 - 1;
          h.roll = rnd() < 0.7 ? 0 : rnd() < 0.5 ? -1 : 1;
          h.boost = rnd() < 0.55;
          h.handbrake = rnd() < 0.15;
          if (rnd() < 0.45) jumpUntil[i] = tick + 1 + Math.floor(rnd() * 26);
        }
        const c = copyControls(held[i]);
        c.jump = tick < jumpUntil[i];
        if (i % 2 === 0) {
          // chase the ball
          const f = car.forward;
          const dx = world.ball.pos.x - car.body.pos.x;
          const dy = world.ball.pos.y - car.body.pos.y;
          const ang = Math.atan2(f.x * dy - f.y * dx, f.x * dx + f.y * dy);
          c.steer = Math.max(-1, Math.min(1, ang * 2));
          c.throttle = 1;
        }
        c.dodgeMag = Math.abs(c.pitch) + Math.abs(c.yaw + c.roll);
        op.controls.push(c);
      }
      return op;
    },
  };
}

// The game's own computer players, both teams.
export function bots(size: 1 | 2 | 3, seconds: number, seed: number, skill: [number, number] = [1, 0.8]): Scenario {
  botSeed(seed || 1);
  const rnd = rng(seed);
  const world = new World();
  for (let i = 0; i < size; i++) world.addCar(0);
  for (let i = 0; i < size; i++) world.addCar(1);
  world.kickoff([0, 1, 2, 3, 4]);
  const doFlow = flow(world, rnd);
  return {
    name: `bots ${size}v${size}`, world, ticks: Math.round(seconds * K.TICK_RATE),
    next(_tick, goal) {
      const op: Op = { controls: [] };
      doFlow(op, goal);
      if (op.kickoff) world.kickoff(op.kickoff); // the bots read the world after the kickoff, as in the game
      for (const car of world.cars) op.controls.push(copyControls(botControls(world, car, skill[car.team])));
      return op;
    },
  };
}

// Cars charged at each other at full boost again and again, with the ball in the middle: demolitions, bumps and 50/50s.
export function crashes(seconds: number, seed: number): Scenario {
  const rnd = rng(seed);
  const world = new World();
  for (let i = 0; i < 3; i++) world.addCar(0);
  for (let i = 0; i < 3; i++) world.addCar(1);
  world.kickoff([0, 1, 2, 3, 4]);
  return {
    name: 'crashes 3v3', world, ticks: Math.round(seconds * K.TICK_RATE),
    next(tick) {
      const op: Op = { controls: [] };
      if (tick % 480 === 0) {
        op.place = [];
        const withBall = (tick / 480) % 2 === 1;
        for (let lane = 0; lane < 3; lane++) {
          const x = (lane - 1) * 1500 + (rnd() - 0.5) * 40;
          const off = (rnd() - 0.5) * (withBall ? 60 : 30);
          op.place.push({ car: lane, x: x + off, y: -3200, yaw: Math.PI / 2, boost: 100 });
          op.place.push({ car: 3 + lane, x: x - off, y: 3200 + (rnd() - 0.5) * 300, yaw: -Math.PI / 2, boost: 100 });
        }
        op.ball = withBall ? { x: 0, y: (rnd() - 0.5) * 100, z: 93 + rnd() * 200, vx: 0, vy: 0, vz: 300 * rnd() } : { x: 3500, y: 0, z: 93, vx: 0, vy: 0, vz: 0 };
      }
      const phase = tick % 480;
      for (let i = 0; i < 6; i++) {
        const c = noControls();
        c.throttle = 1;
        c.boost = phase < 330;
        if (i === 1 || i === 4) c.jump = phase > 150 + (i === 1 ? 0 : 6) && phase < 165; // the middle lane jumps for the ball
        if (phase > 340) c.steer = i % 2 ? 0.6 : -0.6;
        op.controls.push(c);
      }
      return op;
    },
  };
}

// The physical state of a world, read through fields that have always been there: for comparing code before and after a change.
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
export class Digest {
  h = 0x811c9dc5;
  num(x: number): void {
    f64[0] = x;
    this.h = Math.imul(this.h ^ u32[0], 0x01000193);
    this.h = Math.imul(this.h ^ u32[1], 0x01000193);
    this.h = (this.h ^ (this.h >>> 15)) >>> 0;
  }
}
export function trajectory(world: World, d: Digest): void {
  d.num(world.tick);
  const body = (b: World['ball']): void => {
    d.num(b.pos.x); d.num(b.pos.y); d.num(b.pos.z);
    d.num(b.quat.x); d.num(b.quat.y); d.num(b.quat.z); d.num(b.quat.w);
    d.num(b.vel.x); d.num(b.vel.y); d.num(b.vel.z);
    d.num(b.angVel.x); d.num(b.angVel.y); d.num(b.angVel.z);
  };
  body(world.ball);
  d.num(world.ballGone ? 1 : 0);
  for (const car of world.cars) {
    body(car.body);
    d.num(car.boost);
    d.num((car.isOnGround ? 1 : 0) + (car.isDemoed ? 2 : 0) + (car.isSupersonic ? 4 : 0) + (car.hasFlipped ? 8 : 0) + (car.isJumping ? 16 : 0) + (car.isBoosting ? 32 : 0));
    for (const w of car.wheels) d.num(w.spin);
  }
  for (const p of world.pads) d.num(p.cooldown);
}

// Play a scenario through, returning its ops, a digest every `every` steps, and what happened.
export function play(s: Scenario, every = 600): { ops: Op[]; digests: number[]; counts: Counts } {
  const ops: Op[] = [];
  const digests: number[] = [];
  const counts: Counts = {};
  const d = new Digest();
  let goal = false;
  for (let t = 0; t < s.ticks; t++) {
    const op = s.next(t, goal);
    ops.push(op);
    applyOp(s.world, op);
    s.world.step();
    goal = drain(s.world, counts);
    trajectory(s.world, d);
    if ((t + 1) % every === 0) digests.push(d.h);
  }
  digests.push(d.h);
  return { ops, digests, counts };
}

export const SCENARIOS: (() => Scenario)[] = [
  () => scripted(3, 90, 11),
  () => scripted(1, 40, 12),
  () => bots(3, 150, 21, [1, 0.3]),
  () => bots(2, 60, 22),
  () => crashes(48, 31),
];
