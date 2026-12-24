// The see-through shell: upright glass with a fine structural grid, the curved band into the roof, the roof,
// and the goals' clear sides, roof and back with their depth marks. One shader, four variants. The walls are
// drawn from the inside only: seen from outside a wall is not drawn at all, so a camera that ends up behind one
// is never blocked. The goals' faces are drawn from both sides, at half strength from outside.
//
// Every line is drawn by how much of the pixel it covers, so a far-away grid thins out to an even veil instead
// of breaking into dots or moire.

import * as THREE from 'three';
import { BALL } from '../../sim/consts.ts';
import { ARENA_CM, BRIGHT_LIN, FRAME_M, GOAL_BAND_M, GOAL_FIELD_BACK_M, GOAL_RINGS, RAIL_R_M, TEAM_LIN, TIER_M } from '../arenaMesh.ts';

export type ShellKind = 'wall' | 'cove' | 'ceiling' | 'net';
export type ShellMaterials = { wall: THREE.ShaderMaterial; cove: THREE.ShaderMaterial; ceiling: THREE.ShaderMaterial; net: THREE.ShaderMaterial };

const VERT = /* glsl */ `
attribute vec4 ext;
varying vec3 vW;
varying vec3 vN;
varying vec2 vUv;
varying vec4 vExt;
#include <common>
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vExt = ext;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
uniform sampler2D tSky;
uniform float uSkyOn;
uniform vec3 uTeam0;
uniform vec3 uTeam1;
uniform vec3 uSunDir;
uniform vec3 uGround;
uniform float uGlass; // overall strength of the glass (lines, frost, reflection)
uniform vec3 uBright0;
uniform vec3 uBright1;
uniform vec4 uBall; // where the ball is (render space), w = 1 while it is in play
uniform float uField; // strength of the sheet across each goal's mouth (0 turns it off)
varying vec3 vW;
varying vec3 vN;
varying vec2 vUv;
varying vec4 vExt;
#include <common>
#include <fog_pars_fragment>

const float HX = ${(ARENA_CM.HX / 100).toFixed(3)};
const float HY = ${(ARENA_CM.HY / 100).toFixed(3)};
const float HC = ${(ARENA_CM.C / 100).toFixed(3)};
const float RW = ${(ARENA_CM.RW / 100).toFixed(3)};
const vec2 ARC1 = vec2(${(ARENA_CM.A1X / 100).toFixed(4)}, ${(ARENA_CM.A1Y / 100).toFixed(4)});
const vec2 ARC2 = vec2(${(ARENA_CM.A2X / 100).toFixed(4)}, ${(ARENA_CM.A2Y / 100).toFixed(4)});
const float RC = ${(ARENA_CM.RC / 100).toFixed(3)};
const float WALL_BASE = ${(ARENA_CM.RF / 100).toFixed(3)};
const float WALL_TOP = ${((ARENA_CM.H - ARENA_CM.RC) / 100).toFixed(3)};
const float COVE_LEN = ${((ARENA_CM.RC / 100) * Math.PI * 0.5).toFixed(4)};
const float GOAL_W = ${(ARENA_CM.GW / 100).toFixed(3)};
const float GOAL_H = ${(ARENA_CM.GH / 100).toFixed(3)};
const float GOAL_D = ${(ARENA_CM.GD / 100).toFixed(3)};
const float GOAL_F = ${(ARENA_CM.GF / 100).toFixed(3)}; // the curve where a goal's back wall meets its roof
const float GOAL_STEP = ${(ARENA_CM.GD / 100 / GOAL_RINGS).toFixed(4)};
const float FIELD_Y = ${(ARENA_CM.HY / 100 + GOAL_FIELD_BACK_M).toFixed(4)};
const float BALL_R = ${(BALL.radius * 0.5).toFixed(4)};
const float TIER_H = ${TIER_M.toFixed(3)};
const float TIER_TOP = ${(ARENA_CM.RF / 100 + TIER_M).toFixed(3)};
const float RAIL_TOP = ${(ARENA_CM.RF / 100 + TIER_M + 2 * RAIL_R_M).toFixed(3)};
const float FRAME_OUT = ${(ARENA_CM.GW / 100 + FRAME_M).toFixed(3)};
const float MESH_H = 3.0; // the band of mesh panels above the rail
const float GOAL_BAND_TOP = ${(ARENA_CM.RF / 100 + GOAL_BAND_M).toFixed(3)};

// part of a pixel covered by a stroke: d = signed distance to its centre line, w = width, p = the pixel's size
// measured the same way (all metres)
float cover(float d, float w, float p) {
  p = p * 1.25 + 1e-4;
  return clamp((min(d + 0.5 * p, 0.5 * w) - max(d - 0.5 * p, -0.5 * w)) / p, 0.0, 1.0);
}
// a stroke that never gets thinner than about a pixel (up to four times its width, then it fades)
float coverMin(float d, float w, float p) {
  return cover(d, clamp(1.3 * p, w, 4.0 * w), p);
}
// strokes every 'stepM' metres that keep about a pixel of width, and melt into an even veil of the same weight
// before they get as close together as the pixels are (so they can never shimmer or beat)
float ribs(float x, float stepM, float w, float p) {
  float d = (fract(x / stepM + 0.5) - 0.5) * stepM;
  float ww = clamp(1.3 * p, w, 3.0 * w);
  return mix(cover(d, ww, p), ww / stepM, smoothstep(0.22, 0.55, p / stepM));
}
// The glass's own fine weave: two families of slanting hairlines. It melts away before it gets as fine as the
// pixels, and it is only ever shown close to the camera or the ball (see nearTo).
float weave(vec2 q, float stepM) {
  vec2 r = vec2(q.x * 0.5 + q.y * 0.8660254, q.x * 0.5 - q.y * 0.8660254);
  vec2 pr = fwidth(r);
  return max(ribs(r.x, stepM, 0.01, pr.x), ribs(r.y, stepM, 0.01, pr.y));
}
// 1 close to the camera (within camR metres) or to the ball (within ballR), 0 away from both
float nearTo(vec3 w, float dist, float camR, float ballR) {
  float c = 1.0 - smoothstep(0.3 * camR, camR, dist);
  float b = uBall.w * (1.0 - smoothstep(0.3 * ballR, ballR, length(w - uBall.xyz)));
  return max(c, b);
}
// Our own lattice on the glass: diamonds w wide and h tall, their strokes lw wide. x = how much of the pixel the
// strokes cover (they keep about a pixel of width and melt into an even veil before the cells get as small as the
// pixels), y = a tone for each cell (0..1, for frosted panes that differ a little), which settles to 0.5 before
// the cells get small enough to flicker.
vec2 diamonds(vec2 q, float w, float h, float lw) {
  float L = 1.0 / sqrt(1.0 / (w * w) + 1.0 / (h * h));
  vec2 uv = vec2(q.x / w + q.y / h, q.x / w - q.y / h);
  vec2 m = uv * L;
  vec2 pm = fwidth(m);
  float line = max(ribs(m.x, L, lw, pm.x), ribs(m.y, L, lw, pm.y));
  // (a net melts into its even veil a little sooner than a single family of ribs: two crossing families beat)
  line = mix(line, min(1.0, 2.0 * clamp(1.3 * max(pm.x, pm.y), lw, 3.0 * lw) / L), smoothstep(0.12, 0.3, max(pm.x, pm.y) / L));
  vec2 id = floor(uv);
  float n = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  float tone = mix(n, 0.5, smoothstep(0.06, 0.2, max(pm.x, pm.y) / L));
  return vec2(line, tone);
}
// lines every 'step' metres along x
float gridLine(float x, float stepM, float w, float p) {
  float d = (fract(x / stepM + 0.5) - 0.5) * stepM;
  return cover(d, w, p);
}
vec3 skyAt(vec3 d) {
  vec3 c;
  #ifdef SHELL_SKY
    if (uSkyOn > 0.5) {
      vec3 up = vec3(d.x, abs(d.y), d.z);
      c = textureLod(tSky, equirectUv(up), 2.5).rgb;
    } else {
      c = mix(vec3(0.72, 0.82, 0.93), vec3(0.2, 0.4, 0.82), pow(abs(d.y), 0.55));
    }
  #else
    c = mix(vec3(0.72, 0.82, 0.93), vec3(0.2, 0.4, 0.82), pow(abs(d.y), 0.55));
  #endif
  // below the horizon a wall mirrors the pitch, not the sky
  return mix(c, uGround, smoothstep(0.02, -0.25, d.y));
}

void main() {
  vec3 toCam = cameraPosition - vW;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 N = normalize(vN);
  #ifdef KIND_NET
    if (!gl_FrontFacing) N = -N;
  #endif
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float side = vW.z < 0.0 ? 0.0 : 1.0;
  vec3 teamCol = mix(uTeam0, uTeam1, side);
  // how strongly this spot belongs to an end of the pitch: 0 round the middle, 1 at the end walls
  float teamAmt = smoothstep(14.0, 46.0, abs(vW.z));
  vec3 steel = vec3(0.80, 0.85, 0.90);

  vec3 col = vec3(0.0);
  float a = 0.0;

  #ifdef KIND_NET
    float face = vExt.z;
    vec3 bright = mix(uBright0, uBright1, side);
    if (face > 2.5) {
      // The sheet across the mouth. Nothing of it shows until the ball comes near the line; then it marks, on the
      // plane a ball has to clear to score, where the ball will cross: a ring the size of the ball, a second ring
      // that closes on the first as the ball arrives, and a veil over whatever of the ball is seen through the
      // sheet, which thickens as the ball crosses. A ball wholly behind the veil is a goal.
      float s = vExt.x * uBall.z - FIELD_Y; // how far the ball's centre is past the sheet (m)
      vec2 q = vW.xy - uBall.xy;
      float r = length(q);
      float pr = fwidth(r);
      float miss = max(abs(uBall.x) - GOAL_W, uBall.y - GOAL_H);
      float amt = uBall.w * uField * smoothstep(-9.0, -BALL_R - 0.4, s) * (1.0 - smoothstep(0.0, BALL_R, miss));
      if (amt < 0.004) discard;
      float gap = max(0.0, -(s + BALL_R)); // from the ball's leading point to the sheet
      float rim = BALL_R + 0.09;
      float lockRing = coverMin(r - rim, 0.035, pr);
      float closing = coverMin(r - (rim + 0.42 * gap), 0.035, pr) * smoothstep(0.0, 0.25, gap);
      // the ball as this pixel sees it through the sheet: on the line of sight, and beyond the sheet
      vec3 toBall = uBall.xyz - vW;
      float along = dot(toBall, -V);
      float off = length(toBall + V * along);
      float seen = (1.0 - smoothstep(BALL_R - fwidth(off), BALL_R + fwidth(off), off)) * step(0.0, along);
      float halo = exp(-max(r - rim, 0.0) / mix(0.25, 0.7, smoothstep(3.0, 0.0, gap)));
      float through = smoothstep(0.0, 1.0, (s + BALL_R) / (2.0 * BALL_R)); // 0 touching the sheet .. 1 wholly past it
      // once the ball is well inside the goal the marks on the sheet have done their work
      float marks = 1.0 - smoothstep(0.5 * BALL_R, BALL_R + 0.8, s);
      float veil = seen * mix(0.04, 0.55, through) + (1.0 - seen) * halo * mix(0.04, 0.2, smoothstep(2.5, 0.0, gap)) * marks;
      float ringA = max(lockRing * mix(0.55, 1.0, smoothstep(2.0, 0.0, gap)), closing * 0.8) * marks;
      col = teamCol * 1.6 * veil * amt;
      a = veil * amt * 0.9;
      float ra = ringA * amt;
      col = col * (1.0 - ra) + bright * ra;
      a = a + ra * (1.0 - a);
    } else {
      // Sides, roof and back: glass. The steelwork that stands behind them does the talking; the glass itself only
      // shows a little frost, the sky in it at a low angle, a hair of light in the team's colour in front of each
      // hoop (the goal's depth steps), and its fine weave where the camera or the ball is close.
      float d = abs(vW.z) - HY;
      float h = vW.y;
      float pd = fwidth(d), px = fwidth(vW.x), ph = fwidth(h);
      // The back carries on round the curve into the roof: its height is measured along the curve there, so its
      // screen and its panels run unbroken over the bend. The sides' top edge follows the curve.
      vec2 cq = vec2(d - (GOAL_D - GOAL_F), h - (GOAL_H - GOAL_F));
      bool onBend = GOAL_F > 0.01 && cq.x > -0.01 && cq.y > -0.01;
      float hU = (face > 1.5 && onBend) ? GOAL_H - GOAL_F + GOAL_F * atan(max(cq.y, 0.0), max(cq.x, 1e-4)) : h;
      float hTop = face > 1.5 ? GOAL_H - GOAL_F + GOAL_F * 1.5707963 : GOAL_H;
      float topGap = face > 1.5 ? hTop - hU : ((face < 0.5 && onBend) ? min(GOAL_H - h, GOAL_F - length(cq)) : GOAL_H - h);
      vec2 wv = face < 0.5 ? vec2(d, h) : (face < 1.5 ? vec2(vW.x, d) : vec2(vW.x, hU));
      float ring = face < 1.5 ? ribs(d, GOAL_STEP, 0.022, pd) : ribs(vW.x, GOAL_W * 0.5, 0.022, px);
      float out_ = gl_FrontFacing ? 1.0 : 0.5;
      float depth = vExt.y;
      float fres = pow(1.0 - ndv, 4.0);
      float veil = (0.014 + 0.03 * depth * depth + 0.25 * fres) * out_;
      col = mix(vec3(0.7, 0.76, 0.84), skyAt(reflect(-V, N)), 0.5) * veil;
      a = veil * 0.8;
      #ifdef SHELL_SKY
        float wA = weave(wv, 0.45) * 0.3 * nearTo(vW, dist, 11.0, 6.0) * (gl_FrontFacing ? 1.0 : 0.0);
        col = col * (1.0 - wA) + vec3(0.8, 0.85, 0.9) * wA;
        a = a + wA * (1.0 - a);
      #endif
      // (from outside, a line that close to the camera would be a bar across the view)
      // Above the goal's panels its back is a dark perforated screen (the stadium behind stays a muted
      // backdrop, so a ball in the goal stands out against it); its sides carry a lighter one, its roof none.
      float hb = h - GOAL_BAND_TOP;
      float meshK = face > 1.5 ? 0.42 : (face < 0.5 ? 0.16 : 0.0);
      if (hb > 0.0 && meshK > 0.0) {
        // smoked glass carrying our diamond net (1.2 m by 0.75 m, panes frosted a little differently), in panels
        // a quarter of the goal's width across (or one depth step along the sides), each with a frame
        float pmq = max(fwidth(wv.x), fwidth(wv.y));
        float panelW = face > 1.5 ? GOAL_W * 0.5 : GOAL_STEP;
        float pj = (fract((face > 1.5 ? vW.x : d) / panelW + 0.5) - 0.5) * panelW;
        float inP = smoothstep(0.05, 0.05 + 2.0 * pmq, abs(pj)) * smoothstep(0.03, 0.05 + 2.0 * pmq, hb) * smoothstep(0.03, 0.05 + 2.0 * pmq, topGap);
        vec2 dm = diamonds(wv, 1.2, 0.75, 0.04);
        float ma = meshK * inP * out_;
        col = col * (1.0 - ma) + vec3(0.03, 0.033, 0.038) * ma;
        a = a + ma * (1.0 - a);
        float pane = (0.03 + 0.12 * dm.y * dm.y) * inP * out_ * step(0.01, meshK);
        col = col * (1.0 - pane) + vec3(0.6, 0.64, 0.7) * pane;
        a = a + pane * (1.0 - a);
        float sa = dm.x * 0.6 * inP * out_ * step(0.01, meshK);
        col = col * (1.0 - sa) + vec3(0.46, 0.48, 0.52) * sa;
        a = a + sa * (1.0 - a);
      }
      float ringA = ring * 0.35 * out_ * (gl_FrontFacing ? 1.0 : smoothstep(1.5, 5.0, dist));
      col = col * (1.0 - ringA) + vec3(0.62, 0.65, 0.7) * ringA; // neutral: team colour lives in the lights
      a = a + ringA * (1.0 - a);
    }
  #else
    vec3 refl = skyAt(reflect(-V, N));
    float fres = pow(1.0 - ndv, 4.0);
    float h = vW.y;
    float frost = 0.0;
    float line = 0.0;
    float rib = 0.0;
    float fineW = 0.0;
    float dTone = 0.0; // a frosted pane's own tone, where the glass carries the net of diamonds
    float nearK = smoothstep(16.0, 2.0, dist);
    // the net of diamonds steps back where the glass is seen nearly edge on, so it never packs into a dense mesh
    float graze = mix(0.15, 1.0, smoothstep(0.08, 0.45, ndv));
    // the high net is felt more than seen: faint, and fainter still (so no thicker on screen) across the pitch
    float highNet = 0.36 * graze * mix(1.0, 0.45, smoothstep(10.0, 50.0, dist));

    #ifdef KIND_WALL
      float s = vExt.x, len = vExt.y, bays = vExt.z;
      float bayLen = len / bays;
      float ps = fwidth(s);
      float ph = fwidth(h);
      line = gridLine(s, bayLen, 0.025, ps);
      // the upper glass carries a large, faint net of diamonds; the band low down a closer one (drawn below)
      vec2 dmU = diamonds(vec2(s, h - RAIL_TOP - MESH_H), 3.2, 2.0, 0.02);
      float upper = smoothstep(RAIL_TOP + MESH_H - 0.05, RAIL_TOP + MESH_H + 0.05, h);
      line = max(line, dmU.x * upper * highNet);
      dTone = dmU.y * upper;
      // slim ribs where two walls meet and round the top; one on the halfway line
      rib = coverMin(min(s, len - s), 0.09, ps);
      rib = max(rib, coverMin(h - WALL_TOP, 0.09, ph));
      rib = max(rib, coverMin(s - len * 0.5, 0.07, ps) * step(15.5, bays));
      // a breath of frost low down, clear up high
      frost = 0.016 + 0.04 * smoothstep(7.0, WALL_BASE, h) + 0.05 * nearK;
      #ifdef SHELL_SKY
        fineW = weave(vec2(s, h), 0.9) * nearTo(vW, dist, 15.0, 8.0);
      #endif
    #endif
    #ifdef KIND_COVE
      float s = vExt.x, len = vExt.y;
      float t = vExt.w;
      float ps = fwidth(s);
      float pt = fwidth(t) * COVE_LEN;
      rib = coverMin(min(s, len - s), 0.09, ps);
      rib = max(rib, coverMin((1.0 - t) * COVE_LEN, 0.09, pt)) * 0.7;
      vec2 dmC = diamonds(vec2(s, t * COVE_LEN), 3.2, 2.0, 0.02);
      line = dmC.x * highNet;
      dTone = dmC.y;
      frost = 0.016 + 0.04 * nearK;
      #ifdef SHELL_SKY
        fineW = weave(vec2(s, t * COVE_LEN), 0.9) * nearTo(vW, dist, 15.0, 8.0);
      #endif
    #endif
    #ifdef KIND_CEILING
      vec2 q = abs(vW.xz);
      vec2 pq = fwidth(vW.xz);
      // the roof: a bigger net of diamonds with frosted panes, the milkiest glass of the shell
      vec2 dmR = diamonds(vW.xz, 4.0, 2.5, 0.07);
      line = dmR.x;
      dTone = 1.4 + dmR.y * 4.6;
      // the weave only shows close to, for judging the last few metres
      #ifdef SHELL_SKY
        fineW = weave(vW.xz, 0.9) * nearTo(vW, dist, 17.0, 9.0);
      #endif
      float edge = min(min(HX - RC - q.x, HY - RC - q.y), (HX + HY - HC - q.x - q.y) * 0.70710678 - RC);
      vec2 a1 = q - ARC1, a2 = q - ARC2;
      if (a1.y > 0.0 && a1.y < a1.x) edge = RW - RC - length(a1);
      else if (a2.x > 0.0 && a2.x < a2.y) edge = RW - RC - length(a2);
      float pe = max(pq.x, pq.y);
      rib = coverMin(edge, 0.09, pe) * 0.5;
      frost = 0.012 + 0.04 * nearK;
    #endif

    vec3 frostCol = vec3(0.74, 0.8, 0.88);
    // The glass is neutral and nearly not there: its joints are hairlines that are clearest within a few metres
    // and fade to a whisper across the pitch, so the stadium and the sky behind keep their place; its weave shows
    // only round the camera and the ball.
    float quiet = mix(1.0, 0.2, smoothstep(5.0, 45.0, dist));
    float lineA = line * 0.4 * quiet;
    float ribA = rib * 0.4 * mix(1.0, 0.35, smoothstep(8.0, 60.0, dist));
    float rA = fres * 0.6;
    col = refl * rA;
    a = rA * 0.55;
    // panes of the net differ a little in their frosting
    frost += 0.035 * dTone;
    col = col * (1.0 - frost) + frostCol * frost;
    a = a + frost * (1.0 - a);
    float la = max(max(lineA, ribA), fineW * 0.26) * uGlass;
    col = col * (1.0 - la) + steel * la;
    a = a + la * (1.0 - a);

    #ifdef KIND_WALL
    {
      float ax = abs(vW.x), az = abs(vW.z);
      // the middle of each end wall belongs to the goal's portal
      bool endMid = az > HY - 0.05 && ax < FRAME_OUT;
      float sunK = 0.75 + 0.5 * max(dot(N, uSunDir), 0.0);
      if (!endMid) {
        // The upper tier: a dark band over the top of the wall base, with a strip of short slanted lit slots in
        // it and a pale pressed edge top and bottom; the half-round rail above it stands behind the glass, which
        // keeps clear in front of it.
        if (h < TIER_TOP + ph) {
          float inBand = 1.0 - smoothstep(TIER_TOP - ph, TIER_TOP + ph, h);
          float tb = h - WALL_BASE;
          float u = s + 0.5 * tb; // slanted
          float pu = fwidth(u);
          float slotP = 0.075;
          float su = (fract(u / slotP + 0.5) - 0.5) * slotP;
          float slot = mix(cover(su, 0.03, pu), 0.03 / slotP, smoothstep(0.25, 0.6, pu / slotP));
          // the lit strip runs just under the rail
          float strip = cover(tb - (TIER_H - 0.17), 0.2, ph);
          // the slots stop short of each joint
          float sj = (fract(s / bayLen + 0.5) - 0.5) * bayLen;
          float lit = slot * strip * smoothstep(0.1, 0.16, abs(sj));
          float jt = coverMin(sj, 0.035, ps);
          // solid at the edges and round the strip; between them smoked glass carrying the close net of diamonds,
          // which so starts right on top of the wall base (what stands behind stays readable through it)
          float solid = max(max(1.0 - smoothstep(0.06, 0.08, tb), smoothstep(TIER_H - 0.31, TIER_H - 0.29, tb)), jt);
          vec2 dmT = diamonds(vec2(s, tb - 0.07), 1.6, 1.0, 0.045);
          float strokeT = dmT.x * mix(0.75, 0.38, smoothstep(8.0, 35.0, dist)) * graze;
          float edgeL = max(coverMin(tb - 0.04, 0.02, ph), coverMin(tb - (TIER_H - 0.04), 0.02, ph));
          vec3 bc = vec3(0.028, 0.03, 0.035) * sunK;
          vec3 glassC = mix(vec3(0.05, 0.055, 0.062), vec3(0.58, 0.62, 0.68), 0.3 * dmT.y * dmT.y * graze) * sunK;
          glassC = mix(glassC, vec3(0.42, 0.44, 0.47) * sunK, strokeT);
          bc = mix(glassC, bc, solid);
          bc = mix(bc, vec3(0.2, 0.21, 0.23) * sunK, edgeL);
          bc = mix(bc, vec3(0.006), jt);
          float ba = mix(0.2 + 0.1 * dmT.y + 0.6 * strokeT, 0.95, solid) * inBand;
          col = col * (1.0 - ba) + (bc * (1.0 - lit) + vec3(2.0, 2.1, 2.3) * lit) * ba;
          a = a + ba * (1.0 - a);
        } else if (h < RAIL_TOP + 0.02) {
          col *= 0.35;
          a *= 0.35;
        } else if (h < RAIL_TOP + MESH_H + ph) {
          // A band of mesh panels: half a bay each, with their frames. The mesh itself is fine and only shows near
          // the camera or the ball; further off it is a faint even veil.
          float mh = h - RAIL_TOP;
          float inM = 1.0 - smoothstep(MESH_H - ph, MESH_H + ph, mh);
          float half_ = bayLen * 0.5;
          float sj = (fract(s / half_ + 0.5) - 0.5) * half_;
          float frameL = max(coverMin(sj, 0.04, ps), coverMin(mh - (MESH_H - 0.02), 0.04, ph)) * mix(1.0, 0.4, smoothstep(10.0, 50.0, dist));
          // smoked glass with a close net of diamonds in dark metal (1.6 m by 1 m), each pane frosted a little
          // differently; it reads from across the pitch and thins to an even smoky veil far off
          float inPanel = smoothstep(0.04, 0.08, abs(sj)) * smoothstep(0.03, 0.08, MESH_H - mh) * smoothstep(0.0, 0.05, mh);
          vec2 dm = diamonds(vec2(s, mh - 0.5 * MESH_H), 1.6, 1.0, 0.045);
          float smoke = 0.14 * inPanel * inM * uGlass;
          col = col * (1.0 - smoke) + vec3(0.05, 0.055, 0.062) * sunK * smoke;
          a = a + smoke * (1.0 - a);
          float pane = (0.04 + 0.3 * dm.y * dm.y) * graze * inPanel * inM * uGlass;
          col = col * (1.0 - pane) + vec3(0.58, 0.62, 0.68) * sunK * pane;
          a = a + pane * (1.0 - a);
          float ma = dm.x * mix(0.75, 0.38, smoothstep(8.0, 35.0, dist)) * graze * inPanel * inM * uGlass;
          // (pale brushed metal: it reads against the crowd behind as well as against the sky)
          vec3 mc = vec3(0.42, 0.44, 0.47) * sunK;
          col = col * (1.0 - ma) + mc * ma;
          a = a + ma * (1.0 - a);
          float fa = frameL * 0.55 * inM * uGlass;
          col = col * (1.0 - fa) + vec3(0.5, 0.52, 0.55) * sunK * fa;
          a = a + fa * (1.0 - a);
        }
        // The marks at each end of the long walls: four slanted bars in a dot screen, leaning toward the goal at
        // that end, fuller at their leading edge and stronger toward the goal.
        if (ax > HX - 0.05 && az > 21.0 && az < 35.0 && h > 6.0 && h < 13.6) {
          float hz = h - 9.8;
          float zz = az - 0.55 * hz;
          float pitchB = 2.5;
          float fi = (zz - 23.0) / pitchB;
          float bi = floor(fi);
          float local = (fract(fi) - 0.5) * pitchB; // across the bar, positive toward the goal
          float pz = max(fwidth(az), fwidth(h));
          float bar = cover(local, 0.95, pz) * cover(hz, 6.4, pz) * step(0.0, bi) * step(bi, 3.0);
          float lead = clamp((local + 0.475) / 0.95, 0.0, 1.0);
          float cell = 0.11;
          vec2 dq = vec2(az, h) / cell;
          float dd = length(fract(dq) - 0.5) * cell;
          float r = mix(0.02, 0.054, lead);
          float dotC = 1.0 - smoothstep(r - pz, r + pz, dd);
          dotC = mix(dotC, 3.14159 * r * r / (cell * cell), smoothstep(0.25, 0.6, pz / cell));
          float ma = min(1.0, dotC * 1.6) * bar * mix(0.3, 0.75, bi / 3.0) * uGlass;
          vec3 mc = mix(vec3(0.86, 0.89, 0.93), teamCol, 0.12) * sunK;
          col = col * (1.0 - ma) + mc * ma;
          a = a + ma * (1.0 - a);
        }
      }
    }
    #endif
  #endif

  // (the stadium's haze goes in with the tone mapping below, on the colour itself: a faint layer far away turns
  // to haze in proportion to its cover and adds nothing where it has none)
  // The colour is worked out already multiplied by its cover. When the frame is drawn straight to the screen (no
  // glow pass) it is tone mapped and encoded here, and that has to be done on the colour itself, not on colour
  // times cover, or every faint layer comes out too bright and too yellow. Into the glow pass's buffer these
  // steps do nothing and the value is unchanged.
  gl_FragColor = vec4(col / max(a, 1e-5), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= gl_FragColor.a;
}
`;

