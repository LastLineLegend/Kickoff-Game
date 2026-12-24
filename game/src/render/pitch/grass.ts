// The turf: a tiled close-up of short grass, the mowing pattern, the painted lines and the goals' marks, all in
// one surface so nothing is stacked on anything else.
//
// The turf is the flat floor and nothing else: it stops where the walls' curve starts, and the metal of the wall
// base (./trim.ts) takes over there. The geometry's `uv` is the position on the pitch (metres; x across, y goal to
// goal).

import * as THREE from 'three';
import { BALL } from '../../sim/consts.ts';
import { ARENA_CM, GOAL_FIELD_BACK_M, GOAL_RINGS, TEAM_LIN } from '../arenaMesh.ts';

export type GrassTextures = { albedo: THREE.Texture; normal: THREE.Texture; orh: THREE.Texture; macro: THREE.Texture; ready: Promise<void> };

// A texture that shows a flat colour until its file has loaded (no black flash, no shader recompile).
export function lazyTexture(url: string, placeholder: [number, number, number], srgb: boolean, onLoad?: () => void): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 2;
  const g = c.getContext('2d')!;
  g.fillStyle = `rgb(${placeholder[0]},${placeholder[1]},${placeholder[2]})`;
  g.fillRect(0, 0, 2, 2);
  const t = new THREE.Texture<HTMLCanvasElement | HTMLImageElement>(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  const img = new Image();
  img.onload = (): void => {
    // a texture cannot change size once it is on the graphics card: let go of the small one first
    t.dispose();
    t.image = img;
    t.needsUpdate = true;
    onLoad?.();
  };
  img.onerror = (): void => {
    console.warn('pitch texture missing:', url);
    onLoad?.();
  };
  img.src = url;
  return t;
}

// Two channels of soft, tileable noise for the large-scale unevenness of real turf.
export function macroNoise(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const lattice = (seed: number, cells: number): Float32Array => {
    const a = new Float32Array(cells * cells);
    let s = seed >>> 0;
    for (let i = 0; i < a.length; i++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      a[i] = (s >>> 8) / 16777216;
    }
    return a;
  };
  const sample = (lat: Float32Array, cells: number, x: number, y: number): number => {
    const fx = x * cells, fy = y * cells;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    let tx = fx - x0, ty = fy - y0;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const at = (ix: number, iy: number): number => lat[((iy % cells) + cells) % cells * cells + (((ix % cells) + cells) % cells)];
    const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
  for (let ch = 0; ch < 2; ch++) {
    const octs = [4, 8, 16, 32].map((cells, i) => ({ cells, lat: lattice(977 + ch * 131 + i * 17, cells), w: 1 / (1 << i) }));
    const wsum = octs.reduce((s, o) => s + o.w, 0);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let v = 0;
        for (const o of octs) v += sample(o.lat, o.cells, x / size, y / size) * o.w;
        data[(y * size + x) * 4 + ch] = Math.max(0, Math.min(255, Math.round((0.5 + (v / wsum - 0.5) * 1.9) * 255)));
      }
    }
  }
  for (let i = 0; i < size * size; i++) data[i * 4 + 3] = 255;
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export function loadGrassTextures(base = './pitch/'): GrassTextures {
  // placeholders are each map's average, so the pitch already has its colour on the first frame
  let left = 3;
  let done: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => { done = resolve; });
  const one = (): void => { if (--left === 0) done(); };
  const albedo = lazyTexture(base + 'grass_albedo.jpg', [100, 132, 43], true, one);
  const normal = lazyTexture(base + 'grass_normal.jpg', [128, 128, 255], false, one);
  const orh = lazyTexture(base + 'grass_orh.jpg', [143, 181, 68], false, one);
  return { albedo, normal, orh, macro: macroNoise(), ready };
}

