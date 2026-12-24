// The exhaust behind each boost jet: a camera-facing strip through the gas the jet has thrown out.
// Each point is a parcel of gas: where and how fast it left the nozzle and when. Every frame it is moved on in
// closed form (it leaves at the jet's speed and is slowed by the air), drifts and curls a little as it ages, and
// widens. The shader tears the strip into strands with noise that is fixed to the parcels (so the texture flows
// out of the nozzle with the gas) and eats it away as it cools: a hot core line that breaks into dashes, inside a
// band in the team's colour with hard, ragged edges. One draw call for every jet.

import * as THREE from 'three';
import { FX, FX_BLEND, FX_OUT, GAIN, SCENE_LIGHT } from './particles.ts';

const VERT = /* glsl */ `
attribute vec4 aCol; // colour (scene light), strength
attribute vec4 aPar; // age 0..1, parcel coordinate, heat (supersonic), seed
attribute vec3 aEdge; // the colour of the band's edges
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vPar;
varying vec3 vEdge;
void main() {
  vUv = uv;
  vCol = aCol;
  vEdge = aEdge;
  vPar = aPar;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
${FX_OUT}
uniform float uGain;
uniform sampler2D uNoise;
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vPar;
varying vec3 vEdge;
void main() {
  float x = vUv.x * 2.0 - 1.0;
  float age = vPar.x;
  float te = vPar.y;
  float heat = vPar.z;
  float seed = vPar.w;
  float n1 = texture2D(uNoise, vec2(x * 0.32 + seed, te * 2.1)).r;
  float n2 = texture2D(uNoise, vec2(x * 0.75 - seed * 1.7, te * 4.7 + 0.31)).g;
  float n3 = texture2D(uNoise, vec2(seed * 3.0 + x * 0.1, te * 13.7)).b;
  // the band: ragged hard edges that close in as the gas cools, splitting it into strands
  float ax = abs(x + (n3 - 0.5) * 0.35 * age);
  float body = (1.0 - ax) * 0.8 + (n1 - 0.5) * (0.55 + 0.9 * age) + (n2 - 0.5) * 0.5 * age;
  float cut = 0.1 + age * 0.72;
  float band = smoothstep(cut, cut + 0.05, body);
  // a second, brighter layer inside it with its own hard edge
  float inner = smoothstep(cut + 0.22, cut + 0.27, body);
  // the core: a hot line down the middle that breaks into dashes further out
  float cx = abs(x + (n2 - 0.5) * 0.5 * age);
  float dash = smoothstep(0.3 + age * 0.8, 0.36 + age * 0.8, n1 * 0.6 + n3 * 0.6 + heat * 0.08);
  float core = smoothstep(0.24 + 0.1 * heat, 0.12 + 0.06 * heat, cx) * dash * (1.0 - age * 0.6);
  float e = max(band * (0.78 - 0.4 * age), core) * vCol.a;
  if (!(e >= 0.004)) discard;
  vec3 col = vCol.rgb;
  float top = max(col.r, max(col.g, col.b));
  // the core runs white-hot with the team's tint; the band is the team's colour inside, its deep shade at the edges
  vec3 hot = mix(col, vec3(top), 0.6) * (1.8 + 0.5 * heat);
  vec3 lin = mix(mix(vEdge, col, inner), hot, clamp(core * 1.3, 0.0, 1.0)) * uGain;
  gl_FragColor = vec4(fxOut(lin) * e, e * 0.75);
}
`;

export class Exhaust {
  readonly mesh: THREE.Mesh;
  // per strip, set before feeding: life (s), width at the nozzle (m), colour (hot, then cooled), seed
  readonly life: Float32Array;
  readonly width: Float32Array;
  readonly hot: Float32Array;
  readonly cool: Float32Array;
  private seed: Float32Array;
  private count: number;
  private S: number;
  private every = 1 / 75;
  // parcels: emitted position and velocity, time, strength, heat
  private px: Float32Array; private py: Float32Array; private pz: Float32Array;
  private vx: Float32Array; private vy: Float32Array; private vz: Float32Array;
  private tm: Float32Array; private wt: Float32Array; private ht: Float32Array;
  // a sideways direction for each parcel to drift towards (the jet's frame when it left)
  private sx: Float32Array; private sy: Float32Array; private sz: Float32Array;
  private head: Int32Array;
  private on: Uint8Array;
  private idle: Uint8Array;
  private lastPush: Float32Array;
  readonly edge: Float32Array;
  private pos: Float32Array; private col: Float32Array; private par: Float32Array; private edg: Float32Array;
  private posAttr: THREE.BufferAttribute; private colAttr: THREE.BufferAttribute; private parAttr: THREE.BufferAttribute; private edgAttr: THREE.BufferAttribute;
  private mat: THREE.ShaderMaterial;
  private drag = 7;

