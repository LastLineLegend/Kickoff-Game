// Visual effects: the boost (fx/boost.ts: flames, exhaust, sparks, supersonic), supersonic wheel lines, tyre dust and turf, the first jump's dust,
// the ball's glow, trail and ground marker, boost pads, hits, scrapes, bumps, demolitions and the goal blast.
//
// Everything is pooled and created once in init(); every shader is drawn from the first frame on (hidden
// when idle), so nothing compiles in the middle of play. World effects run on their own clock, which
// follows the game's slow motion and replay speed.
//
// Colours are scene light, like the rest of the picture (see fxOut in fx/particles.ts): what is lit (dust,
// smoke, debris) stays at or under 1 and dims in the roof's shadow; what glows is written around 1 and drawn
// GAIN times brighter, so the glow pass picks it up. Light that must hold its hue against the bright pitch
// partly covers what is behind it (`additive` below 1) rather than only adding to it.
// Particles do not pass through the pitch: see fx/particles.ts.

import * as THREE from 'three';
import { arenaDistance, arenaCourt } from '../sim/arena.ts';
import type { Car } from '../sim/car.ts';
import { goalsOpen } from '../sim/play.ts';
import { ARENA, BALL } from '../sim/consts.ts';
import type { M3, V3 } from '../sim/vec.ts';
import type { WorldEvent } from '../sim/world.ts';
import type { Game } from '../game/game.ts';
import type { MatchEvent } from '../game/match.ts';
import type { CarEvent, Subsystem } from '../game/systems.ts';
import { Shocks, type TeamColors } from './fx/blast.ts';
import { Boost, type GasPort } from './fx/boost.ts';
import { GoalBlast } from './fx/goal.ts';
import { BallMarker } from './fx/marker.ts';
import { PadVisuals } from './fx/pads.ts';
import { GAIN, HIT, MODE, Particles } from './fx/particles.ts';
import { Glows, Ribbons } from './fx/sprites.ts';
import { Skids } from './fx/skids.ts';
import { SPR, makeAtlas, makeNoiseTexture, prepareAtlas, rng } from './fx/textures.ts';
import { prepareBoostAtlas } from './fx/boostatlas.ts';
import { TRAIL } from './ball.ts';
import { breathe } from './warm.ts';

// the effects' generated pictures, made a piece at a time before the effects start (so loading never freezes the page)
export async function prepareEffects(): Promise<void> {
  await prepareAtlas(() => breathe());
  await prepareBoostAtlas(() => breathe());
}
import { HEAT } from './fx/heat.ts';

const MAX_CARS = 8;
const S = 0.5; // simulation units -> metres
// Is this spot (metres) on or just over the turf? The turf is the flat floor only: where the walls' curve starts it
// is metal, which throws sparks and no clippings.
const onTurf = (x: number, y: number, z: number): boolean => // (the neon arena has none)
  arenaCourt() === null && y < 3 && arenaDistance(x / S, z / S, ARENA.filletFloor) > ARENA.filletFloor - 1e-4;
const BALL_R = BALL.radius * S; // the normal ball's; `big` below is how many times that this match's ball is
// ribbons: two wheel trails per car, then the ball's
const BALL_RIBBON = MAX_CARS * 2;
// then four per car: a dodge's wisps, one from each corner of the body
const WISP = BALL_RIBBON + 1;
const WHITE = [0.85, 0.92, 1.0];
const K_FLIP_T = 0.65; // the dodge's spin time (sim/consts.ts FLIP_TORQUE_TIME)

