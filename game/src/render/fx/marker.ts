// The marker under the ball, shaped as in our earlier game: a
// fixed outer ring (97 cm) and an inner ring of four arcs on the diagonals with gaps on the axes, which shrink
// from 84 cm to 15 cm and open wider as the ball rises to 10 m (eased). Drawn on the pitch surface itself (it follows
// the curve up into the walls and fades there). Lines are drawn by the shader, so they stay crisp and at least a
// pixel and a half wide at any distance (our thickness and dark edge, which blendi likes). No guide line: neither
// the old game nor the reference has one.

import * as THREE from 'three';
import { arenaDistance } from '../../sim/arena.ts';
import { ARENA, BALL } from '../../sim/consts.ts';

const N = 14; // grid cells per side
const R = 0.97; // the outer ring's radius, metres
const INNER = [0.84, 0.15]; // the arcs' radius on the ground and 10 m up
const GAP = [0.07, 0.55]; // half the gap between arcs (radians), on the ground and 10 m up
const HALF = R * 1.18;
const FILLET = ARENA.filletFloor; // simulation units

// height of the pitch surface above the flat floor, and how far the nearest wall is (both simulation units)
function surface(x: number, y: number, out: { h: number; w: number }): void {
  const w = arenaDistance(x, y, FILLET + 0.01);
  out.w = w;
  if (w >= FILLET) out.h = 0;
  else {
    const u = FILLET - Math.max(w, 0);
    out.h = FILLET - Math.sqrt(Math.max(0, FILLET * FILLET - u * u));
  }
}

