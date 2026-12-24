// Shock rings drawn by the shader, crisp at any size (the goal blast that uses them is in goal.ts).

import * as THREE from 'three';
import { ARENA_GLSL, FX, FX_BLEND, FX_OUT, GAIN, SCENE_LIGHT } from './particles.ts';

const RING_VERT = /* glsl */ `
attribute vec4 aPos; // centre, radius
attribute vec4 aNrm; // normal, band width (share of radius)
attribute vec4 aCol;
varying vec2 vP;
varying vec4 vCol;
varying float vBand;
varying vec3 vW;
void main() {
  vec3 n = normalize(aNrm.xyz + vec3(0.0, 1e-6, 0.0));
  vec3 tx = normalize(cross(n, abs(n.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 ty = cross(n, tx);
  vP = position.xy * 2.0;
  vCol = aCol;
  vBand = max(aNrm.w, 0.02);
  vec3 world = aPos.xyz + (tx * position.x + ty * position.y) * 2.0 * aPos.w;
  // (the ring lies a little above the surface it runs over)
  vW = world + n * 0.5;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;
const RING_FRAG = /* glsl */ `
${FX_OUT}
uniform float uGain;
varying vec2 vP;
varying vec4 vCol;
varying float vBand;
varying vec3 vW;
${ARENA_GLSL}
void main() {
  float r = length(vP);
  float aa = max(fwidth(r), 1e-4);
  float lead = 1.0 - smoothstep(0.97 - aa, 0.97 + aa, r);
  float tail = pow(smoothstep(0.97 - vBand, 0.97, r), 2.6);
  // a ring never shows beyond the pitch's own surfaces
  float e = lead * tail * vCol.a * smoothstep(0.0, 0.4, arenaD(vW));
  if (!(e >= 0.003)) discard;
  // the front itself burns hot, the pressure behind it keeps the colour
  vec3 lin = vCol.rgb * (1.0 + 1.6 * pow(tail, 7.0)) * uGain;
  lin = fxOut(lin);
  gl_FragColor = vec4(lin * e, e * 0.2);
}
`;
const MAX_SHOCK = 32;
// start, life, x, y, z, nx, ny, nz, r0, r1, band, r, g, b, a
const SF = 15;

// Expanding rings (flat, any orientation), a few dozen at most.
export class Shocks {
  readonly rings: THREE.Mesh;
  private s = new Float32Array(MAX_SHOCK * SF);
  private next = 0;
  private rPos: THREE.InstancedBufferAttribute; private rNrm: THREE.InstancedBufferAttribute; private rCol: THREE.InstancedBufferAttribute;
  private rGeo: THREE.InstancedBufferGeometry;
  private rMat: THREE.ShaderMaterial;

  constructor() {
    const dyn = (n: number): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHOCK * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.rGeo = new THREE.InstancedBufferGeometry();
    this.rGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    this.rGeo.setIndex([0, 1, 2, 0, 2, 3]);
    this.rPos = dyn(4); this.rNrm = dyn(4); this.rCol = dyn(4);
    this.rGeo.setAttribute('aPos', this.rPos);
    this.rGeo.setAttribute('aNrm', this.rNrm);
    this.rGeo.setAttribute('aCol', this.rCol);
    this.rMat = new THREE.ShaderMaterial({
      uniforms: { uGain: { value: GAIN }, uHdr: FX.hdr }, defines: { ...SCENE_LIGHT }, vertexShader: RING_VERT, fragmentShader: RING_FRAG, ...FX_BLEND,
    });
    this.rings = new THREE.Mesh(this.rGeo, this.rMat);
    this.rings.frustumCulled = false;
    this.rings.renderOrder = 6;
    this.clear();
  }

  add(
    time: number, delay: number, life: number, x: number, y: number, z: number, nx: number, ny: number, nz: number,
    r0: number, r1: number, band: number, r: number, g: number, b: number, a: number,
  ): void {
    const s = this.s;
    let i = this.next * SF;
    this.next = (this.next + 1) % MAX_SHOCK;
    s[i++] = time + delay; s[i++] = life; s[i++] = x; s[i++] = y; s[i++] = z; s[i++] = nx; s[i++] = ny; s[i++] = nz;
    s[i++] = r0; s[i++] = r1; s[i++] = band; s[i++] = r; s[i++] = g; s[i++] = b; s[i++] = a;
  }

  clear(): void {
    this.s.fill(0);
    for (let i = 0; i < MAX_SHOCK; i++) this.s[i * SF] = -1e6;
  }

  update(time: number, gain: number): void {
    const s = this.s;
    let nr = 0;
    const rp = this.rPos.array as Float32Array, rn = this.rNrm.array as Float32Array, rc = this.rCol.array as Float32Array;
    for (let k = 0; k < MAX_SHOCK; k++) {
      const i = k * SF;
      const life = s[i + 1];
      const age = time - s[i];
      if (life <= 0 || age < 0 || age >= life) continue;
      const t = age / life;
      const grow = 1 - Math.pow(1 - t, 3);
      rp[nr * 4] = s[i + 2]; rp[nr * 4 + 1] = s[i + 3]; rp[nr * 4 + 2] = s[i + 4]; rp[nr * 4 + 3] = s[i + 8] + (s[i + 9] - s[i + 8]) * grow;
      rn[nr * 4] = s[i + 5]; rn[nr * 4 + 1] = s[i + 6]; rn[nr * 4 + 2] = s[i + 7]; rn[nr * 4 + 3] = s[i + 10];
      rc[nr * 4] = s[i + 11]; rc[nr * 4 + 1] = s[i + 12]; rc[nr * 4 + 2] = s[i + 13]; rc[nr * 4 + 3] = s[i + 14] * Math.pow(1 - t, 1.6);
      nr++;
    }
    // always draw at least one (invisible) ring, so the shader stays warm
    if (nr === 0) { rp[0] = 0; rp[1] = 5; rp[2] = 0; rp[3] = 0; rn[0] = 0; rn[1] = 1; rn[2] = 0; rn[3] = 0.2; rc[3] = 0; nr = 1; }
    this.rGeo.instanceCount = nr;
    this.rPos.needsUpdate = this.rNrm.needsUpdate = this.rCol.needsUpdate = true;
    this.rMat.uniforms.uGain.value = gain;
  }
}

export type TeamColors = { main: readonly number[]; bright: readonly number[]; deep: readonly number[] };