type Palette = TeamColors & { flameA: readonly number[]; flameB: readonly number[]; trail: readonly number[] };
// team 0 burns electric blue into violet, team 1 a hot orange into crimson: both read against grass and sky,
// and neither is the amber of the boost pads
const TEAM: Palette[] = [
  { main: [0.08, 0.4, 1.0], bright: [0.45, 0.8, 1.0], deep: [0.08, 0.2, 0.9], flameA: [0.0, 0.34, 1.0], flameB: [0.3, 0.08, 0.95], trail: [0.03, 0.42, 1.0] },
  { main: [1.0, 0.38, 0.03], bright: [1.0, 0.7, 0.28], deep: [0.9, 0.17, 0.03], flameA: [1.0, 0.4, 0.02], flameB: [0.95, 0.05, 0.1], trail: [1.0, 0.36, 0.02] },
];
const DUST = [0.74, 0.78, 0.68];
const SOIL = [0.2, 0.14, 0.08];
const FIRE = [1.0, 0.7, 0.4];
const SPARK = [1.5, 1.0, 0.45]; // hot metal

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export class Effects implements Subsystem {
  private ready = false;
  private root = new THREE.Group();
  private parts!: Particles;
  private glows!: Glows;
  private pools!: Glows; // light lying on the grass, drawn under everything else
  private ribbons!: Ribbons;
  private skids!: Skids; // tyre marks on the turf
  private boost!: Boost;
  private marker!: BallMarker;
  private pads!: PadVisuals;
  private shocks!: Shocks;
  // the far ball's white outline (our earlier game): a white shell seen from inside, just bigger than the
  // ball, so only a rim shows round it; about 1.7 px thick at 1080p, fading in from 16 m to 34 m away
  private outline!: THREE.Mesh;
  outlineOff = false; // (for before/after stills)
  private flashes: { x: number; y: number; z: number; nx: number; ny: number; nz: number; t0: number }[] = []; // jump pushes' warm flashes
  private goal!: GoalBlast;
  private rnd = rng(20261122);
  private time = 0; // effect clock, seconds
  private q = 1; // share of the smaller particles to throw: less on the low tier

  // per car
  private surge = new Float32Array(MAX_CARS); // 0..1, eased: how supersonic the car is
  private acc = new Float32Array(MAX_CARS * 6); // emitters: sparks, scrape, slide left, slide right, streaks, soil
  private lastImpact = new Float32Array(MAX_CARS).fill(-10);
  private seed = new Float32Array(MAX_CARS * 2);

  // ball
  private ballAcc = 0;
  private lastBall = new Float32Array(3);
  private lastBounce = -10;
  // a short flash of light for explosions that are not goals
  private aux = { t: -10, x: 0, y: 0, z: 0, r: 1, g: 1, b: 1, i: 0 };

  // scratch pose: position, forward, right, up (metres, render axes) and a result point
  private px = 0; private py = 0; private pz = 0;
  private fx = 0; private fy = 0; private fz = 1;
  private rx = 1; private ry = 0; private rz = 0;
  private ux = 0; private uy = 1; private uz = 0;
  private ox = 0; private oy = 0; private oz = 0;

  init(game: Game): void {
    const B = game.bundle;
    const atlas = makeAtlas();
    const noise = makeNoiseTexture();
    this.parts = new Particles(atlas, 8192, B.sunMask?.uniforms);
    this.glows = new Glows(atlas, 320, 9);
    this.pools = new Glows(atlas, 96, 2, true);
    this.ribbons = new Ribbons(WISP + MAX_CARS * 4, 30);
    this.skids = new Skids(MAX_CARS * 2);
    this.boost = new Boost(noise, MAX_CARS, B.sunMask?.uniforms);
    this.marker = new BallMarker();
    this.pads = new PadVisuals(noise, game.world.pads, B);
    this.shocks = new Shocks();
    this.goal = new GoalBlast(this.parts, this.shocks, this.rnd, B.sunMask?.uniforms);
    for (let i = 0; i < MAX_CARS * 2; i++) this.seed[i] = this.rnd() * 10;
    const rb = this.ribbons;
    for (let i = 0; i < MAX_CARS * 2; i++) {
      // rear wheels at supersonic: a hair-thin hot line
      rb.width[i] = 0.05;
      rb.life[i] = 0.14;
      rb.core[i] = 1.2;
      rb.every[i] = 1 / 70;
    }
    rb.width[BALL_RIBBON] = BALL_R * 1.4;
    for (let i = 0; i < MAX_CARS * 4; i++) {
      // a dodge's wisps (the reference, 2026-11-24 capture): hair-thin pale lines trailing several car lengths
      rb.width[WISP + i] = 0.013;
      rb.life[WISP + i] = 0.45;
      rb.every[WISP + i] = 1 / 60;
      rb.core[WISP + i] = 0;
      rb.color[(WISP + i) * 3] = 0.95; rb.color[(WISP + i) * 3 + 1] = 0.97; rb.color[(WISP + i) * 3 + 2] = 1.0;
      rb.tail[(WISP + i) * 3] = 0.7; rb.tail[(WISP + i) * 3 + 1] = 0.78; rb.tail[(WISP + i) * 3 + 2] = 0.9;
    }

    this.outline = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R, 48, 32),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: true, toneMapped: false }),
    );
    this.outline.name = 'ballOutline';
    this.outline.renderOrder = -1;
    this.outline.frustumCulled = false;
    this.outline.visible = false;
    this.root.add(this.outline);
    this.root.name = 'effects';
    this.pads.group.name = 'boost-pads';
    this.root.add(
      this.pads.group, this.skids.mesh, this.pools.mesh, this.marker.mesh, this.marker.line, this.shocks.rings, this.ribbons.mesh,
      this.goal.chunks.mesh, this.goal.balls.mesh, this.goal.trails.mesh, ...this.boost.objects, this.parts.mesh, this.glows.mesh, this.goal.light,
    );
    B.scene.add(this.root);
    this.ready = true;
    this.onReset(game);
    // (every program is built behind the loading cover, in the background, for what it is drawn into: render/warm.ts)
  }

  onReset(game: Game): void {
    if (!this.ready) return;
    this.clearLive();
    this.boost.reset();
    this.surge.fill(0);
    this.acc.fill(0);
    this.lastImpact.fill(-10);
    this.pads.place(game.world.pads);
    this.pads.reset();
    const bp = game.world.ball.pos;
    this.lastBall[0] = bp.x * S; this.lastBall[1] = bp.z * S; this.lastBall[2] = bp.y * S;
  }

  // free play's reset: the car and ball jump; trails and particles from the old place go (the flame relights if the
  // boost is still held)
  onTeleport(game: Game): void {
    if (!this.ready) return;
    this.clearLive();
    this.boost.reset();
    this.surge.fill(0);
    const bp = game.world.ball.pos;
    this.lastBall[0] = bp.x * S; this.lastBall[1] = bp.z * S; this.lastBall[2] = bp.y * S;
  }

  private clearLive(): void {
    this.flashes.length = 0;
    HEAT.clear();
    this.parts.clear();
    this.ribbons.clear();
    this.skids.clear();
    this.boost.clear();
    this.shocks.clear();
    this.goal.clear();
    this.aux.t = -10;
  }

  // ---- poses ----
  private setPose(pos: V3, m: M3): void {
    this.px = pos.x * S; this.py = pos.z * S; this.pz = pos.y * S;
    this.fx = m[0]; this.fy = m[6]; this.fz = m[3];
    this.rx = m[1]; this.ry = m[7]; this.rz = m[4];
    this.ux = m[2]; this.uy = m[8]; this.uz = m[5];
  }
  // a point given in the car's own frame (metres forward, right, up) -> ox, oy, oz
  private local(f: number, r: number, u: number): void {
    this.ox = this.px + this.fx * f + this.rx * r + this.ux * u;
    this.oy = this.py + this.fy * f + this.ry * r + this.uy * u;
    this.oz = this.pz + this.fz * f + this.rz * r + this.uz * u;
  }
  private count(slot: number, perSecond: number, dt: number): number {
    const a = this.acc[slot] + perSecond * dt;
    const n = Math.floor(a);
    this.acc[slot] = a - n;
    return n;
  }
  // the part of the car's box that is deepest into a surface with this normal -> ox, oy, oz (pose = the box's centre)
  private deepest(car: Car, nx: number, ny: number, nz: number): void {
    const he = car.halfExtents;
    const df = this.fx * nx + this.fy * ny + this.fz * nz, dr = this.rx * nx + this.ry * ny + this.rz * nz, du = this.ux * nx + this.uy * ny + this.uz * nz;
    this.local(Math.abs(df) > 0.2 ? -Math.sign(df) * he.x * S : 0, Math.abs(dr) > 0.2 ? -Math.sign(dr) * he.y * S : 0, Math.abs(du) > 0.2 ? -Math.sign(du) * he.z * S : 0);
  }

  // ---- building blocks ----
  // soft dust rolling out over a surface from a point; `k` 0..1 is how hard
  private dust(x: number, y: number, z: number, vx: number, vy: number, vz: number, n: number, k: number, spread: number): void {
    const P = this.parts, o = P.reset(), R = this.rnd;
    o.additive = 0; o.drag = 3.2; o.gravity = -0.35; o.fadeIn = 0.14; o.ease = 2; o.soft = 0.3; o.fadePow = 1.25; o.turb = 0.12; o.hit = HIT.end;
    for (let i = 0; i < n; i++) {
      const a = ((i + R()) / n) * 6.283, c = Math.cos(a), s = Math.sin(a), out = spread * (0.5 + R());
      const g = 0.9 + R() * 0.2;
      o.rot = R() * 6; o.spin = (R() - 0.5) * 2;
      P.spawn(x + c * 0.15, y + 0.1 + R() * 0.1, z + s * 0.15, vx + c * out, vy + 0.3 + R() * (0.5 + k), vz + s * out,
        0.55 + R() * 0.5 + 0.3 * k, 0.22 + 0.1 * k, 0.75 + k * 0.8 + R() * 0.3, DUST[0] * g, DUST[1] * g, DUST[2] * g, 0.13 + 0.13 * k, SPR.smokeA + (i % 3));
    }
    P.reset();
  }

  // clippings and crumbs of soil thrown up from the turf: they fall back and lie there
  private turf(x: number, y: number, z: number, vx: number, vz: number, n: number, power: number): void {
    const P = this.parts, o = P.reset(), R = this.rnd;
    o.additive = 0; o.drag = 0.5; o.gravity = 9.5; o.fadePow = 0.4; o.hit = HIT.bounce; o.bounce = 0.2; o.settle = 1;
    for (let i = 0; i < n; i++) {
      const soil = i % 3 === 2;
      const g = 0.55 + R() * 0.6;
      o.ax = R() - 0.5; o.ay = R() - 0.5; o.az = R() - 0.5;
      o.rot = R() * 6; o.spin = (R() - 0.5) * 30;
      const s = soil ? 0.035 + R() * 0.04 : 0.06 + R() * 0.06;
      P.spawn(x + (R() - 0.5) * 0.15, y + 0.04, z + (R() - 0.5) * 0.15, vx + (R() - 0.5) * power * 1.4, 1 + R() * power, vz + (R() - 0.5) * power * 1.4,
        0.7 + R() * 0.6, s, s, soil ? SOIL[0] * g : 0.16 * g, soil ? SOIL[1] * g : 0.42 * g, soil ? SOIL[2] * g : 0.1 * g, 1, soil ? SPR.chunkA + (i & 1) : SPR.blade, MODE.tumble);
    }
    P.reset();
  }

  // hot streaks thrown into the half space of a normal; they skitter off whatever they land on
  private sparks(x: number, y: number, z: number, nx: number, ny: number, nz: number, vx: number, vy: number, vz: number, n: number, speed: number, r: number, g: number, b: number, size = 1): void {
    const P = this.parts, o = P.reset(), R = this.rnd;
    o.additive = 0.8; o.stretch = 0.04; o.heat = 1; o.drag = 2.2; o.gravity = 9; o.fadePow = 1.3; o.hit = HIT.bounce; o.bounce = 0.45;
    for (let i = 0; i < n; i++) {
      let dx = R() * 2 - 1, dy = R() * 2 - 1, dz = R() * 2 - 1;
      const d = dx * nx + dy * ny + dz * nz;
      if (d < 0) { dx -= 2 * d * nx; dy -= 2 * d * ny; dz -= 2 * d * nz; }
      const sp = speed * (0.3 + R() * R() * 1.2);
      P.spawn(x, y, z, vx + dx * sp, vy + dy * sp, vz + dz * sp, 0.3 + R() * 0.55, (0.04 + R() * 0.035) * size, 0.012, r, g, b, 1, SPR.spark, MODE.stretch);
    }
    P.reset();
  }

  // a flash at a point of contact: a hard white heart, a coloured bloom round it, and for the bigger ones a few rays
  private flash(x: number, y: number, z: number, k: number, r: number, g: number, b: number): void {
    const P = this.parts, o = P.reset(), R = this.rnd;
    o.hit = HIT.pass; o.pull = 0.3; o.ease = 3; o.fadePow = 1.7; o.additive = 0.9; o.rot = R() * 6;
    P.spawn(x, y, z, 0, 0, 0, 0.07 + 0.05 * k, 0.2, 0.5 + 1.1 * k, 1.9, 1.9, 1.9, 0.6 + 0.4 * k, SPR.flare);
    o.additive = 0.7;
    P.spawn(x, y, z, 0, 0, 0, 0.08 + 0.06 * k, 0.25, 0.5 + 0.8 * k, r, g, b, 0.2 + 0.25 * k, SPR.glow);
    if (k > 0.55) {
      o.additive = 0.8; o.rot = R() * 6; o.fadePow = 2;
      P.spawn(x, y, z, 0, 0, 0, 0.1 + 0.05 * k, 0.5, 1.2 + 2.0 * k, r + 0.3, g + 0.3, b + 0.3, 0.45 * k, SPR.burst);
    }
    P.reset();
  }

  private pulseLight(x: number, y: number, z: number, c: readonly number[], intensity: number): void {
    const a = this.aux;
    a.t = this.time; a.x = x; a.y = y; a.z = z; a.r = c[0]; a.g = c[1]; a.b = c[2]; a.i = intensity;
  }

  // ---- events ----
  onCarEvent(car: Car, e: CarEvent, game: Game): void {
    if (!this.ready || !car || car.id >= MAX_CARS) return;
    const P = this.parts, R = this.rnd;
    const T = TEAM[car.team];
    this.setPose(car.body.pos, car.body.rot);
    const v = car.body.vel;
    const vx = v.x * S, vy = v.z * S, vz = v.y * S;
    const time = this.time;
    const o = P.reset();
    switch (e.type) {
      // the boost's moments: fx/boost.ts
      case 'boostStart': this.boost.ignite(car, T, time); break;
      case 'boostEnd': this.boost.cut(car, T, time); break;
      case 'supersonic':
        // (not for a car the goal blast has just thrown: the reference shows nothing on it then)
        if (game.match.phase !== 'goal' && !(game.replaying && game.replay.index >= game.replay.goalIndex)) this.boost.breakThrough(car, T);
        break;
      case 'jump': {
        // the surface answers the push: a low ring of dust, and on grass a few clippings
        const c = car.config;
        this.local(0.05, 0, (c.hitboxOffset[2] - c.hitboxSize[2] * 0.5) * 0.01 - 0.06);
        const x = this.ox, y = this.oy, z = this.oz;
        const grass = this.uy > 0.7 && onTurf(this.px, this.py, this.pz);
        if (grass) {
          this.dust(x, y, z, vx * 0.35, 0, vz * 0.35, Math.round(8 * this.q), 0.25, 2.4);
          this.turf(x, y, z, vx * 0.4, vz * 0.4, Math.round(5 * this.q), 1.6);
        }
        // the push's heat (the reference, 2026-11-24 capture): a warm flash on the surface for a few frames, and the
        // air over it shimmering for a quarter of a second (first jump only: a second jump or a dodge pushes off air)
        this.flashes.push({ x, y, z, nx: this.ux, ny: this.uy, nz: this.uz, t0: time });
        if (this.flashes.length > 8) this.flashes.shift();
        // a ring of hot air lying on the surface where the car pushed off, spreading to about the car's length
        HEAT.add(x + this.ux * 0.02, y + this.uy * 0.02, z + this.uz * 0.02, this.ux, this.uy, this.uz, 1.25, 0.22, 0.32);
        break;
      }
      case 'kickHit': {
        // a foot full on the ball: a ring of air off it, and a flash
        const b = game.world.ball.pos, x = b.x * S, y = b.z * S, z = b.y * S;
        const dx = x - this.px, dy = y - this.py, dz = z - this.pz, l = Math.hypot(dx, dy, dz) || 1;
        const hx = x - dx / l * 0.9, hy = y - dy / l * 0.9, hz = z - dz / l * 0.9;
        HEAT.add(hx, hy, hz, dx / l, dy / l, dz / l, 2.1, 0.3, 0.45);
        this.flashes.push({ x: hx, y: hy, z: hz, nx: dx / l, ny: dy / l, nz: dz / l, t0: time });
        if (this.flashes.length > 8) this.flashes.shift();
        break;
      }
      // (a second jump and a dodge draw nothing: blendi found the rings and sparks distracting, 2026-11-22)
      case 'land': {
        const sp = (e.value ?? 0) * S; // m/s into the surface
        if (sp < 1.4) break;
        const k = clamp01((sp - 1.4) / 6);
        const grass = this.uy > 0.7 && onTurf(this.px, this.py, this.pz);
        let cx = 0, cy = 0, cz = 0;
        for (let w = 0; w < 4; w++) {
          const wh = car.wheels[w];
          this.local(wh.connection.x * S, wh.connection.y * S, (wh.connection.z - wh.suspensionLength - wh.radius) * S + 0.04);
          cx += this.ox * 0.25; cy += this.oy * 0.25; cz += this.oz * 0.25;
          if (grass) {
            // each wheel punches its own puff out sideways
            this.dust(this.ox, this.oy, this.oz, vx * 0.3 + (this.ox - this.px) * 1.5, 0, vz * 0.3 + (this.oz - this.pz) * 1.5, Math.round((2 + k * 3) * this.q), k, 1.2 + k * 2.2);
            if (k > 0.25) this.turf(this.ox, this.oy, this.oz, vx * 0.3, vz * 0.3, Math.round((2 + k * 4) * this.q), 1.5 + k * 2.5);
          }
        }
        if (!grass && k > 0.3) this.sparks(cx, cy, cz, this.ux, this.uy, this.uz, vx * 0.3, vy * 0.3, vz * 0.3, Math.round(4 + 10 * k), 3 + 4 * k, SPARK[0], SPARK[1], SPARK[2]);
        break;
      }
      case 'respawned': {
        const x = this.px, y = this.py, z = this.pz;
        o.hit = HIT.pass;
        o.ease = 3; o.fadePow = 1.5; o.additive = 0.6;
        P.spawn(x, y, z, 0, 0, 0, 0.26, 0.8, 3.0, T.bright[0], T.bright[1], T.bright[2], 0.55, SPR.glow);
        o.additive = 0.85; o.rot = R() * 6;
        P.spawn(x, y, z, 0, 0, 0, 0.14, 0.5, 2.0, 1.7, 1.7, 1.7, 0.7, SPR.flare);
        // two rings sweep the car, one up and one down
        this.shocks.add(time, 0, 0.36, x, y - 0.3, z, 0, 1, 0, 2.0, 1.4, 0.14, T.bright[0], T.bright[1], T.bright[2], 0.75);
        this.shocks.add(time, 0.06, 0.36, x, y + 0.6, z, 0, 1, 0, 1.4, 2.0, 0.14, T.main[0], T.main[1], T.main[2], 0.75);
        // light gathers into the car
        o.additive = 0.8; o.fadeIn = 0.3; o.fadePow = 0.4; o.stretch = 0.05; o.heat = 0.4; o.ease = 1;
        const n = Math.round(46 * this.q);
        for (let i = 0; i < n; i++) {
          const a = R() * 6.283, el = Math.asin(R() * 1.6 - 0.6), r = 1.5 + R() * 1.3, life = 0.22 + R() * 0.16;
          const nx = Math.cos(a) * Math.cos(el), ny = Math.sin(el), nz = Math.sin(a) * Math.cos(el);
          P.spawn(x + nx * r, y + 0.1 + ny * r, z + nz * r, -nx * r / life, -ny * r / life, -nz * r / life, life, 0.035, 0.02,
            0.4 + T.bright[0], 0.4 + T.bright[1], 0.4 + T.bright[2], 1, SPR.spark, MODE.stretch);
        }
        this.pulseLight(x, y + 1, z, T.bright, 8);
        break;
      }
    }
    P.reset();
  }

  onWorldEvent(e: WorldEvent, game: Game): void {
    if (!this.ready) return;
    const P = this.parts, R = this.rnd;
    const time = this.time;
    const o = P.reset();
    switch (e.type) {
      // (a car hitting the ball draws nothing, for the same reason; the ball striking a surface still does)
      case 'ballBounce': {
        if (e.speed < 7 || time - this.lastBounce < 0.08) break;
        this.lastBounce = time;
        const k = clamp01((e.speed - 7) / 40);
        const nx = e.normal.x, ny = e.normal.z, nz = e.normal.y;
        // a fast ball is reported a little way inside the surface: bring the point back onto it
        const depth = Math.min(0, arenaDistance(e.pos.x, e.pos.y, e.pos.z));
        const x = (e.pos.x - e.normal.x * depth) * S + nx * 0.06, y = (e.pos.z - e.normal.z * depth) * S + ny * 0.06, z = (e.pos.y - e.normal.y * depth) * S + nz * 0.06;
        // the surface rings where the ball struck it
        const grass = ny > 0.7 && onTurf(x, y, z);
        // (on the grass the marker already draws rings under the ball: only a hard bounce adds one, and dust does the rest)
        if (!grass || k > 0.45) this.shocks.add(time, 0, 0.28 + 0.16 * k, x, y, z, nx, ny, nz, 0.5, 1.2 + 1.8 * k, 0.11, 0.9, 0.9, 0.9, (grass ? 0.6 : 1) * (0.18 + 0.32 * k));
        if (!grass && k > 0.5) this.shocks.add(time, 0.04, 0.4 + 0.2 * k, x, y, z, nx, ny, nz, 0.4, 2.0 + 2.4 * k, 0.07, 0.8, 0.8, 0.8, 0.28 * k);
        if (grass) {
          this.dust(x, y, z, 0, 0, 0, Math.round((5 + 9 * k) * this.q), k, 2.2 + 3.5 * k);
          if (k > 0.2) this.turf(x, y, z, 0, 0, Math.round(12 * k * this.q), 2 + 3 * k);
        } else if (k > 0.25) {
          // off a wall or the roof: a glint and a few sparks along the way the ball leaves
          const bv = game.world.ball.vel;
          this.flash(x, y, z, k * 0.7, 1.2, 1.2, 1.2);
          this.sparks(x, y, z, nx, ny, nz, bv.x * S * 0.3, bv.z * S * 0.3, bv.y * S * 0.3, Math.round(16 * k * this.q), 3 + 7 * k, 1.5, 1.4, 1.2);
        }
        break;
      }
      case 'bump': {
        const k = clamp01((e.speed * 50) / 2300);
        const x = e.pos.x * S, y = e.pos.z * S, z = e.pos.y * S;
        this.flash(x, y, z, 0.3 + 0.6 * k, SPARK[0], SPARK[1], SPARK[2]);
        this.sparks(x, y, z, 0, 1, 0, 0, 1.5, 0, Math.round((8 + 30 * k) * this.q), 4 + 9 * k, SPARK[0], SPARK[1], SPARK[2], 1.3);
        break;
      }
      case 'carImpact': {
        const car = game.world.cars[e.car];
        if (!car || e.car >= MAX_CARS || e.speed < 6 || time - this.lastImpact[e.car] < 0.07) break;
        this.lastImpact[e.car] = time;
        const k = clamp01((e.speed - 6) / 28);
        this.setPose(car.hitboxCenter, car.body.rot);
        const n = car.worldContact.normal;
        const nx = n.x, ny = n.z, nz = n.y;
        this.deepest(car, nx, ny, nz);
        const v = car.body.vel;
        let tx = v.x * S, ty = v.z * S, tz = v.y * S;
        const vn = tx * nx + ty * ny + tz * nz;
        tx -= vn * nx; ty -= vn * ny; tz -= vn * nz;
        if (ny > 0.7 && this.oy < 3) {
          // body into the grass: dust and clippings, and a few sparks off the metal
          this.dust(this.ox, this.oy, this.oz, tx * 0.3, 0, tz * 0.3, Math.round((4 + 5 * k) * this.q), 0.4 + 0.6 * k, 2.5);
          this.turf(this.ox, this.oy, this.oz, tx * 0.3, tz * 0.3, Math.round((5 + 9 * k) * this.q), 2 + 3 * k);
          if (k > 0.3) this.sparks(this.ox, this.oy + 0.05, this.oz, nx, ny, nz, tx * 0.5, 0.5, tz * 0.5, Math.round(10 * k * this.q), 3 + 5 * k, SPARK[0], SPARK[1], SPARK[2]);
        } else {
          const x = this.ox + nx * 0.05, y = this.oy + ny * 0.05, z = this.oz + nz * 0.05;
          this.flash(x, y, z, 0.25 + 0.55 * k, SPARK[0], SPARK[1], SPARK[2]);
          this.sparks(x, y, z, nx, ny, nz, tx * 0.6, ty * 0.6, tz * 0.6, Math.round((18 + 44 * k) * this.q), 5 + 9 * k, SPARK[0], SPARK[1], SPARK[2], 1.6);
        }
        break;
      }
      case 'demo': {
        const victim = game.world.cars[e.other];
        const T = TEAM[victim ? victim.team : 0];
        const x = e.pos.x * S, y = e.pos.z * S + 0.2, z = e.pos.y * S;
        const hitter = game.world.cars[e.car];
        const hv = hitter ? hitter.body.vel : null;
        const ix = hv ? hv.x * S * 0.35 : 0, iz = hv ? hv.y * S * 0.35 : 0;
        const q = this.q;
        this.pulseLight(x, y + 1.5, z, FIRE, 26);
        // the blast's edge racing over the turf
        this.shocks.add(time, 0, 0.4, x, 0.07, z, 0, 1, 0, 0.5, 7.5, 0.07, 1.3, 0.75, 0.3, 0.75);
        this.flash(x, y + 0.3, z, 1, 1.4, 0.8, 0.3);
        o.hit = HIT.pass; o.ease = 3; o.fadePow = 1.6; o.rot = R() * 6; o.additive = 0.9; o.pull = 0.3;
        P.spawn(x, y + 0.3, z, 0, 0, 0, 0.14, 1, 5.5, 2.2, 2.0, 1.7, 0.9, SPR.flare);
        // fire: white at the heart, deep orange at the edge, rolling up as it burns out
        P.reset();
        o.drag = 4; o.gravity = -2.4; o.soft = 0.2; o.fadeIn = 0.06; o.fadePow = 1.3; o.ease = 2.4; o.turb = 0.3; o.hit = HIT.end;
        const nf = Math.round(20 * q);
        for (let i = 0; i < nf; i++) {
          const a = R() * 6.283, el = R() * 1.4, sp = 2 + R() * 8;
          const hot = i % 5 < 2;
          o.rot = R() * 6; o.spin = (R() - 0.5) * 3;
          o.additive = hot ? 0.75 : 0.2; o.heat = hot ? 0.7 : 0.1;
          P.spawn(x, y + 0.2, z, ix + Math.cos(a) * Math.cos(el) * sp * (hot ? 0.6 : 1), Math.sin(el) * sp * (hot ? 0.6 : 1), iz + Math.sin(a) * Math.cos(el) * sp * (hot ? 0.6 : 1), 0.3 + R() * 0.35, 0.45, (hot ? 0.9 : 1.5) + R() * 0.7,
            hot ? 1.3 : 0.8, hot ? 0.62 : 0.16 + R() * 0.08, hot ? 0.1 : 0.02, hot ? 0.85 : 0.9, SPR.smokeA + (i % 3));
        }
        // smoke that follows the fire: dark, lit by the scene
        P.reset();
        o.additive = 0; o.fadeIn = 0.25; o.ease = 2; o.fadePow = 1.2; o.gravity = -1.6; o.drag = 2.5; o.soft = 0.25; o.turb = 0.4; o.hit = HIT.end;
        const nsm = Math.round(16 * q);
        for (let i = 0; i < nsm; i++) {
          const a = R() * 6.283, sp = 1 + R() * 5;
          o.rot = R() * 6; o.spin = (R() - 0.5) * 1.2; o.delay = R() * 0.12;
          const gcol = 0.12 + R() * 0.14;
          P.spawn(x + (R() - 0.5), y + R() * 0.8, z + (R() - 0.5), ix * 0.6 + Math.cos(a) * sp, 1.5 + R() * 4, iz * 0.6 + Math.sin(a) * sp, 1.1 + R() * 1.0, 1, 3 + R() * 2,
            gcol, gcol, gcol * 1.05, 0.55, SPR.smokeA + (i % 3));
        }
        // pieces of the car: they bounce once and lie where they stop
        P.reset();
        o.additive = 0; o.gravity = 11; o.fadePow = 0.3; o.hit = HIT.bounce; o.bounce = 0.4; o.settle = 1;
        const np = Math.round(24 * q);
        for (let i = 0; i < np; i++) {
          const a = R() * 6.283, el = Math.asin(0.15 + R() * 0.8), sp = 4 + R() * 9;
          o.ax = R() - 0.5; o.ay = R() - 0.5; o.az = R() - 0.5;
          o.rot = R() * 6; o.spin = (R() - 0.5) * 26;
          const paint = i % 3 === 0;
          const sz = 0.12 + R() * 0.2;
          P.spawn(x, y, z, ix + Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp, iz + Math.sin(a) * Math.cos(el) * sp, 1.8 + R() * 1.2, sz, sz,
            paint ? T.main[0] * 0.8 : 0.09, paint ? T.main[1] * 0.8 : 0.095, paint ? T.main[2] * 0.8 : 0.105, 1, SPR.chunkA + (i % 2), MODE.tumble);
        }
        this.sparks(x, y, z, 0, 1, 0, ix, 2, iz, Math.round(70 * q), 15, SPARK[0], SPARK[1], SPARK[2], 1.3);
        this.dust(x, 0.05, z, ix * 0.3, 0, iz * 0.3, Math.round(10 * q), 1, 7);
        break;
      }
      case 'tile': {
        // Floor Break: bits of floor fly up where the ball broke it
        const x = e.pos.x * S, z = e.pos.y * S, k = clamp01(e.speed / 40);
        const T = TEAM[z > 0 ? 1 : 0];
        this.sparks(x, 0.1, z, 0, 1, 0, 0, 3, 0, Math.round((18 + 30 * k) * this.q), 6 + 8 * k, T.main[0] * 2, T.main[1] * 2, T.main[2] * 2);
        this.dust(x, 0.05, z, 0, 0, 0, Math.round((8 + 8 * k) * this.q), 1, 5);
        this.shocks.add(time, 0, 0.45, x, 0.06, z, 0, 1, 0, 0.6, 3 + 3 * k, 0.12, T.main[0], T.main[1], T.main[2], 0.6);
        break;
      }
      case 'pad': {
        this.pads.collect(e.pad, game.world.cars[e.car], P, R);
        break;
      }
    }
    P.reset();
  }

  onMatchEvent(e: MatchEvent, game: Game): void {
    if (!this.ready) return;
    if (e.type === 'goal') {
      const dz = e.pos.y > 0 ? -1 : 1;
      this.goal.amount = this.q;
      this.goal.trigger(this.time, e.pos.x * S, e.pos.z * S, e.pos.y * S, dz, TEAM[e.team], goalsOpen(game.world.rules.mode));
    } else if (e.type === 'kickoffReset' || e.type === 'replayStart') {
      // everything has just been moved: nothing live may be left stretched across the pitch
      this.clearLive();
    }
  }

  // Player two's half: the trails are flat strips turned to face the camera, so they are turned again for theirs, and the
  // far ball's outline is made as thick as it should be from there. Nothing moves on: it is the same moment.
  secondView(game: Game): void {
    if (!this.ready) return;
    const c = game.bundle.camera.position, time = this.time;
    this.ribbons.build(c.x, c.y, c.z, time, GAIN);
    this.boost.face(c.x, c.y, c.z, GAIN);
    this.goal.face(c, time);
    this.outlineFrom(game);
  }
  private outlineFrom(game: Game): void {
    // the far ball's outline: thickness held at ~1.7 px (at 1080p, scaled with the screen), shown from 16 to 34 m
    const B = game.bundle, ol = this.outline, bpos = B.ball.position;
    const h = Math.max(1, B.renderer.domElement.height);
    const pxAngle = (2 * Math.tan((B.camera.fov * Math.PI) / 360)) / h;
    const dist = B.camera.position.distanceTo(bpos);
    const a = smooth(16, 34, dist);
    ol.visible = !game.world.ballGone && B.ball.visible && a > 0.01 && !this.outlineOff;
    if (!ol.visible) return;
    (ol.material as THREE.MeshBasicMaterial).opacity = a;
    ol.position.copy(bpos);
    ol.scale.setScalar(B.ball.scale.x + ((h / 1080) * 1.7 * dist * pxAngle) / BALL_R);
  }

  // ---- every drawn frame ----
  frame(game: Game, dt: number): void {
    if (!this.ready) return;
    const B = game.bundle;
    const world = game.world;
    const scale = game.paused || game.over ? 0 : game.replaying ? game.replay.speed : game.timeScale * game.match.timeScale;
    const wdt = Math.min(dt, 0.1) * scale;
    this.time += wdt;
    const time = this.time;
    const P = this.parts, R = this.rnd, G = this.glows, L = this.pools;
    const q = B.quality === 'low' ? 0.5 : 1;
    this.q = q;
    P.time = time;
    G.begin();
    L.begin();
    HEAT.time = time;
    // jump pushes: a warm flash lying on the surface, gone in ~0.12 s
    {
      // (spent ones dropped in place, the rest kept in order)
      const fl = this.flashes;
      let n = 0;
      for (let i = 0; i < fl.length; i++) if (time - fl[i].t0 < 0.12) fl[n++] = fl[i];
      fl.length = n;
    }
    for (const f of this.flashes) {
      const k = 1 - (time - f.t0) / 0.12;
      L.addFlat(f.x + f.nx * 0.03, f.y + f.ny * 0.03, f.z + f.nz * 0.03, 1.5, 1.35, 0.55, 0.18, 0.6 * k * k, SPR.disc, f.nx, f.ny, f.nz, 1);
      G.add(f.x + f.nx * 0.12, f.y + f.ny * 0.12, f.z + f.nz * 0.12, 1.0, 1.3, 0.52, 0.16, 0.12 * k, SPR.glow, 0.9, 0, 1, 0.1);
    }
    const cam = B.camera.position;
    const pxAngle = (2 * Math.tan((B.camera.fov * Math.PI) / 360)) / Math.max(1, B.renderer.domElement.height);
    const rb = this.ribbons;
    this.boost.begin(time, q, B.camera);

    // ---- cars ----
    const nCars = Math.min(world.cars.length, MAX_CARS, game.visuals.length);
    for (let i = 0; i < MAX_CARS; i++) {
      if (i >= nCars) {
        this.boost.hide(i, time);
        for (let k = 0; k < 2; k++) { rb.feed(i * 2 + k, 0, 0, 0, 0, time); this.skids.feed(i * 2 + k, 0, 0, 0, time); }
        for (let k = 0; k < 4; k++) rb.feed(WISP + i * 4 + k, 0, 0, 0, 0, time);
        continue;
      }
      const car = world.cars[i];
      const vis = game.visuals[i];
      const T = TEAM[car.team];
      this.setPose(vis.pos, vis.rot);
      const v = car.body.vel;
      const vx = v.x * S, vy = v.z * S, vz = v.y * S;
      const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
      const alive = !car.isDemoed;

      // the boost (its own eased power and supersonic stage live in fx/boost.ts)
      let surge = this.surge[i];
      surge += ((alive && car.isSupersonic ? 1 : 0) - surge) * Math.min(1, wdt * 7);
      this.surge[i] = surge;
      this.boost.car(i, car, vis.pos, vis.rot, T, wdt, G, L, cam.x, cam.y, cam.z, vis.root?.userData.setHoles as ((level: number, hot: number, r: number, g: number, b: number) => void) | undefined, vis.root?.userData.gasPort as GasPort | undefined);
      this.setPose(vis.pos, vis.rot);

      const onFoot = !!vis.root?.userData.gasPort; // the panda: no wheels to draw lines from, no engine
      // a dodge: a thin wisp off each corner of the body while it spins (fainter when slow)
      {
        const c = car.config;
        const hl = c.hitboxSize[0] * 0.005, hw = c.hitboxSize[1] * 0.005;
        const ox0 = c.hitboxOffset[0] * 0.01, oz0 = c.hitboxOffset[2] * 0.01 + c.hitboxSize[2] * 0.0015;
        const ft = car.flipTime;
        // (a runner curls into a ball for it and has no corners to draw them from)
        const w = alive && car.isFlipping && !onFoot ? 0.075 * clamp01(ft / 0.04) * clamp01((K_FLIP_T - ft) / 0.18 + 0.15) * clamp01((speed - 3) / 9) : 0;
        for (let k = 0; k < 4; k++) {
          this.local(ox0 + (k < 2 ? hl : -hl), k % 2 ? hw : -hw, oz0);
          rb.feed(WISP + i * 4 + k, this.ox, this.oy, this.oz, w, time);
        }
      }

      // wheels: hot lines at supersonic, dust and turf in a slide
      const lat = vx * this.rx + vy * this.ry + vz * this.rz;
      const slide = alive ? clamp01(Math.max(car.handbrakeVal * (speed - 3) / 9, (Math.abs(lat) - 3.5) / 7)) : 0;
      for (let w = 2; w < 4; w++) {
        const wh = car.wheels[w];
        this.local(wh.connection.x * S, wh.connection.y * S, (wh.connection.z - wh.suspensionLength - wh.radius) * S + 0.04);
        const touching = alive && wh.inContact;
        const rib = i * 2 + w - 2;
        rb.color[rib * 3] = 0.5 + T.bright[0] * 0.7;
        rb.color[rib * 3 + 1] = 0.5 + T.bright[1] * 0.7;
        rb.color[rib * 3 + 2] = 0.5 + T.bright[2] * 0.7;
        rb.tail[rib * 3] = T.main[0]; rb.tail[rib * 3 + 1] = T.main[1]; rb.tail[rib * 3 + 2] = T.main[2];
        rb.feed(rib, this.ox, this.oy, this.oz, touching && car.isSupersonic && !onFoot ? 0.9 * surge : 0, time);
        const sliding = touching && slide > 0.05;
        const grass = sliding && wh.contactNormal.z > 0.7 && onTurf(this.ox, this.oy, this.oz);
        this.skids.feed(rib, this.ox, this.oz, grass && !onFoot ? smooth(0.05, 0.6, slide) : 0, time);
        if (sliding) {
          const ns = this.count(i * 6 + 2 + (w - 2), (grass ? 46 : 16) * (0.4 + 0.6 * slide) * q, wdt);
          const sgn = lat >= 0 ? 1 : -1;
          if (ns > 0) {
            const o = P.reset();
            o.additive = 0; o.drag = 2.2; o.gravity = -0.45; o.fadeIn = 0.15; o.ease = 2; o.fadePow = 1.3; o.soft = 0.3; o.turb = 0.15; o.hit = HIT.end;
            for (let k = 0; k < ns; k++) {
              const back = wdt * R();
              const g = 0.9 + R() * 0.2;
              o.rot = R() * 6; o.spin = (R() - 0.5) * 2.4;
              P.spawn(this.ox - vx * back, this.oy + 0.08 - vy * back, this.oz - vz * back, vx * 0.22 + this.rx * sgn * 0.9 + (R() - 0.5) * 0.9, vy * 0.22 + 0.3 + R() * 0.7, vz * 0.22 + this.rz * sgn * 0.9 + (R() - 0.5) * 0.9,
                0.55 + R() * 0.7, 0.18, 0.6 + R() * 0.8, DUST[0] * g, DUST[1] * g, DUST[2] * g, 0.05 + 0.15 * slide, SPR.smokeA + (k % 3));
            }
            if (grass) this.turf(this.ox, this.oy, this.oz, vx * 0.3 + this.rx * sgn * 1.8, vz * 0.3 + this.rz * sgn * 1.8, (ns + 1) >> 1, 1.3 + slide * 2.4);
          }
        }
      }

      // the body dragged along a surface: sparks off walls and roof, dust and turf (and a few sparks) off the grass
      if (alive && car.worldContact.hasContact && speed > 4) {
        const n = car.worldContact.normal;
        const nx = n.x, ny = n.z, nz = n.y;
        const vn = vx * nx + vy * ny + vz * nz;
        const tx = vx - vn * nx, ty = vy - vn * ny, tz = vz - vn * nz;
        const ts = Math.sqrt(tx * tx + ty * ty + tz * tz);
        if (ts > 4) {
          const grass = ny > 0.7 && onTurf(this.px, this.py, this.pz);
          const k = clamp01((ts - 4) / 14);
          const ns = this.count(i * 6 + 1, (grass ? 30 : 110) * (0.3 + 0.7 * k) * q, wdt);
          if (ns > 0) {
            // (the pose becomes the box's centre for a moment)
            const hc = car.hitboxCenter, bp = car.body.pos;
            const sx = this.px, sy = this.py, sz = this.pz;
            this.px += (hc.x - bp.x) * S; this.py += (hc.z - bp.z) * S; this.pz += (hc.y - bp.y) * S;
            this.deepest(car, nx, ny, nz);
            this.px = sx; this.py = sy; this.pz = sz;
            const x = this.ox + nx * 0.05, y = this.oy + ny * 0.05, z = this.oz + nz * 0.05;
            this.sparks(x, y, z, nx, ny, nz, tx * 0.75, ty * 0.75, tz * 0.75, ns, 2 + 4 * k, SPARK[0], SPARK[1], SPARK[2], 1.2);
            if (grass) {
              const nt = this.count(i * 6 + 5, 40 * k * q, wdt);
              if (nt > 0) {
                this.dust(x, y, z, tx * 0.3, 0, tz * 0.3, nt, k, 1.5);
                this.turf(x, y, z, tx * 0.4, tz * 0.4, nt, 2 + 2 * k);
              }
            } else if (R() < 0.35) {
              G.add(x, y, z, 0.5 + 0.5 * k, SPARK[0], SPARK[1], SPARK[2], 0.5 + 0.3 * R(), SPR.glow, 0.8, 0, 1, 0.2);
            }
          }
        }
      }

      // speed streaks around the player's own car
      if (alive && (car === game.player || car === game.second?.car) && surge > 0.5 && speed > 1) {
        const n = this.count(i * 6 + 4, 60 * q, wdt);
        if (n > 0) {
          const o = P.reset();
          o.stretch = 0.9; o.fadeIn = 0.3; o.fadePow = 1; o.additive = 0.4; o.hit = HIT.pass;
          const dx = vx / speed, dy = vy / speed, dz = vz / speed;
          for (let k = 0; k < n; k++) {
            const a = R() * 6.283, rad = 1.3 + R() * 2.6, ahead = 4 + R() * 12;
            const c = Math.cos(a) * rad, s = Math.sin(a) * rad;
            const y = this.py + dy * ahead + this.ry * c + this.uy * s;
            if (y < 0.15) continue;
            P.spawn(this.px + dx * ahead + this.rx * c + this.ux * s, y, this.pz + dz * ahead + this.rz * c + this.uz * s, dx * 3, dy * 3, dz * 3, 0.2 + R() * 0.12, 0.035, 0.035, 1, 1, 1, 0.3, SPR.streak, MODE.stretch);
          }
        }
      }
    }

    // ---- ball ----
    {
      const bp = game.ballPos;
      const bx = bp.x * S, by = bp.z * S, bz = bp.y * S;
      const bv = world.ball.vel;
      const sp = Math.sqrt(bv.x * bv.x + bv.y * bv.y + bv.z * bv.z) * 50; // cm/s
      const visible = !world.ballGone;
      const big = B.ball.scale.x;
      const k = visible ? smooth(1500, 3500, sp) : 0;
      // the trail takes a tint from whoever touched the ball last
      const last = world.ballLastTouch.car >= 0 ? world.cars[world.ballLastTouch.car] : null;
      const T = last ? TEAM[last.team] : null;
      let tr = T ? 0.5 + T.bright[0] * 0.55 : 1, tg = T ? 0.5 + T.bright[1] * 0.55 : 1, tb = T ? 0.5 + T.bright[2] * 0.55 : 1;
      // Homing Ball: a halo, and a long trail that shows the curve, in the colour of the team it flies for
      const homing = world.rules.mode === 'homing', chaser = world.play.chaser;
      if (homing) { const c = chaser < 0 ? WHITE : TEAM[chaser].main; tr = c[0]; tg = c[1]; tb = c[2]; }
      const ri = BALL_RIBBON;
      rb.color[ri * 3] = tr; rb.color[ri * 3 + 1] = tg; rb.color[ri * 3 + 2] = tb;
      rb.life[ri] = homing ? TRAIL : 0.1 + 0.3 * k;
      rb.every[ri] = homing ? Math.max(0.01, TRAIL / 28) : 0.01;
      rb.core[ri] = homing ? 0.8 : 0;
      rb.width[ri] = BALL_R * (homing ? 1.9 : 1.4) * big;
      const mx = bx - this.lastBall[0], my = by - this.lastBall[1], mz = bz - this.lastBall[2];
      const moved = Math.sqrt(mx * mx + my * my + mz * mz);
      const jumped = moved > 4; // moved by a reset, not by flying
      rb.feed(ri, bx, by, bz, jumped || !visible ? 0 : homing ? smooth(300, 1200, sp) : k * 0.4, time);
      if (visible) G.add(bx, by, bz, BALL_R * 3.3 * big, tr, tg, tb, homing ? 0.4 : 0.02 + 0.2 * k, SPR.glow, homing ? 0.9 : 0.6, 0, 1, 0);
      if (k > 0.02 && !jumped && wdt > 0) {
        this.ballAcc += moved;
        const o = P.reset();
        // (faint and slow to appear, so a ball flying straight away is not hidden behind its own trail)
        o.ease = 1; o.fadePow = 1.3; o.fadeIn = 0.4; o.additive = 0.6; o.hit = HIT.pass;
        while (this.ballAcc >= 0.55) {
          this.ballAcc -= 0.55;
          const f = moved > 1e-5 ? Math.min(1, this.ballAcc / moved) : 0;
          o.rot = R() * 6;
          P.spawn(bx - (bx - this.lastBall[0]) * f, by - (by - this.lastBall[1]) * f, bz - (bz - this.lastBall[2]) * f, 0, 0, 0, 0.16 + 0.34 * k, BALL_R * 1.25 * big, BALL_R * 0.4 * big, tr, tg, tb, 0.07 * k, SPR.glow);
          if (k > 0.5 && R() < 0.6 * q) {
            o.turb = 0.3; o.drag = 1; o.additive = 0.8; o.hit = HIT.end;
            P.spawn(bx + (R() - 0.5) * BALL_R * 1.6 * big, by + (R() - 0.5) * BALL_R * 1.6 * big, bz + (R() - 0.5) * BALL_R * 1.6 * big, bv.x * S * 0.1, bv.z * S * 0.1, bv.y * S * 0.1, 0.3 + R() * 0.4, 0.07, 0.02, tr + 0.2, tg + 0.2, tb + 0.2, 0.9 * k, SPR.ember);
            o.turb = 0; o.drag = 0; o.additive = 0.6; o.hit = HIT.pass;
          }
        }
      } else {
        this.ballAcc = 0;
      }
      this.lastBall[0] = bx; this.lastBall[1] = by; this.lastBall[2] = bz;

      B.ballShadow.visible = false;
      this.marker.update(world.rules.ballRadius, bp.x, bp.y, bp.z, visible, cam, pxAngle, dt);
      this.outlineFrom(game);
      const M = this.marker;
      if (M.pip > 0.01) G.add(M.pipX, M.pipY, M.pipZ, M.pipSize, 1, 1, 1, M.pip * 0.95, SPR.disc, 0.25, 0, 1, 0);
    }

    // ---- pads ----
    this.pads.update(world.pads, time, wdt, P, R);

    // ---- set pieces ----
    this.goal.update(time, wdt, cam, G, L);
    {
      // the short flash from a demolition or a respawn borrows the goal's light when it is idle
      const a = this.aux;
      const t = time - a.t;
      if (t >= 0 && t < 0.6 && this.goal.light.intensity === 0) {
        this.goal.light.position.set(a.x, a.y, a.z);
        this.goal.light.color.setRGB(a.r, a.g, a.b);
        this.goal.light.intensity = a.i * Math.exp(-t * 9);
      }
    }
    this.shocks.update(time, GAIN);

    P.reset();
    P.flush(GAIN, pxAngle);
    G.end(GAIN);
    L.end(GAIN);
    this.skids.end(time, B.quality === 'low');
    this.boost.end(GAIN, pxAngle, cam.x, cam.y, cam.z);
    rb.build(cam.x, cam.y, cam.z, time, GAIN);
  }
}
