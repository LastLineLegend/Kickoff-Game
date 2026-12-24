// The rocket boost, every car's: the flames at the two ports, the exhaust behind them, and what the jets throw.
//
// Layers, from the port out (each with its own shape and speed, so the whole never reads as one smooth glow):
//  - fx/flames.ts: a white-hot core pinched into shock diamonds, inside a flame torn into tongues by noise;
//  - a standing shock ring at each port and a small hot glow that lights the car's tail and the turf under it;
//  - flame licks: hard-edged tongues thrown down the jet, each living a few hundredths of a second;
//  - fx/exhaust.ts: the gas behind, a short ragged strip that curls, widens and breaks into strands and dashes;
//  - sparks, embers and shards that tumble out and fall, and on the ground a faint haze and a little dust;
//  - supersonic: longer, whiter flames and a train of shock rings left behind in the air, a cone of streaks.
// States: ignition (a flash, a shock wave, a burst), sustained, cut (the flame gutters and a wisp of smoke
// drifts off), a tap (both). Everything follows the car's own frame, so it works on walls and the roof.
//
// The boost's particles have their own sprite sheet (fx/boostatlas.ts) and so their own draw call; the shader is
// the shared one (fx/particles.ts), so no new program. Nothing here allocates per frame.

import * as THREE from 'three';
import type { Car } from '../../sim/car.ts';
import type { M3, V3 } from '../../sim/vec.ts';
import { BSP, makeBoostAtlas } from './boostatlas.ts';
import { Exhaust } from './exhaust.ts';
import { Flames } from './flames.ts';
import { HIT, MODE, Particles, type SunUniforms } from './particles.ts';
import type { Glows } from './sprites.ts';
import { SPR, rng } from './textures.ts';

const S = 0.5; // simulation units -> metres
// The default body's two lit ports, in the car's frame above its origin (metres forward, right, up): x -52.6 cm,
// y +-18.2 cm, 30.3 cm above the ground, the origin resting 17 cm up.
const smooth01 = (x: number): number => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
const PORT_F = -0.526, PORT_R = 0.182, PORT_U = 0.133;

export type BoostPalette = {
  main: readonly number[]; bright: readonly number[]; deep: readonly number[];
  flameA: readonly number[]; flameB: readonly number[]; trail: readonly number[];
};

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

// A body with no engine (the panda: render/panda.ts) boosts on wind: no flame, no jets, no light, only a rolling
// yellow-green cloud from one place behind him (GasPort, in the car's own axes: x left, y up, z forward, metres),
// thickest where it leaves and left hanging along his path.
export type GasPort = { x: number; y: number; z: number };
const GAS = [[0.80, 0.86, 0.26], [0.62, 0.70, 0.20], [0.50, 0.52, 0.17], [0.88, 0.90, 0.48]];

export class Boost {
  readonly flames: Flames;
  readonly trails: Exhaust;
  readonly parts: Particles;
  readonly objects: THREE.Object3D[];
  private max: number;
  private rnd = rng(7351);
  private q = 1;
  private time = 0;
  // per car
  private pow: Float32Array;
  private surge: Float32Array;
  private ignT: Float32Array;
  private cutT: Float32Array;
  private ringT: Float32Array;
  private acc: Float32Array; // emitters: licks, sparks, shards, haze, dust, streaks
  private seed: Float32Array;
  private heat: Float32Array; // the boost holes' glow, left in them after the boost (fades slowly while the car moves)
  private hot: Float32Array; // white-hot while boosting
  private gas: Uint8Array; // 1: this car's boost is a cloud (see GasPort)
  private gasAt: Float32Array; // its port: forward, right, up
  // pose scratch: position, forward, right, up (metres, render axes) and a result point
  private px = 0; private py = 0; private pz = 0;
  private fx = 0; private fy = 0; private fz = 1;
  private rx = 1; private ry = 0; private rz = 0;
  private ux = 0; private uy = 1; private uz = 0;
  private ox = 0; private oy = 0; private oz = 0;
  // camera's right and up
  private crx = 1; private cry = 0; private crz = 0;
  private cux = 0; private cuy = 1; private cuz = 0;

  constructor(noise: THREE.Texture, maxCars: number, sun?: SunUniforms) {
    this.max = maxCars;
    this.flames = new Flames(noise, maxCars * 2);
    this.trails = new Exhaust(noise, maxCars * 2, 28);
    this.parts = new Particles(makeBoostAtlas(), 3072, sun);
    this.parts.mesh.renderOrder = 8;
    this.objects = [this.trails.mesh, this.flames.mesh, this.parts.mesh];
    this.pow = new Float32Array(maxCars);
    this.surge = new Float32Array(maxCars);
    this.ignT = new Float32Array(maxCars).fill(-10);
    this.cutT = new Float32Array(maxCars).fill(-10);
    this.ringT = new Float32Array(maxCars).fill(-10);
    this.acc = new Float32Array(maxCars * 6);
    this.seed = new Float32Array(maxCars * 2);
    this.heat = new Float32Array(maxCars);
    this.hot = new Float32Array(maxCars);
    this.gas = new Uint8Array(maxCars);
    this.gasAt = new Float32Array(maxCars * 3);
    for (let i = 0; i < this.seed.length; i++) this.seed[i] = this.rnd() * 10;
  }

