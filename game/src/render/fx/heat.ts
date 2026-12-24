// Heat shimmer: a short-lived ring of hot air lying flat on a surface (a car's first jump). Studied over 16 jumps in
// blendi's capture of the reference (2026-11-25): a round disc on the ground about as wide as the car is long, and
// what lies on or behind it (the ground, the car's shadow, its lower edge seen through it) is bent into curved arcs
// that follow the circle, for ~0.25 s; the car itself, in front of the disc, stays sharp.
// Effects (../effects.ts) add rings; the finishing pass (bloom.ts) runs this: per pixel it finds where the view ray
// meets the ring's plane, and only if the scene there is not nearer than that plane (depth) does it read the picture
// a little toward the ring's centre, most strongly on a band that spreads out with time. Medium and high tiers only.

import * as THREE from 'three';
import { Effect, EffectAttribute } from 'postprocessing';

export const MAX_HEAT = 4;
type Ring = { x: number; y: number; z: number; nx: number; ny: number; nz: number; t0: number; life: number; radius: number; strength: number; seed: number };

// render metres (x, up, z), in the effects' clock (paused with the game)
export const HEAT = {
  time: 0,
  rings: [] as Ring[],
  // a ring on the surface through x, y, z with normal n: radius = how far its band spreads (m)
  add(x: number, y: number, z: number, nx: number, ny: number, nz: number, radius: number, life: number, strength: number): void {
    this.rings.push({ x, y, z, nx, ny, nz, t0: this.time, life, radius, strength, seed: Math.random() * 50 });
    if (this.rings.length > MAX_HEAT) this.rings.shift();
  },
  clear(): void {
    this.rings.length = 0;
  },
};

const FRAG = /* glsl */ `
uniform vec4 uCentre[${MAX_HEAT}]; // the ring's centre in view space, and its strength (0 = off)
uniform vec4 uNormal[${MAX_HEAT}]; // its plane's normal in view space, and its band's radius now (m)
uniform vec4 uScreen[${MAX_HEAT}]; // its centre on screen (uv), metres to uv there, a seed
uniform mat4 uInvProj;
uniform float uAspect;
uniform float uTime;
float hHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hHash(i), hHash(i + vec2(1.0, 0.0)), f.x), mix(hHash(i + vec2(0.0, 1.0)), hHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec4 ray4 = uInvProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 ray = normalize(ray4.xyz / ray4.w);
  float sceneZ = getViewZ(depth);
  vec2 off = vec2(0.0);
  for (int i = 0; i < ${MAX_HEAT}; i++) {
    vec4 c = uCentre[i];
    if (c.w <= 0.0) continue;
    vec3 n = uNormal[i].xyz;
    float den = dot(n, ray);
    if (abs(den) < 1e-4) continue;
    float t = dot(n, c.xyz) / den;
    if (t <= 0.0) continue;
    vec3 hit = ray * t;
    // something nearer than the ring's plane (the car) is drawn over it, untouched
    if (sceneZ > hit.z + 0.04) continue;
    float r = length(hit - c.xyz);
    float R = uNormal[i].w;
    float band = exp(-pow((r - R) / 0.16, 2.0)); // a narrow band, out beyond the car's outline, spreading
    if (band < 0.01) continue;
    // the half of the ring behind the centre (seen past the car) bends less: the reference's arcs are mostly on the
    // near side and the flanks
    vec3 vd = normalize(c.xyz);
    vec3 away = vd - n * dot(vd, n);
    float behind = dot(hit - c.xyz, normalize(away)) / max(R, 0.1);
    band *= mix(1.0, 0.45, smoothstep(0.0, 0.9, behind));
    // concentric streaks: the bend varies round the ring and across it, drifting outward
    vec4 sc = uScreen[i];
    vec2 q = (uv - sc.xy) * vec2(uAspect, 1.0);
    float ang = atan(q.y, q.x);
    // arcs that follow the circle: slow round it, fast across it
    float n1 = hNoise(vec2(ang * 1.6 + sc.w, r * 16.0 - uTime * 5.0));
    float streak = 0.25 + n1 * n1 * 1.9;
    // read well toward the centre, so the band shows a curved copy of what is inside (the car's edge, its shadow),
    // with untouched ground between it and the car
    vec2 dir = length(q) > 1e-5 ? normalize(q) : vec2(0.0);
    off -= vec2(dir.x / uAspect, dir.y) * band * streak * c.w * sc.z;
  }
  outputColor = (off.x == 0.0 && off.y == 0.0) ? inputColor : texture2D(inputBuffer, clamp(uv + off, vec2(0.001), vec2(0.999)));
}`;

export class HeatEffect extends Effect {
  private centre: THREE.Vector4[];
  private normal: THREE.Vector4[];
  private screen: THREE.Vector4[];
  private invProj = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private nm = new THREE.Matrix3();

  constructor() {
    const make = (): THREE.Vector4[] => Array.from({ length: MAX_HEAT }, () => new THREE.Vector4(0, 0, 0, 0));
    const centre = make(), normal = make(), screen = make();
    super('Heat', FRAG, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ['uCentre', new THREE.Uniform(centre)],
        ['uNormal', new THREE.Uniform(normal)],
        ['uScreen', new THREE.Uniform(screen)],
        ['uInvProj', new THREE.Uniform(new THREE.Matrix4())],
        ['uAspect', new THREE.Uniform(1)],
        ['uTime', new THREE.Uniform(0)],
      ]),
    });
    this.centre = centre;
    this.normal = normal;
    this.screen = screen;
  }

  // place this frame's live rings; false when there are none (the pass can be skipped)
  prepare(camera: THREE.PerspectiveCamera, aspect: number): boolean {
    const t = HEAT.time;
    HEAT.rings = HEAT.rings.filter((s) => t - s.t0 < s.life);
    this.invProj.copy(camera.projectionMatrixInverse);
    (this.uniforms.get('uInvProj') as THREE.Uniform).value = this.invProj;
    (this.uniforms.get('uAspect') as THREE.Uniform).value = aspect;
    (this.uniforms.get('uTime') as THREE.Uniform).value = t;
    this.nm.getNormalMatrix(camera.matrixWorldInverse);
    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    let any = false;
    for (let i = 0; i < MAX_HEAT; i++) {
      const s = HEAT.rings[i];
      this.centre[i].set(0, 0, 0, 0);
      if (!s) continue;
      this.v.set(s.x, s.y, s.z).applyMatrix4(camera.matrixWorldInverse);
      const dist = -this.v.z;
      if (dist < 0.5) continue;
      const age = (t - s.t0) / s.life;
      const env = Math.min(1, (t - s.t0) / 0.03) * (1 - age) * (1 - age); // in at once, out gently
      this.centre[i].set(this.v.x, this.v.y, this.v.z, s.strength * env);
      this.w.set(s.nx, s.ny, s.nz).applyMatrix3(this.nm).normalize();
      this.normal[i].set(this.w.x, this.w.y, this.w.z, s.radius * (0.6 + 0.4 * Math.sqrt(age))); // the band spreads
      this.v.set(s.x, s.y, s.z).project(camera);
      this.screen[i].set(this.v.x * 0.5 + 0.5, this.v.y * 0.5 + 0.5, 1 / (dist * 2 * tanHalf), s.seed);
      any = true;
    }
    return any;
  }
}
