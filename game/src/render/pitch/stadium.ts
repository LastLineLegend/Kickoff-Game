// Adds the stadium round the pitch when `public/stadium/stadium.glb` is there. Without it the game still looks
// whole: the sky and the stand-in ground stay.
//
// The stadium's light is baked into its vertex colours and its materials are unlit, so nothing here lights it.
// It casts no live shadows: its shadow on the pitch is drawn once (see sunmask.ts).
//
// Three things in it are drawn by the game rather than stored in the file (assets-src/stadium/NOTES.md):
// the crowd (rows of quads that this file fills with people from a small atlas), the lit faces of the floodlights
// and the soft glow round them. The crowd's motion is driven through `crowdUniforms` (see ../crowd.ts).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { patchLawn } from './lawn.ts';
import { patchApron, stairRails } from './openside.ts';
import { loadTreeCards } from './trees.ts';

export type StadiumResult = { root: THREE.Group; bounds: THREE.Box3 };

// ---- crowd ----
// uTime: seconds. uCheer: 0 quiet .. 1 a goal. uEnd: -1 the blue (-z) end celebrates, +1 the orange end, 0 everyone.
export const crowdUniforms = {
  uTime: { value: 0 },
  uCheer: { value: 0.04 },
  uEnd: { value: 0 },
  uHalfH: { value: 450 }, // half the drawing buffer's height in pixels (crowd.ts keeps it up to date)
  tCrowd: { value: null as THREE.Texture | null },
  uPal: { value: [] as THREE.Color[] },
};
let crowdMaterial: THREE.MeshBasicMaterial | null = null;
let crowdLow = false;

// The cheaper crowd for the 'low' tier: one texture read, nobody moves unless there is a goal.
export function setCrowdDetail(detail: boolean): void {
  const low = !detail;
  if (low === crowdLow) return;
  crowdLow = low;
  if (crowdMaterial) {
    crowdMaterial.defines = low ? { CROWD_LOW: 1 } : {};
    crowdMaterial.needsUpdate = true;
  }
}

const c = (hex: string): THREE.Color => new THREE.Color(hex);
// shirts 0-15 (anyone: light, clear pastels, as the reference's stands read: mint, rose, lilac, butter, sky, peach and
// white dots on dark seats, never orange or brown noise; two darker ones keep it from going chalky), 16-17 blue fans,
// 18-19 orange fans, skin 20-25 (kept pale and a little grey), hair 26-29, legs 30-33
const PALETTE: THREE.Color[] = [
  c('#f3f5f7'), c('#d3d8df'), c('#9fd0f4'), c('#a8ecc9'), c('#f6b4cf'), c('#c6b4f2'), c('#f6e898'), c('#f6b496'),
  c('#7fdcd2'), c('#4a5a86'), c('#c8f0a2'), c('#ee8a92'), c('#86d69a'), c('#7da2ea'), c('#efe4d4'), c('#a6e2f2'),
  c('#2c56ad'), c('#587fc4'),
  c('#c46a2a'), c('#cf8c52'),
  c('#d9c3b4'), c('#c4a996'), c('#a08672'), c('#7a6456'), c('#e3d2c6'), c('#5c4a40'),
  c('#1d1713'), c('#3f2c1e'), c('#7c5f3a'), c('#9a9a9a'),
  // (legs mid greys and soft blues, v7: dark legs made a speckle of black between the shirts at a distance)
  c('#4a5266'), c('#575a62'), c('#44474e'), c('#6a7896'),
];