  reset(): void {
    this.clear();
    this.pow.fill(0);
    this.surge.fill(0);
    this.acc.fill(0);
    this.ignT.fill(-10);
    this.cutT.fill(-10);
    this.ringT.fill(-10);
    this.heat.fill(0);
    this.hot.fill(0);
  }

  clear(): void {
    this.parts.clear();
    this.trails.clear();
  }

  // ---- poses ----
  private setPose(pos: V3, m: M3): void {
    this.px = pos.x * S; this.py = pos.z * S; this.pz = pos.y * S;
    this.fx = m[0]; this.fy = m[6]; this.fz = m[3];
    this.rx = m[1]; this.ry = m[7]; this.rz = m[4];
    this.ux = m[2]; this.uy = m[8]; this.uz = m[5];
  }
  private local(f: number, r: number, u: number): void {
    this.ox = this.px + this.fx * f + this.rx * r + this.ux * u;
    this.oy = this.py + this.fy * f + this.ry * r + this.uy * u;
    this.oz = this.pz + this.fz * f + this.rz * r + this.uz * u;
  }
  // a port -> ox, oy, oz; other bodies than the default take theirs from the back of their box
  private port(car: Car, side: number): void {
    const c = car.config;
    if (this.gas[car.id]) {
      const a = car.id * 3;
      this.local(this.gasAt[a], this.gasAt[a + 1] + side * 0.04, this.gasAt[a + 2]);
      return;
    }
    if (c.name === 'hatch') this.local(PORT_F, side * PORT_R, PORT_U);
    else this.local((c.hitboxOffset[0] - c.hitboxSize[0] * 0.5) * 0.01 - 0.05, side * c.hitboxSize[1] * 0.0021, (c.hitboxOffset[2] - c.hitboxSize[2] * 0.5) * 0.01 + 0.12);
  }
  private count(slot: number, perSecond: number, dt: number): number {
    const a = this.acc[slot] + perSecond * dt;
    const n = Math.floor(a);
    this.acc[slot] = a - n;
    return n;
  }
  // the angle a sprite drawn along +u needs to point along the jet on screen, loosened when seen end on
  private jetAngle(dx: number, dy: number, dz: number): number {
    const sx = dx * this.crx + dy * this.cry + dz * this.crz;
    const sy = dx * this.cux + dy * this.cuy + dz * this.cuz;
    const l = Math.sqrt(sx * sx + sy * sy);
    const a = Math.atan2(sy, sx);
    return l < 0.35 ? a + (this.rnd() - 0.5) * 6.283 * (1 - l / 0.35) : a;
  }

  // ---- building blocks (port at ox, oy, oz; the jet fires along -forward) ----
  private licks(n: number, vx: number, vy: number, vz: number, T: BoostPalette, k: number, speedMul: number, back: number): void {
    const P = this.parts, o = P.reset(), R = this.rnd;
    const dx = -this.fx, dy = -this.fy, dz = -this.fz;
    o.hit = HIT.pass; o.additive = 0.88; o.ease = 1.6; o.fadePow = 1.4; o.heat = 0.35; o.drag = 6;
    const base = this.jetAngle(dx, dy, dz);
    for (let i = 0; i < n; i++) {
      const sp = (6 + R() * 6) * speedMul;
      const jx = (R() - 0.5) * 1.6, jy = (R() - 0.5) * 1.6, jz = (R() - 0.5) * 1.6;
      const at = 0.06 + R() * 0.2 * k;
      const lag = back * R();
      o.rot = base + (R() - 0.5) * 0.7; o.spin = (R() - 0.5) * 6;
      const hot = R() < 0.5;
      const c = hot ? T.flameA : T.main;
      const w = hot ? 0.45 : 0.1;
      const life = 0.05 + R() * 0.07 * (0.6 + 0.4 * k);
      const s0 = (0.07 + R() * 0.07) * k, s1 = (0.13 + R() * 0.15) * k;
      P.spawn(this.ox + dx * at - vx * lag, this.oy + dy * at - vy * lag, this.oz + dz * at - vz * lag,
        vx * 0.92 + dx * sp + jx, vy * 0.92 + dy * sp + jy, vz * 0.92 + dz * sp + jz,
        life, s0, s1, c[0] + w, c[1] + w, c[2] + w, 0.85, BSP.lickA + (i & 3));
    }
  }

