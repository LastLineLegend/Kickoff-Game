// Sprites that follow something every frame (glows, light pools on the grass) and ribbon trails.
// Both are small fixed buffers rewritten each frame.

import * as THREE from 'three';
import { ATLAS_GRID } from './textures.ts';
import { FX, FX_BLEND, FX_OUT, GAIN, SCENE_LIGHT, quadGeometry, spriteMaterial } from './particles.ts';

const GLOW_VERT = /* glsl */ `
attribute vec4 aPos;
attribute vec4 aCol;
attribute vec4 aPar;
attribute vec4 aNrm;
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vFx;
void main() {
  vec3 p = aPos.xyz;
  float size = aPos.w;
  float rot = aPar.z;
  float cr = cos(rot), sr = sin(rot);
  vec2 c = vec2(position.x * aPar.w, position.y);
  vec2 rc = vec2(c.x * cr - c.y * sr, c.x * sr + c.y * cr) * size;
  vec3 world;
  float soft = 0.0;
  if (dot(aNrm.xyz, aNrm.xyz) < 0.01) {
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 toCam = cameraPosition - p;
    float tl = length(toCam);
    world = p + camRight * rc.x + camUp * rc.y + (tl > 1e-4 ? toCam / tl : vec3(0.0, 1.0, 0.0)) * aNrm.w;
    // a glow that reaches the grass fades into it instead of being cut off
    soft = min(size * 0.22, 1.5);
  } else {
    vec3 n = normalize(aNrm.xyz);
    vec3 tx = normalize(cross(n, abs(n.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 ty = cross(n, tx);
    world = p + tx * rc.x + ty * rc.y;
  }
  vec4 mv = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mv;
  float cell = aPar.x;
  vec2 cellXY = vec2(mod(cell, ${ATLAS_GRID}.0), floor(cell / ${ATLAS_GRID}.0));
  vUv = vec2((cellXY.x + uv.x) / ${ATLAS_GRID}.0, 1.0 - (cellXY.y + 1.0 - uv.y) / ${ATLAS_GRID}.0);
  float a = aCol.a * smoothstep(0.15, 0.8, -(viewMatrix * vec4(p, 1.0)).z);
  vColor = vec4(aCol.rgb, a);
  vFx = vec3(aPar.y, world.y, soft);
}
`;

export class Glows {
  readonly mesh: THREE.Mesh;
  private data: Float32Array;
  private buf: THREE.InstancedInterleavedBuffer;
  private geo: THREE.InstancedBufferGeometry;
  private mat: THREE.ShaderMaterial;
  private n = 0;
  private max: number;
  private range = { start: 0, count: 0 };