const HEAD = /* glsl */ `
uniform sampler2D tOrh;
uniform sampler2D tMacro;
uniform vec3 uTeam0;
uniform vec3 uTeam1;
uniform vec3 uTint;
uniform vec3 uPaint;
uniform float uLineK; // the painted lines' brightness against the pale zones' paint
uniform float uTile;
uniform float uLineW;
uniform float uLineSoft;
uniform float uSat;
uniform float uSunSheen;
uniform float uSunDim;
uniform float uSheenPow;
uniform vec2 uMow;
uniform vec3 uMow2; // z: the slow rings round the spot (x, y spare)
uniform vec3 uZone; // pale zones: how much, their brightness; secondary marks' strength
uniform vec2 uNearFar;
uniform float uNearBoost;
varying vec2 vGuv;
varying vec3 vGpos;
#define PG_OCC 8
uniform vec4 uOccPos[PG_OCC]; // xyz = where it is, w = 0 nothing, 1 car, 2 ball
uniform vec4 uOccQuat[PG_OCC]; // a car's rotation
uniform vec4 uOccSize[PG_OCC]; // car: half length, half width, centre ahead of origin, origin above the ground; ball: radius

// How much light is left right under and beside the cars and the ball: the dark patch that sits a car on the
// turf. Worked out from where they are, so it is the same at any distance, in sun and in shade.
float pgContact(vec3 p) {
  float lit = 1.0;
  for (int i = 0; i < PG_OCC; i++) {
    vec4 o = uOccPos[i];
    if (o.w < 0.5) continue;
    vec3 d = p - o.xyz;
    if (dot(d, d) > 12.0) continue;
    vec4 s = uOccSize[i];
    if (o.w > 1.5) {
      // a sphere over level ground: the share of the sky it hides from this spot
      float h = max(-d.y, 0.02);
      float x2 = dot(d.xz, d.xz);
      lit *= 1.0 - 0.78 * clamp(s.x * s.x * h / pow(x2 + h * h, 1.5), 0.0, 1.0);
    } else {
      // into the car's own axes (x across, y up, z forward), so it also works on the ramp
      vec3 qc = -uOccQuat[i].xyz;
      vec3 t = 2.0 * cross(qc, d);
      vec3 l = d + uOccQuat[i].w * t + cross(qc, t);
      float gap = -l.y - s.w; // how far the surface is below the wheels
      vec2 e = abs(vec2(l.x, l.z - s.z)) - vec2(s.y, s.x);
      float sd = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0);
      float blob = 1.0 - smoothstep(-0.2, 0.3, sd);
      float fade = (1.0 - smoothstep(0.03, 0.8, gap)) * step(-0.3, gap);
      // (where the picture's finishing pass shades contact too, this patch only has to seat the car, not darken it
      // twice; the plainest tier has no such pass and keeps the full patch)
      #ifdef PG_DETAIL
        lit *= 1.0 - 0.5 * blob * fade;
      #else
        lit *= 1.0 - 0.74 * blob * fade;
      #endif
    }
  }
  return lit;
}

const float PG_HX = ${(ARENA_CM.HX / 100).toFixed(3)};
const float PG_HY = ${(ARENA_CM.HY / 100).toFixed(3)};
const float PG_C = ${(ARENA_CM.C / 100).toFixed(3)};
const float PG_RW = ${(ARENA_CM.RW / 100).toFixed(3)};
const vec2 PG_A1 = vec2(${(ARENA_CM.A1X / 100).toFixed(4)}, ${(ARENA_CM.A1Y / 100).toFixed(4)});
const vec2 PG_A2 = vec2(${(ARENA_CM.A2X / 100).toFixed(4)}, ${(ARENA_CM.A2Y / 100).toFixed(4)});
const float PG_RF = ${(ARENA_CM.RF / 100).toFixed(3)};
const float PG_GW = ${(ARENA_CM.GW / 100).toFixed(3)};
const float PG_GD = ${(ARENA_CM.GD / 100).toFixed(3)};
const float PG_STEPS = ${GOAL_RINGS.toFixed(1)};
const float PG_STEP = ${(ARENA_CM.GD / 100 / GOAL_RINGS).toFixed(4)};
const float PG_SCORE = ${(BALL.radius * 0.5 + GOAL_FIELD_BACK_M).toFixed(4)};

// how much of a pixel a painted stroke covers: d = signed distance to its centre line, w = its width (metres).
// A box filter over the pixel's footprint, so a far-away line fades instead of breaking into dots.
float pgCoverF(float d, float w, float f) {
  // a line never gets thinner than about a pixel (up to four times its width; beyond that it fades), so the
  // markings stay solid across the pitch instead of thinning to a dotted trace
  w = clamp(1.3 * f, w, 4.0 * w);
  // paint on grass has no hard edge: it feathers out over a few centimetres
  float p = max(f * 1.25, uLineSoft) + 1e-4;
  return clamp((min(d + 0.5 * p, 0.5 * w) - max(d - 0.5 * p, -0.5 * w)) / p, 0.0, 1.0);
}
float pgCover(float d, float w) {
  return pgCoverF(d, w, fwidth(d));
}
// distance to the nearest wall on the plan, goals included (the same shape the collision uses)
float pgWall(vec2 q) {
  float w = min(PG_HX - q.x, (PG_HX + PG_HY - PG_C - q.x - q.y) * 0.70710678);
  // the arcs that join each corner wall to its neighbours
  vec2 v1 = q - PG_A1, v2 = q - PG_A2;
  if (v1.y > 0.0 && v1.y < v1.x) w = PG_RW - length(v1);
  else if (v2.x > 0.0 && v2.x < v2.y) w = PG_RW - length(v2);
  float ax = q.x - PG_GW, by = q.y - PG_HY;
  float post = (ax < 0.0 || by < 0.0) ? length(vec2(min(ax, 0.0), min(by, 0.0))) : -min(ax, by);
  w = min(w, post);
  return min(w, PG_HY + PG_GD - q.y);
}
// a mown band: -1 or +1, changing every 'one' of c, with an edge as soft as a pixel
float pgBand(float c) {
  float t = abs(fract(c * 0.5) * 2.0 - 1.0);
  float fc = fwidth(c);
  float w = fc * 0.75 + 0.012;
  // (once a band is narrower than a couple of pixels it fades to the even mean instead of beating)
  return (smoothstep(0.5 - w, 0.5 + w, t) * 2.0 - 1.0) * (1.0 - smoothstep(0.3, 0.6, fc));
}
// The mowing, our own layout in three sizes: a diamond chequer over the open pitch (strips 4.5 m wide cut at 45
// degrees both ways), slow rings round the centre spot laid over it (8 m, worked out in the main body), finer
// rings inside the centre circle and chevrons that point at the goal inside each big box. Returns (light or dark:
// -1 or +1, the direction the blades lean in when it is +1).
vec3 pgMow(vec2 g) {
  vec2 q = abs(g);
  float r = length(g);
  if (r < 10.0) return vec3(pgBand(r / 2.5 + 1.0), g / max(r, 1e-3));
  if (q.x < 26.0 && q.y > 30.0) {
    float c = (q.y - 30.0 + 0.5 * q.x) / 3.75;
    return vec3(pgBand(c), normalize(vec2(0.5 * sign(g.x), sign(g.y))));
  }
  float s1 = pgBand((g.x + g.y) * 0.70711 / 4.5 + 0.5);
  float s2 = pgBand((g.x - g.y) * 0.70711 / 4.5 + 0.5);
  return vec3(s1 * s2, s1 > 0.0 ? vec2(0.70711, 0.70711) : vec2(0.70711, -0.70711));
}
// A row of stripes w wide, one every P, centred on whole multiples of P along t, averaged over the pixel's
// footprint h (metres). Far away a row of fine stripes turns into an even tint instead of flickering.
float pgTrain(float t, float P, float w, float h) {
  float d = w / P;
  float a = (t - h) / P + 0.5 * d;
  float b = (t + h) / P + 0.5 * d;
  float ia = floor(a) * d + min(fract(a), d);
  float ib = floor(b) * d + min(fract(b), d);
  return clamp((ib - ia) / max(b - a, 1e-5), 0.0, 1.0);
}
// 1 between a and b, with edges a pixel soft
float pgWin(float x, float a, float b, float h) {
  return clamp((x - a) / h + 0.5, 0.0, 1.0) * clamp((b - x) / h + 0.5, 0.0, 1.0);
}
// a thin secondary stroke: like pgCoverF, but it may only grow to twice its width before it fades, so a crowd of
// thin lines far away stays a faint tracery rather than a bright mesh
float pgThin(float d, float w, float f) {
  w = clamp(1.2 * f, w, 2.0 * w);
  float p = max(f * 1.25, 0.03) + 1e-4;
  return clamp((min(d + 0.5 * p, 0.5 * w) - max(d - 0.5 * p, -0.5 * w)) / p, 0.0, 1.0);
}
// Every painted mark on the flat floor, our own layout. x = full paint (white lines), y = secondary paint (the
// great arcs and long curves, ticks and rings, drawn thinner and a little greyer), z = a pale tint laid into the
// turf as fine stripes (the goal-end half-discs, the band inside the centre circle; the wedges at halfway). pix = the pixel's
// footprint on the floor in metres.
float pgEdgeHit = 0.0; // how much of the pixel is the floor's edge line (the boldest, whitest line on the pitch)
vec3 pgLines(vec2 g, float pix) {
  vec2 q = abs(g);
  float lw = uLineW;
  float h = 0.6 * pix;
  float inField = step(q.x, PG_HX - PG_RF + 0.2);
  float edgeX = PG_HX - PG_RF - lw * 0.5 - 0.02; // where the floor's edge line runs along each side
  // -- the main lines --
  // the edge of the flat floor, all the way round and into the goals
  float m = pgCover(pgWall(q) - (PG_RF + lw * 0.5 + 0.02), lw * 1.25);
  pgEdgeHit = m;
  // goal lines
  m = max(m, pgCover(q.y - PG_HY, lw) * step(q.x, PG_GW));
  // halfway line, centre circle and spot
  m = max(m, pgCover(g.y, lw) * inField);
  float r = length(g);
  m = max(m, pgCover(r - 10.0, lw));
  // the centre spot: a ring of 0.8 m round it, the turf left plain inside
  m = max(m, pgCover(r - 0.8, 0.16));
  // the two boxes in front of each goal, 10 m and 20 m deep, the arc on the bigger one and a spot 14 m out
  float inHall = step(q.y, PG_HY - PG_RF);
  m = max(m, pgCover(max(q.x - 14.0, 40.0 - q.y), lw) * inHall);
  m = max(m, pgCover(max(q.x - 26.0, 30.0 - q.y), lw) * inHall);
  m = max(m, pgCover(length(vec2(g.x, q.y - 30.0)) - 8.0, lw) * step(q.y, 30.0));
  m = max(m, pgCoverF(length(vec2(g.x, q.y - 36.0)), 0.14, 0.7 * pix));
  // a second, thinner ring inside the centre circle
  m = max(m, pgCoverF(r - 7.0, 0.16, fwidth(r)) * 0.9);

  // -- secondary marks --
  float s = 0.0;
  // the sweeps: two great arcs round each goal, centred on the middle of its goal line and running from the
  // corner walls across the pitch, the inner one solid, the outer one dashed
  vec2 gq = vec2(g.x, q.y - PG_HY);
  float rg = length(gq);
  float inFloor = step(0.0, pgWall(q) - PG_RF - lw);
  s = max(s, pgThin(rg - 35.0, 0.2, pix) * inFloor);
  // (dashes as wide and as white as a main line, 1.5 m long with 0.9 m gaps: the reference's dashed marks are full
  // paint, not a grey tracery)
  float angG = atan(g.x, -gq.y);
  m = max(m, pgThin(rg - 41.0, 0.22, pix) * pgTrain(angG * 41.0, 2.4, 1.5, h) * inFloor * inField * 0.92);
  // the long curves: from by each corner pad, bowing in towards the middle to 24 m out at the halfway line
  // (a circle of radius 136.3 m whose centre lies far out beyond the side wall), dashed
  float rc = length(vec2(q.x - 160.3, g.y));
  m = max(m, pgThin(rc - 136.3, 0.22, pix) * pgTrain(g.y, 2.4, 1.5, h) * pgWin(q.y, -36.8, 36.8, h) * inField * 0.92);
  #ifdef PG_DETAIL
    // the dial between the two centre rings: a bold tick every 30 degrees
    float ang = atan(g.y, g.x);
    float tickL = pgTrain(ang * r, r * 0.5236, 0.24, h) * pgWin(r, 7.0, 10.0, h);
    s = max(s, tickL);
    // a dashed ring round the spot
    s = max(s, pgThin(r - 3.2, 0.14, pix) * pgTrain(ang * 3.2, 0.5585, 0.32, h));
    // two rings round each big pad, the outer one dashed
    vec2 pb = q.y < 20.0 ? q - vec2(35.0, 0.0) : q - vec2(30.0, 40.0);
    float rb = length(pb);
    s = max(s, pgThin(rb - 2.1, 0.13, pix));
    s = max(s, pgThin(rb - 2.75, 0.1, pix) * pgTrain(atan(pb.y, pb.x) * 2.75, 0.72, 0.38, h) * 0.85);
  #endif

  // -- pale zones, each laid as fine pale stripes at an angle --
  float z = 0.0;
  // the goal end: a half-disc of 17 m round the middle of the goal line, a full pale wash broken by narrow turf
  // stripes at 30 degrees (the wash is what reads; the stripes are the turf left showing)
  float zg = pgWin(rg, -1.0, 17.0, h) * inFloor;
  float stG = pgTrain(g.x * 0.5 + q.y * 0.86603, 1.5, 0.42, h);
  z = max(z, zg * (1.0 - 0.9 * stG));
  // the band between the centre rings, the same at -30 degrees
  float stC = pgTrain(g.x * 0.86603 - g.y * 0.5, 1.5, 0.42, h);
  z = max(z, pgWin(r, 7.0, 10.0, h) * (1.0 - 0.9 * stC) * 0.9);
  // a wedge either side of the halfway line at each wall, narrowing towards the middle
  float wk = clamp((edgeX - q.x) / 11.0, 0.0, 1.0);
  float wedge = pgCoverF(g.y, mix(2.6, 0.2, wk), pix) * pgWin(q.x, edgeX - 11.0, edgeX, h);
  z = max(z, wedge);
  return vec3(m, s * inField, z * inField);
}
// Marks inside a goal: x = the pale band from the line to where a ball's middle is when the whole ball is over
// (a ball resting past this band has scored), y = a pale mark at each step of the goal's depth (the same steps
// the steelwork round the goal stands at), z = the thin line in the team's colour that closes the band.
vec3 pgGoalMarks(vec2 g) {
  float d = abs(g.y) - PG_HY;
  float f = fwidth(d);
  float band = pgCoverF(d - (0.5 * uLineW + 0.5 * PG_SCORE), PG_SCORE - uLineW, f);
  float k = clamp(floor(d / PG_STEP + 0.5), 1.0, PG_STEPS - 1.0);
  float ring = pgCoverF(d - k * PG_STEP, 0.1, f);
  float team = pgCoverF(d - PG_SCORE, 0.09, f);
  return vec3(band, ring, team);
}
`;

