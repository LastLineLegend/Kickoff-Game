// A fixed pool of sprites that live in world space and are moved entirely by the vertex shader from the
// moment they were spawned: the CPU only writes a particle once. One draw call, no per-frame allocation.
//
// The pitch is solid to them. When a particle is spawned its path is tested once against the pitch's distance
// function (floor, walls, roof, goals): it either ends at the surface, or bounces there and, on its next
// contact, comes to rest or ends. The shader only has to follow two legs of the same closed-form motion.

import * as THREE from 'three';
import { arenaDistance } from '../../sim/arena.ts';
import { ARENA } from '../../sim/consts.ts';
import { ATLAS_GRID } from './textures.ts';

const STRIDE = 36;

export const MODE = { billboard: 0, stretch: 1, plane: 2, tumble: 4 } as const;
export const HIT = { pass: 0, end: 1, bounce: 2 } as const;

// Options that stay as set between spawns; call reset() to return to the defaults.
export type SpawnOptions = {
  drag: number; // 1/s, slows the particle
  gravity: number; // m/s2 downwards (negative rises)
  additive: number; // 0 = covers what is behind and is lit by the scene, 1 = pure light
  stretch: number; // seconds of travel drawn as length (stretch mode)
  fadeIn: number; // share of life spent fading in
  heat: number; // starts whiter and brighter, cooling to its colour
  ax: number; ay: number; az: number; // plane normal (plane, tumble modes)
  turb: number; // metres of wander
  hit: number; // what the pitch's surfaces do to it: HIT.pass, HIT.end (fades out there) or HIT.bounce
  bounce: number; // share of speed kept through a bounce (HIT.bounce)
  settle: number; // 1 = after its bounce it comes to rest where it next lands (otherwise it ends there)
  ease: number; // growth curve: 1 linear, higher = fast at first
  fadePow: number; // fade-out curve
  soft: number; // fades where the sprite meets a surface (share of its size)
  pull: number; // billboards: drawn this share of its size nearer the camera, so a surface behind it cannot cut it
  rot: number; spin: number;
  delay: number; // seconds before it appears
};

const DEFAULTS: SpawnOptions = {
  drag: 0, gravity: 0, additive: 1, stretch: 0, fadeIn: 0, heat: 0, ax: 0, ay: 1, az: 0, turb: 0, hit: 1, bounce: 0.35, settle: 0,
  ease: 1, fadePow: 1, soft: 0, pull: 0, rot: 0, spin: 0, delay: 0,
};

// The pitch's inside as a few planes, in metres and render axes: enough to fade a sprite where it meets a surface.
const M = 0.5;
export const ARENA_GLSL = /* glsl */ `
float arenaD(vec3 w) {
  float ax = abs(w.x), az = abs(w.z);
  float d = min(w.y, ${(ARENA.height * M).toFixed(3)} - w.y);
  d = min(d, ${(ARENA.halfX * M).toFixed(3)} - ax);
  d = min(d, (${((ARENA.halfX + ARENA.halfY - ARENA.cornerCut) * M).toFixed(3)} - ax - az) * 0.70710678);
  float mouth = step(ax, ${(ARENA.goalHalfW * M).toFixed(3)}) * step(w.y, ${(ARENA.goalH * M).toFixed(3)});
  d = min(d, ${(ARENA.halfY * M).toFixed(3)} + mouth * ${(ARENA.goalDepth * M).toFixed(3)} - az);
  if (az > ${(ARENA.halfY * M).toFixed(3)}) d = min(d, min(${(ARENA.goalHalfW * M).toFixed(3)} - ax, ${(ARENA.goalH * M).toFixed(3)} - w.y));
  return d;
}
`;

// How much sunlight reaches a point: the stadium's baked shadow (render/pitch/sunmask.ts), read per sprite.
export const SUN_GLSL = /* glsl */ `
uniform sampler2D tSunMask;
uniform vec3 uSunMaskL;
uniform vec2 uSunMaskHalf;
uniform float uSunShade;
// the sun's share at a point, 0 (deep in the roof's shadow) to 1
float sunShare(vec3 p) {
  vec2 g = p.xz - uSunMaskL.xz * (p.y / max(uSunMaskL.y, 0.05));
  float sun = 1.0 - uSunShade * texture2D(tSunMask, g / uSunMaskHalf * 0.5 + 0.5).r;
  return clamp(sun, 0.0, 1.0);
}
// how brightly something lit stands there: half of it is the sky's light, which the roof does not take away
float sceneLight(vec3 p) {
  return 0.5 + 0.5 * sunShare(p);
}
`;

