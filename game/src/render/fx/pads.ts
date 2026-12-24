// Boost pads.
//
// A small pad is a low round puck lying on the turf on four rubber feet: a dark satin shell with short white
// enamel segments between cast clamps at the quarters, a glass tube in four lengths and a wide lens over a perforated plate. A big pad is the same family,
// wider, on five feet: a tube in ten lengths, five arms climbing in over a polished bowl with a light on each,
// and an orb floating above the emitter (a hot core under a drifting dark crust, with a bright rim).
//
// What a pad is doing can be read from the chase camera:
//   ready       lens, tube and clamp lights lit, soft heat standing over each lit lens, light on the grass, and
//               the orb over a big pad
//   taken       everything flares and goes out at once; a ring of light runs out over the turf. The housing is
//               unchanged: a dead pad is still a solid thing on the grass
//   recharging  the tube fills round from the first clamp, one length a second (four for a small pad, ten for a
//               big one), so the lengths still dark are the seconds left; the big pad's orb grows back as an ember
//   back        a flash, the ring again, and the orb snaps to full size
//
// Six draw calls for all 34 pads (two housings, the light and shadow on the turf, the heat, the orbs, the soft
// light in the air); state comes from the simulation's pads each frame. Shapes are in pads-geometry.ts, shaders
// in pads-shaders.ts.

import * as THREE from 'three';
import type { Quality, SceneBundle } from '../scene.ts';
import { BIG, SMALL, bigPadGeometry, flameGeometry, orbGeometry, smallPadGeometry } from './pads-geometry.ts';
import {
  BODY_CAP, BODY_EMISSIVE, BODY_FRAG_HEAD, BODY_METAL, BODY_ROUGH, BODY_VERT, BODY_VERT_HEAD,
  FLAME_FRAG, FLAME_VERT, GLINT_FRAG, GLINT_VERT, ORB_FRAG, ORB_VERT, POOL_FRAG, POOL_VERT,
} from './pads-shaders.ts';
import { MODE, type Particles } from './particles.ts';
import { SPR } from './textures.ts';

type SimPad = { x: number; y: number; big: boolean; active: boolean; cooldown: number };
type Mover = { body: { vel: { x: number; y: number; z: number } } };
type Shapes = { small: THREE.BufferGeometry; big: THREE.BufferGeometry; orb: THREE.BufferGeometry; flame: THREE.BufferGeometry };

const S = 0.5; // simulation units -> metres
const ORB_Y = 0.78; // the orb's centre above the turf (the reference's sits about 0.7 m up, 0.4 m across)
const ORB_R = 0.21;
const RECHARGE_BIG = 10, RECHARGE_SMALL = 4; // seconds, as the simulation has them
const MAX_GLINTS = 96;
const GLINT_STRIDE = 12;
// how finely each tier turns the housings (see pads-geometry.ts)
const DETAIL: Record<Quality, number> = { high: 1, medium: 0.6, low: 0.42 };

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// one shape drawn once for every instance
function instanced(src: THREE.BufferGeometry, attrs: Record<string, THREE.InstancedBufferAttribute>, count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(src.getIndex());
  for (const name of Object.keys(src.attributes)) g.setAttribute(name, src.getAttribute(name));
  for (const name of Object.keys(attrs)) g.setAttribute(name, attrs[name]);
  g.instanceCount = count;
  return g;
}

const BLEND_OVER = {
  transparent: true, depthWrite: false,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
} as const;

export class PadVisuals {
  readonly group = new THREE.Group();
  readonly count: number;
  private bundle: SceneBundle;
  private quality: Quality | '' = '';
  private clock = { value: 0 };

  // per pad
  private on: Float32Array; // 0-1, eased
  private flash: Float32Array;
  private was: Uint8Array;
  private acc: Float32Array; // particle emitters
  private phase: Float32Array;
  private px: Float32Array;
  private pz: Float32Array;
  private slot: Int32Array; // index among the pads of its own size
  private isBig: Uint8Array;
  private flameAt: Int32Array; // its first column of heat
  private flameN: Int32Array; // and how many it has

  private stateAll: THREE.InstancedBufferAttribute;
  private stateSmall: THREE.InstancedBufferAttribute;
  private stateBig: THREE.InstancedBufferAttribute;
  private orb: THREE.InstancedBufferAttribute;
  private orbS: THREE.InstancedBufferAttribute;
  private flameS: THREE.InstancedBufferAttribute;
  private glints: Float32Array;
  private glintBuf: THREE.InstancedInterleavedBuffer;
  private glintGeo: THREE.InstancedBufferGeometry;
  private nGlints = 0;