  private sparks(n: number, vx: number, vy: number, vz: number, T: BoostPalette, speed: number, back: number): void {
    const P = this.parts, o = P.reset(), R = this.rnd;
    const dx = -this.fx, dy = -this.fy, dz = -this.fz;
    o.additive = 0.85; o.drag = 2.6; o.gravity = 3.5; o.fadePow = 1.2; o.heat = 0.8; o.stretch = 0.028; o.hit = HIT.bounce; o.bounce = 0.4;
    for (let i = 0; i < n; i++) {
      const sp = speed * (0.4 + R() * 0.9);
      const lag = back * R();
      const ember = R() < 0.3;
      o.stretch = ember ? 0 : 0.02 + R() * 0.02;
      o.turb = ember ? 0.12 : 0;
      o.rot = R() * 6; o.spin = (R() - 0.5) * 12;
      const sz = ember ? 0.03 + R() * 0.035 : 0.012 + R() * 0.026;
      const w = 0.35 + R() * 0.4;
      P.spawn(this.ox + dx * 0.2 - vx * lag, this.oy + dy * 0.2 - vy * lag, this.oz + dz * 0.2 - vz * lag,
        vx * 0.45 + dx * sp + (R() - 0.5) * 3.5, vy * 0.45 + dy * sp + (R() - 0.5) * 3.5 + 0.6, vz * 0.45 + dz * sp + (R() - 0.5) * 3.5,
        0.14 + R() * 0.32, sz, sz * (ember ? 0.4 : 0.6), T.bright[0] + w, T.bright[1] + w, T.bright[2] + w, 1, ember ? BSP.ember : BSP.streak, ember ? MODE.billboard : MODE.stretch);
    }
  }

  private shards(n: number, vx: number, vy: number, vz: number, T: BoostPalette, back: number): void {
    const P = this.parts, o = P.reset(), R = this.rnd;
    const dx = -this.fx, dy = -this.fy, dz = -this.fz;
    o.additive = 0.9; o.drag = 3.5; o.gravity = 1.5; o.fadePow = 1.6; o.heat = 0.5; o.hit = HIT.pass;
    for (let i = 0; i < n; i++) {
      const sp = 4 + R() * 6;
      const lag = back * R();
      o.ax = R() - 0.5; o.ay = R() - 0.5; o.az = R() - 0.5;
      o.rot = R() * 6; o.spin = (R() - 0.5) * 34;
      const sz = 0.035 + R() * 0.05;
      const w = 0.25 + R() * 0.35;
      P.spawn(this.ox + dx * 0.25 - vx * lag, this.oy + dy * 0.25 - vy * lag, this.oz + dz * 0.25 - vz * lag,
        vx * 0.6 + dx * sp + (R() - 0.5) * 4, vy * 0.6 + dy * sp + (R() - 0.5) * 4, vz * 0.6 + dz * sp + (R() - 0.5) * 4,
        0.18 + R() * 0.24, sz, sz * 0.5, T.bright[0] + w, T.bright[1] + w, T.bright[2] + w, 1, BSP.shard + (i & 1), MODE.tumble);
    }
  }

  // a faint haze of hot gas, lit by the scene (and a little dust when the jet is near the turf)
  private haze(n: number, vx: number, vy: number, vz: number, alpha: number, dust: boolean): void {
    const P = this.parts, o = P.reset(), R = this.rnd;
    const dx = -this.fx, dy = -this.fy, dz = -this.fz;
    o.additive = 0; o.drag = 3.2; o.gravity = dust ? -0.25 : -0.7; o.fadeIn = 0.2; o.ease = 2; o.fadePow = 1.3; o.soft = 0.35; o.turb = 0.25; o.hit = HIT.end;
    for (let i = 0; i < n; i++) {
      const at = 0.5 + R() * 0.6;
      o.rot = R() * 6; o.spin = (R() - 0.5) * 1.6;
      const g = dust ? 0.7 + R() * 0.1 : 0.82 + R() * 0.1;
      const x = this.ox + dx * at, y = dust ? Math.max(0.12, this.oy - 0.15) : this.oy + dy * at, z = this.oz + dz * at;
      P.spawn(x, y, z, vx * 0.3 + dx * 2 + (R() - 0.5) * 1.2, vy * 0.3 + 0.25 + R() * 0.4, vz * 0.3 + dz * 2 + (R() - 0.5) * 1.2,
        0.45 + R() * 0.45, 0.18, 0.6 + R() * 0.5, g * (dust ? 0.98 : 1), g * (dust ? 0.96 : 1), g * (dust ? 0.86 : 1.02), alpha, BSP.puffA + (i & 1));
    }
  }

