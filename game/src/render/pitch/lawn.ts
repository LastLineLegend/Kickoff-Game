// The open side's grass banks (`apron_grass` in the stadium file), drawn here per pixel instead of with the file's
// tiled stripe picture, which ran in the world's axes and repeated every 9.6 m. The shader knows the stadium's ring
// (assets-src/stadium/build_stadium.py: the rounded rectangle HX0, HZ0, R0 and the section LAWN_PROF), so:
//  - mown stripes run up and down each bank, square to the ring wherever it goes, brighter or darker as the camera
//    looks along or across the cut;
//  - the green drifts in broad patches, deeper here, drier and yellower there, with clumps a metre or two across;
//  - the grass is worn thin and paler along the top of each bank where it meets the path's curb, and the promenade;
//  - each bank stays darker at its foot and lighter at its crest (the file's vertex colours, kept).

import * as THREE from 'three';

// the stands' ring and a little noise, shared with ./openside.ts
export const RING_GLSL = /* glsl */ `
const vec3 RR = vec3(47.5, 61.0, 26.0); // the stands' front line: half sizes and corner radius (m)
float lHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lHash(i), lHash(i + vec2(1, 0)), f.x), mix(lHash(i + vec2(0, 1)), lHash(i + vec2(1, 1)), f.x), f.y);
}
float lFbm(vec2 p) { return 0.55 * lNoise(p) + 0.3 * lNoise(p * 2.03 + 17.1) + 0.15 * lNoise(p * 4.1 + 3.7); }
// depth behind the front line, distance along it (from the axis), and the outward direction there
vec2 lRing(vec2 p, out vec2 nrm) {
  vec2 c = RR.xy - RR.z;
  vec2 q = abs(p) - c;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - RR.z;
  float s;
  if (q.x > 0.0 && q.y > 0.0) {
    float a = atan(q.y, q.x);
    s = c.y + a * (RR.z + d);
    nrm = vec2(cos(a), sin(a)) * sign(p);
  } else if (q.x >= q.y) {
    s = abs(p.y);
    nrm = vec2(sign(p.x), 0.0);
  } else {
    s = c.y + 1.5707963 * (RR.z + d) + (c.x - abs(p.x));
    nrm = vec2(0.0, sign(p.y));
  }
  return vec2(d, s);
}
`;
const HEAD = `varying vec3 vLawnW;
${RING_GLSL}`;