export type SunUniforms = {
  tSunMask: { value: THREE.Texture };
  uSunMaskL: { value: THREE.Vector3 };
  uSunMaskHalf: { value: THREE.Vector2 };
  uSunShade: { value: number };
};
let noSun: SunUniforms | null = null;
export function sunOrNone(sun?: SunUniforms): SunUniforms {
  if (sun) return sun;
  if (!noSun) {
    const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
    t.needsUpdate = true;
    noSun = { tSunMask: { value: t }, uSunMaskL: { value: new THREE.Vector3(0, 1, 0) }, uSunMaskHalf: { value: new THREE.Vector2(100, 100) }, uSunShade: { value: 0 } };
  }
  return noSun;
}

const VERT = /* glsl */ `
uniform float uTime;
uniform float uPx; // radians one pixel covers
attribute vec4 aPosT;
attribute vec4 aVelL;
attribute vec4 aColor;
attribute vec4 aSize;
attribute vec4 aPhys;
attribute vec4 aMisc;
attribute vec4 aAxis;
attribute vec4 aExtra;
attribute vec4 aHit;
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vFx; // additive, distance to the nearest surface, soft distance
${ARENA_GLSL}
${SUN_GLSL}

// closed-form motion with drag and gravity
void fly(inout vec3 p, inout vec3 v, float k, float g, float t) {
  float e = exp(-k * t);
  float f = k > 1e-4 ? (1.0 - e) / k : t;
  float gf = k > 1e-4 ? (t - f) / k : 0.5 * t * t;
  p += v * f;
  p.y -= g * gf;
  v *= e;
  v.y -= g * f;
}

void main() {
  float age = uTime - aPosT.w;
  float life = aVelL.w;
  vUv = vec2(0.0);
  vColor = vec4(0.0);
  vFx = vec3(0.0);
  if (age < 0.0 || age >= life) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  float t = age / life;
  float k = aPhys.x;
  float g = aPhys.y;
  float mode = aPhys.w;

  vec3 p = aPosT.xyz;
  vec3 vel = aVelL.xyz;
  float tHit = aHit.w;
  float tRest = aExtra.x;
  float spinAge = age;
  bool rested = false;
  if (tHit > 0.0 && age > tHit) {
    fly(p, vel, k, g, tHit);
    vel = aHit.xyz;
    float t2 = age - tHit;
    if (tRest > 0.0 && age >= tRest) {
      t2 = tRest - tHit;
      rested = true;
      spinAge = tRest;
    }
    fly(p, vel, k, g, t2);
    if (rested) vel = vec3(0.0);
  } else {
    fly(p, vel, k, g, age);
  }

  float seed = aSize.z;
  float turb = aAxis.w;
  if (turb > 0.0 && mode < 1.5) {
    p += turb * t * vec3(sin(age * 3.1 + seed * 5.0), sin(age * 2.3 + seed * 9.0) * 0.6, cos(age * 2.7 + seed * 7.0));
  }

  float size = mix(aSize.x, aSize.y, 1.0 - pow(max(1.0 - t, 0.0), aExtra.y));
  float rot = aSize.z + aSize.w * spinAge;
  float cr = cos(rot), sr = sin(rot);
  vec2 c = position.xy;
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 camFwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  float depth = -(viewMatrix * vec4(p, 1.0)).z;
  float light = 1.0;
  float thin = 1.0;
  vec3 world;
  if (mode < 0.5) {
    vec2 rc = vec2(c.x * cr - c.y * sr, c.x * sr + c.y * cr) * size;
    world = p + camRight * rc.x + camUp * rc.y + normalize(cameraPosition - p) * (aAxis.x * size);
  } else if (mode < 1.5) {
    vec3 inPlane = vel - camFwd * dot(vel, camFwd);
    float fl = length(inPlane);
    vec3 dir = fl > 1e-4 ? inPlane / fl : camRight;
    vec3 side = cross(camFwd, dir);
    // a streak never gets thinner than a pixel and a bit: it dims instead, so sparks still read from far away
    float wide = max(size, depth * uPx * 1.4);
    thin = sqrt(size / wide);
    float len = wide + fl * aMisc.y;
    world = p + dir * (c.x * len) + side * (c.y * wide);
  } else {
    vec3 n = aAxis.xyz;
    float nl = length(n);
    n = nl > 1e-4 ? n / nl : vec3(0.0, 1.0, 0.0);
    vec3 tx = normalize(cross(n, abs(n.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 ty = cross(n, tx);
    if (mode > 3.0) {
      // tumble: the face turns about one of its own edges, and catches the light as it goes
      float ca = cos(rot), sa = sin(rot);
      vec3 n2 = n * ca + ty * sa;
      ty = ty * ca - n * sa;
      n = n2;
      if (rested) {
        // lying where it landed
        n = vec3(0.0, 1.0, 0.0);
        tx = vec3(cr, 0.0, sr);
        ty = vec3(-sr, 0.0, cr);
        p.y += 0.02;
      }
      float wide = max(size, depth * uPx * 1.6);
      vec3 toCam = normalize(cameraPosition - p);
      light = 0.55 + 0.45 * abs(dot(n, normalize(vec3(-0.35, 0.8, -0.3)))) + 1.6 * pow(abs(dot(n, toCam)), 12.0) * (rested ? 0.0 : 1.0);
      world = p + (tx * c.x + ty * c.y) * wide;
    } else {
      vec2 rc = vec2(c.x * cr - c.y * sr, c.x * sr + c.y * cr) * size;
      world = p + tx * rc.x + ty * rc.y;
    }
  }

  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);

  float cell = aPhys.z;
  vec2 cellXY = vec2(mod(cell, ${ATLAS_GRID}.0), floor(cell / ${ATLAS_GRID}.0));
  vUv = vec2((cellXY.x + uv.x) / ${ATLAS_GRID}.0, 1.0 - (cellXY.y + 1.0 - uv.y) / ${ATLAS_GRID}.0);

  float a = aColor.a * pow(max(1.0 - t, 0.0), aExtra.z) * thin;
  if (aMisc.z > 0.0) a *= smoothstep(0.0, aMisc.z, t);
  // never fill the screen with a sprite right at the lens
  a *= smoothstep(0.2, 1.1, depth);
  // Faded out (or at the lens): every fragment would be dropped (SPRITE_FRAG keeps only coverage >= 0.003, and
  // coverage is at most this alpha), so the quad is not filled at all. (0.0029 leaves room for interpolation rounding.)
  if (!(a >= 0.0029)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float hot = aMisc.w * pow(max(1.0 - t, 0.0), 3.0);
  vec3 col = aColor.rgb * (1.0 + 2.0 * hot) + vec3(hot) * dot(aColor.rgb, vec3(0.4));
  // what is not light itself is lit by the scene: dimmer under the roof's shadow
  float add = aMisc.x;
  float lit = (1.0 - add) * (1.0 - add);
  col *= mix(1.0, sceneLight(p), lit);
  vColor = vec4(col * light, a);
  vFx = vec3(add, arenaD(world), aExtra.w * size);
}
`;