const CROWD_VERT_HEAD = /* glsl */ `
attribute vec4 _crowd;
attribute vec4 _crowd2;
varying vec4 vCrowd;
varying vec3 vCrowdMix;
varying float vCrowdZ;
varying float vCrowdK;
`;
const CROWD_VERT_BODY = /* glsl */ `
vCrowd = _crowd;
vCrowdMix = _crowd2.xyz;
vCrowdZ = (modelMatrix * vec4(position, 1.0)).z;
vCrowdK = projectionMatrix[1][1] / max(-(modelViewMatrix * vec4(position, 1.0)).z, 0.01);
`;
const CROWD_FRAG_HEAD = /* glsl */ `
uniform sampler2D tCrowd;
uniform vec3 uPal[34];
uniform float uTime;
uniform float uCheer;
uniform float uEnd;
uniform float uHalfH;
varying vec4 vCrowd;
varying vec3 vCrowdMix;
varying float vCrowdZ;
varying float vCrowdK;
float crowdHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;
// Runs where the material's colour is the light on this seat (the baked vertex colour). Each cell of the row is one
// person: which of the sixteen figures, their clothes, whether the seat is empty and whether they are on their
// feet all come from a hash of the seat and row numbers.
const CROWD_FRAG_BODY = /* glsl */ `
// (round 4: the stands as a whole a step darker, to the reference's far-stand brightness)
#define CROWD_GAIN 0.63
{
  // (everything that needs screen derivatives first, before any branch or discard)
  vec2 gx = dFdx(vec2(vCrowd.x / 16.0, vCrowd.y * 0.25));
  vec2 gy = dFdy(vec2(vCrowd.x / 16.0, vCrowd.y * 0.25));
  // (a seat's width on screen from its distance: the seat number's own derivative jumps where two rows' strips meet)
  float seatPx = 0.24 * vCrowdK * uHalfH;
  // The people never out-shine the pitch: full sun on a stand is held back, shade keeps a little fill.
  vec3 lit = diffuseColor.rgb * (1.0 / 0.74);
  lit = 0.90 * lit / (1.0 + 0.9 * lit) + vec3(0.060, 0.064, 0.072);
  float rowId = floor(vCrowd.z + 0.5) + floor(vCrowd.w + 0.5) * 64.0;
  float side = uEnd == 0.0 ? 1.0 : mix(0.12, 1.0, smoothstep(-30.0, 30.0, vCrowdZ * uEnd));
  float cheer = uCheer * side;
  vec2 team = vCrowdMix.xy * 0.4; // (the stands are not walls of team colour: a share of the share the model asks for)
  // Far off, a seat is a pixel or two wide and a figure in it is static. There a few seats together become one round
  // dot of a clear pastel, as the reference's distant stands read: bright small dots on grey seats, with gaps. Which
  // groups have turned into dots is decided per group, so the change from figures to dots is a scatter, not a line.
  float calm = 1.0 - smoothstep(2.4, 5.5, seatPx);
  vec2 gd = vec2(floor(vCrowd.x / 3.0), rowId);
  if (crowdHash(gd + 3.3) < calm) {
    // (a dot to every three seats and every second row: dots the reference's size, with the grey seats between)
    if (mod(rowId, 2.0) > 0.5) discard;
    if (crowdHash(gd + 9.1) < vCrowdMix.z + 0.14) discard;
    float upd = step(crowdHash(gd + 2.2), cheer * 1.1 - 0.05);
    float du = (fract(vCrowd.x / 3.0) - 0.5) * 0.72;          // metres across the three seats
    float dv = (vCrowd.y - mix(0.42, 0.56, upd)) * 0.95;      // metres up the strip
    float rr = length(vec2(du, dv)) / 0.28;
    float a = 1.0 - smoothstep(0.7, 1.0, rr);
    if (a < 0.05) discard;
    float fan = crowdHash(gd + 5.1);
    int si = int(crowdHash(gd + 1.7) * 15.999);
    if (fan < team.x) si = 16 + int(crowdHash(gd + 6.6) * 1.999);
    else if (fan < team.x + team.y) si = 18 + int(crowdHash(gd + 6.6) * 1.999);
    vec3 col = uPal[si == 9 ? 2 : si];
    col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 0.9); // (round 4: a little calmer far off)
    // lit from above: a touch brighter at the top of the dot
    float shade = 0.86 + 0.22 * clamp(dv / 0.28 + 0.5, 0.0, 1.0);
    diffuseColor.rgb = col * shade * lit * CROWD_GAIN * (0.94 + 0.12 * crowdHash(gd + 8.8));
    diffuseColor.a = a;
  } else {
  float seat = floor(vCrowd.x);
  // (row and tier are the same at every corner of a strip, but interpolation may hand back 12.999999)
  vec2 sd = vec2(seat, rowId);
  float h0 = crowdHash(sd);
  float h1 = crowdHash(sd + 19.7);
  float h2 = crowdHash(sd + 47.3);
  float h3 = crowdHash(sd + 71.9);
  if (h3 < vCrowdMix.z + 0.08) discard; // an empty seat: enough of them that the dark seats show between the people
  #ifdef CROWD_LOW
    float up = step(h2, cheer * 1.1 - 0.05);
    float fu = vCrowd.x - seat;
    float fv = vCrowd.y;
  #else
    // a few get to their feet now and then by themselves; on a goal nearly everyone does, and jumps
    float mood = cheer * 1.1 + 0.07 * smoothstep(0.86, 1.0, sin(uTime * (0.25 + 0.3 * h0) + h1 * 40.0));
    float up = step(h2, mood - 0.05);
    float jump = up * cheer * abs(sin(uTime * (7.0 + 3.0 * h0) + h1 * 6.283)) * 0.085;
    float sway = (1.0 - up) * 0.035 * sin(uTime * (0.8 + 1.4 * h1) + h0 * 6.283);
    float wide = 0.93 + 0.07 * h3;
    float fu = clamp((vCrowd.x - seat - 0.5) / wide + 0.5 + sway, 0.0, 1.0);
    float fv = (vCrowd.y - jump) / (0.90 + 0.12 * h1);
  #endif
  if (fv > 0.995) discard;
  fv = max(fv, 0.004);
  float fig = floor(h0 * 15.999);
  vec2 auv = vec2((fig + fu) / 16.0, 1.0 - (up + 1.0 - fv) * 0.25);
  vec4 ta = textureGrad(tCrowd, auv, gx, gy);
  if (ta.a < 0.05) discard;
  // clothes
  float fan = crowdHash(sd + 5.1);
  int si = int(h1 * 15.999);
  if (fan < team.x) si = 16 + int(h2 * 1.999);
  else if (fan < team.x + team.y) si = 18 + int(h2 * 1.999);
  vec3 shirt = uPal[si];
  vec3 skin = uPal[20 + int(h3 * 5.999)];
  #ifdef CROWD_LOW
    vec3 paint = ta.g * shirt + ta.b * skin + max(ta.a - ta.g - ta.b, 0.0) * vec3(0.03, 0.03, 0.04);
  #else
    vec4 tb = textureGrad(tCrowd, auv - vec2(0.0, 0.5), gx, gy);
    vec3 accent = fan < team.x ? uPal[16] : (fan < team.x + team.y ? uPal[18] : uPal[si < 8 ? 9 : 0]);
    vec3 paint = ta.g * shirt + ta.b * skin + tb.r * accent + tb.g * uPal[26 + int(h2 * 3.999)] + tb.b * uPal[30 + int(h0 * 3.999)];
  #endif
  float inv = 1.0 / max(ta.a, 0.001);
  float form = ta.r * inv;
  // the rows in front shade the legs and laps of the row behind (v7: less than before)
  float depth = mix(0.68, 1.0, smoothstep(0.02, 0.42, vCrowd.y));
  vec3 cloth = paint * inv;
  cloth = mix(cloth, vec3(dot(cloth, vec3(0.2126, 0.7152, 0.0722))), 0.12);
  diffuseColor.rgb = cloth * (0.56 + 0.56 * form) * depth * lit * CROWD_GAIN * (0.94 + 0.12 * h2);
  diffuseColor.a = ta.a;
  }
}
`;

// ---- the pale band at the foot of the far stands ----
// The reference's far stands stand in a pale haze that is strongest at their foot and fades out a third of the way
// up. The game's haze (pitch/sky.ts) stops at about 6 m, so the stadium's own materials carry the rest: past about
// 45 m from the camera, a surface low in the stadium is drawn a little towards a pale sky-white, the more the lower
// and the further. Near the camera nothing changes. Lamps, screens and boards keep their own light.
// Round 4: the game's haze now veils the foot of the stands itself, and the two together made a white stripe over the
// far wall, so the band is off; ?band brings it back (weaker, above the haze only) for comparing.
const BAND = typeof location !== 'undefined' && new URLSearchParams(location.search).has('band');
function bandPatch(sh: { vertexShader: string; fragmentShader: string }): void {
  if (!BAND) return;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vBandW;')
    .replace('#include <fog_vertex>', `#include <fog_vertex>
  #ifdef USE_INSTANCING
    vBandW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  #else
    vBandW = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #endif`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vBandW;')
    .replace('#include <tonemapping_fragment>', `{
    // (round 4: the game's haze now veils the foot of the stands itself, up to about 6 m; the band only carries on
    // above it, weaker, so the two never add up into a white stripe over the far wall)
    float bandLow = smoothstep(3.0, 7.0, vBandW.y) * (1.0 - smoothstep(7.0, 18.0, vBandW.y));
    float bandFar = smoothstep(45.0, 115.0, distance(vBandW, cameraPosition));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.70, 0.745, 0.80), 0.2 * bandLow * bandFar);
  }
  #include <tonemapping_fragment>`);
}
function withBand(mat: THREE.Material): void {
  if ((mat.userData as { band?: boolean }).band) return;
  (mat.userData as { band?: boolean }).band = true;
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, renderer): void => {
    before.call(mat, sh, renderer);
    bandPatch(sh);
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = (): string => key() + '|band';
  mat.needsUpdate = true;
}