  constructor(atlas: THREE.Texture, max: number, renderOrder: number, polygonOffset = false) {
    this.max = max;
    this.data = new Float32Array(max * 16);
    this.geo = quadGeometry();
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, 16, 1);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    ['aPos', 'aCol', 'aPar', 'aNrm'].forEach((nm, i) => this.geo.setAttribute(nm, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    this.geo.instanceCount = 1;
    this.mat = spriteMaterial(GLOW_VERT, atlas);
    if (polygonOffset) {
      this.mat.polygonOffset = true;
      this.mat.polygonOffsetFactor = -2;
      this.mat.polygonOffsetUnits = -2;
    }
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
  }

  begin(): void {
    this.n = 0;
  }

  // facing the camera; `pull` moves it towards the camera so it is not cut by what it sits on
  add(x: number, y: number, z: number, size: number, r: number, g: number, b: number, a: number, sprite: number, additive = 1, rot = 0, aspect = 1, pull = 0): void {
    this.put(x, y, z, size, r, g, b, a, sprite, additive, rot, aspect, 0, 0, 0, pull);
  }

  // lying on a surface with the given normal
  addFlat(x: number, y: number, z: number, size: number, r: number, g: number, b: number, a: number, sprite: number, nx: number, ny: number, nz: number, additive = 1, rot = 0, aspect = 1): void {
    this.put(x, y, z, size, r, g, b, a, sprite, additive, rot, aspect, nx, ny, nz, 0);
  }

  private put(x: number, y: number, z: number, size: number, r: number, g: number, b: number, a: number, sprite: number, additive: number, rot: number, aspect: number, nx: number, ny: number, nz: number, pull: number): void {
    if (this.n >= this.max || !(a > 0.002)) return;
    const d = this.data;
    let i = this.n * 16;
    d[i++] = x; d[i++] = y; d[i++] = z; d[i++] = size;
    d[i++] = r; d[i++] = g; d[i++] = b; d[i++] = a;
    d[i++] = sprite; d[i++] = additive; d[i++] = rot; d[i++] = aspect;
    d[i++] = nx; d[i++] = ny; d[i++] = nz; d[i++] = pull;
    this.n++;
  }

  end(gain: number): void {
    if (this.n === 0) {
      // keep one hidden sprite drawn so the shader stays warm
      this.data.fill(0, 0, 16);
      this.n = 1;
    }
    this.geo.instanceCount = this.n;
    this.mat.uniforms.uGain.value = gain;
    // only the sprites drawn this frame are sent
    const ranges = this.buf.updateRanges;
    ranges.length = 0;
    this.range.count = this.n * 16;
    ranges.push(this.range);
    this.buf.needsUpdate = true;
  }
}

const RIBBON_VERT = /* glsl */ `
attribute vec4 aCol;
attribute vec2 aPar; // how fresh this point is (1 at the head, 0 where it ends), how hot the ribbon's middle is
varying vec2 vUv;
varying vec4 vCol;
varying vec2 vPar;
void main() {
  vUv = uv;
  vCol = aCol;
  vPar = aPar;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;
const RIBBON_FRAG = /* glsl */ `
${FX_OUT}
uniform float uGain;
varying vec2 vUv;
varying vec4 vCol;
varying vec2 vPar;
void main() {
  float x = vUv.x * 2.0 - 1.0;
  // with a hot middle the ribbon has a defined edge; without one it is a soft glow
  float across = mix(pow(max(0.0, 1.0 - x * x), 1.6), smoothstep(1.0, 0.72, abs(x)) * (0.55 + 0.45 * (1.0 - x * x)), min(vPar.y, 1.0));
  // a thin line of white heat down the middle, strongest where the ribbon is newest
  float core = exp(-x * x * 40.0) * vPar.y * (0.15 + 0.85 * vPar.x * vPar.x);
  float e = max(across, min(core, 1.0)) * vCol.a;
  if (!(e >= 0.003)) discard;
  vec3 lin = vCol.rgb * (1.0 + 0.6 * pow(across, 5.0));
  float top = max(vCol.r, max(vCol.g, vCol.b));
  lin = mix(lin, vec3(top) * 1.5 + lin * 0.7, clamp(core, 0.0, 1.0)) * uGain;
  lin = fxOut(lin);
  gl_FragColor = vec4(lin * e, e * 0.7);
}
`;

// Trails drawn as camera-facing strips through a short history of points.
export class Ribbons {
  readonly mesh: THREE.Mesh;
  readonly width: Float32Array;
  readonly life: Float32Array;
  readonly color: Float32Array; // r, g, b per ribbon
  readonly tail: Float32Array; // r, g, b the colour cools to along its length (negative = stays the same)
  readonly core: Float32Array; // how hot the line down the middle is (0 = none)
  readonly every: Float32Array; // seconds between points
  private count: number;
  private S: number;
  private px: Float32Array; private py: Float32Array; private pz: Float32Array;
  private tm: Float32Array; private wt: Float32Array;
  private head: Int32Array;
  private on: Uint8Array;
  private idle: Uint8Array;
  private lastPush: Float32Array;
  private pos: Float32Array; private col: Float32Array; private par: Float32Array;
  private posAttr: THREE.BufferAttribute; private colAttr: THREE.BufferAttribute; private parAttr: THREE.BufferAttribute;
  private mat: THREE.ShaderMaterial;

  constructor(count: number, samples: number) {
    this.count = count;
    this.S = samples;
    const n = count * samples;
    this.px = new Float32Array(n); this.py = new Float32Array(n); this.pz = new Float32Array(n);
    this.tm = new Float32Array(n).fill(-1e6); this.wt = new Float32Array(n);
    this.head = new Int32Array(count);
    this.on = new Uint8Array(count);
    this.idle = new Uint8Array(count);
    this.lastPush = new Float32Array(count).fill(-1e6);
    this.width = new Float32Array(count).fill(0.1);
    this.life = new Float32Array(count).fill(0.15);
    this.color = new Float32Array(count * 3).fill(1);
    this.tail = new Float32Array(count * 3).fill(-1);
    this.core = new Float32Array(count);
    this.every = new Float32Array(count).fill(1 / 100);
    this.pos = new Float32Array(n * 2 * 3);
    this.col = new Float32Array(n * 2 * 4);
    this.par = new Float32Array(n * 2 * 2);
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
    this.posAttr = new THREE.BufferAttribute(this.pos, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.col, 4);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.parAttr = new THREE.BufferAttribute(this.par, 2);
    this.parAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr);
    g.setAttribute('aCol', this.colAttr);
    g.setAttribute('aPar', this.parAttr);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(index);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uGain: { value: GAIN }, uHdr: FX.hdr },
      defines: { ...SCENE_LIGHT },
      vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG,
      ...FX_BLEND,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  private push(r: number, x: number, y: number, z: number, t: number, w: number): void {
    const h = (this.head[r] + 1) % this.S;
    this.head[r] = h;
    const i = r * this.S + h;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z; this.tm[i] = t; this.wt[i] = w;
  }

  // call every frame for every ribbon: where its head is now, and how strongly it draws (0 = not drawing)
  feed(r: number, x: number, y: number, z: number, w: number, time: number): void {
    if (w > 0) {
      this.idle[r] = 0;
      if (!this.on[r]) {
        this.push(r, x, y, z, time, 0);
        this.push(r, x, y, z, time, w);
        this.on[r] = 1;
        this.lastPush[r] = time;
        return;
      }
      const i = r * this.S + this.head[r];
      this.px[i] = x; this.py[i] = y; this.pz[i] = z; this.tm[i] = time; this.wt[i] = w;
      if (time - this.lastPush[r] >= this.every[r]) {
        this.push(r, x, y, z, time, w);
        this.lastPush[r] = time;
      }
    } else if (this.on[r]) {
      const i = r * this.S + this.head[r];
      this.push(r, this.px[i], this.py[i], this.pz[i], this.tm[i], 0);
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
    const S = this.S;
    const pos = this.pos, col = this.col, par = this.par;
    for (let r = 0; r < this.count; r++) {
      // a ribbon that has run out is written once more (as nothing) and then left alone
      if (this.idle[r]) continue;
      const base = r * S;
      const life = this.life[r];
      if (!this.on[r] && time - this.tm[base + this.head[r]] >= life) this.idle[r] = 1;
      const halfW = this.width[r] * 0.5;
      const cr = this.color[r * 3], cg = this.color[r * 3 + 1], cb = this.color[r * 3 + 2];
      const cool = this.tail[r * 3] >= 0;
      const tr = cool ? this.tail[r * 3] : cr, tg = cool ? this.tail[r * 3 + 1] : cg, tb = cool ? this.tail[r * 3 + 2] : cb;
      const core = this.core[r];
      let sx = 0, sy = 1, sz = 0;
      let lx = 0, ly = 0, lz = 0;
      for (let j = 0; j < S; j++) {
        const i = base + ((this.head[r] - j + S * 2) % S);
        const iPrev = base + ((this.head[r] - Math.max(j - 1, 0) + S * 2) % S);
        const iNext = base + ((this.head[r] - Math.min(j + 1, S - 1) + S * 2) % S);
        const fade = Math.max(0, 1 - (time - this.tm[i]) / life);
        // an expired point folds onto the last live one, so nothing is drawn out to where it used to be
        const x = fade > 0 || j === 0 ? this.px[i] : lx, y = fade > 0 || j === 0 ? this.py[i] : ly, z = fade > 0 || j === 0 ? this.pz[i] : lz;
        lx = x; ly = y; lz = z;
        let tx = this.px[iPrev] - this.px[iNext], ty = this.py[iPrev] - this.py[iNext], tz = this.pz[iPrev] - this.pz[iNext];
        // a neighbour that has long expired may be anywhere: lean on the live side only
        if (time - this.tm[iNext] >= life) { tx = this.px[iPrev] - x; ty = this.py[iPrev] - y; tz = this.pz[iPrev] - z; }
        const vx = cx - x, vy = cy - y, vz = cz - z;
        const ox = ty * vz - tz * vy, oy = tz * vx - tx * vz, oz = tx * vy - ty * vx;
        const ol = Math.sqrt(ox * ox + oy * oy + oz * oz);
        if (ol > 1e-6) { sx = ox / ol; sy = oy / ol; sz = oz / ol; }
        const hw = halfW * (0.25 + 0.75 * fade);
        const v = (base + j) * 2;
        pos[v * 3] = x - sx * hw; pos[v * 3 + 1] = y - sy * hw; pos[v * 3 + 2] = z - sz * hw;
        pos[v * 3 + 3] = x + sx * hw; pos[v * 3 + 4] = y + sy * hw; pos[v * 3 + 5] = z + sz * hw;
        // the head starts from nothing, so a trail never begins with a hard edge; and it thins out right at the lens
        const dc = Math.sqrt(vx * vx + vy * vy + vz * vz);
        const near = dc < 0.5 ? 0 : dc > 1.8 ? 1 : (dc - 0.5) / 1.3;
        const a = this.wt[i] * fade * fade * (j === 0 ? 0 : j === 1 ? 0.55 : 1) * near;
        const f2 = fade * fade;
        const r1 = tr + (cr - tr) * f2, g1 = tg + (cg - tg) * f2, b1 = tb + (cb - tb) * f2;
        col[v * 4] = r1; col[v * 4 + 1] = g1; col[v * 4 + 2] = b1; col[v * 4 + 3] = a;
        col[v * 4 + 4] = r1; col[v * 4 + 5] = g1; col[v * 4 + 6] = b1; col[v * 4 + 7] = a;
        par[v * 2] = fade; par[v * 2 + 1] = core;
        par[v * 2 + 2] = fade; par[v * 2 + 3] = core;
      }
    }
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.parAttr.needsUpdate = true;
    this.mat.uniforms.uGain.value = gain;
  }
}