  // The cloud (port at ox, oy, oz). `jet` puffs are small, fast and thick, straight out of him; the rest roll out slower,
  // swell to the size of his head and more, and hang where he left them. Lit by the scene, never glowing.
  private puffs(n: number, vx: number, vy: number, vz: number, k: number, jetShare: number, back: number, burst: number): void {
    const P = this.parts, o = P.reset(), R = this.rnd;
    const dx = -this.fx, dy = -this.fy, dz = -this.fz;
    o.additive = 0; o.fadeIn = 0.1; o.ease = 1.9; o.fadePow = 1.25; o.soft = 0.4; o.hit = HIT.end;
    for (let i = 0; i < n; i++) {
      const jet = R() < jetShare;
      o.drag = jet ? 5 : 2.4; o.gravity = jet ? -0.3 : -0.85; o.turb = jet ? 0.2 : 0.5;
      o.rot = R() * 6; o.spin = (R() - 0.5) * (jet ? 5 : 2.2);
      const sp = (jet ? 6.5 + R() * 4.5 : 1.4 + R() * 2.6) * (1 + burst);
      const spread = (jet ? 0.9 : 2.2) * (1 + 1.5 * burst);
      const life = jet ? 0.22 + R() * 0.18 : 0.75 + R() * 0.8;
      const s0 = jet ? 0.08 + R() * 0.06 : 0.18 + R() * 0.12, s1 = (jet ? 0.36 + R() * 0.2 : 0.95 + R() * 0.8) * k;
      const keep = jet ? 0.45 : 0.12; // how much of his speed it leaves with: the cloud stays where he let it go
      const c = GAS[jet ? (R() < 0.6 ? 0 : 3) : R() < 0.45 ? 0 : R() < 0.75 ? 1 : 2];
      const sh = 0.86 + R() * 0.28;
      const lag = back * R();
      const sprite = !jet && R() < 0.22 ? BSP.wisp : BSP.puffA + (i & 1);
      P.spawn(this.ox + dx * 0.04 - vx * lag, this.oy + dy * 0.04 - vy * lag, this.oz + dz * 0.04 - vz * lag,
        vx * keep + dx * sp + (R() - 0.5) * spread, vy * keep + dy * sp + (R() - 0.5) * spread + 0.35, vz * keep + dz * sp + (R() - 0.5) * spread,
        life, s0, s1, c[0] * sh, c[1] * sh, c[2] * sh, jet ? 0.58 : 0.36 + R() * 0.18, sprite);
    }
    P.reset();
  }

  // ---- events ----
  ignite(car: Car, T: BoostPalette, time: number): void {
    const i = car.id;
    if (i >= this.max) return;
    this.ignT[i] = time;
    this.setPose(car.body.pos, car.body.rot);
    if (this.gas[i]) {
      // it lets go with a burst: a fat ring of cloud thrown out all round the port
      const v = car.body.vel;
      this.parts.time = this.time;
      this.port(car, 0);
      this.puffs(Math.round(18 * this.q), v.x * S, v.z * S, v.y * S, 1.2, 0.3, 0, 0.9);
      return;
    }
    const v = car.body.vel;
    const vx = v.x * S, vy = v.z * S, vz = v.y * S;
    const P = this.parts, R = this.rnd;
    P.time = this.time;
    for (let s = -1; s <= 1; s += 2) {
      this.port(car, s);
      const x = this.ox - this.fx * 0.06, y = this.oy - this.fy * 0.06, z = this.oz - this.fz * 0.06;
      let o = P.reset();
      // a hard white flash with a needle star through it
      o.hit = HIT.pass; o.additive = 0.95; o.ease = 3; o.fadePow = 1.8; o.pull = 0.25; o.rot = R() * 6;
      P.spawn(x, y, z, vx, vy, vz, 0.08, 0.08, 0.32, 2.2, 2.2, 2.2, 0.9, BSP.core);
      o.rot = R() * 0.8 - 0.4;
      P.spawn(x, y, z, vx, vy, vz, 0.07, 0.25, 0.6, 1.4 + T.flameA[0], 1.4 + T.flameA[1], 1.4 + T.flameA[2], 0.8, BSP.star);
      // the shock wave: a ring standing across the jet, racing out
      o = P.reset();
      o.hit = HIT.pass; o.additive = 0.9; o.ease = 2.5; o.fadePow = 1.4; o.ax = this.fx; o.ay = this.fy; o.az = this.fz; o.rot = R() * 6;
      P.spawn(x - this.fx * 0.1, y - this.fy * 0.1, z - this.fz * 0.1, vx * 0.9 - this.fx * 3, vy * 0.9 - this.fy * 3, vz * 0.9 - this.fz * 3,
        0.12, 0.08, 0.42, 0.7 + T.bright[0], 0.7 + T.bright[1], 0.7 + T.bright[2], 0.8, BSP.ringBroken, MODE.plane);
      this.ox = x; this.oy = y; this.oz = z;
      this.licks(Math.round(7 * this.q), vx, vy, vz, T, 1.3, 1.5, 0);
      this.sparks(Math.round(9 * this.q), vx, vy, vz, T, 9, 0);
      this.shards(Math.round(3 * this.q), vx, vy, vz, T, 0);
    }
    P.reset();
  }