function setupCrowd(mesh: THREE.Mesh, atlas: THREE.Texture): void {
  if (!crowdMaterial) {
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.vertexColors = true;
    mat.side = THREE.DoubleSide;
    mat.alphaToCoverage = true; // people are cut out of their quads by the multisampling: no sorting, no hard edge
    mat.defines = crowdLow ? { CROWD_LOW: 1 } : {};
    crowdUniforms.tCrowd.value = atlas;
    crowdUniforms.uPal.value = PALETTE;
    mat.onBeforeCompile = (sh): void => {
      sh.uniforms.tCrowd = crowdUniforms.tCrowd;
      sh.uniforms.uPal = crowdUniforms.uPal;
      sh.uniforms.uTime = crowdUniforms.uTime;
      sh.uniforms.uCheer = crowdUniforms.uCheer;
      sh.uniforms.uEnd = crowdUniforms.uEnd;
      sh.uniforms.uHalfH = crowdUniforms.uHalfH;
      sh.vertexShader = CROWD_VERT_HEAD + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + CROWD_VERT_BODY);
      sh.fragmentShader = CROWD_FRAG_HEAD + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + CROWD_FRAG_BODY);
    };
    mat.customProgramCacheKey = (): string => 'crowd' + (mat.defines?.CROWD_LOW ? '-low' : '');
    mat.needsUpdate = true;
    withBand(mat);
    crowdMaterial = mat;
  }
  mesh.material = crowdMaterial;
}

