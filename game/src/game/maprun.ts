// Playing a training map: puts the car and the ball in place, waits for the player to move, then watches for the rings, the
// goal and the clock. When a try is over it starts again by itself. The game calls step() after every step of the simulation.

import * as K from '../sim/consts.ts';
import type { Car } from '../sim/car.ts';
import type { World } from '../sim/world.ts';
import { type V3, v3 } from '../sim/vec.ts';
import type { Lesson } from './lessons.ts';
import { type TrainingMap, bestOf, clearHeight, dimsOf, ringsOf, setBest } from './maps.ts';
import type { Sky } from './skycourses.ts';

const U = 100 * K.CM; // one metre in the simulation's unit
const PAST = 5; // metres beyond a ring before it counts as missed
const FALL = 25; // metres: on a Sky Course, this far below everything that is left is a fall...
const LOST = 130; // ...and so is this far from the closest ring
const TURN_FROM = 14, TURN_TO = 5; // metres from a ring over which the ball camera moves on to the one after it
const AGAIN = 2.2; // seconds between the end of a try and the next one

export type RunState = 'ready' | 'going' | 'done' | 'timeUp' | 'ownGoal' | 'fell' | 'missed'; // fell: only on a Sky Course; missed: only in a lesson, when the car has gone past the ring

export class MapRun {
  state: RunState = 'ready';
  time = 0; // seconds since the player moved
  best: number;
  newBest = false;
  passed: boolean[] = []; // each ring, in the map's order
  readonly rings: ReturnType<typeof ringsOf>;
  readonly map: TrainingMap;
  readonly id: string;
  readonly title: string;
  readonly lesson: Lesson | null;
  readonly sky: Sky | null;
  closest = -1; // the ring nearest the car that it has not been through, -1 when there is none
  private aim: V3 = v3(); // where the ball camera looks (simulation units)
  rolled = 0; // how far round the car has rolled in this flight, in turns (a lesson may ask for one)
  since = 0; // seconds since the try ended
  private side: number[] = []; // which side of each ring the car was on
  private near: boolean[] = []; // the car has been in front of it (so it can be missed)
  get next(): number { return this.passed.indexOf(false); } // the ring to go for, -1 when all are done

  constructor(map: TrainingMap, id: string, title: string, lesson: Lesson | null = null, sky: Sky | null = null) {
    this.sky = sky;
    this.lesson = lesson;
    this.map = map;
    this.id = id;
    this.title = title;
    this.rings = ringsOf(map);
    this.best = bestOf(id);
  }

  // Everything back where the map says, and wait.
  place(world: World, car: Car): void {
    const m = this.map;
    this.state = 'ready';
    this.time = this.since = this.rolled = 0;
    this.newBest = false;
    this.passed = this.rings.map(() => false);
    this.side = this.rings.map(() => 0);
    this.near = this.rings.map(() => false);
    const rest = K.CAR_SPAWN_REST_Z;
    const x = m.car.x * U, y = m.car.y * U;
    // on a block or a ramp the car starts just above it and drops on
    const up = clearHeight(x, y, 1.3, 1.2);
    const z = this.sky ? this.sky.high * U + rest : up > 1.31 ? up : rest;
    car.place(x * K.TO_CM, y * K.TO_CM, z * K.TO_CM, (m.car.turn * Math.PI) / 180);
    car.boost = m.boost === 'none' ? 0 : m.boost === 'unlimited' ? K.BOOST_MAX : K.BOOST_SPAWN_AMOUNT;
    car.isDemoed = false;
    car.body.active = true;
    world.resetPads();
    world.resetBall();
    if (m.goal === 'rings') world.ballGone = true; // nothing to hit: just the car
    this.holdBall(world);
    this.look(car);
  }
  // Which ring is closest, and where the ball camera should look: at that ring's middle. In the last few metres it moves on
  // to the ring after it (or straight on, after the last), so the view doesn't swing round as the car goes through.
  private nearest(p: V3, but = -1): number {
    let best = -1, d = Infinity;
    this.rings.forEach((r, i) => {
      const far = Math.hypot(r.x * U - p.x, r.y * U - p.y, r.z * U - p.z);
      if (!this.passed[i] && i !== but && far < d) { d = far; best = i; }
    });
    return best;
  }
  private look(car: Car): void {
    const p = car.body.pos;
    this.closest = this.lesson ? this.next : this.nearest(p);
    const r = this.rings[this.closest];
    if (!r) return; // all done: keep looking where it was
    const at = v3(r.x * U, r.y * U, r.z * U);
    const far = Math.hypot(at.x - p.x, at.y - p.y, at.z - p.z) / U;
    const k = Math.max(0, Math.min(1, (TURN_FROM - far) / (TURN_FROM - TURN_TO)));
    if (k > 0) {
      const after = this.rings[this.nearest(at, this.closest)], n = facing(r);
      const to = after ? v3(after.x * U, after.y * U, after.z * U) : v3(at.x + n.x * 40 * U, at.y + n.y * 40 * U, at.z + n.z * 40 * U);
      // (by direction, not by distance: the next ring is much further off)
      const l = Math.max(1, Math.hypot(to.x - p.x, to.y - p.y, to.z - p.z)), m = Math.max(1, far * U), s = k * k * (3 - 2 * k);
      const mix = (a: number, b: number, c: number): number => c + (((a - c) / m) * (1 - s) + ((b - c) / l) * s) * 50;
      this.aim = v3(mix(at.x, to.x, p.x), mix(at.y, to.y, p.y), mix(at.z, to.z, p.z));
    } else this.aim = at;
  }
  // what the ball camera looks at in place of a ball, or null when there is one
  get lookAt(): V3 | null { return this.rings.length ? this.aim : null; }
  private holdBall(world: World): void {
    const b = this.map.ball, r = world.rules.ballRadius + K.ARENA.margin;
    const x = b.x * U, y = b.y * U;
    world.ball.pos = v3(x, y, clearHeight(x, y, r + b.z * U, r));
    world.ball.vel = v3();
    world.ball.angVel = v3();
    world.ballVelocityCache = v3();
  }
  private go(world: World): void {
    this.state = 'going';
    const b = this.map.ball, a = (b.turn * Math.PI) / 180;
    if (this.map.goal === 'score') world.ball.vel = v3(Math.cos(a) * b.speed * U, Math.sin(a) * b.speed * U, b.lift * U);
  }