export function createShellMaterials(): ShellMaterials {
  const shared = {
    tSky: { value: null as THREE.Texture | null },
    uSkyOn: { value: 0 },
    uTeam0: { value: new THREE.Color().fromArray(TEAM_LIN[0]) },
    uTeam1: { value: new THREE.Color().fromArray(TEAM_LIN[1]) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uGround: { value: new THREE.Color(0.07, 0.16, 0.05) },
    uGlass: { value: 1 },
    uBright0: { value: new THREE.Color().fromArray(BRIGHT_LIN[0]) },
    uBright1: { value: new THREE.Color().fromArray(BRIGHT_LIN[1]) },
    uBall: { value: new THREE.Vector4(0, 0, 0, 0) },
    uField: { value: 1 },
  };
  const make = (kind: ShellKind): THREE.ShaderMaterial => {
    const m = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      // the same uniform objects in every variant, so one assignment reaches all four
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...shared },
      defines: { ['KIND_' + kind.toUpperCase()]: '', SHELL_SKY: '' },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      fog: true,
      side: kind === 'net' ? THREE.DoubleSide : THREE.FrontSide,
    });
    m.name = 'shell-' + kind;
    return m;
  };
  const net = make('net');
  // the sheet across each goal's mouth follows the ball: look it up just before the goals are drawn
  type Live = { bundle?: { ball?: THREE.Object3D }; world?: { ballGone?: boolean } };
  net.onBeforeRender = (): void => {
    const g = (window as unknown as { __game?: Live }).__game;
    const ball = g?.bundle?.ball;
    if (!ball) return;
    shared.uBall.value.set(ball.position.x, ball.position.y, ball.position.z, ball.visible && !g?.world?.ballGone ? 1 : 0);
  };
  return { wall: make('wall'), cove: make('cove'), ceiling: make('ceiling'), net };
}

export function setShellSky(m: ShellMaterials, sky: THREE.Texture | null): void {
  m.wall.uniforms.tSky.value = sky;
  m.wall.uniforms.uSkyOn.value = sky ? 1 : 0;
}
export function setShellSun(m: ShellMaterials, dir: THREE.Vector3): void {
  (m.wall.uniforms.uSunDir.value as THREE.Vector3).copy(dir).normalize();
}
// the lowest tier mirrors a plain gradient in the glass instead of the sky picture
export function setShellDetail(m: ShellMaterials, on: boolean): void {
  for (const mat of [m.wall, m.cove, m.ceiling, m.net]) {
    const has = 'SHELL_SKY' in mat.defines;
    if (has === on) continue;
    if (on) mat.defines.SHELL_SKY = '';
    else delete mat.defines.SHELL_SKY;
    mat.needsUpdate = true;
  }
}