// Every effect shader ends with fxOut(). Colours are scene light, like everything else in the picture: at or
// under 1 for things that are lit (smoke, dust, debris), well above 1 for things that glow, which is what the
// glow pass picks up. Drawn straight to the screen (no glow pass) the same tone mapping as the scene's is
// applied here, so both ways of drawing give the same picture.
// (FX.hdr and the plain roll-off are kept for shaders that are not tone mapped: the boost pads'.)
export const FX = { hdr: { value: 0 } };
export const FX_OUT = /* glsl */ `
uniform float uHdr;
vec3 fxOut(vec3 c) {
  c = max(c, vec3(0.0));
  #ifdef TONE_MAPPING
    c = toneMapping(c);
  #else
    #ifndef FX_SCENE_LIGHT
    if (uHdr < 0.5) {
      float m = max(c.r, max(c.g, c.b));
      if (m > 1.0) c = mix(c / m, vec3(1.0), clamp((m - 1.0) * 0.45, 0.0, 1.0));
    }
    #endif
  #endif
  return linearToOutputTexel(vec4(c, 1.0)).rgb;
}
`;
// Materials of this pass set this define: their colours are scene light in both ways of drawing.
export const SCENE_LIGHT = { FX_SCENE_LIGHT: 1 } as const;
// How much brighter than its written colour pure light is drawn (written colours of about 1 then glow).
export const GAIN = 2.0;