const MAP = /* glsl */ `
vec2 pgG = vGuv;
float pgDist = length(vGpos - cameraPosition);
float pgFar = smoothstep(5.0, 45.0, pgDist);
vec2 pgUvA = pgG / uTile;
vec3 pgA = texture2D(map, pgUvA).rgb;
vec3 pgOrh = texture2D(tOrh, pgUvA).rgb;
#ifdef PG_DETAIL
  // the same turf again, bigger and turned, so no repeat shows from mid distance
  vec2 pgUvB = (mat2(0.829, 0.559, -0.559, 0.829) * pgG) / (uTile * 3.3) + vec2(0.37, 0.11);
  vec3 pgB = texture2D(map, pgUvB).rgb;
  vec3 pgTurf = mix(pgA, pgB, mix(0.2, 0.62, pgFar));
  vec2 pgM = texture2D(tMacro, pgG / 53.0).rg;
  float pgM2 = texture2D(tMacro, pgG.yx / 14.0 + 0.31).g;
  float pgMacro = (pgM.r - 0.5) * 0.1 + (pgM2 - 0.5) * 0.06; // (kept low: the reference turf is even, with no cloudy patches from above)
#else
  vec3 pgTurf = pgA;
  vec2 pgM = vec2(0.5);
  float pgMacro = 0.0;
#endif
// real turf is a dull olive, not an emerald: take some of the colour out, then set the hue
pgTurf = mix(vec3(dot(pgTurf, vec3(0.3, 0.6, 0.1))), pgTurf, uSat) * uTint;
// Looked down on, turf shows the dark between its blades; looked along, only their lit sides and tips. So it is
// deeper from above and lighter at a low angle (x = straight down, y = along the ground).
float pgLow = 1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
pgTurf *= mix(uNearFar.x, uNearFar.y, pgLow * pgLow);
// (right under the camera the blades themselves are seen, lit: that part is not left as dark as the view angle says)
pgTurf *= mix(uNearBoost, 1.0, smoothstep(3.0, 14.0, pgDist));
// close to the camera the blades show: dark between them, lighter and yellower at the tips, and patches of
// turf that lie a little differently and so shine a little differently. All of it fades out with distance.
float pgNear = 1.0 - smoothstep(4.0, 24.0, pgDist);
pgTurf *= mix(1.0, mix(0.34, 1.32, pgOrh.r), pgNear);
pgTurf *= mix(vec3(1.0), mix(vec3(0.72, 0.8, 0.78), vec3(1.34, 1.27, 1.0), smoothstep(0.1, 0.46, pgOrh.b)), pgNear * 0.85);
#ifdef PG_DETAIL
  float pgPatch = (texture2D(tMacro, pgG / 3.3 + vec2(0.17, 0.61)).r - 0.5) * (1.0 - smoothstep(10.0, 40.0, pgDist));
  // right by the camera: single pale blades and dry tips, picked out of the same turf at a finer size
  float pgClose = 1.0 - smoothstep(2.0, 13.0, pgDist);
  vec3 pgFine = texture2D(tOrh, pgG / (uTile * 0.43) + vec2(0.21, 0.67)).rgb;
  float pgSpeck = smoothstep(0.5, 0.78, pgFine.b) * pgClose;
  pgTurf = mix(pgTurf, pgTurf * 0.5 + vec3(0.15, 0.16, 0.1), 0.6 * pgSpeck);
  pgTurf *= mix(1.0, mix(0.7, 1.12, pgFine.r), pgClose * 0.6);
#else
  float pgPatch = 0.0;
#endif
pgTurf *= 1.0 + pgMacro + pgPatch * 0.14;

// mowing: the blades lean one way or the other, so a strip is lighter seen along the lean and darker against it,
// and the surface normal leans with them
vec3 pgMw = pgMow(pgG);
float pgS1 = pgMw.x;
float pgR = length(pgG);
vec2 pgQ = abs(pgG);
// (outside the centre circle and the big boxes, which have their own patterns)
float pgOpen = step(10.0, pgR) * (1.0 - step(pgQ.x, 26.0) * step(30.0, pgQ.y));
// the slow rings round the centre spot, laid over the chequer
// (rings about 2.6 m wide, as strong as the chequer: from above they are what the turf's pattern reads as)
float pgS3 = pgBand(pgR / 2.6) * pgOpen;
vec2 pgVd = normalize((vGpos - cameraPosition).xz + vec2(1e-5));
// (the strips keep their order from every side: a pattern that swapped over as the camera turned would fade to
// nothing on the way, which is how the bands went faint from some ends of the pitch)
float pgTone = pgS1 * (uMow.x + uMow.y * abs(dot(pgVd, pgMw.yz))) + pgS3 * uMow2.z;
pgTurf *= 1.0 + pgTone;
vec2 pgLean = pgMw.yz * pgS1 * 0.085 + (pgG / max(pgR, 1.0)) * pgS3 * 0.03;
float pgRough = clamp(mix(pgOrh.g * 0.95, 0.78, pgFar) - 0.07 * pgS1 - 0.02 * pgS3 - 0.16 * pgPatch, 0.56, 1.0);

// wear: where play is thickest the turf is thinner, drier and paler (each goalmouth, and the kick-off spot)
{
  vec2 wq = vec2(pgG.x / 12.0, (PG_HY - abs(pgG.y)) / 8.5);
  float wGoal = (1.0 - smoothstep(0.35, 1.0, length(wq))) * step(abs(pgG.y), PG_HY);
  float wSpot = 1.0 - smoothstep(1.0, 4.5, length(pgG));
  float wear = max(wGoal, 0.6 * wSpot) * (0.45 + 1.1 * pgM.g);
  float wl = dot(pgTurf, vec3(0.3, 0.6, 0.1));
  // (the reference's turf shows no worn patches: only the faintest trace is kept, so the goalmouth is not a flat sheet)
  pgTurf = mix(pgTurf, wl * vec3(1.34, 1.26, 0.9) * 1.22, clamp(0.08 * wear, 0.0, 0.12));
  pgRough = min(1.0, pgRough + 0.03 * wear);
}

// the goals: the turf stays turf; the team's colour is painted on it as marks (below)
float pgGoal = step(PG_HY, abs(pgG.y));
vec3 pgTeam = vGpos.z < 0.0 ? uTeam0 : uTeam1;

// painted lines, sitting on the blade tips and a little worn
float pgPix = 0.7 * length(fwidth(pgG));
vec3 pgMarks = pgLines(pgG, pgPix);
float pgPaint = pgMarks.x;
// the paint lies on the blade tips, thinner where the turf is worn or was cut since it was laid down
float pgTips = mix(smoothstep(0.08, 0.36, pgOrh.b), 0.75, smoothstep(1.5, 14.0, pgDist));
float pgWear = mix(0.5, 1.0, pgTips) * mix(0.62, 1.0, smoothstep(0.2, 0.62, pgM.g)) * (1.0 + 0.5 * pgPatch);
// the pale zones: the turf there is lighter and greyer (a thin wash of paint, so the mowing still shows through)
// (the blades still show through the wash close to: it takes their light and dark, and a touch of their colour)
float pgBlade = mix(1.0, mix(0.62, 1.22, pgOrh.r), pgNear) * mix(1.0, mix(0.8, 1.15, smoothstep(0.1, 0.46, pgOrh.b)), pgNear);
vec3 pgWash = mix(uPaint, uPaint * vec3(0.96, 1.03, 0.93), 0.2) * mix(0.56, 1.0, pgLow) * uZone.y * (1.0 + 0.8 * pgTone) * mix(0.85, 1.0, pgTips) * pgBlade;
pgTurf = mix(pgTurf, pgWash, uZone.x * pgMarks.z);
// the secondary marks: thinner, a little greyer than the main lines
pgPaint = max(pgPaint, pgMarks.y * uZone.z);
// the goal's own marks: pale paint, and one thin line in the team's
// colour
float pgPale = 0.0;
float pgTeamPaint = 0.0;
if (pgGoal > 0.5) {
  vec3 pgMk = pgGoalMarks(pgG);
  pgPale = max(pgMk.x * 0.5, pgMk.y * 0.8) * (1.0 - pgMk.z);
  pgTeamPaint = pgMk.z * 0.9 * mix(0.75, 1.0, pgTips) * (1.0 - pgPaint);
}
pgPaint = clamp(max(pgPaint, pgPale) * pgWear, 0.0, 0.82);
vec3 pgTeamCol = pgTeam * vec3(0.7, 0.78, 0.74) + vec3(0.015, 0.01, 0.0);
pgTurf = mix(pgTurf, pgTeamCol * (1.0 + 0.6 * pgTone), pgTeamPaint);
// Paint lies on the blade tips: looked along the turf only the painted tips are seen and a line is bright white,
// looked down on, the unpainted dark between the blades shows through and the same line is a soft light grey
float pgPaintView = mix(0.56, 1.0, pgLow * pgLow) * uLineK * (1.0 + 0.45 * pgEdgeHit);
diffuseColor.rgb = mix(pgTurf, uPaint * pgPaintView * (1.0 + 0.6 * pgTone) * mix(0.8, 1.0, pgTips), pgPaint) * pgContact(vGpos);
pgRough = mix(pgRough, 0.66, max(pgPaint, pgTeamPaint));
`;

