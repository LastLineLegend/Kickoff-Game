// The boost flames at the ports: one instanced mesh holding two layers per jet, drawn in one call.
//  - the flame: a body of revolution whose silhouette is torn into tongues by noise that runs down it, so it
//    changes shape every frame; hard-edged, in the team's colour, hotter towards the middle and the root;
//  - the core: a short white-hot cone inside it, pinched into standing shock diamonds.
// Seen end on (the chase camera looks almost straight up the jets) the flame becomes a ragged star of tongues
// round a white disc. Colours are scene light: the core is many times brighter than white, so the glow pass
// picks it up; the flame's body sits near 1.

import * as THREE from 'three';
import { FX, FX_BLEND, FX_OUT, GAIN, SCENE_LIGHT } from './particles.ts';

const VERT = /* glsl */ `
uniform float uTime;
uniform sampler2D uNoise;
attribute vec4 aFl; // power, seed, surge (0..1: supersonic), layer (0 flame, 1 core)
attribute vec3 aColA;
attribute vec3 aColB;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
varying vec3 vColA;
varying vec3 vColB;
varying vec4 vFl;
varying vec3 vAxis;
void main() {
  float v = uv.y;
  float power = aFl.x;
  float seed = aFl.y;
  float surge = aFl.z;
  float core = aFl.w;
  vUv = uv; vN = vec3(1.0, 0.0, 0.0); vV = vec3(0.0, 0.0, 1.0); vAxis = vec3(0.0, 1.0, 0.0);
  vColA = aColA; vColB = aColB; vFl = aFl;
  if (power < 0.004) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  float a = uv.x * 6.2831853;
  // length flickers frame to frame; the tongues run down the flame and twist slowly
  float f1 = texture2D(uNoise, vec2(uTime * 2.3 + seed, seed * 3.1 + core * 0.5)).r;
  float f2 = texture2D(uNoise, vec2(uTime * 7.9 + seed * 5.0, 0.37 + seed)).g;
  float lenK = 0.8 + 0.32 * f1 + 0.16 * f2;
  float tw = uv.x + uTime * 0.35 + seed;
  float t1 = texture2D(uNoise, vec2(tw * 3.0, v * 0.9 - uTime * 5.3 + seed)).r;
  float t2 = texture2D(uNoise, vec2(tw * 6.0 - seed, v * 2.2 - uTime * 9.7)).b;
  float tongue = (t1 - 0.5) * 1.5 + (t2 - 0.5) * 0.8;
  float rad = 1.0 + tongue * (0.12 + 0.95 * v) * (1.0 - core);
  // shock diamonds pinch the core
  float dn = 3.0 + 2.0 * surge;
  rad *= mix(1.0, 0.62 + 0.38 * abs(cos(v * 3.14159 * dn)), core);
  // the tip whips about
  vec2 sway = vec2(texture2D(uNoise, vec2(uTime * 3.1 + seed, 0.8)).r, texture2D(uNoise, vec2(0.6, uTime * 3.4 + seed)).g) - 0.5;
  sway *= v * v * 1.6 * (1.0 - core);
  vec3 p = vec3(position.x * rad + sway.x, position.y * lenK, position.z * rad + sway.y);
  vec4 world = instanceMatrix * vec4(p, 1.0);
  vec3 nl = vec3(cos(a), 0.0, sin(a));
  vN = mat3(instanceMatrix) * nl;
  vV = cameraPosition - world.xyz;
  vAxis = mat3(instanceMatrix) * vec3(0.0, 1.0, 0.0);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAG = /* glsl */ `
