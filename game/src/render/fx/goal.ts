// The goal: the payoff moment, built to be read from the scorer's own camera and from the far end.
//
// Measured against the reference's goal (reference/capture/night/s12_goal_try5, notes/GOAL-NIGHT.md): one white-hot
// cloud that whites out the middle of the goal mouth through the slow motion, with an amber glow round it and the
// goal lit orange from inside; fiery streaks thrown out over the pitch, low and wide as much as high, each leaving a
// line of hanging sparks; thin white rays; cream puffs of debris and small red-hot balls tumbling out and falling;
// fine embers through the air; white smoke left hanging in the mouth after the cloud has gone. The same warm blast
// for both teams, as the reference's is: the team's colour is on the boards and the interface.

import * as THREE from 'three';
import { ARENA } from '../../sim/consts.ts';
import type { Shocks, TeamColors } from './blast.ts';
import { Chunks } from './chunks.ts';
import { GAIN, HIT, MODE, pitchDistance, type Particles, type SunUniforms } from './particles.ts';
import { Ribbons, type Glows } from './sprites.ts';
import { SPR } from './textures.ts';

const MAX_COMETS = 26;
const MAX_PUFFS = 70;
const MAX_BALLS = 80;
const LAST = 5.2; // seconds the blast is looked after
// the blast's own colours: white heat, amber, fire orange, red-hot, cream smoke
const AMBER = [1.0, 0.56, 0.2];
const FIRE = [1.0, 0.3, 0.05];
const GOLD = [1.0, 0.62, 0.16];
const REDHOT = [0.78, 0.16, 0.05];
const CREAM = [0.93, 0.89, 0.8];

export class GoalBlast {
  readonly light: THREE.PointLight;
  readonly trails: Ribbons;
  readonly chunks: Chunks; // cream puffs
  readonly balls: Chunks; // small red-hot balls
  amount = 1; // share of the particles to throw (less on the low tier)
  private start = -1e6;
  private x = 0; private y = 0; private z = 0; private dz = 1;
  private cp = new Float32Array(MAX_COMETS * 3);
  private cv = new Float32Array(MAX_COMETS * 3);
  private cl = new Float32Array(MAX_COMETS * 3); // age, life, distance since the last dot
  private rnd: () => number;
  private parts: Particles;
  private dim = 1; // how far over white the cloud goes, for this viewer
  private aimed = true; // the sparks thrown at the viewer go on the first frame the blast is drawn

  constructor(parts: Particles, _shocks: Shocks, rnd: () => number, sun?: SunUniforms) {
    this.parts = parts;
    this.rnd = rnd;
    this.light = new THREE.PointLight('#ffffff', 0, 150, 1.1);
    this.light.position.set(0, 6, 0);
    this.trails = new Ribbons(MAX_COMETS, 22);
    for (let i = 0; i < MAX_COMETS; i++) {
      this.trails.width[i] = 0.38;
      this.trails.life[i] = 0.42;
      this.trails.core[i] = 0.7;
      this.trails.every[i] = 1 / 50;
    }
    this.chunks = new Chunks(MAX_PUFFS, sun, 'puff', 0.6);
    this.balls = new Chunks(MAX_BALLS, sun, 'ball', 1.0);
    this.cl.fill(0);
  }

  clear(): void {
    this.start = -1e6;
    this.cl.fill(0);
    this.light.intensity = 0;
    this.trails.clear();
    this.chunks.clear();
    this.balls.clear();
  }

