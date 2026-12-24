// Solid pieces thrown out by a goal blast: one instanced mesh of faceted shards (or of soft lumpy puffs, or of small
// balls), lit by the sun (dimmer under the
// roof), by the sky and by the blast itself, white-hot when they leave it and cooling to their own colour.
// They are real bodies as far as the pitch goes: they fall, strike the turf, walls and goal frame, tumble on,
// come to rest, and shrink away at the end of their time. A few dozen at most, moved on the CPU.

import * as THREE from 'three';
import { FX, FX_OUT, SCENE_LIGHT, SUN_GLSL, pitchDistance, pitchNormalTo, sunOrNone, type SunUniforms } from './particles.ts';
import { rng } from './textures.ts';

const VERT = /* glsl */ `
attribute vec4 aCol; // colour, heat
attribute vec3 aScl; // the piece's own scale along its three axes
varying vec3 vN;
varying vec3 vW;
varying vec4 vCol;
varying float vSun;
${SUN_GLSL}
void main() {
  vec4 w = instanceMatrix * vec4(position, 1.0);
  vW = w.xyz;
  // (the matrix carries an uneven scale: the normal is taken back through it)
  vec3 n = mat3(instanceMatrix) * (normal / max(aScl * aScl, vec3(1e-6)));
  float nl = length(n);
  vN = nl > 1e-6 ? n / nl : vec3(0.0, 1.0, 0.0);
  vCol = aCol;
  vSun = sunShare(w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const FRAG = /* glsl */ `