${FX_OUT}
uniform float uTime;
uniform float uGain;
uniform sampler2D uNoise;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
varying vec3 vColA;
varying vec3 vColB;
varying vec4 vFl;
varying vec3 vAxis;
void main() {
  float power = vFl.x;
  if (power < 0.004) discard;
  float along = clamp(vUv.y, 0.0, 1.0);
  float seed = vFl.y;
  float surge = vFl.z;
  float isCore = vFl.w;
  vec3 view = normalize(vV);
  float al = length(vAxis), nl = length(vN);
  vec3 axis = al > 1e-6 ? vAxis / al : vec3(0.0, 1.0, 0.0);
  vec3 nrm = nl > 1e-6 ? vN / nl : vec3(1.0, 0.0, 0.0);
  float endOn = abs(dot(view, axis));
  // how much gas the eye looks through here: most through the middle, all of it end on
  float thick = clamp(abs(dot(nrm, view)) + endOn * endOn * 0.85, 0.0, 1.0);
  float n1 = texture2D(uNoise, vec2(vUv.x * 3.0 + seed, along * 0.8 - uTime * 6.1)).r;
  float n2 = texture2D(uNoise, vec2(vUv.x * 7.0 - seed, along * 2.0 - uTime * 11.3)).g;
  float n = n1 * 0.6 + n2 * 0.4;
  vec3 col;
  float e;
  if (isCore > 0.5) {
    // white-hot, with brighter knots where the shock diamonds stand
    float dn = 3.0 + 2.0 * surge;
    float knot = pow(abs(cos(along * 3.14159 * dn + 1.5708)), 4.0);
    float tip = smoothstep(1.0, 0.55, along);
    float body = smoothstep(along * 1.1 - 0.25, along * 1.1 - 0.15, n + (1.0 - along) * 0.5);
    col = mix(vec3(1.0), vColA, 0.22 - 0.1 * surge) * (2.2 + 1.2 * knot + 1.0 * surge);
    // a hard silhouette: the core is a solid shape, not a glow
    e = smoothstep(0.28, 0.42, thick) * tip * body;
  } else {
    // the flame: solid at the root, torn into tongues with hard edges towards the tip
    float th = along * 1.08 - 0.1;
    float body = smoothstep(th - 0.035, th + 0.035, n * 0.95 + (1.0 - along) * 0.42);
    float heat = pow(1.0 - along, 1.5);
    float inner = pow(thick, 3.5);
    vec3 cOuter = mix(vColB, vColA, smoothstep(0.05, 0.6, heat));
    vec3 cInner = mix(vColA, vec3(1.0), 0.28) * 1.35;
    col = mix(cOuter * (0.75 + 0.45 * heat), cInner, inner * (0.4 + 0.6 * heat));
    // a crisp bright lip where the gas leaves the port
    col += vec3(0.5) * smoothstep(0.1, 0.0, along) * inner;
    e = clamp((0.42 + 0.58 * pow(thick, 1.2)) * body * (0.72 + 0.28 * heat), 0.0, 1.0);
  }
  e *= min(power, 1.0);
  if (!(e >= 0.004)) discard;
  vec3 lin = fxOut(col * uGain);
  gl_FragColor = vec4(lin * e, e * 0.85);
}
`;

export class Flames {
  readonly mesh: THREE.InstancedMesh;
  readonly max: number; // jets
  private fl: THREE.InstancedBufferAttribute;
  private colA: THREE.InstancedBufferAttribute;
  private colB: THREE.InstancedBufferAttribute;
  private mat: THREE.ShaderMaterial;
  private m = new THREE.Matrix4();

  constructor(noise: THREE.Texture, max: number) {
    this.max = max;
    const rings = 28, seg = 22;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    // a short swell out of the port, then a taper to a point
    for (let j = 0; j <= rings; j++) {
      const v = j / rings;
      const s = Math.min(1, v / 0.12);
      const r = (0.72 + 0.28 * s * s * (3 - 2 * s)) * Math.pow(1 - v, 0.8);
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        pos.push(Math.cos(a) * r, v, Math.sin(a) * r);
        uv.push(i / seg, v);
      }
    }
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < seg; i++) {
        const a = j * (seg + 1) + i, b = a + seg + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const n = max * 2; // flames first, then cores (drawn over them)
    this.fl = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    this.colA = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.colB = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    for (const a of [this.fl, this.colA, this.colB]) a.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < max; i++) (this.fl.array as Float32Array)[(max + i) * 4 + 3] = 1;
    g.setAttribute('aFl', this.fl);
    g.setAttribute('aColA', this.colA);
    g.setAttribute('aColB', this.colB);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uGain: { value: GAIN }, uNoise: { value: noise }, uHdr: FX.hdr },
      defines: { ...SCENE_LIGHT },
      vertexShader: VERT, fragmentShader: FRAG,
      ...FX_BLEND,
    });
    this.mesh = new THREE.InstancedMesh(g, this.mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, this.m.identity());
  }

  private put(i: number, px: number, py: number, pz: number, ax: number, ay: number, az: number, sx: number, sy: number, sz: number, radius: number, length: number): void {
    const ux = ay * sz - az * sy, uy = az * sx - ax * sz, uz = ax * sy - ay * sx;
    this.m.set(
      sx * radius, ax * length, ux * radius, px,
      sy * radius, ay * length, uy * radius, py,
      sz * radius, az * length, uz * radius, pz,
      0, 0, 0, 1,
    );
    this.mesh.setMatrixAt(i, this.m);
  }

  // one jet: port position, the unit axis it fires along, a unit side vector, the flame's radius and length
  // (metres), the core's share of each, power 0..1, a seed, colours (hot, cool), supersonic 0..1
  set(
    i: number, px: number, py: number, pz: number, ax: number, ay: number, az: number, sx: number, sy: number, sz: number,
    radius: number, length: number, coreR: number, coreL: number, power: number, seed: number, a: readonly number[], b: readonly number[], surge: number,
  ): void {
    this.put(i, px, py, pz, ax, ay, az, sx, sy, sz, radius, length);
    this.put(this.max + i, px, py, pz, ax, ay, az, sx, sy, sz, radius * coreR, length * coreL);
    const f = this.fl.array as Float32Array;
    const ca = this.colA.array as Float32Array, cb = this.colB.array as Float32Array;
    for (let k = 0; k < 2; k++) {
      const j = k ? this.max + i : i;
      f[j * 4] = power; f[j * 4 + 1] = seed + k * 0.37; f[j * 4 + 2] = surge;
      ca[j * 3] = a[0]; ca[j * 3 + 1] = a[1]; ca[j * 3 + 2] = a[2];
      cb[j * 3] = b[0]; cb[j * 3 + 1] = b[1]; cb[j * 3 + 2] = b[2];
    }
  }

  off(i: number): void {
    const f = this.fl.array as Float32Array;
    f[i * 4] = 0;
    f[(this.max + i) * 4] = 0;
  }

  end(time: number, gain: number): void {
    this.mat.uniforms.uTime.value = time;
    this.mat.uniforms.uGain.value = gain;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fl.needsUpdate = true;
    this.colA.needsUpdate = true;
    this.colB.needsUpdate = true;
  }
}