  // centre in metres; dz = +1 or -1, the way out of the goal into the pitch. `inGoal` false: in the open, for
  // the modes that score without a goal. (The team's colours are not used: the blast is the same for both.)
  trigger(time: number, x: number, y: number, z: number, dz: number, _col: TeamColors, inGoal = true): void {
    const P = this.parts, o = P.reset(), R = this.rnd;
    const q = this.amount;
    this.start = time;
    this.dz = dz;
    this.aimed = false;
    y = Math.max(2.6, inGoal ? Math.min(y, 3.6) : y);
    // the ball is already inside the goal: the blast bursts in the goal's mouth, where it has room to fly
    const line = ARENA.halfY * 0.5 - 1.2;
    if (inGoal && z * dz < -line) z = -dz * line;
    // (and nearer the middle of the mouth than the ball was, so the cloud fills it)
    if (inGoal) x *= 0.5;
    this.x = x; this.y = y; this.z = z;
    this.light.color.setRGB(1, 0.36, 0.08);
    this.light.position.set(x, y + 1, z - dz * 1.5);
    this.trails.clear();
    this.chunks.clear();
    this.balls.clear();
    // a throw out of the mouth into the pitch: sideways share cx, share into the pitch cz, for an angle round the half circle
    const half = (a: number): number => (Math.abs(Math.sin(a)) * 0.82 + 0.18) * dz;

    // (the cloud and its fire are thrown on the first frame the blast is drawn, when the viewer's distance is known)

    // cream puffs of debris: lumps that tumble out of the cloud and fall, most within twenty metres of the goal
    const np = Math.min(MAX_PUFFS, Math.round(18 * q));
    for (let i = 0; i < np; i++) {
      const a = R() * Math.PI, e = 0.05 + R() * 1.0;
      const size = 0.22 + R() * R() * 0.3;
      const sp = (6 + R() * 16) * (1.25 - size * 0.5);
      const k = 0.9 + R() * 0.1;
      this.chunks.add(x + (R() - 0.5) * 8, 1.0 + R() * 4.4, z + dz * (0.4 + R() * 1.2), Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 3, half(a) * Math.cos(e) * sp,
        size, 1.1 + R() * 0.7, CREAM[0] * k, CREAM[1] * k, CREAM[2] * k);
    }
    // and small red-hot balls, thrown a little harder
    const nb = Math.min(MAX_BALLS, Math.round(26 * q));
    for (let i = 0; i < nb; i++) {
      const a = R() * Math.PI, e = R() * 1.1 - 0.05;
      const size = 0.08 + R() * 0.07;
      const sp = 7 + R() * 20;
      const c = i % 4 === 0 ? FIRE : REDHOT;
      this.balls.add(x + (R() - 0.5) * 8, 1.0 + R() * 4.4, z + dz * (0.3 + R()), Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 3, half(a) * Math.cos(e) * sp,
        size, 0.9 + R() * 0.7, c[0], c[1], c[2]);
    }

    // thin white rays shot straight out of the cloud
    P.reset();
    o.additive = 1; o.stretch = 0.09; o.heat = 0.5; o.drag = 0.4; o.fadePow = 1.5; o.hit = HIT.end;
    const nr = Math.round(40 * q);
    for (let i = 0; i < nr; i++) {
      const a = R() * Math.PI * 2, e = Math.asin(Math.min(0.98, R() * 1.3 - 0.3)), sp = 80 + R() * 70;
      P.spawn(x + (R() - 0.5) * 4, y + (R() - 0.5) * 2, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp, half(a) * Math.cos(e) * sp,
        0.3 + R() * 0.35, 0.07, 0.03, 1.8, 1.8, 1.8, 0.8, SPR.spark, MODE.stretch);
    }

    // sparks: fast and hot, thrown out over the pitch, skittering off whatever they meet
    P.reset();
    o.additive = 0.85; o.stretch = 0.04; o.heat = 1; o.drag = 1.4; o.gravity = 8; o.fadePow = 1.2; o.hit = HIT.bounce; o.bounce = 0.45;
    const ns = Math.round(260 * q);
    for (let i = 0; i < ns; i++) {
      const a = R() * Math.PI * 2, e = Math.asin(R() * 0.95), sp = 16 + R() * R() * 64;
      const c = i % 3 === 0 ? AMBER : FIRE, k = 1.5;
      P.spawn(x + (R() - 0.5) * 9, y + (R() - 0.5) * 3, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp * 0.75 + 3, half(a) * Math.cos(e) * sp,
        0.7 + R() * 1.1, 0.1 + R() * 0.08, 0.03, c[0] * k, c[1] * k, c[2] * k, 1, SPR.spark, MODE.stretch);
    }

    // small cream bits that flutter down round the goal and lie where they land
    P.reset();
    o.additive = 0; o.gravity = 6; o.drag = 1.1; o.hit = HIT.end; o.fadePow = 0.6;
    const nc = Math.round(36 * q);
    for (let i = 0; i < nc; i++) {
      const a = R() * Math.PI * 2, e = Math.asin(0.15 + R() * 0.8), sp = 7 + R() * 14;
      o.ax = R() - 0.5; o.ay = R() - 0.5; o.az = R() - 0.5;
      o.rot = R() * 6.28; o.spin = (R() - 0.5) * 10;
      o.delay = R() * 0.08;
      const s = 0.16 + R() * 0.14, k = 0.85 + R() * 0.15;
      P.spawn(x + (R() - 0.5) * 7, y + (R() - 0.3) * 2, z + dz * R() * 1.5, Math.cos(a) * Math.cos(e) * sp * 0.8, Math.sin(e) * sp, half(a) * Math.cos(e) * sp,
        1.0 + R() * 0.8, s * 0.7, s * 0.7, CREAM[0] * k, CREAM[1] * k, CREAM[2] * k, 1, SPR.chunkA + (i % 2), MODE.tumble);
    }

    // fine embers: thrown hard, stopped by the air, left hanging and drifting through the end of the pitch
    P.reset();
    o.additive = 0.9; o.drag = 2.0; o.gravity = -0.3; o.turb = 1.6; o.fadeIn = 0.03; o.fadePow = 1.1; o.heat = 0.9; o.hit = HIT.end;
    const ne = Math.round(380 * q);
    for (let i = 0; i < ne; i++) {
      const a = R() * Math.PI * 2, e = Math.asin(R() * 0.96), sp = 10 + R() * 60;
      const c = i % 4 === 0 ? AMBER : FIRE, k = 1.6;
      o.rot = R() * 6.28;
      P.spawn(x + (R() - 0.5) * 10, y + (R() - 0.5) * 4, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp * 0.6, half(a) * Math.cos(e) * sp,
        1.3 + R() * 2.0, 0.12 + R() * 0.12, 0.05, c[0] * k, c[1] * k, c[2] * k, 1, SPR.ember);
    }
    // and embers already through the air at that end, round the cars and in front of the camera
    o.drag = 0.8; o.gravity = -0.2; o.turb = 1.2; o.fadeIn = 0.1; o.heat = 0.6;
    const na = Math.round(170 * q);
    for (let i = 0; i < na; i++) {
      const a = R() * Math.PI, rad = 6 + R() * 40;
      const c = Math.cos(a), sn = (Math.sin(a) * 0.9 + 0.1) * dz;
      const ex = x + c * rad, ey = 0.3 + R() * R() * 12, ez = z + sn * rad;
      if (pitchDistance(ex, ey, ez) < 0.6) continue;
      o.rot = R() * 6.28; o.delay = rad / 110;
      const col = i % 4 === 0 ? AMBER : FIRE, k = 1.5;
      P.spawn(ex, ey, ez, c * (2 + R() * 6), (R() - 0.3) * 3, sn * (2 + R() * 6),
        1.1 + R() * 2, 0.1 + R() * 0.12, 0.04, col[0] * k, col[1] * k, col[2] * k, 0.9, SPR.ember);
    }

    // white smoke, left hanging in the mouth as the cloud goes: lit by the scene, never brighter than it
    P.reset();
    o.additive = 0; o.drag = 2.2; o.gravity = -0.7; o.soft = 0.3; o.fadeIn = 0.1; o.ease = 2.2; o.fadePow = 1.4; o.turb = 0.7; o.hit = HIT.end;
    const nm = Math.round(26 * q);
    for (let i = 0; i < nm; i++) {
      const a = R() * Math.PI * 2, sp = 3 + R() * 12;
      o.rot = R() * 6.28; o.spin = (R() - 0.5) * 0.6; o.delay = 0.12 + R() * 0.3;
      const k = 0.85 + R() * 0.15;
      P.spawn(x + (R() - 0.5) * 8, 0.8 + R() * 4.5, z + dz * (0.5 + R() * 2), Math.cos(a) * sp, 1 + R() * 4, half(a) * sp,
        2.0 + R() * 1.2, 3.2, 8 + R() * 5, k, k * 0.98, k * 0.95, 0.5, SPR.smokeA + (i % 3));
    }

    // streaks: fiery tracers thrown out of the cloud, mostly low and wide, a few high, some toward the camera
    const ncm = Math.round(MAX_COMETS * (q < 1 ? 0.6 : 1));
    for (let i = 0; i < MAX_COMETS; i++) {
      if (i >= ncm) { this.cl[i * 3 + 1] = 0; continue; }
      const a = ((i + R() * 0.8) / ncm) * Math.PI, e = -0.04 + R() * R() * 0.9, sp = 42 + R() * 30;
      this.cp[i * 3] = x + (R() - 0.5) * 8; this.cp[i * 3 + 1] = y + (R() - 0.5) * 2.5; this.cp[i * 3 + 2] = z + dz * 0.5;
      this.cv[i * 3] = Math.cos(a) * Math.cos(e) * sp; this.cv[i * 3 + 1] = Math.sin(e) * sp; this.cv[i * 3 + 2] = half(a) * Math.cos(e) * sp;
      this.cl[i * 3] = -R() * 0.05; this.cl[i * 3 + 1] = 0.9 + R() * 0.8; this.cl[i * 3 + 2] = 0;
      const tr = this.trails;
      tr.color[i * 3] = 1.35; tr.color[i * 3 + 1] = 0.66; tr.color[i * 3 + 2] = 0.12;
      tr.tail[i * 3] = 0.75; tr.tail[i * 3 + 1] = 0.14; tr.tail[i * 3 + 2] = 0.02;
    }
    P.reset();
  }