  // After each step. True: the try is over and it is time to place everything again.
  step(world: World, car: Car, goals: { team: 0 | 1 }[]): boolean {
    const m = this.map, c = car.controls;
    if (this.state === 'ready') {
      if (c.throttle !== 0 || c.jump || c.boost || c.steer !== 0 || c.pitch !== 0 || c.yaw !== 0 || c.roll !== 0) this.go(world);
      return false;
    }
    if (this.state !== 'going') {
      this.since += K.DT;
      if (this.lesson && this.state === 'done') return false; // the next lesson comes instead (ui/maps.ts)
      return this.since >= AGAIN;
    }
    this.time += K.DT;
    if (m.goal === 'rings') {
      const p = car.body.pos;
      const next = this.next;
      const spin = car.body.angVel, f = car.forward;
      this.rolled = car.isOnGround ? 0 : this.rolled + ((spin.x * f.x + spin.y * f.y + spin.z * f.z) * K.DT) / (2 * Math.PI);
      this.rings.forEach((r, i) => {
        if (this.passed[i]) return;
        const n = facing(r);
        const dx = p.x - r.x * U, dy = p.y - r.y * U, dz = p.z - r.z * U;
        const along = dx * n.x + dy * n.y + dz * n.z;
        const off = Math.hypot(dx - n.x * along, dy - n.y * along, dz - n.z * along); // from the middle
        // through it: the car was on one side, is now on the other, and is inside the hoop
        const was = this.side[i], now = along >= 0 ? 1 : -1;
        this.side[i] = now;
        const through = was !== 0 && was !== now && off < dimsOf(r)[0] * U;
        if (this.lesson) {
          // one at a time, in order; well past it without going through (or without the roll) is a miss
          if (i !== next) return;
          if (through && (!this.lesson.roll || i < this.rings.length - 1 || Math.abs(this.rolled) >= 1)) this.passed[i] = true;
          else if (along > PAST * U && this.near[i]) this.state = 'missed';
          else if (now < 0) this.near[i] = true;
        } else if (through) this.passed[i] = true;
      });
      this.look(car);
      if (this.rings.length && this.passed.every(Boolean)) this.finish();
      else if (this.sky && this.fallen(p)) this.state = 'fell';
    } else if (goals.length) {
      if (goals[0].team === 0) this.finish();
      else this.state = 'ownGoal';
    }
    if (this.state === 'going' && m.time > 0 && this.time >= m.time) this.state = 'timeUp';
    return false;
  }
  private fallen(p: V3): boolean {
    const r = this.rings[this.closest];
    if (r && Math.hypot(r.x * U - p.x, r.y * U - p.y, r.z * U - p.z) > LOST * U) return true;
    const left = this.rings.filter((_, i) => !this.passed[i]).map((q) => q.z);
    return p.z < (Math.min(...left, ...(this.passed[0] ? [] : [this.sky?.high ?? 0])) - FALL) * U;
  }
  private finish(): void {
    this.state = 'done';
    this.newBest = this.best === 0 || this.time < this.best;
    if (this.newBest) {
      this.best = this.time;
      setBest(this.id, this.time);
    }
  }
}

// the way a ring faces, as a direction
function facing(r: { turn: number; tilt?: number }): V3 {
  const a = (r.turn * Math.PI) / 180, t = ((r.tilt ?? 0) * Math.PI) / 180;
  return v3(Math.cos(a) * Math.cos(t), Math.sin(a) * Math.cos(t), Math.sin(t));
}