const NORMAL = /* glsl */ `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 pgNa = texture2D(normalMap, pgUvA).xyz * 2.0 - 1.0;
  vec2 pgNxy = pgNa.xy * mix(0.35, 1.25, pgNear);
  #ifdef PG_DETAIL
    vec3 pgNb = texture2D(normalMap, pgUvB).xyz * 2.0 - 1.0;
    pgNxy += pgNb.xy * 0.5;
  #endif
  vec3 mapN = normalize(vec3(pgNxy * normalScale + pgLean, 1.0));
  normal = normalize(tbn * mapN);
#endif
`;

export const MAX_OCCLUDERS = 8; // keep in step with PG_OCC in the shader
// what stands on the turf this frame (cars and the ball); the scene fills these in before each frame
export type Occluders = { pos: THREE.Vector4[]; quat: THREE.Vector4[]; size: THREE.Vector4[] };
let lastOccluders: Occluders | null = null;
export function createOccluders(): Occluders {
  const mk = (): THREE.Vector4[] => Array.from({ length: MAX_OCCLUDERS }, () => new THREE.Vector4(0, 0, 0, 0));
  lastOccluders = { pos: mk(), quat: mk(), size: mk() };
  return lastOccluders;
}
// the set the scene made for the turf, for the other surfaces of the pitch that the ball and the cars darken
export function sharedOccluders(): Occluders {
  return lastOccluders ?? createOccluders();
}