  cut(car: Car, T: BoostPalette, time: number): void {
    const i = car.id;
    if (i >= this.max) return;
    this.cutT[i] = time;
    this.setPose(car.body.pos, car.body.rot);
    if (this.gas[i]) {
      // the last of it: a few slow puffs that drift up
      const gv = car.body.vel;
      this.parts.time = this.time;
      this.port(car, 0);
      this.puffs(Math.round(4 * this.q), gv.x * S, gv.z * S, gv.y * S, 0.8, 0, 0, 0);
      return;
    }
    const v = car.body.vel;
    const vx = v.x * S, vy = v.z * S, vz = v.y * S;
    const P = this.parts, R = this.rnd;
    P.time = this.time;
    for (let s = -1; s <= 1; s += 2) {
      this.port(car, s);
      // a last couple of coughs of flame
      const o = P.reset();
      o.hit = HIT.pass; o.additive = 0.85; o.ease = 1.5; o.fadePow = 1.3; o.drag = 6;
      const base = this.jetAngle(-this.fx, -this.fy, -this.fz);
      for (let k = 0; k < 3; k++) {
        o.delay = 0.03 + k * 0.045 + R() * 0.02; o.rot = base + (R() - 0.5) * 0.6;
        const sz = 0.16 - k * 0.04;
        P.spawn(this.ox, this.oy, this.oz, vx * 0.95 - this.fx * 4, vy * 0.95 - this.fy * 4, vz * 0.95 - this.fz * 4, 0.06, sz * 0.5, sz, T.main[0] + 0.2, T.main[1] + 0.2, T.main[2] + 0.2, 0.8, BSP.lickA + k);
      }
      // a wisp of smoke curls off the port
      const w = P.reset();
      w.additive = 0; w.drag = 2.5; w.gravity = -0.6; w.fadeIn = 0.25; w.ease = 1.6; w.fadePow = 1.2; w.turb = 0.2; w.soft = 0.3; w.hit = HIT.end;
      for (let k = 0; k < 3; k++) {
        w.delay = 0.02 + k * 0.05; w.rot = R() * 6; w.spin = (R() - 0.5) * 1.5;
        const g = 0.78 + R() * 0.1;
        P.spawn(this.ox - this.fx * 0.15, this.oy - this.fy * 0.15, this.oz - this.fz * 0.15, vx * 0.7 - this.fx * 1.2, vy * 0.7 + 0.3, vz * 0.7 - this.fz * 1.2,
          0.6 + R() * 0.4, 0.08, 0.35 + R() * 0.2, g, g, g * 1.02, 0.2, k === 1 ? BSP.wisp : BSP.puffA + (k & 1));
      }
      this.sparks(Math.round(3 * this.q), vx, vy, vz, T, 3, 0);
    }
    P.reset();
  }