  private small: THREE.Mesh;
  private big: THREE.Mesh;
  private orbs: THREE.Mesh;
  private flames: THREE.Mesh;
  private shapes: Partial<Record<Quality, Shapes>> = {};
  private build: (q: Quality) => Shapes;

  private spots: THREE.InstancedBufferAttribute[] = []; // where they stand: all, small, big, and the heat columns

  constructor(noise: THREE.Texture, pads: SimPad[], bundle: SceneBundle) {
    this.bundle = bundle;
    const n = pads.length;
    this.count = n;
    this.on = new Float32Array(n).fill(1);
    this.flash = new Float32Array(n);
    this.was = new Uint8Array(n).fill(1);
    this.acc = new Float32Array(n);
    this.phase = new Float32Array(n);
    this.px = new Float32Array(n);
    this.pz = new Float32Array(n);
    this.slot = new Int32Array(n);
    this.isBig = new Uint8Array(n);
    this.flameAt = new Int32Array(n);
    this.flameN = new Int32Array(n);
    // the plain stand-ins the scene made are replaced by these
    for (const g of bundle.pads) g.visible = false;
    this.group.name = 'pads';

    let nb = 0, ns = 0;
    for (let i = 0; i < n; i++) {
      this.isBig[i] = pads[i].big ? 1 : 0;
      this.slot[i] = pads[i].big ? nb++ : ns++;
      this.px[i] = pads[i].x * S;
      this.pz[i] = pads[i].y * S;
      this.phase[i] = (i * 2.399) % 6.283;
    }
    const padAll = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    const padSmall = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, ns) * 4), 4);
    const padBig = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, nb) * 4), 4);
    for (let i = 0; i < n; i++) {
      const own = (this.isBig[i] ? padBig : padSmall).array as Float32Array;
      for (const [a, k] of [[padAll.array as Float32Array, i], [own, this.slot[i]]] as [Float32Array, number][]) {
        a[k * 4] = this.px[i]; a[k * 4 + 1] = this.pz[i]; a[k * 4 + 2] = this.isBig[i]; a[k * 4 + 3] = this.phase[i];
      }
    }
    const dynamic = (count: number): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.stateAll = dynamic(n);
    this.stateSmall = dynamic(ns);
    this.stateBig = dynamic(nb);
    this.orb = dynamic(nb);
    this.orbS = dynamic(nb);

    // ---- heat: one column over every lens (a big pad has its emitter's and one on each arm) ----
    const arms = BIG.segments / 2;
    const nf = ns + nb * (1 + arms);
    const flameAt = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, nf) * 4), 4);
    this.flameS = dynamic(nf);
    {
      const a = flameAt.array as Float32Array, s = this.flameS.array as Float32Array;
      let f = 0;
      const put = (x: number, y: number, z: number, r: number, h: number, ph: number): void => {
        a[f * 4] = x; a[f * 4 + 1] = y; a[f * 4 + 2] = z; a[f * 4 + 3] = r;
        s[f * 4] = h; s[f * 4 + 1] = ph; s[f * 4 + 2] = 0; s[f * 4 + 3] = 0;
        f++;
      };
      for (let i = 0; i < n; i++) {
        this.flameAt[i] = f;
        const x = this.px[i], z = this.pz[i], ph = this.phase[i];
        if (this.isBig[i]) {
          put(x, BIG.lensTop + 0.003, z, BIG.lens * 0.94, 0.3, ph);
          for (let k = 0; k < arms; k++) {
            const t = ((k * 2) / BIG.segments - 0.5) * Math.PI * 2;
            put(x + Math.sin(t) * BIG.armLight, BIG.armLightTop, z + Math.cos(t) * BIG.armLight, 0.06, 0.15, ph + k * 1.3);
          }
        } else {
          put(x, SMALL.lensTop + 0.003, z, SMALL.lens * 0.94, 0.3, ph);
        }
        this.flameN[i] = f - this.flameAt[i];
      }
    }

    this.spots = [padAll, padSmall, padBig, flameAt];

    // ---- shapes, turned as finely as the tier allows (built when a tier is first used) ----
    this.build = (q: Quality): Shapes => {
      const d = DETAIL[q];
      return {
        small: instanced(smallPadGeometry(d), { aPad: padSmall, aState: this.stateSmall }, ns),
        big: instanced(bigPadGeometry(d), { aPad: padBig, aState: this.stateBig }, nb),
        orb: instanced(orbGeometry(Math.max(d, 0.6)), { aOrb: this.orb, aOrbS: this.orbS }, nb),
        flame: instanced(flameGeometry(Math.max(d, 0.6)), { aF0: flameAt, aF1: this.flameS }, nf),
      };
    };
    const first = this.build(bundle.quality);
    this.shapes[bundle.quality] = first;
    this.small = new THREE.Mesh(first.small, this.housing(false, noise));
    this.big = new THREE.Mesh(first.big, this.housing(true, noise));
    for (const m of [this.small, this.big]) {
      m.receiveShadow = true;
      m.frustumCulled = false;
    }
    this.small.name = 'pads-small';
    this.big.name = 'pads-big';

    // ---- on the turf: light, and the housing's shadow ----
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    quad.setAttribute('aPad', padAll);
    quad.setAttribute('aState', this.stateAll);
    quad.instanceCount = n;
    const sun = bundle.sunLight.position.clone().normalize();
    const mask = bundle.sunMask.uniforms;
    const pool = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.clock, tNoise: { value: noise },
        uReach: { value: new THREE.Vector2(1.5, 2.4) }, uRim: { value: new THREE.Vector2(SMALL.base - 0.008, BIG.base - 0.008) },
        uHigh: { value: new THREE.Vector2(SMALL.top * 0.72, BIG.top * 0.72) }, uSunOff: { value: new THREE.Vector2(-sun.x / Math.max(sun.y, 0.2), -sun.z / Math.max(sun.y, 0.2)) },
        tSunMask: mask.tSunMask, uSunMaskHalf: mask.uSunMaskHalf,
      },
      vertexShader: POOL_VERT, fragmentShader: POOL_FRAG, ...BLEND_OVER, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    }));
    pool.name = 'pads-pool';
    pool.frustumCulled = false;
    pool.renderOrder = 1;

    // ---- heat and orbs (after the pitch's glass, which would otherwise be drawn over them) ----
    this.flames = new THREE.Mesh(first.flame, new THREE.ShaderMaterial({
      uniforms: { uTime: this.clock, tNoise: { value: noise } }, vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG, ...BLEND_OVER, side: THREE.DoubleSide,
    }));
    this.flames.name = 'pads-heat';
    this.flames.frustumCulled = false;
    this.flames.renderOrder = 7;
    this.orbs = new THREE.Mesh(first.orb, new THREE.ShaderMaterial({
      uniforms: { uTime: this.clock }, vertexShader: ORB_VERT, fragmentShader: ORB_FRAG, ...BLEND_OVER,
    }));
    this.orbs.name = 'pads-orbs';
    this.orbs.frustumCulled = false;
    this.orbs.renderOrder = 7.2;

    // ---- soft light in the air ----
    this.glints = new Float32Array(MAX_GLINTS * GLINT_STRIDE);
    this.glintGeo = new THREE.InstancedBufferGeometry();
    this.glintGeo.setAttribute('position', quad.getAttribute('position'));
    this.glintGeo.setIndex(quad.getIndex());
    this.glintBuf = new THREE.InstancedInterleavedBuffer(this.glints, GLINT_STRIDE, 1);
    this.glintBuf.setUsage(THREE.DynamicDrawUsage);
    ['aG0', 'aG1', 'aG2'].forEach((name, i) => this.glintGeo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.glintBuf, 4, i * 4)));
    this.glintGeo.instanceCount = 1;
    const glint = new THREE.Mesh(this.glintGeo, new THREE.ShaderMaterial({
      vertexShader: GLINT_VERT, fragmentShader: GLINT_FRAG, ...BLEND_OVER, side: THREE.DoubleSide,
    }));
    glint.name = 'pads-glints';
    glint.frustumCulled = false;
    glint.renderOrder = 7.5;

    this.group.add(this.small, this.big, pool, this.flames, this.orbs, glint);
    this.quality = bundle.quality;
  }

  // The housing is an ordinary lit material (sun, sky, the cars' shadows, the roof's shade) whose surface and
  // glowing parts are worked out from what each vertex is made of and from each pad's state.
  private housing(big: boolean, noise: THREE.Texture): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
    const d = big ? BIG : SMALL;
    const uniforms = {
      uPadTime: this.clock, uPadSegs: { value: d.segments }, uPadLens: { value: d.lens }, uPadTube: { value: d.tube }, uPadBig: { value: big ? 1 : 0 },
      tPadNoise: { value: noise },
    };
    // the roof's shade first, so that it reads the pad's place once the pad has been moved there
    this.bundle.sunMask.apply(mat);
    const shaded = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey;
    mat.onBeforeCompile = (shader, renderer): void => {
      shaded.call(mat, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + BODY_VERT_HEAD)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + BODY_VERT);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + BODY_FRAG_HEAD)
        .replace('#include <roughnessmap_fragment>', BODY_ROUGH)
        .replace('#include <metalnessmap_fragment>', BODY_METAL)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + BODY_EMISSIVE)
        .replace('#include <opaque_fragment>', BODY_CAP + '#include <opaque_fragment>');
    };
    mat.customProgramCacheKey = (): string => key.call(mat) + '+pad';
    return mat;
  }

  private setQuality(q: Quality): void {
    this.quality = q;
    const s = this.shapes[q] ?? (this.shapes[q] = this.build(q));
    this.small.geometry = s.small;
    this.big.geometry = s.big;
    this.orbs.geometry = s.orb;
    this.flames.geometry = s.flame;
  }

  // every pad is ready again (kickoff, a new session): nothing flares
  reset(): void {
    this.on.fill(1);
    this.flash.fill(0);
    this.was.fill(1);
  }

  // a soft round light in the air; `grow` is how many times its size it may reach far away to stay visible
  private glint(x: number, y: number, z: number, size: number, r: number, g: number, b: number, grow: number, soft: number, pull: number): void {
    if (this.nGlints >= MAX_GLINTS) return;
    const d = this.glints;
    let i = this.nGlints++ * GLINT_STRIDE;
    d[i++] = x; d[i++] = y; d[i++] = z; d[i++] = size;
    d[i++] = r; d[i++] = g; d[i++] = b; d[i++] = grow;
    d[i++] = 0; d[i++] = soft; d[i++] = 0; d[i++] = pull;
  }

  private emit(i: number, perSecond: number, dt: number): number {
    const a = this.acc[i] + perSecond * dt;
    const n = Math.floor(a);
    this.acc[i] = a - n;
    return n;
  }

  // The same pads standing somewhere else (the neon arena has its own places for them).
  place(pads: SimPad[]): void {
    const [all, small, big, heat] = this.spots.map((a) => a.array as Float32Array);
    let moved = false;
    for (let i = 0; i < this.count && i < pads.length; i++) {
      const x = pads[i].x * S, z = pads[i].y * S, dx = x - this.px[i], dz = z - this.pz[i];
      if (Math.abs(dx) + Math.abs(dz) < 1e-3) continue;
      moved = true;
      this.px[i] = x; this.pz[i] = z;
      for (const [a, k] of [[all, i], [this.isBig[i] ? big : small, this.slot[i]]] as [Float32Array, number][]) { a[k * 4] = x; a[k * 4 + 1] = z; }
      for (let f = this.flameAt[i]; f < this.flameAt[i] + this.flameN[i]; f++) { heat[f * 4] += dx; heat[f * 4 + 2] += dz; }
    }
    if (moved) for (const a of this.spots) a.needsUpdate = true;
  }

  // pads: the simulation's; time: the effects' clock; dt: seconds of that clock since the last frame
  update(pads: SimPad[], time: number, dt: number, P: Particles, R: () => number): void {
    if (this.bundle.quality !== this.quality) this.setQuality(this.bundle.quality);
    const low = this.quality === 'low';
    this.clock.value = time;
    this.nGlints = 0;
    const all = this.stateAll.array as Float32Array;
    const sm = this.stateSmall.array as Float32Array;
    const bg = this.stateBig.array as Float32Array;
    const orb = this.orb.array as Float32Array;
    const orbS = this.orbS.array as Float32Array;
    const heat = this.flameS.array as Float32Array;
    for (let i = 0; i < this.count && i < pads.length; i++) {
      const p = pads[i];
      const big = this.isBig[i] === 1;
      const x = this.px[i], z = this.pz[i], ph = this.phase[i], k = this.slot[i];
      if (p.active && !this.was[i]) {
        this.flash[i] = Math.max(this.flash[i], 0.8);
        this.back(i, P, R);
      }
      this.was[i] = p.active ? 1 : 0;
      // out at once when taken, back over a quarter of a second
      let on = this.on[i];
      on = p.active ? Math.min(1, on + dt * 4.5) : Math.max(0, on - dt * 12);
      this.on[i] = on;
      const flash = Math.max(0, this.flash[i] - dt * 3);
      this.flash[i] = flash;
      const prog = p.active ? 1 : clamp01(1 - p.cooldown / (big ? RECHARGE_BIG : RECHARGE_SMALL));
      const own = big ? bg : sm;
      all[i * 4] = own[k * 4] = on;
      all[i * 4 + 1] = own[k * 4 + 1] = prog;
      all[i * 4 + 2] = own[k * 4 + 2] = ph;
      all[i * 4 + 3] = own[k * 4 + 3] = flash;
      const ease = on * on * (3 - 2 * on);
      // the heat over its lenses: there while it is ready, and leaping for a moment when it is taken or comes back
      const strength = ease + 0.8 * flash * flash;
      for (let f = this.flameAt[i], end = f + this.flameN[i]; f < end; f++) heat[f * 4 + 2] = strength;

      if (big) {
        // the orb: an ember that grows while the pad recharges, then snaps to size with a little overshoot
        const regrow = smooth(0.1, 1, prog);
        const idle = ORB_R * (1 + 0.025 * Math.sin(time * 2.3 + ph));
        const r = ORB_R * 0.52 * regrow * (1 - ease) + idle * (1 + 0.2 * Math.sin(on * Math.PI)) * ease;
        const charge = 0.5 * regrow * (1 - ease) + ease;
        const y = ORB_Y + 0.045 * Math.sin(time * 1.25 + ph) + 0.014 * Math.sin(time * 2.7 + ph * 2);
        orb[k * 4] = x; orb[k * 4 + 1] = y; orb[k * 4 + 2] = z; orb[k * 4 + 3] = r;
        // (the orb itself only flares when it comes back: taken, it is simply gone, and the burst is the light around it)
        orbS[k * 4] = ph; orbS[k * 4 + 1] = p.active ? flash : 0; orbS[k * 4 + 2] = charge; orbS[k * 4 + 3] = 0;
        if (charge > 0.02) {
          const h = 0.16 * charge * charge;
          this.glint(x, y, z, 1.2 * (0.5 + 0.5 * ease), 1.0 * h, 0.4 * h, 0.02 * h, 1.4, 0.35, r);
        }
        if (flash > 0.02) {
          // taken or back: a burst of light where the orb is, opening as it fades
          const f = flash * flash * 1.5;
          this.glint(x, y, z, 2.6 - 1.1 * flash, 1.0 * f, 0.62 * f, 0.14 * f, 1, 0.3, 0.3);
        }
        // sparks drawn up off the housing into the orb: steadily when ready, a few while it grows back
        const n = this.emit(i, (low ? 4 : 9) * on + (low ? 2 : 5) * (1 - on) * regrow, dt);
        if (n > 0 && r > 0.01) {
          const o = P.reset();
          o.additive = 0.85; o.stretch = 0.04; o.fadeIn = 0.25; o.fadePow = 0.7; o.turb = 0.05; o.heat = 0.3;
          for (let j = 0; j < n; j++) {
            const a = R() * 6.283, rad = 0.15 + R() * 0.45, life = 0.55 + R() * 0.45;
            const sx = x + Math.cos(a) * rad, sz = z + Math.sin(a) * rad, sy = BIG.top * 0.9;
            // aimed a little past the middle, so they wind in rather than fall in
            const tx = x - Math.sin(a) * r * 0.5, tz = z + Math.cos(a) * r * 0.5;
            P.spawn(sx, sy, sz, (tx - sx) / life, (y - sy) / life, (tz - sz) / life, life, 0.03, 0.012, 1.15, 0.6, 0.12, 0.95, SPR.spark, MODE.stretch);
          }
          P.reset();
        }
      } else {
        if (on > 0.02) {
          // a soft glow round the lens and its heat; it keeps its size in the world, so far across the pitch a ready
          // pad is a small warm mark, not a blob
          const c = 0.15 * ease;
          this.glint(x, 0.15, z, 0.85, 1.0 * c, 0.36 * c, 0.01 * c, 1, 0.15, 0.05);
          if (!low) {
            // embers lifting off the lens now and then
            const n = this.emit(i, 1.6 * on, dt);
            if (n > 0) {
              const o = P.reset();
              o.gravity = -0.25; o.turb = 0.08; o.fadeIn = 0.3; o.fadePow = 1; o.additive = 0.7;
              for (let j = 0; j < n; j++) {
                const a = R() * 6.283, rad = R() * SMALL.lens * 0.85;
                P.spawn(x + Math.cos(a) * rad, SMALL.top, z + Math.sin(a) * rad, 0, 0.3 + R() * 0.35, 0, 0.8 + R() * 0.6, 0.035 + R() * 0.02, 0.01, 1.1, 0.55, 0.1, 0.85, SPR.ember);
              }
              P.reset();
            }
          }
        }
        if (flash > 0.02) {
          const f = flash * flash * 0.8;
          this.glint(x, 0.15, z, 1.4, 1.0 * f, 0.6 * f, 0.12 * f, 1, 0.15, 0.05);
        }
      }
    }
    if (this.nGlints === 0) {
      // one unseen sprite keeps the shader drawn
      this.glints.fill(0, 0, GLINT_STRIDE);
      this.nGlints = 1;
    }
    this.glintGeo.instanceCount = this.nGlints;
    this.glintBuf.needsUpdate = true;
    this.stateAll.needsUpdate = true;
    this.stateSmall.needsUpdate = true;
    this.stateBig.needsUpdate = true;
    this.orb.needsUpdate = true;
    this.orbS.needsUpdate = true;
    this.flameS.needsUpdate = true;
  }

  // A car took pad `i`: everything flares and the charge leaves with the car.
  collect(i: number, car: Mover | undefined, P: Particles, R: () => number): void {
    if (i < 0 || i >= this.count) return;
    this.flash[i] = 1;
    const big = this.isBig[i] === 1;
    const x = this.px[i], z = this.pz[i];
    const cv = car ? car.body.vel : null;
    const cx = cv ? cv.x * S : 0, cz = cv ? cv.y * S : 0; // the car's speed over the ground, m/s
    const y = big ? ORB_Y : 0.15;
    const o = P.reset();
    o.ease = 3; o.fadePow = 1.6; o.additive = 0.6;
    P.spawn(x, y, z, cx * 0.5, 0, cz * 0.5, big ? 0.2 : 0.13, 0.4, big ? 2.6 : 1.3, 1.0, 0.45, 0.05, big ? 0.6 : 0.42, SPR.glow);
    // the charge goes with the car: sparks thrown after it that it outruns
    P.reset();
    o.additive = 0.75; o.heat = 0.8; o.drag = 2.2; o.gravity = -1.2; o.stretch = 0.035; o.fadePow = 1.2;
    const n = big ? 34 : 12;
    for (let j = 0; j < n; j++) {
      const a = R() * 6.283, sp = big ? 1.5 + R() * 4.5 : 0.8 + R() * 2.6, follow = 0.55 + R() * 0.4;
      const h = big ? 0.25 + R() * 0.6 : 0.08 + R() * 0.12;
      P.spawn(x + Math.cos(a) * 0.2, h, z + Math.sin(a) * 0.2, cx * follow + Math.cos(a) * sp, 1 + R() * (big ? 5 : 2.5), cz * follow + Math.sin(a) * sp,
        0.3 + R() * 0.45, 0.035, 0.01, 1.1, 0.58, 0.1, 1, SPR.spark, MODE.stretch);
    }
    P.reset();
  }

  // pad `i` is ready again: a small pop
  private back(i: number, P: Particles, R: () => number): void {
    const big = this.isBig[i] === 1;
    const x = this.px[i], z = this.pz[i];
    const o = P.reset();
    if (big) {
      o.gravity = -1; o.drag = 2; o.heat = 0.6; o.additive = 0.7;
      for (let j = 0; j < 14; j++) {
        const a = R() * 6.283, sp = 0.8 + R() * 2;
        P.spawn(x, ORB_Y, z, Math.cos(a) * sp, (R() - 0.3) * 3, Math.sin(a) * sp, 0.35 + R() * 0.4, 0.06, 0.015, 1.1, 0.56, 0.1, 1, SPR.ember);
      }
    } else {
      o.gravity = -0.6; o.drag = 2.5; o.heat = 0.5; o.additive = 0.7;
      for (let j = 0; j < 6; j++) {
        const a = R() * 6.283, sp = 0.4 + R() * 0.9;
        P.spawn(x, 0.12, z, Math.cos(a) * sp, 0.3 + R() * 1.2, Math.sin(a) * sp, 0.3 + R() * 0.3, 0.045, 0.012, 1.1, 0.56, 0.1, 1, SPR.ember);
      }
    }
    P.reset();
  }
}