// ---- banners and flags ----
// One picture for every banner and flag in the stadium: eight flags across the top quarter, eight tall banners
// below. Dark cloth with white marks, a few plain bright flags; all of it invented here.
let bannerCanvas: HTMLCanvasElement | null = null;
let bannerMap: THREE.CanvasTexture | null = null;
const BANNER_FONT = '"Barlow Condensed", "Arial Narrow", system-ui, sans-serif';

export function redrawBanners(): void {
  if (!bannerCanvas) return;
  const g = bannerCanvas.getContext('2d')!;
  const W = 1024, H = 512, CW = 128, FH = 128, BH = 384;
  g.clearRect(0, 0, W, H);
  // flags: a plain field with one simple shape
  const fields = ['#1f8a86', '#6a3fa0', '#e07a1f', '#b6c931', '#d2457a', '#1b2f6b', '#e8c22e', '#e9ecef'];
  const marks = ['#f2f4f6', '#f0d43a', '#14213d', '#15171c', '#f2f4f6', '#3fc7e0', '#b0277a', '#1f8a86'];
  for (let i = 0; i < 8; i++) {
    const x = i * CW;
    g.fillStyle = fields[i];
    g.fillRect(x, 0, CW, FH);
    g.fillStyle = marks[i];
    g.strokeStyle = marks[i];
    g.lineWidth = 14;
    const cx = x + CW / 2, cy = FH / 2;
    g.beginPath();
    if (i === 0) { g.moveTo(cx, cy - 36); g.lineTo(cx + 30, cy); g.lineTo(cx, cy + 36); g.lineTo(cx - 30, cy); g.fill(); }
    else if (i === 1) { g.moveTo(cx - 28, cy - 34); g.lineTo(cx + 16, cy); g.lineTo(cx - 28, cy + 34); g.stroke(); }
    else if (i === 2) { g.arc(cx, cy, 28, 0, Math.PI * 2); g.stroke(); }
    else if (i === 3) { g.fillRect(cx - 26, cy - 36, 16, 72); g.fillRect(cx + 10, cy - 36, 16, 72); }
    else if (i === 4) { g.fillRect(x, cy - 9, CW, 18); }
    else if (i === 5) { g.moveTo(cx - 34, cy + 30); g.lineTo(cx, cy - 34); g.lineTo(cx + 34, cy + 30); g.fill(); }
    else if (i === 6) { g.arc(cx, cy, 30, 0, Math.PI * 2); g.fill(); }
    else { for (let k = 0; k < 3; k++) g.fillRect(x + 20 + k * 34, cy - 36 + k * 12, 20, 48); }
  }
  // banners: gunmetal cloth, white marks, the odd thin line of a team colour
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < 8; i++) {
    const x = i * CW, y = FH;
    const cloth = g.createLinearGradient(0, y, 0, y + BH);
    cloth.addColorStop(0, i % 2 ? '#1b2029' : '#10141c');
    cloth.addColorStop(1, i % 2 ? '#12161d' : '#0b0e14');
    g.fillStyle = cloth;
    g.fillRect(x, y, CW, BH);
    g.fillStyle = '#e9edf2';
    g.fillRect(x + 10, y + 12, CW - 20, 5);
    g.fillRect(x + 10, y + BH - 17, CW - 20, 5);
    const cx = x + CW / 2;
    if (i % 4 === 0) {
      // the wordmark, running down the cloth
      g.save();
      g.translate(cx + 4, y + BH / 2);
      g.rotate(Math.PI / 2);
      g.font = `700 84px ${BANNER_FONT}`;
      g.fillText('KICKOFF', 0, 0, BH - 70);
      g.restore();
    } else if (i % 4 === 1) {
      // the two bars of the mark
      g.fillRect(cx - 30, y + 110, 22, 150);
      g.fillStyle = '#8f98a8';
      g.fillRect(cx + 8, y + 110, 22, 150);
      g.fillStyle = i === 1 ? '#2f7bff' : '#ff8a1f';
      g.fillRect(x + 10, y + 300, CW - 20, 4);
    } else if (i % 4 === 2) {
      g.strokeStyle = '#e9edf2';
      g.lineWidth = 12;
      for (let k = 0; k < 4; k++) {
        g.globalAlpha = 1 - k * 0.2;
        g.beginPath();
        g.moveTo(cx - 34, y + 92 + k * 58); g.lineTo(cx, y + 126 + k * 58); g.lineTo(cx + 34, y + 92 + k * 58);
        g.stroke();
      }
      g.globalAlpha = 1;
    } else {
      g.font = `700 150px ${BANNER_FONT}`;
      g.fillText(i === 3 ? 'K' : 'A', cx, y + 150, CW - 24);
      g.fillStyle = '#8f98a8';
      g.font = `700 40px ${BANNER_FONT}`;
      g.fillText('ARENA', cx, y + 280, CW - 30);
    }
  }
  if (bannerMap) bannerMap.needsUpdate = true;
}