  constructor(noise: THREE.Texture, count: number, samples: number) {
    this.count = count;
    this.S = samples;
    const n = count * samples;
    this.px = new Float32Array(n); this.py = new Float32Array(n); this.pz = new Float32Array(n);
    this.vx = new Float32Array(n); this.vy = new Float32Array(n); this.vz = new Float32Array(n);
    this.sx = new Float32Array(n); this.sy = new Float32Array(n); this.sz = new Float32Array(n);
    this.tm = new Float32Array(n).fill(-1e6); this.wt = new Float32Array(n); this.ht = new Float32Array(n);
    this.head = new Int32Array(count);
    this.on = new Uint8Array(count);
    this.idle = new Uint8Array(count);
    this.lastPush = new Float32Array(count).fill(-1e6);
    this.life = new Float32Array(count).fill(0.2);
    this.width = new Float32Array(count).fill(0.15);
    this.hot = new Float32Array(count * 3).fill(1);
    this.cool = new Float32Array(count * 3).fill(1);
    this.edge = new Float32Array(count * 3).fill(0.5);
    this.edg = new Float32Array(n * 2 * 3);
    this.seed = new Float32Array(count);
    for (let i = 0; i < count; i++) this.seed[i] = (i * 0.618034) % 1;
    this.pos = new Float32Array(n * 2 * 3);
    this.col = new Float32Array(n * 2 * 4);
    this.par = new Float32Array(n * 2 * 4);
    const uv = new Float32Array(n * 2 * 2);
    const index: number[] = [];
    for (let r = 0; r < count; r++) {
      for (let j = 0; j < samples; j++) {
        const v = (r * samples + j) * 2;
        uv[v * 2] = 0; uv[v * 2 + 1] = j / (samples - 1);
        uv[v * 2 + 2] = 1; uv[v * 2 + 3] = j / (samples - 1);
        if (j < samples - 1) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.parAttr = new THREE.BufferAttribute(this.par, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr);
    g.setAttribute('aCol', this.colAttr);
    g.setAttribute('aPar', this.parAttr);
    this.edgAttr = new THREE.BufferAttribute(this.edg, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aEdge', this.edgAttr);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(index);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uGain: { value: GAIN }, uHdr: FX.hdr, uNoise: { value: noise } },
      defines: { ...SCENE_LIGHT },
      vertexShader: VERT, fragmentShader: FRAG,
      ...FX_BLEND,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  private push(r: number, t: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, sx: number, sy: number, sz: number, w: number, h: number): void {
    const hd = (this.head[r] + 1) % this.S;
    this.head[r] = hd;
    this.set(r * this.S + hd, t, x, y, z, vx, vy, vz, sx, sy, sz, w, h);
  }
  private set(i: number, t: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, sx: number, sy: number, sz: number, w: number, h: number): void {
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.sx[i] = sx; this.sy[i] = sy; this.sz[i] = sz;
    this.tm[i] = t; this.wt[i] = w; this.ht[i] = h;
  }

  // every frame for every strip: the nozzle, the gas's velocity as it leaves, a side direction of the jet,
  // how strongly it draws (0 = not drawing) and how hot (supersonic 0..1)
  feed(r: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, sx: number, sy: number, sz: number, w: number, heat: number, time: number): void {
    if (w > 0) {
      this.idle[r] = 0;
      if (!this.on[r]) {
        this.push(r, time, x, y, z, vx, vy, vz, sx, sy, sz, 0, heat);
        this.push(r, time, x, y, z, vx, vy, vz, sx, sy, sz, w, heat);
        this.on[r] = 1;
        this.lastPush[r] = time;
        return;
      }
      // the newest parcel rides at the nozzle until the next one is laid down
      this.set(r * this.S + this.head[r], time, x, y, z, vx, vy, vz, sx, sy, sz, w, heat);
      if (time - this.lastPush[r] >= this.every) {
        this.push(r, time, x, y, z, vx, vy, vz, sx, sy, sz, w, heat);
        this.lastPush[r] = time;
      }
    } else if (this.on[r]) {
      const i = r * this.S + this.head[r];
      this.push(r, this.tm[i], this.px[i], this.py[i], this.pz[i], this.vx[i], this.vy[i], this.vz[i], this.sx[i], this.sy[i], this.sz[i], 0, this.ht[i]);
      this.on[r] = 0;
    }
  }

  clear(): void {
    this.tm.fill(-1e6);
    this.wt.fill(0);
    this.on.fill(0);
    this.idle.fill(0);
  }

  build(cx: number, cy: number, cz: number, time: number, gain: number): void {
    const S = this.S, k = this.drag;
    const pos = this.pos, col = this.col, par = this.par;
    for (let r = 0; r < this.count; r++) {
      if (this.idle[r]) continue;
      const base = r * S;
      const life = this.life[r];
      if (!this.on[r] && time - this.tm[base + this.head[r]] >= life) this.idle[r] = 1;
      const halfW = this.width[r] * 0.5;
      const hr = this.hot[r * 3], hg = this.hot[r * 3 + 1], hb = this.hot[r * 3 + 2];
      const cr = this.cool[r * 3], cg = this.cool[r * 3 + 1], cb = this.cool[r * 3 + 2];
      const seed = this.seed[r];
      const er = this.edge[r * 3], eg = this.edge[r * 3 + 1], eb = this.edge[r * 3 + 2];
      let lx = 0, ly = 0, lz = 0, ltx = 0, lty = 0, ltz = 1;
      let prevX = 0, prevY = 0, prevZ = 0;
      for (let j = 0; j < S; j++) {
        const i = base + ((this.head[r] - j + S * 2) % S);
        const t = time - this.tm[i];
        const live = t < life && t >= 0;
        const a01 = live ? t / life : 1;
        let x = lx, y = ly, z = lz;
        if (live || j === 0) {
          const tt = t > 0 ? t : 0;
          const f = (1 - Math.exp(-k * tt)) / k;
          // drift: a slow sideways curl that grows with age, and the hot gas rising a touch
          const te = this.tm[i];
          const curl = 0.55 * tt * tt * 6;
          const cs = Math.sin(te * 11.3 + seed * 40) * 0.7 + Math.sin(te * 29.1 + seed * 13) * 0.3;
          x = this.px[i] + this.vx[i] * f + this.sx[i] * cs * curl;
          y = this.py[i] + this.vy[i] * f + this.sy[i] * cs * curl + 0.6 * tt * tt;
          z = this.pz[i] + this.vz[i] * f + this.sz[i] * cs * curl;
        }
        // direction along the strip, from the neighbour nearer the head
        let tx = j > 0 ? prevX - x : ltx, ty = j > 0 ? prevY - y : lty, tz = j > 0 ? prevZ - z : ltz;
        if (tx * tx + ty * ty + tz * tz < 1e-8) { tx = ltx; ty = lty; tz = ltz; }
        ltx = tx; lty = ty; ltz = tz;
        prevX = x; prevY = y; prevZ = z;
        lx = x; ly = y; lz = z;
        const vx = cx - x, vy = cy - y, vz = cz - z;
        let ox = ty * vz - tz * vy, oy = tz * vx - tx * vz, oz = tx * vy - ty * vx;
        const ol = Math.sqrt(ox * ox + oy * oy + oz * oz);
        if (ol > 1e-6) { ox /= ol; oy /= ol; oz /= ol; } else { ox = 1; oy = 0; oz = 0; }
        const hw = halfW * (0.6 + 1.4 * a01);
        const v = (base + j) * 2;
        pos[v * 3] = x - ox * hw; pos[v * 3 + 1] = y - oy * hw; pos[v * 3 + 2] = z - oz * hw;
        pos[v * 3 + 3] = x + ox * hw; pos[v * 3 + 4] = y + oy * hw; pos[v * 3 + 5] = z + oz * hw;
        const dc = Math.sqrt(vx * vx + vy * vy + vz * vz);
        const near = dc < 0.6 ? 0 : dc > 2 ? 1 : (dc - 0.6) / 1.4;
        const fade = 1 - a01;
        const a = live ? this.wt[i] * Math.min(1, fade * 2.2) * (j === 0 ? 0.35 : 1) * near : 0;
        const r1 = hr + (cr - hr) * a01, g1 = hg + (cg - hg) * a01, b1 = hb + (cb - hb) * a01;
        col[v * 4] = r1; col[v * 4 + 1] = g1; col[v * 4 + 2] = b1; col[v * 4 + 3] = a;
        col[v * 4 + 4] = r1; col[v * 4 + 5] = g1; col[v * 4 + 6] = b1; col[v * 4 + 7] = a;
        const pc = this.tm[i] % 512;
        const ec = 1 - 0.45 * a01;
        this.edg[v * 3] = er * ec; this.edg[v * 3 + 1] = eg * ec; this.edg[v * 3 + 2] = eb * ec;
        this.edg[v * 3 + 3] = er * ec; this.edg[v * 3 + 4] = eg * ec; this.edg[v * 3 + 5] = eb * ec;
        par[v * 4] = a01; par[v * 4 + 1] = pc; par[v * 4 + 2] = this.ht[i]; par[v * 4 + 3] = seed;
        par[v * 4 + 4] = a01; par[v * 4 + 5] = pc; par[v * 4 + 6] = this.ht[i]; par[v * 4 + 7] = seed;
      }
    }
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.parAttr.needsUpdate = true;
    this.edgAttr.needsUpdate = true;
    this.mat.uniforms.uGain.value = gain;
  }
}