export function createGrassMaterial(tex: GrassTextures, occluders: Occluders): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: tex.albedo, normalMap: tex.normal, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(1.5, 1.5),
  });
  const uniforms = {
    tOrh: { value: tex.orh },
    tMacro: { value: tex.macro },
    uTeam0: { value: new THREE.Color().fromArray(TEAM_LIN[0]) },
    uTeam1: { value: new THREE.Color().fromArray(TEAM_LIN[1]) },
    // Set under the frozen light and grade (sun 3.1 at 45 degrees, sky 1.0, exposure 1.62) against the reference
    // stills: a deep green with about 0.3 saturation on screen, deeper from above, with a pale sheen in the sun
    // at a low angle.
    uTint: { value: new THREE.Color(1.08, 1.05, 0.78) },
    uSat: { value: 0.56 },
    uSunSheen: { value: 0.6 },
    uSunDim: { value: 0.2 },
    uSheenPow: { value: 4.0 },
    uMow: { value: new THREE.Vector2(0.12, 0.05) },
    uMow2: { value: new THREE.Vector3(0.0, 0.0, 0.17) },
    uZone: { value: new THREE.Vector3(0.8, 0.68, 0.7) },
    uNearFar: { value: new THREE.Vector2(0.26, 1.0) },
    uNearBoost: { value: 1.65 },
    uPaint: { value: new THREE.Color(0.56, 0.58, 0.55) },
    // (the reference's lines are a soft light grey on screen, about 120-145 of 255 seen along the turf, never white)
    uLineK: { value: 0.58 },
    uTile: { value: 2.0 },
    // wide, soft-edged paint, as the reference's (about 0.3 m with an edge that fades over 15 cm)
    uLineW: { value: 0.3 },
    uLineSoft: { value: 0.15 },
    uOccPos: { value: occluders.pos },
    uOccQuat: { value: occluders.quat },
    uOccSize: { value: occluders.size },
  };
  mat.userData.uniforms = uniforms;
  mat.defines = { ...(mat.defines ?? {}), PG_DETAIL: '' };
  mat.onBeforeCompile = (shader): void => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGuv;\nvarying vec3 vGpos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGuv = uv;\nvGpos = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <map_fragment>', MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = pgRough;')
      .replace('#include <normal_fragment_maps>', NORMAL)
      // Turf in full sun has a pale sheen: every blade throws some of the light back uncoloured. It goes on the
      // sun's own light only, so turf in the roof's shade is left exactly as it was.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec3 pgDd = reflectedLight.directDiffuse;
          float pgGraze = pow(pgLow, uSheenPow);
          reflectedLight.directDiffuse = pgDd * mix(uSunDim, 1.0, pgPaint) + vec3(1.0, 1.02, 0.96) * dot(pgDd, vec3(0.3, 0.6, 0.1)) * uSunSheen * pgGraze * (1.0 - pgPaint);
        }`)
      // the team's paint keeps some of its colour in the goal's shade, so it never goes muddy
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += pgTeamCol * 0.14 * pgTeamPaint;');
  };
  mat.customProgramCacheKey = (): string => 'pitch-grass';
  return mat;
}

export function setGrassDetail(mat: THREE.MeshStandardMaterial, on: boolean): void {
  const has = mat.defines !== undefined && 'PG_DETAIL' in mat.defines;
  if (has === on) return;
  const d = { ...(mat.defines ?? {}) } as Record<string, string>;
  if (on) d.PG_DETAIL = '';
  else delete d.PG_DETAIL;
  mat.defines = d;
  mat.needsUpdate = true;
}