${FX_OUT}
uniform vec3 uSunDir;
uniform vec4 uBlast; // where the blast is, how bright it still is
uniform vec3 uBlastCol;
varying vec3 vN;
varying vec3 vW;
varying vec4 vCol;
varying float vSun;
void main() {
  vec3 n = normalize(vN);
  vec3 L = normalize(uSunDir);
  vec3 toEye = cameraPosition - vW;
  float el = length(toEye);
  vec3 V = el > 1e-5 ? toEye / el : vec3(0.0, 1.0, 0.0);
  float sun = clamp(vSun, 0.0, 1.0);
  float dif = max(dot(n, L), 0.0) * sun;
  float sky = 0.3 + 0.2 * n.y;
  float spec = pow(max(dot(reflect(-L, n), V), 0.0), 30.0) * sun;
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  vec3 toB = uBlast.xyz - vW;
  float bd = max(length(toB), 0.5);
  float blast = (0.35 + 0.65 * max(dot(n, toB / bd), 0.0)) * uBlast.w / (1.0 + bd * bd * 0.012);
  float heat = clamp(vCol.a, 0.0, 1.0);
  vec3 base = vCol.rgb;
  vec3 col = base * (dif * 1.05 + sky) + vec3(0.55) * spec + base * rim * 0.2;
  col += (base * 0.9 + 0.1) * mix(uBlastCol, vec3(1.0), 0.35) * blast;
  col += mix(uBlastCol, vec3(1.0), heat * 0.7) * heat * heat * 2.2;
  gl_FragColor = vec4(fxOut(col), 1.0);
}
`;

// per piece: position 3, velocity 3, spin axis 3, angle, spin rate, age, life, size 3, radius, resting
const F = 17;

export type ChunkShape = 'shard' | 'puff' | 'ball';

// a soft lump of popped smoke: a sphere pushed out in a few round bulges, smooth shaded
function puffGeometry(): THREE.BufferGeometry {
  // (an indexed sphere, so the normals come out smooth; the seam's doubled points move together)
  const g = new THREE.SphereGeometry(1, 18, 12);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const R = rng(9091);
  const bumps: number[][] = [];
  for (let k = 0; k < 7; k++) {
    const z = R() * 2 - 1, a = R() * 6.283, r = Math.sqrt(1 - z * z);
    bumps.push([r * Math.cos(a), r * Math.sin(a), z, 0.25 + R() * 0.3]);
  }
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const l = Math.hypot(x, y, z) || 1;
    let r = 0.62;
    for (const b of bumps) {
      const d = (x / l - b[0]) ** 2 + (y / l - b[1]) ** 2 + (z / l - b[2]) ** 2;
      r += b[3] * Math.exp(-d / 0.32);
    }
    p.setXYZ(i, (x / l) * r, (y / l) * r, (z / l) * r);
  }
  g.computeVertexNormals();
  return g;
}

// one shard: a twenty-sided lump knocked out of true, with flat faces (each piece is then scaled unevenly)
function shardGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 0).toNonIndexed();
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const R = rng(4242);
  const moved = new Map<string, [number, number, number]>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let to = moved.get(key);
    if (!to) {
      const k = 0.62 + R() * 0.6;
      to = [p.getX(i) * k + (R() - 0.5) * 0.25, p.getY(i) * k + (R() - 0.5) * 0.25, p.getZ(i) * k + (R() - 0.5) * 0.25];
      moved.set(key, to);
    }
    p.setXYZ(i, to[0], to[1], to[2]);
  }
  g.computeVertexNormals();
  return g;
}

export class Chunks {
  readonly mesh: THREE.InstancedMesh;
  readonly max: number;
  private s: Float32Array;
  private n = 0;
  private live = 0;
  private col: THREE.InstancedBufferAttribute;
  private scl: THREE.InstancedBufferAttribute;
  private mat: THREE.ShaderMaterial;
  private m = new THREE.Matrix4();
  private nrm = new Float32Array(3);
  private rnd = rng(77123);
  private shape: ChunkShape;

  private heatTime: number;

  // heatTime: seconds a piece glows white-hot after it leaves the blast
  constructor(max: number, sun?: SunUniforms, shape: ChunkShape = 'shard', heatTime = 0.32) {
    this.max = max;
    this.heatTime = heatTime;
    this.shape = shape;
    this.s = new Float32Array(max * F);
    const g = shape === 'puff' ? puffGeometry() : shape === 'ball' ? new THREE.SphereGeometry(1, 14, 10) : shardGeometry();
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.scl = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
    this.col.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aCol', this.col);
    g.setAttribute('aScl', this.scl);
    const su = sunOrNone(sun);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...su, uSunDir: su.uSunMaskL, uBlast: { value: new THREE.Vector4(0, 0, 0, 0) }, uBlastCol: { value: new THREE.Vector3(1, 1, 1) }, uHdr: FX.hdr },
      defines: { ...SCENE_LIGHT },
      vertexShader: VERT, fragmentShader: FRAG, toneMapped: true,
    });
    this.mesh = new THREE.InstancedMesh(g, this.mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, this.m);
    // (one hidden piece is always drawn, so the shader is never built in the middle of play)
    this.mesh.count = 1;
  }

  clear(): void {
    this.n = 0;
    this.live = 0;
    this.m.makeScale(0, 0, 0);
    this.mesh.setMatrixAt(0, this.m);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.count = 1;
    (this.mat.uniforms.uBlast.value as THREE.Vector4).w = 0;
  }

  // throw one piece; size is its longest half-length in metres
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, r: number, g: number, b: number): void {
    if (this.n >= this.max) return;
    const R = this.rnd, s = this.s;
    const i = this.n * F;
    let ax = R() - 0.5, ay = R() - 0.5, az = R() - 0.5;
    const al = Math.hypot(ax, ay, az) || 1;
    ax /= al; ay /= al; az /= al;
    s[i] = x; s[i + 1] = y; s[i + 2] = z; s[i + 3] = vx; s[i + 4] = vy; s[i + 5] = vz;
    s[i + 6] = ax; s[i + 7] = ay; s[i + 8] = az; s[i + 9] = R() * 6.283; s[i + 10] = (R() < 0.5 ? -1 : 1) * (this.shape === 'puff' ? 1 + R() * 3 : 4 + R() * 9);
    s[i + 11] = 0; s[i + 12] = life;
    // slabs, splinters and lumps; puffs nearly round, balls round
    const sh = this.shape;
    const sy = sh === 'ball' ? 1 : sh === 'puff' ? 0.75 + R() * 0.25 : 0.35 + R() * 0.65;
    const sz = sh === 'ball' ? 1 : sh === 'puff' ? 0.7 + R() * 0.3 : 0.25 + R() * 0.55;
    s[i + 13] = size; s[i + 14] = size * sy; s[i + 15] = size * sz;
    s[i + 16] = 0;
    const c = this.col.array as Float32Array, k = this.scl.array as Float32Array;
    c[this.n * 4] = r; c[this.n * 4 + 1] = g; c[this.n * 4 + 2] = b; c[this.n * 4 + 3] = 1;
    k[this.n * 3] = s[i + 13]; k[this.n * 3 + 1] = s[i + 14]; k[this.n * 3 + 2] = s[i + 15];
    this.scl.needsUpdate = true;
    this.n++;
    this.live = this.n;
  }

  // dt in effect seconds; the blast's place, colour and how bright it still is (it lights the pieces)
  update(dt: number, bx: number, by: number, bz: number, br: number, bg: number, bb: number, glow: number): void {
    const u = this.mat.uniforms;
    (u.uBlast.value as THREE.Vector4).set(bx, by, bz, glow);
    (u.uBlastCol.value as THREE.Vector3).set(br, bg, bb);
    if (this.live === 0) return;
    const s = this.s, c = this.col.array as Float32Array, m = this.m, e = m.elements, nrm = this.nrm;
    let alive = 0;
    for (let k = 0; k < this.n; k++) {
      const i = k * F;
      const life = s[i + 12];
      let age = s[i + 11];
      if (age >= life) continue;
      age += dt;
      s[i + 11] = age;
      const size = s[i + 13];
      const rad = (s[i + 14] + s[i + 15]) * 0.4;
      if (age >= life) {
        m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(k, m);
        continue;
      }
      alive++;
      if (s[i + 16] < 0.5 && dt > 0) {
        // fall
        const drag = Math.exp(-0.35 * dt);
        let vx = s[i + 3] * drag, vy = (s[i + 4] - 11 * dt) * drag, vz = s[i + 5] * drag;
        let x = s[i] + vx * dt, y = s[i + 1] + vy * dt, z = s[i + 2] + vz * dt;
        const d = pitchDistance(x, y, z) - rad;
        if (d < 0) {
          pitchNormalTo(x, y, z, nrm);
          const vn = vx * nrm[0] + vy * nrm[1] + vz * nrm[2];
          x -= nrm[0] * d; y -= nrm[1] * d; z -= nrm[2] * d;
          if (vn < 0) {
            // strike: most of the blow is lost, the piece skids and spins on
            const tx = vx - vn * nrm[0], ty = vy - vn * nrm[1], tz = vz - vn * nrm[2];
            vx = tx * 0.72 - vn * nrm[0] * 0.34; vy = ty * 0.72 - vn * nrm[1] * 0.34; vz = tz * 0.72 - vn * nrm[2] * 0.34;
            s[i + 10] *= 0.6;
            if (nrm[1] > 0.7 && vn > -2.2 && Math.hypot(tx, ty, tz) < 1.6) {
              s[i + 16] = 1;
              vx = vy = vz = 0;
              // (and a piece that comes to rest is gone a moment later: nothing is left lying about)
              s[i + 12] = Math.min(life, age + 0.35);
            }
          }
        }
        s[i] = x; s[i + 1] = y; s[i + 2] = z; s[i + 3] = vx; s[i + 4] = vy; s[i + 5] = vz;
        s[i + 9] += s[i + 10] * dt;
      }
      // the heat goes in the first third of a second; the piece shrinks away over its last 0.35 s
      c[k * 4 + 3] = Math.max(0, 1 - age / this.heatTime);
      const end = (s[i + 12] - age) / 0.35;
      const sc = end < 1 ? end : 1;
      // rotation about the piece's axis, with its three sizes
      const ax = s[i + 6], ay = s[i + 7], az = s[i + 8];
      const ca = Math.cos(s[i + 9]), sa = Math.sin(s[i + 9]), t = 1 - ca;
      const sx = size * sc, sy = s[i + 14] * sc, sz = s[i + 15] * sc;
      e[0] = (t * ax * ax + ca) * sx; e[1] = (t * ax * ay + sa * az) * sx; e[2] = (t * ax * az - sa * ay) * sx; e[3] = 0;
      e[4] = (t * ax * ay - sa * az) * sy; e[5] = (t * ay * ay + ca) * sy; e[6] = (t * ay * az + sa * ax) * sy; e[7] = 0;
      e[8] = (t * ax * az + sa * ay) * sz; e[9] = (t * ay * az - sa * ax) * sz; e[10] = (t * az * az + ca) * sz; e[11] = 0;
      e[12] = s[i]; e[13] = s[i + 1]; e[14] = s[i + 2]; e[15] = 1;
      this.mesh.setMatrixAt(k, m);
    }
    this.mesh.count = Math.max(1, this.n);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.col.needsUpdate = true;
    if (alive === 0) {
      this.live = 0;
      this.n = 0;
      this.mesh.count = 1;
    }
  }
}