const BODY = /* glsl */ `
{
  vec2 nrm;
  vec2 ds = lRing(vLawnW.xz, nrm);
  float d = ds.x, s = ds.y;
  vec2 p = vLawnW.xz;
  // real grass (photographs, ambientCG Grass 004 and 001): each read at two sizes and turned against each other so
  // neither repeats, the mixed green-and-straw one and the deeper one blended in broad patches
  const mat2 ROT = mat2(0.8, 0.6, -0.6, 0.8);
  vec3 a = mix(texture2D(tLawnA, p / 2.1).rgb, texture2D(tLawnA, ROT * p / 5.3 + 0.37).rgb, 0.45);
  vec3 b = mix(texture2D(tLawnB, ROT * p / 2.3 + 0.61).rgb, texture2D(tLawnB, p / 6.1 + 0.13).rgb, 0.45);
  float broad = lFbm(p / 16.0);
  vec3 grass = mix(b, a, smoothstep(0.25, 0.8, broad));
  // under the stadium's air the photos read too green next to the baked trees: take some of the colour out
  grass = mix(vec3(dot(grass, vec3(0.2126, 0.7152, 0.0722))), grass, LAWN_SAT);
  // the blades' own relief in the game's sun (the photo's normals), close by only
  vec3 nt = texture2D(tLawnN, p / 2.1).xyz * 2.0 - 1.0;
  vec3 nw = normalize(vec3(nt.x, nt.z, -nt.y));
  float relief = clamp(dot(nw, vec3(-0.6645, 0.7071, -0.2418)) / 0.7071, 0.45, 1.35);
  float near = 1.0 - smoothstep(0.03, 0.12, length(fwidth(vLawnW)));
  grass *= mix(1.0, relief, 0.7 * near);
  // the file's colours carry the banks' light (darker at the foot, lighter at the crest): keep that, not their hue
  vec3 g = grass / vec3(0.090, 0.158, 0.056) * LAWN_GAIN;
  // ...but most of the file's foot-to-crest ramp on each bank goes: a bank in full sun is lit evenly, and the ramp
  // painted bands across the lawns (build_stadium.py: 0.78 + 0.3 f^0.8 up each bank)
  vec2 bank = vLawnW.y < 11.3 ? vec2(7.3, 10.9) : (vLawnW.y < 15.0 ? vec2(11.85, 14.55) : vec2(15.5, 18.0));
  float ramp = 0.78 + 0.3 * pow(clamp((vLawnW.y - bank.x) / (bank.y - bank.x), 0.0, 1.0), 0.8);
  g /= mix(1.0, ramp / 0.95, 0.75);
  // mown stripes up and down the bank, 3.2 m wide, softer seen across the cut than along it
  float st = sin(s / 3.2 * 3.14159265);
  st = sign(st) * pow(abs(st), 0.3);
  vec3 vdir = normalize(vLawnW - cameraPosition);
  float along = abs(dot(normalize(vdir.xz + 1e-4), nrm));
  float wobble = 0.85 + 0.3 * lNoise(vec2(s / 3.2, d / 6.0) + 5.0);
  g *= 1.0 + st * (0.05 + 0.07 * along) * wobble;
  // worn thin along the top of each bank, by the curbs (15.4, 25.6) and the promenade (36.6)
  float crest = min(min(abs(d - 15.4), abs(d - 25.6)), abs(d - 36.6));
  float wear = (1.0 - smoothstep(0.1, 0.9, crest)) * (0.55 + 0.45 * lNoise(vec2(s / 1.3, d * 2.0)));
  g = mix(g, g * vec3(1.15, 1.08, 0.8), wear * 0.5);
  #ifdef LAWN_DEBUG
  g = pow(g, vec3(LAWN_DEBUG));
  #endif
  diffuseColor.rgb *= g;
}
`;

const Q = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const LAWN_GAIN = Number(Q.get('lawngain') ?? '') || 1.12;
const LAWN_SAT = Number(Q.get('lawnsat') ?? '') || 0.66;

async function grassTexture(url: string, srgb: boolean): Promise<THREE.Texture> {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

// Loads the grass photographs first (a frame drawn before they arrive would show black banks); if they can't be
// loaded the banks keep the file's own look. Chains onto whatever the material already does (the stadium's band).
export async function patchLawn(mat: THREE.Material, base: string): Promise<void> {
  let tex: THREE.Texture[];
  try {
    tex = await Promise.all([grassTexture(base + 'lawn_a.jpg', true), grassTexture(base + 'lawn_b.jpg', true), grassTexture(base + 'lawn_n.jpg', false)]);
  } catch {
    return;
  }
  const m = mat as THREE.MeshBasicMaterial;
  const uniforms = { tLawnA: { value: tex[0] }, tLawnB: { value: tex[1] }, tLawnN: { value: tex[2] } };
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (sh, renderer): void => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLawnW;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n  vLawnW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    // the file's tiled stripe picture is left out: the grass, its stripes and wear are drawn here
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tLawnA;
uniform sampler2D tLawnB;
uniform sampler2D tLawnN;
${HEAD}`)
      .replace('#include <map_fragment>', BODY);
    before.call(m, sh, renderer);
  };
  const dbg = Q.get('lawnx');
  m.defines = { ...(m.defines ?? {}), LAWN_GAIN: LAWN_GAIN.toFixed(3), LAWN_SAT: LAWN_SAT.toFixed(3), ...(dbg ? { LAWN_DEBUG: Number(dbg).toFixed(2) } : {}) };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = (): string => `${key()}|lawn-banks-photo${dbg ?? ''}`;
  m.needsUpdate = true;
}