const VERT = /* glsl */ `
attribute float aFade;
varying vec2 vP;
varying float vFade;
void main() {
  vP = uv;
  vFade = aFade;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;
const FRAG = /* glsl */ `
uniform float uOuter;
uniform float uInner;
uniform float uInnerA;
uniform float uGap;
uniform float uAlpha;
varying vec2 vP;
varying float vFade;
float band(float d, float halfW, float aa) {
  return clamp((halfW - d) / aa + 0.5, 0.0, 1.0);
}
void main() {
  float r = length(vP);
  float aa = max(fwidth(r), 1e-4);
  float wOut = max(0.036, aa * 0.8);
  float wIn = max(0.028, aa * 0.7);
  float ring = band(abs(r - uOuter), wOut, aa);
  // four arcs centred on the diagonals, gaps on the axes
  float q = abs(mod(atan(vP.y, vP.x), 1.5707963) - 0.7853982); // 0 at an arc's middle, pi/4 at a gap
  float along = q * uInner;
  float aaA = max(fwidth(along), 1e-4);
  float arc = clamp(((0.7853982 - uGap) * uInner - along) / aaA + 0.5, 0.0, 1.0);
  float inner = band(abs(r - uInner), wIn, aa) * uInnerA * arc;
  float line = max(ring, inner);
  // a soft dark edge keeps it readable on the white markings
  float dark = max(band(abs(r - uOuter), wOut + 0.05 + aa, 0.06 + aa), band(abs(r - uInner), wIn + 0.04 + aa, 0.05 + aa) * uInnerA * clamp(((0.7853982 - uGap) * uInner - along) / (aaA + 0.05) + 0.5, 0.0, 1.0)) * 0.34;
  // from far away the rings cannot be told apart, so the marker fills in to a solid spot
  float fill = (1.0 - smoothstep(uOuter - aa, uOuter + aa, r)) * mix(0.07, 0.8, smoothstep(0.05, 0.3, aa));
  float a = max(max(line * 0.95, dark), fill);
  vec3 col = vec3(mix(fill > dark ? 1.0 : 0.0, 1.0, line));
  gl_FragColor = vec4(linearToOutputTexel(vec4(col, 1.0)).rgb, a * uAlpha * vFade);
}
`;

const LINE_FRAG = /* glsl */ `
uniform float uAlpha;
varying vec2 vP;
varying float vFade;
void main() {
  // a white core with a soft dark edge, so the line shows against grass, crowd and sky alike
  float x = abs(vP.x * 2.0 - 1.0);
  float core = 1.0 - smoothstep(0.3, 0.5, x);
  float edge = (1.0 - smoothstep(0.5, 1.0, x)) * 0.4;
  float a = max(core, edge) * mix(1.0, 0.45, vP.y) * vFade;
  gl_FragColor = vec4(vec3(core), a * uAlpha);
}
`;

export class BallMarker {
  readonly mesh: THREE.Mesh;
  readonly line: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private fade: THREE.BufferAttribute;
  private mat: THREE.ShaderMaterial;
  private lineMat: THREE.ShaderMaterial;
  private linePos: THREE.BufferAttribute;
  private s = { h: 0, w: 0 };
  private lineA = 0;
  // the ground point the grid was last laid for (it depends on nothing else), and whether its fades are all 1
  private gridX = NaN; private gridY = NaN;
  private fadeFlat = true;
  // a dot shown at the ground point when the rings are too far away to see: position, size, strength
  pipX = 0; pipY = 0; pipZ = 0; pipSize = 0; pip = 0;

  constructor() {
    const n1 = N + 1;
    const g = new THREE.BufferGeometry();
    const uv = new Float32Array(n1 * n1 * 2);
    const idx: number[] = [];
    for (let j = 0; j < n1; j++) {
      for (let i = 0; i < n1; i++) {
        const k = j * n1 + i;
        uv[k * 2] = (i / N * 2 - 1) * HALF;
        uv[k * 2 + 1] = (j / N * 2 - 1) * HALF;
        if (i < N && j < N) idx.push(k, k + n1, k + 1, k + 1, k + n1, k + n1 + 1);
      }
    }
    this.pos = new THREE.BufferAttribute(new Float32Array(n1 * n1 * 3), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.fade = new THREE.BufferAttribute(new Float32Array(n1 * n1).fill(1), 1);
    this.fade.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aFade', this.fade);
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uOuter: { value: R }, uInner: { value: INNER[0] }, uInnerA: { value: 1 }, uGap: { value: GAP[0] }, uAlpha: { value: 1 } },
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;

    const lg = new THREE.BufferGeometry();
    this.linePos = new THREE.BufferAttribute(new Float32Array(12), 3);
    this.linePos.setUsage(THREE.DynamicDrawUsage);
    lg.setAttribute('position', this.linePos);
    lg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
    lg.setAttribute('aFade', new THREE.BufferAttribute(new Float32Array([1, 1, 1, 1]), 1));
    lg.setIndex([0, 1, 2, 1, 3, 2]);
    this.lineMat = new THREE.ShaderMaterial({
      uniforms: { uAlpha: { value: 0 } },
      vertexShader: VERT, fragmentShader: LINE_FRAG,
      transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true,
    });
    this.line = new THREE.Mesh(lg, this.lineMat);
    this.line.frustumCulled = false;
    this.line.renderOrder = 4;
  }

  // ball position in simulation units; camera in metres; pxAngle = how many radians one pixel covers
  update(radius: number, bx: number, by: number, bz: number, visible: boolean, cam: THREE.Vector3, pxAngle: number, dt: number): void {
    const s = this.s;
    const p = this.pos.array as Float32Array;
    const f = this.fade.array as Float32Array;
    const n1 = N + 1;
    surface(bx, by, s);
    const centreH = s.h, centreW = s.w;
    const lift = 0.02;
    // the grid is laid again only when the ball has moved across the ground (a ball standing or going straight up
    // keeps the one already sent); on open ground its fades stay 1 and are not sent again
    if (bx !== this.gridX || by !== this.gridY) {
      this.gridX = bx; this.gridY = by;
      const flat = centreW > FILLET + HALF * 2 * 1.5;
      for (let j = 0; j < n1; j++) {
        for (let i = 0; i < n1; i++) {
          const k = j * n1 + i;
          const ox = (i / N * 2 - 1) * HALF, oy = (j / N * 2 - 1) * HALF; // metres
          let h = 0, fade = 1;
          if (!flat) {
            surface(bx + ox * 2, by + oy * 2, s);
            h = s.h;
            const t = Math.min(1, Math.max(0, (s.w - FILLET * 0.3) / (FILLET * 0.65)));
            fade = t * t * (3 - 2 * t);
          }
          p[k * 3] = bx * 0.5 + ox;
          p[k * 3 + 1] = h * 0.5 + lift;
          p[k * 3 + 2] = by * 0.5 + oy;
          f[k] = fade;
        }
      }
      this.pos.needsUpdate = true;
      if (!flat || !this.fadeFlat) this.fade.needsUpdate = true;
      this.fadeFlat = flat;
    }

    // height of the ball's underside above the surface, in metres
    const height = Math.max(0, (bz - radius - centreH) * 0.5);
    const t = Math.min(1, height / 10);
    const k = t * t * t * (t * (t * 6 - 15) + 10); // smootherstep over 0..10 m, as the old game
    const u = this.mat.uniforms;
    u.uInner.value = INNER[0] + (INNER[1] - INNER[0]) * k;
    u.uGap.value = GAP[0] + (GAP[1] - GAP[0]) * k;
    u.uInnerA.value = 1;
    u.uAlpha.value = visible ? 1 : 0;

    // (the old guide line down from a high ball is gone: neither the old game nor the reference draws one)
    const want = 0;
    this.lineA += (want - this.lineA) * Math.min(1, dt * 10);
    this.lineMat.uniforms.uAlpha.value = this.lineA;
    const x = bx * 0.5, z = by * 0.5;
    const top = (bz - radius) * 0.5, bot = centreH * 0.5 + lift;
    const dx = cam.x - x, dz = cam.z - z;
    const dl = Math.sqrt(dx * dx + dz * dz) || 1;
    const dy = cam.y - (top + bot) * 0.5;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const hw = Math.max(0.045, dist * pxAngle * 2.4);
    const sx = (-dz / dl) * hw, sz = (dx / dl) * hw;
    const l = this.linePos.array as Float32Array;
    l[0] = x - sx; l[1] = bot; l[2] = z - sz;
    l[3] = x + sx; l[4] = bot; l[5] = z + sz;
    l[6] = x - sx; l[7] = top; l[8] = z - sz;
    l[9] = x + sx; l[10] = top; l[11] = z + sz;
    this.linePos.needsUpdate = true;

    // how many pixels tall the rings are from here; below about three they cannot be read
    const gy = cam.y - bot;
    const gd = Math.sqrt(dx * dx + gy * gy + dz * dz) || 1;
    const tall = (2 * R * Math.abs(cam.y - bot)) / gd / (pxAngle * gd);
    this.pip = visible ? Math.min(1, Math.max(0, (3 - tall) / 2)) : 0;
    this.pipSize = pxAngle * gd * 10;
    this.pipX = x; this.pipY = bot + this.pipSize * 0.25; this.pipZ = z;
  }
}