// shared by every sprite shader: tex.r is brightness, tex.a is coverage
export const SPRITE_FRAG = /* glsl */ `
${FX_OUT}
uniform sampler2D uAtlas;
uniform float uGain;
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vFx;
void main() {
  vec4 tex = texture2D(uAtlas, vUv);
  float e = tex.a * vColor.a;
  if (vFx.z > 0.0) e *= clamp(vFx.y / vFx.z, 0.0, 1.0);
  if (!(e >= 0.003)) discard;
  float add = vFx.x;
  // The colour is settled first and then weighted by coverage, so a glow falls off evenly on screen
  // instead of ending in a flat bright skirt. Light burns a little hotter in the middle of a sprite.
  vec3 lin = vColor.rgb * tex.r * (1.0 + add * e * e * 0.7) * mix(1.0, uGain, add);
  lin = fxOut(lin);
  gl_FragColor = vec4(lin * e, e * (1.0 - add));
}
`;

// what every effect material shares: premultiplied blending, no depth write, the scene's tone mapping
export const FX_BLEND = {
  transparent: true, depthWrite: false, depthTest: true, toneMapped: true, side: THREE.DoubleSide, forceSinglePass: true,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
} as const;

export function spriteMaterial(vertexShader: string, atlas: THREE.Texture, sun?: SunUniforms, extra: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uAtlas: { value: atlas }, uTime: { value: 0 }, uGain: { value: GAIN }, uPx: { value: 0.001 }, uHdr: FX.hdr, ...sunOrNone(sun), ...extra },
    defines: { ...SCENE_LIGHT },
    vertexShader,
    fragmentShader: SPRITE_FRAG,
    ...FX_BLEND,
  });
}