function bannerTexture(): THREE.CanvasTexture {
  bannerCanvas = document.createElement('canvas');
  bannerCanvas.width = 1024;
  bannerCanvas.height = 512;
  bannerMap = new THREE.CanvasTexture(bannerCanvas);
  bannerMap.colorSpace = THREE.SRGBColorSpace;
  bannerMap.flipY = false;
  bannerMap.anisotropy = 8;
  redrawBanners();
  return bannerMap;
}

// ---- flags in the crowd ----
// Cloth on short poles held up in the stands (`crowd_flags_mid`): u runs 0 at the pole to 1 at the free end, so the
// cloth waves more towards its end. They wave harder when the crowd cheers. The light is baked in the vertex colours.
let flagMat: THREE.MeshBasicMaterial | null = null;
function flagMaterial(): THREE.MeshBasicMaterial {
  if (flagMat) return flagMat;
  // (held back like the people: a sunlit white cloth must not out-shine the stand it is in)
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, color: new THREE.Color(0.74, 0.74, 0.74) });
  mat.onBeforeCompile = (sh): void => {
    sh.uniforms.uTime = crowdUniforms.uTime;
    sh.uniforms.uCheer = crowdUniforms.uCheer;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime;
uniform float uCheer;`)
      .replace('#include <project_vertex>', `
  vec4 mvPosition = modelMatrix * vec4( transformed, 1.0 );
  {
    vec2 cell = floor( mvPosition.xz * 1.7 );
    float ph = fract( sin( dot( cell, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) * 6.2831;
    float f = uv.x;
    float w = sin( uTime * ( 5.5 + 1.5 * fract( ph * 3.1 ) ) + ph - f * 3.4 );
    float amp = f * ( 0.07 + 0.12 * uCheer );
    vec2 rad = normalize( mvPosition.xz );
    mvPosition.xz += rad * w * amp;
    mvPosition.y -= f * f * 0.04 * ( 1.0 - uCheer );
  }
  mvPosition = viewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;`);
  };
  mat.customProgramCacheKey = (): string => 'crowd-flags';
  flagMat = mat;
  return mat;
}

// ---- detail tiers ----
// `detail` and any node named `*_mid` (posts, brackets, towers, gantries, rafters, catwalks, rooftop plant) are left
// out on 'low'; `detail_hi` and any `*_hi` (railings, bracing, mullions, purlins) are drawn on 'high' only.
const detailNodes: { mid: THREE.Object3D[]; high: THREE.Object3D[] } = { mid: [], high: [] };
let detailTier = 'high';

export function setStadiumDetail(quality: 'low' | 'medium' | 'high'): void {
  if (quality === detailTier) return;
  detailTier = quality;
  for (const o of detailNodes.mid) o.visible = quality !== 'low';
  for (const o of detailNodes.high) o.visible = quality === 'high';
}

// ---- floodlights ----
// A lit rig is rows of lamp cells, not a white card.
function lampTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 32;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#0c0d10';
  g.fillRect(0, 0, 512, 32);
  // round lenses with dark housing between them, so a bank reads as a grid of lamps
  for (let i = 0; i < 16; i++) {
    const x = i * 32 + 16;
    const grad = g.createRadialGradient(x, 16, 1, x, 16, 11);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.5, '#fff4dc');
    grad.addColorStop(0.85, '#8d8372');
    grad.addColorStop(1, '#1a1814');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, 16, 11, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function glowTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 128;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 256, 128);
  // a wide soft oval: bright at the bars, gone well before the card's edge
  g.translate(128, 64);
  g.scale(2, 1);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, 62);
  grad.addColorStop(0, 'rgba(255,246,228,0.62)');
  grad.addColorStop(0.18, 'rgba(255,240,214,0.30)');
  grad.addColorStop(0.45, 'rgba(255,232,200,0.09)');
  grad.addColorStop(1, 'rgba(255,230,196,0)');
  g.fillStyle = grad;
  g.fillRect(-64, -64, 128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// When the camera ends up outside the glass (a view swung out over the wall, a camera backed into a corner), the
// ribs and the rail that stand right against the glass could fill the frame. Then, and only then, whatever of them
// is within a few metres of the camera dissolves (a screen-door dither, so nothing has to be sorted); everything
// further away stays. game.ts sets `frameNearFade.value` to 1 while the camera is outside, 0 otherwise.
export const frameNearFade = { value: 0 };
function withNearFade(mat: THREE.Material): THREE.Material {
  const m = mat.clone();
  (m.userData as { band?: boolean }).band = false; // (a clone does not carry the band's compile hook: it gets its own)
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (sh, renderer): void => {
    before.call(m, sh, renderer);
    sh.uniforms.uNearFade = frameNearFade;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vFadeW;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
  vFadeW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uNearFade;
varying vec3 vFadeW;`)
      .replace('void main() {', `void main() {
  if (uNearFade > 0.5) {
    float keep = smoothstep(3.0, 7.0, distance(vFadeW, cameraPosition));
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (keep <= n) discard;
  }`);
  };
  m.customProgramCacheKey = (): string => 'stadium-near-fade';
  return m;
}