  // turn the streaks' trails to face another camera, at the same moment (player two's half of the screen)
  face(cam: THREE.Vector3, time: number): void {
    this.trails.build(cam.x, cam.y, cam.z, time, GAIN);
  }

  // dt in effect seconds; cam for how close the viewer is; glows face the camera, pools lie on the grass
  update(time: number, dt: number, cam: THREE.Vector3, glows: Glows, pools: Glows): void {
    const t = time - this.start;
    const P = this.parts, o = P.o, R = this.rnd;
    if (t < 0 || t > LAST) {
      this.light.intensity = 0;
      this.chunks.update(dt, this.x, this.y, this.z, AMBER[0], AMBER[1], AMBER[2], 0);
      this.balls.update(dt, this.x, this.y, this.z, AMBER[0], AMBER[1], AMBER[2], 0);
      this.trails.build(cam.x, cam.y, cam.z, time, GAIN);
      return;
    }
    const dist = Math.hypot(cam.x - this.x, cam.y - this.y, cam.z - this.z);
    // a little gentler for a viewer who is right there
    const near = 0.45 + 0.55 * Math.min(1, Math.max(0, (dist - 6) / 30));
    const rise = Math.min(1, t * 40);
    // a camera inside the cloud would see nothing but white for a second: it thins round a viewer who is in it
    const inside = 0.3 + 0.7 * Math.min(1, Math.max(0, (dist - 5) / 12));

    const hold = t < 0.4 ? 1 : Math.exp(-(t - 0.4) * 5.5);
    if (!this.aimed) {
      // the cloud and its fire. A viewer close in, with the cloud filling the screen, gets it less far over white,
      // so its glow spreads from the cloud rather than washing out the car in front of it
      {
        const x = this.x, y = this.y, z = this.z, dz = this.dz, q = this.amount;
        const half = (a: number): number => (Math.abs(Math.sin(a)) * 0.82 + 0.18) * dz;
        const cd = Math.hypot(cam.x - x, cam.y - y, cam.z - z);
        const dim = Math.min(1, Math.max(0.62, (cd - 8) / 22 + 0.62));
        this.dim = dim;
        P.reset();
        // the cloud: white-hot billows that fill the middle of the mouth, roll outwards a little and cool to cream
        // (packed and slow, so the cloud keeps a clear edge rather than fogging the turf in front of it)
        // (pulled toward the camera only a little: the cloud must stay behind a car in front of the goal, not cover it)
        o.drag = 5.5; o.gravity = -0.8; o.fadeIn = 0.02; o.ease = 3; o.fadePow = 2.4; o.turb = 0.4; o.hit = HIT.pass; o.pull = 0.08;
        const nh = Math.round(32 * Math.max(0.6, q));
        for (let i = 0; i < nh; i++) {
          const a = R() * Math.PI * 2, e = (R() - 0.3) * 1.4, sp = 3 + R() * 8;
          o.rot = R() * 6.28; o.spin = (R() - 0.5) * 1.5;
          o.additive = 0.6; o.heat = 0.4;
          const k = (1.25 + R() * 0.3) * dim;
          P.spawn(x + (R() - 0.5) * 10, y + (R() - 0.35) * 5, z + dz * R() * 1.5, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp * 0.8, half(a) * Math.cos(e) * sp * 0.35,
            0.85 + R() * 0.45, 5, 11 + R() * 4, k, k, k * 0.96, 0.92, SPR.smokeA + (i % 3));
        }
        // fire round the cloud's edge: amber and orange, burning out fast
        P.reset();
        // (a saturated orange-red fireball round the white core, filling the mouth's sides and roof; kept near white, not
        // over it, so it stays orange through the tone curve)
        o.drag = 3.2; o.gravity = -1.2; o.fadeIn = 0.03; o.ease = 2.4; o.fadePow = 1.5; o.turb = 0.6; o.hit = HIT.pass; o.pull = 0.05;
        const nf = Math.round(40 * Math.max(0.6, q));
        for (let i = 0; i < nf; i++) {
          // round the edge of the cloud: an angle round the mouth, mostly to the sides and over the top
          const a = (i / nf) * Math.PI * 2 + R() * 0.3, ring = 6.5 + R() * 3;
          const ox = Math.cos(a) * ring, oy = Math.max(-1.6, Math.sin(a) * ring * 0.6);
          const sp = 6 + R() * 12;
          o.rot = R() * 6.28; o.spin = (R() - 0.5) * 2;
          // (mostly covering, so it reads orange-red over the bright stands rather than adding up to peach)
          o.additive = 0.3; o.heat = 0.1;
          const c = i % 3 === 0 ? AMBER : FIRE, k = (1.15 + R() * 0.35) * (0.6 + 0.4 * dim);
          P.spawn(x + ox, y + 0.6 + oy, z + dz * R() * 0.8, Math.cos(a) * sp, Math.sin(a) * sp * 0.6 + 1, dz * (0.5 + R() * 1.5),
            0.7 + R() * 0.5, 3, 7 + R() * 3, c[0] * k, c[1] * k, c[2] * k, 0.8, SPR.smokeA + (i % 3));
        }
      }
      // hot sparks raining down the turf toward whoever is watching: thrown in arcs that land between the goal and the
      // camera, spread to both sides of it, and skip on along the turf
      this.aimed = true;
      P.reset();
      o.additive = 0.95; o.stretch = 0.06; o.heat = 1; o.drag = 0.3; o.gravity = 9; o.fadePow = 1.1; o.hit = HIT.bounce; o.bounce = 0.4;
      const n = Math.round(160 * this.amount);
      for (let i = 0; i < n; i++) {
        const f = 0.45 + R() * 0.55, side = (R() - 0.5) * 16;
        // where it lands: part way to the camera, off to one side or the other
        const dx = cam.x - this.x, dz2 = cam.z - this.z, dl = Math.max(1e-3, Math.hypot(dx, dz2));
        const tx = this.x + dx * f - (dz2 / dl) * side, tz = this.z + dz2 * f + (dx / dl) * side;
        const T = 0.45 + R() * 0.4;
        const sx = this.x + (R() - 0.5) * 6, sy = this.y + (R() - 0.3) * 3, sz = this.z;
        const c = i % 3 === 0 ? FIRE : GOLD, k = 1.7;
        P.spawn(sx, sy, sz, (tx - sx) / T, (0.2 - sy) / T + 4.5 * T, (tz - sz) / T,
          T + 0.25 + R() * 0.5, 0.26 + R() * 0.16, 0.08, c[0] * k, c[1] * k, c[2] * k, 1, SPR.spark, MODE.stretch);
      }
      P.reset();
    }
    // the light: a hard flash, then the goal glowing orange from inside through the slow motion
    this.light.intensity = (34 * Math.exp(-t * 10) + 30 * hold * Math.min(1, t * 12) + 4 * Math.exp(-t * 1.5)) * (0.6 + 0.4 * near);

    // the white-hot cloud: full through the slow motion (about 0.45 s of game time), gone by about 0.9 s
    const swell = 1 - Math.exp(-t * 12);
    glows.add(this.x, this.y + 0.6, this.z, 10 + 5 * swell, 2.3 * this.dim, 2.25 * this.dim, 2.15 * this.dim, hold * rise * inside, SPR.disc, 0.95, 0, 0.95, 1.6);
    glows.add(this.x, this.y + 0.6, this.z, 22 + 8 * swell, 1.15 * this.dim, 0.85 * this.dim, 0.5 * this.dim, hold * rise * 0.6 * inside, SPR.glow, 0.95, 0, 0.9, 1.6);
    // an amber glow round it that floods the mouth
    for (let k = 0; k < 7; k++) {
      // the fireball's orange-red rim: glows round the white core, to its sides and over it, none on it
      const a = (k / 6) * Math.PI, r = 8 + 2 * swell;
      glows.add(this.x + Math.cos(a) * r, this.y + 0.4 + Math.sin(a) * r * 0.55, this.z, 13 + 4 * swell, FIRE[0] * 1.3, FIRE[1] * 1.3, FIRE[2] * 1.3,
        (0.38 * hold + 0.06 * Math.exp(-t * 2)) * near * rise, SPR.glow, 0.85, 0, 1, 2);
    }
    // the first flash and its rays over the whole picture
    const flash = Math.exp(-t * 14);
    glows.add(this.x, this.y, this.z, 20, 1.8, 1.5, 1.1, flash * 0.5 * near, SPR.glow, 0.9, 0, 1, 2);
    glows.add(this.x, this.y, this.z, 60, 1.3, 0.55, 0.15, Math.exp(-t * 5) * 0.45 * near, SPR.burst, 0.75, 0.4, 1, 2);
    // light pooled on the turf in front of the mouth
    pools.addFlat(this.x, 0.05, this.z + this.dz * 3, 26, AMBER[0], AMBER[1], AMBER[2], (0.7 * hold + 0.3 * Math.exp(-t * 2)) * 0.1, SPR.disc, 0, 1, 0, 0.5);

    // the debris, lit by the cloud while it lasts
    const lit = 2.2 * hold + 0.3 * Math.exp(-t * 2);
    this.chunks.update(dt, this.x, this.y, this.z, AMBER[0], AMBER[1], AMBER[2], lit);
    this.balls.update(dt, this.x, this.y, this.z, AMBER[0], AMBER[1], AMBER[2], lit);

    // streaks: fly on a fiery trail, leave a line of hanging sparks, burst at the end or on whatever they meet
    const tr = this.trails;
    for (let i = 0; i < MAX_COMETS; i++) {
      const life = this.cl[i * 3 + 1];
      if (life <= 0) continue;
      let age = this.cl[i * 3];
      age += dt;
      this.cl[i * 3] = age;
      if (age < 0) continue;
      const px = this.cp[i * 3], py = this.cp[i * 3 + 1], pz = this.cp[i * 3 + 2];
      const k = Math.exp(-1.5 * dt);
      const vx = this.cv[i * 3] * k, vy = (this.cv[i * 3 + 1] - 12 * dt) * k, vz = this.cv[i * 3 + 2] * k;
      const nx = px + vx * dt, ny = py + vy * dt, nz = pz + vz * dt;
      this.cv[i * 3] = vx; this.cv[i * 3 + 1] = vy; this.cv[i * 3 + 2] = vz;
      const k01 = age / life;
      const struck = dt > 0 && pitchDistance(nx, ny, nz) < 0.3;
      const hx = struck ? px : nx, hy = struck ? py : ny, hz = struck ? pz : nz;
      this.cp[i * 3] = hx; this.cp[i * 3 + 1] = hy; this.cp[i * 3 + 2] = hz;
      const done = age >= life || struck;
      tr.feed(i, hx, hy, hz, done ? 0 : 1, time);
      glows.add(hx, hy, hz, 1.3, 1.9, 1.25, 0.45, 0.9 * (1 - k01 * 0.5), SPR.flare, 0.9, age * 5 + i, 1, 0);
      glows.add(hx, hy, hz, 2.8, GOLD[0] * 1.2, GOLD[1] * 1.2, GOLD[2] * 1.2, 0.45, SPR.glow, 0.6, 0, 1, 0);
      // a dot every metre and a half, left hanging where the streak passed: lines of sparks across the picture
      let gone = this.cl[i * 3 + 2] + Math.hypot(hx - px, hy - py, hz - pz);
      if (gone > 1.5) {
        P.reset();
        o.additive = 0.95; o.drag = 3; o.gravity = 0.6; o.heat = 0.7; o.fadePow = 1.2; o.hit = HIT.end; o.turb = 0.15;
        while (gone > 1.5) {
          gone -= 1.5;
          const f = gone / Math.max(1e-4, Math.hypot(hx - px, hy - py, hz - pz));
          P.spawn(hx - (hx - px) * f, hy - (hy - py) * f, hz - (hz - pz) * f, vx * 0.03, vy * 0.03, vz * 0.03, 0.5 + R() * 0.6, 0.16, 0.08,
            AMBER[0] * 1.8, AMBER[1] * 1.8, AMBER[2] * 1.8, 1, SPR.ember);
        }
      }
      this.cl[i * 3 + 2] = gone;
      if (done) {
        this.cl[i * 3 + 1] = 0;
        P.reset();
        o.additive = 0.85; o.drag = 2.5; o.gravity = 5; o.heat = 1; o.stretch = 0.04; o.fadePow = 1.4; o.hit = HIT.bounce; o.bounce = 0.4;
        for (let j = 0; j < 14; j++) {
          const a = R() * Math.PI * 2, e = Math.asin(R() * 2 - 1), sp = 4 + R() * 10;
          P.spawn(hx, hy, hz, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp, Math.sin(a) * Math.cos(e) * sp, 0.3 + R() * 0.4, 0.07, 0.02,
            FIRE[0] * 1.6, FIRE[1] * 1.6, FIRE[2] * 1.6, 1, SPR.spark, MODE.stretch);
        }
        P.reset();
        o.additive = 0.85; o.ease = 3; o.rot = R() * 6; o.hit = HIT.pass; o.pull = 0.3;
        P.spawn(hx, hy, hz, 0, 0, 0, 0.22, 0.7, 2.6, 1.8, 1.5, 1.1, 0.5, SPR.flare);
      }
    }
    tr.build(cam.x, cam.y, cam.z, time, GAIN);
    P.reset();
  }
}