export function quadGeometry(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

// ---- the path of a particle against the pitch (render axes, metres) ----
// distance to the nearest surface of the pitch: positive in open space
export function pitchDistance(x: number, y: number, z: number): number {
  return arenaDistance(x * 2, z * 2, y * 2) * 0.5;
}
// scratch: where a path is and how fast it moves at the time last asked for (x, y, z, vx, vy, vz), and a surface
// normal (numbers in typed arrays: a module's own `let` would box every number written to it)
const Q = new Float64Array(6);
const NRM = new Float64Array([0, 1, 0]);
function pathAt(x: number, y: number, z: number, vx: number, vy: number, vz: number, k: number, g: number, t: number): void {
  const e = Math.exp(-k * t);
  const f = k > 1e-4 ? (1 - e) / k : t;
  const gf = k > 1e-4 ? (t - f) / k : 0.5 * t * t;
  Q[0] = x + vx * f; Q[1] = y + vy * f - g * gf; Q[2] = z + vz * f;
  Q[3] = vx * e; Q[4] = vy * e - g * f; Q[5] = vz * e;
}
export function pitchNormal(x: number, y: number, z: number): void {
  const h = 0.01;
  const dx = pitchDistance(x + h, y, z) - pitchDistance(x - h, y, z);
  const dy = pitchDistance(x, y + h, z) - pitchDistance(x, y - h, z);
  const dz = pitchDistance(x, y, z + h) - pitchDistance(x, y, z - h);
  const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (l < 1e-9) { NRM[0] = 0; NRM[1] = 1; NRM[2] = 0; } else { NRM[0] = dx / l; NRM[1] = dy / l; NRM[2] = dz / l; }
}
// the surface normal at a point, written into a caller's own three numbers
export function pitchNormalTo(x: number, y: number, z: number, out: Float32Array): void {
  pitchNormal(x, y, z);
  out[0] = NRM[0]; out[1] = NRM[1]; out[2] = NRM[2];
}
// When a path first goes into a surface within tMax seconds, or -1. A handful of distance lookups at most.
function firstHit(x: number, y: number, z: number, vx: number, vy: number, vz: number, k: number, g: number, tMax: number): number {
  const sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
  const ag = g < 0 ? -g : g;
  let d = pitchDistance(x, y, z);
  if (d > sp * (k > 1e-4 ? Math.min(tMax, 1 / k) : tMax) + 0.5 * ag * tMax * tMax) return -1;
  const bound = sp + ag * tMax + 1e-3;
  const minStep = tMax / 14;
  let t = 0, tPrev = 0, dPrev = d;
  for (let i = 0; i < 16; i++) {
    const step = d > 0 ? d / bound : 0;
    t = Math.min(t + (step > minStep ? step : minStep), tMax);
    pathAt(x, y, z, vx, vy, vz, k, g, t);
    d = pitchDistance(Q[0], Q[1], Q[2]);
    if (d < 0 && d < dPrev - 1e-4) {
      if (dPrev <= 0) return tPrev;
      let a = tPrev, b = t;
      for (let j = 0; j < 4; j++) {
        const m = (a + b) * 0.5;
        pathAt(x, y, z, vx, vy, vz, k, g, m);
        if (pitchDistance(Q[0], Q[1], Q[2]) < 0) b = m; else a = m;
      }
      return a;
    }
    if (t >= tMax) return -1;
    tPrev = t; dPrev = d;
  }
  return -1;
}

export class Particles {
  readonly mesh: THREE.Mesh;
  readonly max: number;
  readonly o: SpawnOptions = { ...DEFAULTS };
  time = 0;
  private data: Float32Array;
  private buf: THREE.InstancedInterleavedBuffer;
  private geo: THREE.InstancedBufferGeometry;
  private mat: THREE.ShaderMaterial;
  private head = 0;
  private pending = 0;
  private rangeA = { start: 0, count: 0 };
  private rangeB = { start: 0, count: 0 };
  // Only the pool's slots up to the last one that may still show are drawn: `ends` is the clock time by which each
  // slot's particle has surely ended (its start and life as the shader reads them, plus a margin for float32 time),
  // `top` is one past the highest slot written since the last clear, and `drawn` the instances drawn.
  private ends: Float64Array;
  private top = 0;
  private drawn = 0;
  private lastTime = 0;

  constructor(atlas: THREE.Texture, max = 4096, sun?: SunUniforms) {
    this.max = max;
    this.data = new Float32Array(max * STRIDE);
    this.ends = new Float64Array(max);
    const g = quadGeometry();
    this.geo = g;
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    const names = ['aPosT', 'aVelL', 'aColor', 'aSize', 'aPhys', 'aMisc', 'aAxis', 'aExtra', 'aHit'];
    names.forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = max;
    this.mat = spriteMaterial(VERT, atlas, sun);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }

  reset(): SpawnOptions {
    return Object.assign(this.o, DEFAULTS);
  }

  // position and velocity in render space (metres, Y up); colour is scene light and may exceed 1
  spawn(
    x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size0: number, size1: number,
    r: number, g: number, b: number, a: number, sprite: number, mode: number = 0,
  ): void {
    const o = this.o;
    const d = this.data;
    // the pitch's surfaces
    let tHit = 0, tRest = 0, hx = 0, hy = 0, hz = 0;
    if (o.hit > 0) {
      const th = firstHit(x, y, z, vx, vy, vz, o.drag, o.gravity, life);
      if (th >= 0) {
        if (o.hit < 2) {
          life = th > 0.02 ? th : 0.02;
        } else {
          pathAt(x, y, z, vx, vy, vz, o.drag, o.gravity, th);
          const px = Q[0], py = Q[1], pz = Q[2], qvx = Q[3], qvy = Q[4], qvz = Q[5];
          pitchNormal(px, py, pz);
          const nx = NRM[0], ny = NRM[1], nz = NRM[2];
          const vn = qvx * nx + qvy * ny + qvz * nz;
          const keep = 0.6;
          hx = (qvx - vn * nx) * keep - (vn < 0 ? vn : 0) * nx * o.bounce;
          hy = (qvy - vn * ny) * keep - (vn < 0 ? vn : 0) * ny * o.bounce;
          hz = (qvz - vn * nz) * keep - (vn < 0 ? vn : 0) * nz * o.bounce;
          tHit = th > 1e-4 ? th : 1e-4;
          const left = life - tHit;
          if (left > 0.02) {
            const t2 = firstHit(px + nx * 0.02, py + ny * 0.02, pz + nz * 0.02, hx, hy, hz, o.drag, o.gravity, left);
            if (t2 >= 0) {
              let flat = false;
              if (o.settle > 0) {
                pathAt(px, py, pz, hx, hy, hz, o.drag, o.gravity, t2);
                pitchNormal(Q[0], Q[1], Q[2]);
                flat = NRM[1] > 0.6;
              }
              if (flat) tRest = tHit + t2;
              else life = tHit + (t2 > 0.02 ? t2 : 0.02);
            }
          }
        }
      }
    }
    let i = this.head * STRIDE;
    d[i++] = x; d[i++] = y; d[i++] = z; d[i++] = this.time + o.delay;
    d[i++] = vx; d[i++] = vy; d[i++] = vz; d[i++] = life;
    d[i++] = r; d[i++] = g; d[i++] = b; d[i++] = a;
    d[i++] = size0; d[i++] = size1; d[i++] = o.rot; d[i++] = o.spin;
    d[i++] = o.drag; d[i++] = o.gravity; d[i++] = sprite; d[i++] = mode;
    d[i++] = o.additive; d[i++] = o.stretch; d[i++] = o.fadeIn; d[i++] = o.heat;
    if (mode === 0) { d[i++] = o.pull; d[i++] = 0; d[i++] = 0; } else { d[i++] = o.ax; d[i++] = o.ay; d[i++] = o.az; }
    d[i++] = o.turb;
    d[i++] = tRest; d[i++] = o.ease; d[i++] = o.fadePow; d[i++] = o.soft;
    d[i++] = hx; d[i++] = hy; d[i++] = hz; d[i++] = tHit;
    const h = this.head;
    this.ends[h] = Math.fround(this.time + o.delay) + Math.fround(life) + 0.01 + Math.abs(this.time) * 1e-6;
    if (h >= this.top) this.top = h + 1;
    if (h >= this.drawn) this.drawn = h + 1;
    this.head = (h + 1) % this.max;
    this.pending++;
  }

  // send what was spawned since the last call, and set the clock; pxAngle = radians one pixel covers
  flush(gain: number, pxAngle = 0.001): void {
    this.mat.uniforms.uTime.value = this.time;
    this.mat.uniforms.uGain.value = gain;
    this.mat.uniforms.uPx.value = pxAngle;
    // the draw stops after the last slot whose particle may still show (one hidden instance at least, so the
    // program is drawn, and stays warm, every frame as before)
    const now = this.time;
    if (now < this.lastTime) this.drawn = this.top; // (a clock run back may bring ended ones back)
    this.lastTime = now;
    let n = this.drawn;
    while (n > 0 && this.ends[n - 1] <= now) n--;
    this.drawn = n;
    this.geo.instanceCount = n > 0 ? n : 1;
    if (this.pending === 0) return;
    const ranges = this.buf.updateRanges;
    ranges.length = 0;
    if (this.pending < this.max) {
      const start = (this.head - this.pending + this.max) % this.max;
      const first = Math.min(this.pending, this.max - start);
      this.rangeA.start = start * STRIDE;
      this.rangeA.count = first * STRIDE;
      ranges.push(this.rangeA);
      if (first < this.pending) {
        this.rangeB.start = 0;
        this.rangeB.count = (this.pending - first) * STRIDE;
        ranges.push(this.rangeB);
      }
    }
    this.buf.needsUpdate = true;
    this.pending = 0;
  }

  clear(): void {
    this.data.fill(0);
    this.ends.fill(0);
    this.head = 0;
    this.top = 0;
    this.drawn = 0;
    this.pending = this.max;
  }
}