// ---- conifers on the open side ----
// One tree, drawn once per place in `trees.json` (written by the stadium's build): a slim trunk under five tiers of
// drooping boughs, each tier a skirt with a notched hem, narrowing to a spike. Its light is worked out here per face
// for the game's sun, as the build bakes it into everything else; each tree gets its own turn and a little tone.
const TREE_SUN = new THREE.Vector3(-0.6645, 0.7071, -0.2418).normalize();
function coniferGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const alb = new THREE.Color(0.05, 0.112, 0.056);
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const tri = (a: number[], b: number[], c: number[], shade: number, tint = 1): void => {
    e1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    e2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    n.crossVectors(e1, e2).normalize();
    // (the same sun and sky as the build's trees: sun_shade with sky 0.34)
    const sun = 0.8 * Math.max(0, n.dot(TREE_SUN));
    const sky = 0.34 * (0.55 + 0.45 * n.y);
    const cr = alb.r * tint * (sun * 1.0 + sky * 0.85) * shade;
    const cg = alb.g * tint * (sun * 0.93 + sky * 0.93) * shade;
    const cb = alb.b * tint * (sun * 0.8 + sky * 1.05) * shade;
    for (const p of [a, b, c]) {
      pos.push(p[0], p[1], p[2]);
      col.push(cr + 0.004, cg + 0.006, cb + 0.006);
    }
  };
  // trunk
  const T = 5;
  for (let k = 0; k < T; k++) {
    const a0 = (k / T) * Math.PI * 2, a1 = ((k + 1) / T) * Math.PI * 2, rt = 0.07;
    const p0 = [Math.cos(a0) * rt, 0, Math.sin(a0) * rt], p1 = [Math.cos(a1) * rt, 0, Math.sin(a1) * rt];
    tri(p0, [p1[0], 0.3, p1[2]], p1, 0.5, 0.7);
    tri(p0, [p0[0], 0.3, p0[2]], [p1[0], 0.3, p1[2]], 0.5, 0.7);
  }
  // tiers: [hem height, top height, radius]
  const tiers = [[0.1, 0.42, 1.0], [0.27, 0.58, 0.84], [0.44, 0.74, 0.66], [0.6, 0.88, 0.47], [0.76, 1.0, 0.28]];
  const S = 9;
  tiers.forEach(([y0, y1, r], ti) => {
    const hem: number[][] = [];
    for (let k = 0; k < S * 2; k++) {
      const a = (k / (S * 2)) * Math.PI * 2 + ti * 0.7;
      const out = k % 2 === 0;
      const rr = r * (out ? 1 : 0.74);
      hem.push([Math.cos(a) * rr, y0 + (out ? -0.035 : 0.02), Math.sin(a) * rr]);
    }
    const apex = [0, y1, 0];
    const under = [0, y0 + (y1 - y0) * 0.3, 0];
    const tipTint = 1.0 + 0.12 * (ti / 4); // younger growth near the top is a touch lighter
    for (let k = 0; k < S * 2; k++) {
      const a = hem[k], b = hem[(k + 1) % (S * 2)];
      tri(a, apex, b, 1.0, tipTint);
      tri(a, b, under, 0.42, 0.9); // the shaded underside of the boughs
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

async function openSideTrees(base: string): Promise<THREE.InstancedMesh | null> {
  let list: number[][];
  try {
    const res = await fetch(base + 'trees.json');
    if (!res.ok) return null;
    list = ((await res.json()) as { trees: number[][] }).trees;
  } catch {
    return null;
  }
  if (!Array.isArray(list) || !list.length) return null;
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true });
  withBand(mat);
  const mesh = new THREE.InstancedMesh(coniferGeometry(), mat, list.length);
  mesh.name = 'trees_open'; // (the sun mask skips it by name: trees shade nothing on the pitch)
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), tone = new THREE.Color();
  list.forEach(([x, y, z, r, h, t], i) => {
    const yaw = (Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 6.2832;
    m.compose(p.set(x, y - 0.1, z), q.setFromAxisAngle(up, yaw), s.set(r, h, r));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, tone.setScalar(t));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.matrixAutoUpdate = false;
  return mesh;
}

export async function loadStadium(url: string): Promise<StadiumResult | null> {
  // ?stadium=<file> loads another model from the same folder (for checking a build before it replaces the live one)
  const alt = new URLSearchParams(location.search).get('stadium');
  const base = url.slice(0, url.lastIndexOf('/') + 1);
  if (alt && /^[\w.-]+\.glb$/.test(alt)) url = base + alt;
  let buf: ArrayBuffer;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    buf = await res.arrayBuffer();
  } catch {
    return null;
  }
  // a dev server answers a missing file with its index page: only go on if this really is a GLB
  if (buf.byteLength < 20 || new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'glTF') return null;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let gltf;
  try {
    gltf = await loader.parseAsync(buf, base);
  } catch (e) {
    console.warn('stadium failed to load', e);
    return null;
  }
  const root = gltf.scene;
  root.name = 'stadium';
  const crowds: THREE.Mesh[] = [];
  const lawns: THREE.Material[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.receiveShadow = false;
    m.castShadow = false;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const mm = mat as THREE.MeshBasicMaterial;
      if (m.geometry.getAttribute('color') && !mm.vertexColors) {
        mm.vertexColors = true;
        mm.needsUpdate = true;
      }
      if (mm.map) mm.map.anisotropy = mm.name === 'clad' || mm.name === 'panel' ? 8 : 4; // the cladding is seen at grazing angles
    }
    if (m.name === 'frame' || m.name === 'columns') m.material = Array.isArray(m.material) ? m.material.map(withNearFade) : withNearFade(m.material);
    if (m.geometry.getAttribute('_crowd')) crowds.push(m);
    if (m.name.startsWith('crowd_flags')) m.material = flagMaterial(); // (left out on 'low' by its name, below)
    if (m.name === 'floodlights') {
      // far brighter than sunlit white, so the game's glow pass spreads them
      // (no haze on them: a lamp shines through the mist, it is not veiled by it)
      m.material = new THREE.MeshBasicMaterial({ map: lampTexture(), color: new THREE.Color(7.5, 7.1, 6.3), fog: false });
    } else if (m.name === 'floodlights_glow') {
      m.material = new THREE.MeshBasicMaterial({
        map: glowTexture(), color: new THREE.Color(1.1, 1.06, 0.99), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
      });
      m.renderOrder = 2;
    } else if ((m.material as THREE.Material).name === 'banner') {
      // hanging banners (`banners`) and the flags on the roof (`exterior_flags`) share one material and picture
      const bm = m.material as THREE.MeshBasicMaterial;
      bm.map = bannerMap ?? bannerTexture();
      bm.side = THREE.DoubleSide;
      bm.needsUpdate = true;
    } else if (m.name === 'detail' || m.name.endsWith('_mid')) {
      detailNodes.mid.push(m);
      m.visible = detailTier !== 'low';
    } else if (m.name === 'detail_hi' || m.name.endsWith('_hi')) {
      detailNodes.high.push(m);
      m.visible = detailTier === 'high';
    } else if (m.name === 'glass') {
      // the boxes' glass: the rooms show through it, the sky lies in its top (vertex colours)
      m.material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false });
      m.renderOrder = 1;
    } else if (m.name === 'apron' && !Array.isArray(m.material)) {
      // the open side's hedges, paths, promenade and stair, finished per pixel (./openside.ts)
      patchApron(m);
    } else if (m.name === 'apron_grass' && !Array.isArray(m.material)) {
      // the open side's grass banks: photographed grass, stripes and wear drawn per pixel (./lawn.ts), below
      lawns.push(m.material);
    } else if (m.name === 'led_ribbon') {
      // dark until ../screens.ts gives it its picture
      m.material = new THREE.MeshBasicMaterial({ color: '#0a0d14' });
    }
    // the pale band low in the far stands: everything but what gives its own light, and the city (its own haze)
    if (!/^(floodlights|led_|screen_)/.test(m.name) && !m.geometry.getAttribute('_crowd')) {
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) if (mat.name !== 'skyline') withBand(mat);
    }
  });
  if (crowds.length) {
    try {
      const atlas = await new THREE.TextureLoader().loadAsync(base + 'crowd.png');
      atlas.colorSpace = THREE.NoColorSpace;
      atlas.generateMipmaps = true;
      atlas.minFilter = THREE.LinearMipmapLinearFilter;
      atlas.magFilter = THREE.LinearFilter;
      atlas.anisotropy = 8;
      for (const m of crowds) setupCrowd(m, atlas);
    } catch {
      for (const m of crowds) m.visible = false; // no atlas: empty stands rather than white cards
    }
  }
  await Promise.all(lawns.map((mat) => patchLawn(mat, base)));
  // the open side's trees: baked cards of real trees (./trees.ts); the old drawn conifers only if those are missing
  const trees = (await loadTreeCards(base)) ?? (await openSideTrees(base));
  if (trees) root.add(trees);
  root.add(stairRails());
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  return { root, bounds };
}