  breakThrough(car: Car, T: BoostPalette): void {
    const i = car.id;
    if (i >= this.max) return;
    this.setPose(car.body.pos, car.body.rot);
    const v = car.body.vel;
    const vx = v.x * S, vy = v.z * S, vz = v.y * S;
    const P = this.parts, R = this.rnd;
    P.time = this.time;
    if (this.gas[i]) {
      // through the sound barrier on wind alone: one great cloud left behind
      this.port(car, 0);
      this.puffs(Math.round(22 * this.q), vx, vy, vz, 1.5, 0.15, 0, 1.6);
      return;
    }
    this.local(PORT_F - 0.4, 0, PORT_U + 0.05);
    const o = P.reset();
    // one wide shock wave behind the car, then a cone of streaks thrown back from it
    o.hit = HIT.pass; o.additive = 0.9; o.ease = 2.2; o.fadePow = 1.3; o.ax = this.fx; o.ay = this.fy; o.az = this.fz; o.rot = R() * 6;
    P.spawn(this.ox, this.oy, this.oz, vx * 0.55, vy * 0.55, vz * 0.55, 0.26, 0.4, 2.2, 0.9 + T.bright[0], 0.9 + T.bright[1], 0.9 + T.bright[2], 0.7, BSP.ringBroken, MODE.plane);
    P.reset();
    o.hit = HIT.pass; o.additive = 0.85; o.stretch = 0.05; o.fadePow = 1.2; o.drag = 2;
    const n = Math.round(18 * this.q);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283 + R() * 0.3, rad = 3 + R() * 3;
      const c = Math.cos(a) * rad, s = Math.sin(a) * rad;
      const back = 6 + R() * 6;
      P.spawn(this.ox, this.oy, this.oz, vx * 0.6 - this.fx * back + this.rx * c + this.ux * s, vy * 0.6 - this.fy * back + this.ry * c + this.uy * s, vz * 0.6 - this.fz * back + this.rz * c + this.uz * s,
        0.14 + R() * 0.1, 0.03, 0.015, 1.2, 1.2, 1.25, 0.8, BSP.streak, MODE.stretch);
    }
    P.reset();
  }

  // ---- every frame ----
  begin(time: number, q: number, camera: THREE.Camera): void {
    this.time = time;
    this.q = q;
    this.parts.time = time;
    const e = camera.matrixWorld.elements;
    this.crx = e[0]; this.cry = e[1]; this.crz = e[2];
    this.cux = e[4]; this.cuy = e[5]; this.cuz = e[6];
  }

  hide(i: number, time: number): void {
    for (let s = 0; s < 2; s++) {
      this.flames.off(i * 2 + s);
      this.trails.feed(i * 2 + s, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, time);
    }
    this.pow[i] = 0;
    this.surge[i] = 0;
  }

  // The boost holes light up as the car gains speed and dim as it slows (blendi, 2026-11-25: with speed, boosting
  // or not), white-hot pink while boosting. The lens inside each hole is lit (render/cars.ts setHoles), so the glow
  // has the hole's own shape; the old game lit a panel the shape of the opening the same way.
  private holes(i: number, car: Car, T: BoostPalette, holesOf: ((level: number, hot: number, r: number, g: number, b: number) => void) | undefined, wdt: number, on: boolean, alive: boolean, vx: number, vy: number, vz: number): void {
    const fwd = vx * this.fx + vy * this.fy + vz * this.fz;
    const want = alive ? smooth01((fwd - 4) / 17) : 0; // from ~4 m/s, full near top speed (21 m/s)
    let h = this.heat[i];
    h += (want - h) * (1 - Math.exp(-wdt / (want > h ? 0.3 : 0.6)));
    this.heat[i] = h;
    const hot = this.hot[i] + ((on ? 1 : 0) - this.hot[i]) * (1 - Math.exp(-(on ? 25 : 8) * wdt));
    this.hot[i] = hot;
    const level = Math.max(h, on ? 1 : 0, hot);
    holesOf?.(level, hot, T.flameB[0] * 1.2 + 0.25, T.flameB[1] * 1.2 + 0.1, T.flameB[2] * 1.2 + 0.25);
  }

  // one car: its drawn pose, the eased boost, and everything the jets draw
  car(i: number, car: Car, pos: V3, rot: M3, T: BoostPalette, wdt: number, G: Glows, L: Glows, camX: number, camY: number, camZ: number, holesOf?: (level: number, hot: number, r: number, g: number, b: number) => void, gasPort?: GasPort): void {
    const time = this.time, q = this.q, R = this.rnd;
    this.setPose(pos, rot);
    this.gas[i] = gasPort ? 1 : 0;
    if (gasPort) { this.gasAt[i * 3] = gasPort.z; this.gasAt[i * 3 + 1] = -gasPort.x; this.gasAt[i * 3 + 2] = gasPort.y; }
    const v = car.body.vel;
    const vx = v.x * S, vy = v.z * S, vz = v.y * S;
    const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
    const alive = !car.isDemoed;
    const on = alive && car.isBoosting;
    let pow = this.pow[i];
    pow += ((on ? 1 : 0) - pow) * Math.min(1, wdt * (on ? 32 : 15));
    if (!alive) pow = 0;
    this.pow[i] = pow;
    let surge = this.surge[i];
    surge += ((alive && car.isSupersonic ? 1 : 0) - surge) * Math.min(1, wdt * 6);
    this.surge[i] = surge;
    // ignition overshoots; after a cut the last of the flame stutters out
    const ign = time - this.ignT[i];
    const over = ign >= 0 && ign < 0.16 ? 1 - ign / 0.16 : 0;
    const cutAge = time - this.cutT[i];
    const stutter = !on && cutAge >= 0 && cutAge < 0.2 ? (R() < 0.35 ? 0.35 : 1) : 1;
    const shown = pow * stutter;
    this.holes(i, car, T, holesOf, wdt, on, alive, vx, vy, vz);
    if (gasPort) {
      // no flame and no exhaust strip: only the cloud, spread along the path he covered this frame
      for (let s = 0; s < 2; s++) {
        this.flames.off(i * 2 + s);
        this.trails.feed(i * 2 + s, this.px, this.py, this.pz, 0, 0, 0, 0, 0, 0, 0, 0, time);
      }
      if (!on) return;
      const n = this.count(i * 6, (150 + 60 * surge) * q * pow, wdt);
      if (n > 0) {
        this.port(car, 0);
        this.puffs(n, vx, vy, vz, 1 + 0.3 * surge, 0.4, wdt, 0);
      }
      return;
    }
    if (shown < 0.01) {
      for (let s = 0; s < 2; s++) {
        this.port(car, s === 0 ? -1 : 1);
        this.flames.off(i * 2 + s);
        this.trails.feed(i * 2 + s, this.ox, this.oy, this.oz, 0, 0, 0, 0, 0, 0, 0, 0, time);
      }
      return;
    }
    const speedK = clamp01(speed / 23);
    // how end-on the camera sees the jets
    const tcx = camX - this.px, tcy = camY - this.py, tcz = camZ - this.pz;
    const tcl = Math.sqrt(tcx * tcx + tcy * tcy + tcz * tcz) || 1;
    const endOn = Math.abs((tcx * this.fx + tcy * this.fy + tcz * this.fz) / tcl);
    const dx = -this.fx, dy = -this.fy, dz = -this.fz;
    const gasU = 10 + 6 * surge;
    for (let s = 0; s < 2; s++) {
      const slot = i * 2 + s;
      const side = s === 0 ? -1 : 1;
      this.port(car, side);
      const nx = this.ox, ny = this.oy, nz = this.oz;
      const len = (0.5 + 0.08 * speedK + 0.45 * surge + 0.3 * over) * (0.5 + 0.5 * shown);
      const rad = 0.085 * (1 + 0.3 * over + 0.12 * surge);
      this.flames.set(slot, nx, ny, nz, dx, dy, dz, this.rx, this.ry, this.rz, rad, len, 0.38, 0.5 + 0.15 * surge, shown, this.seed[slot], T.flameA, T.flameB, surge);
      // the exhaust: gas leaving at the jet's speed, curling out sideways from the car's middle
      const tr = this.trails;
      // (shorter the faster the car goes: the wake stays punchy and the rings and streaks carry the speed)
      tr.life[slot] = (0.19 + 0.05 * surge) * (1 - 0.32 * speedK);
      tr.width[slot] = 0.145 + 0.02 * surge;
      const hk = 0.62 + 0.25 * surge;
      tr.hot[slot * 3] = T.trail[0] * hk; tr.hot[slot * 3 + 1] = T.trail[1] * hk; tr.hot[slot * 3 + 2] = T.trail[2] * hk;
      tr.cool[slot * 3] = T.flameB[0] * 0.45; tr.cool[slot * 3 + 1] = T.flameB[1] * 0.45; tr.cool[slot * 3 + 2] = T.flameB[2] * 0.45;
      tr.edge[slot * 3] = T.deep[0] * 0.3; tr.edge[slot * 3 + 1] = T.deep[1] * 0.3; tr.edge[slot * 3 + 2] = T.deep[2] * 0.3;
      tr.feed(slot, nx + dx * 0.12, ny + dy * 0.12, nz + dz * 0.12, vx + dx * gasU, vy + dy * gasU, vz + dz * gasU,
        this.rx * side, this.ry * side, this.rz * side, shown * (0.85 + 0.15 * surge), surge, time);
      // light: a small hot point in the port, a wider soft glow on the car's tail, and a standing shock ring
      const fl = 0.85 + 0.3 * R();
      G.add(nx + dx * 0.04, ny + dy * 0.04, nz + dz * 0.04, 0.08 + 0.05 * endOn, 0.55 + T.flameA[0] * 0.6, 0.55 + T.flameA[1] * 0.6, 0.55 + T.flameA[2] * 0.6, shown * (0.16 + 0.24 * endOn) * fl, SPR.glow, 0.85, 0, 1, 0.08);
      G.add(nx - dx * 0.05, ny - dy * 0.05, nz - dz * 0.05, 0.38 + 0.12 * over, T.flameA[0], T.flameA[1], T.flameA[2], shown * (0.07 + 0.08 * endOn + 0.12 * over) * fl, SPR.glow, 0.5, 0, 1, 0.02);
      const ringAt = 0.13 + 0.05 * surge;
      const rs = (0.085 + 0.025 * surge) * (0.9 + 0.2 * R());
      G.addFlat(nx + dx * ringAt, ny + dy * ringAt, nz + dz * ringAt, rs, 0.8 + T.bright[0] * 0.6, 0.8 + T.bright[1] * 0.6, 0.8 + T.bright[2] * 0.6, shown * (0.25 + 0.35 * surge) * (0.4 + 0.6 * endOn), SPR.ring, this.fx, this.fy, this.fz, 0.9, R() * 6);
    }
    // the jets light the surface under them: small, so car and turf stay readable from behind
    if (car.isOnGround) {
      const wh = car.wheels[2];
      this.local(PORT_F - 0.45, 0, (wh.connection.z - wh.suspensionLength - wh.radius) * S + 0.03);
      L.addFlat(this.ox, this.oy, this.oz, 1.1 + 0.3 * surge, T.flameA[0], T.flameA[1], T.flameA[2], shown * (0.035 + 0.02 * surge) * (0.9 + 0.2 * R()), SPR.disc, this.ux, this.uy, this.uz, 0.6);
    }
    if (!on) return; // a guttering flame throws nothing more
    const a = i * 6;
    // flame licks: the busiest layer, spread along the path the car covered this frame
    let n = this.count(a, (150 + 60 * surge) * q * pow, wdt);
    for (let k = 0; k < n; k++) {
      this.port(car, k & 1 ? 1 : -1);
      this.licks(1, vx, vy, vz, T, 1 + 0.35 * surge, 1 + 0.5 * surge, wdt);
    }
    n = this.count(a + 1, (36 + 30 * surge) * q * pow, wdt);
    for (let k = 0; k < n; k++) {
      this.port(car, R() < 0.5 ? -1 : 1);
      this.sparks(1, vx, vy, vz, T, 7 + 4 * surge, wdt);
    }
    n = this.count(a + 2, 12 * q * pow, wdt);
    for (let k = 0; k < n; k++) {
      this.port(car, R() < 0.5 ? -1 : 1);
      this.shards(1, vx, vy, vz, T, wdt);
    }
    // haze; and dust when the jets run low over the turf
    const ground = car.isOnGround && this.uy > 0.7 && this.py < 2;
    n = this.count(a + 3, (ground ? 10 : 4) * q * pow * (1 - 0.6 * speedK), wdt);
    for (let k = 0; k < n; k++) {
      this.port(car, R() < 0.5 ? -1 : 1);
      this.haze(1, vx, vy, vz, ground ? 0.07 : 0.04, false);
    }
    if (ground) {
      n = this.count(a + 4, 7 * q * pow, wdt);
      for (let k = 0; k < n; k++) {
        this.port(car, R() < 0.5 ? -1 : 1);
        this.haze(1, vx, vy, vz, 0.06 + 0.05 * (1 - speedK), true);
      }
    }
    // supersonic: shock rings left standing in the air behind the car, and streaks along the wake
    if (surge > 0.5) {
      if (time - this.ringT[i] > 0.055) {
        this.ringT[i] = time;
        this.local(PORT_F - 0.32 - R() * 0.1, 0, PORT_U);
        const P = this.parts, o = P.reset();
        o.hit = HIT.pass; o.additive = 0.9; o.ease = 1.6; o.fadePow = 1.5; o.ax = this.fx; o.ay = this.fy; o.az = this.fz; o.rot = R() * 6; o.spin = (R() - 0.5) * 4;
        const k = surge * (0.85 + 0.3 * R());
        P.spawn(this.ox, this.oy, this.oz, vx * 0.25, vy * 0.25, vz * 0.25, 0.24, 0.32, 0.95, 0.75 + T.bright[0] * 0.6, 0.75 + T.bright[1] * 0.6, 0.75 + T.bright[2] * 0.6, 0.55 * k,
          R() < 0.5 ? BSP.ringBroken : BSP.ring, MODE.plane);
        P.reset();
      }
      n = this.count(a + 5, 34 * q * surge, wdt);
      if (n > 0) {
        const P = this.parts, o = P.reset();
        o.hit = HIT.pass; o.additive = 0.8; o.stretch = 0.035; o.fadeIn = 0.2; o.fadePow = 1.1; o.drag = 3;
        for (let k = 0; k < n; k++) {
          const ang = R() * 6.283, rr = 0.15 + R() * 0.45;
          const c = Math.cos(ang) * rr, sn = Math.sin(ang) * rr;
          this.local(PORT_F - 0.3 - R() * 0.5, c, PORT_U + sn * 0.7);
          const back = 4 + R() * 5;
          P.spawn(this.ox - vx * wdt * R(), this.oy - vy * wdt * R(), this.oz - vz * wdt * R(),
            vx * 0.55 - this.fx * back + (this.rx * c + this.ux * sn) * 3, vy * 0.55 - this.fy * back + (this.ry * c + this.uy * sn) * 3, vz * 0.55 - this.fz * back + (this.rz * c + this.uz * sn) * 3,
            0.12 + R() * 0.12, 0.02, 0.01, 0.9 + T.bright[0] * 0.5, 0.9 + T.bright[1] * 0.5, 0.9 + T.bright[2] * 0.5, 0.65, BSP.streak, MODE.stretch);
        }
        P.reset();
      }
    }
  }

  // turn the exhaust's strips to face another camera, at the same moment (player two's half of the screen)
  face(camX: number, camY: number, camZ: number, gain: number): void {
    this.trails.build(camX, camY, camZ, this.time, gain);
  }

  end(gain: number, pxAngle: number, camX: number, camY: number, camZ: number): void {
    this.parts.reset();
    this.parts.flush(gain, pxAngle);
    this.flames.end(this.time, gain);
    this.trails.build(camX, camY, camZ, this.time, gain);
  }
}
