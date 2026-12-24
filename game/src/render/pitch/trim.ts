// The solid trim round the pitch: the wall base, metal from the turf up, the goals' steelwork, and the strips of
// light.
//
// The wall base is a row of curved metal panels, all drawn in the shader on the one smooth surface the cars and
// the ball touch (nothing stands proud of it, so nothing can clip): a lit kick plate along the turf, a wide
// plain plate that carries the first half of the curve, the main panel with a bevelled edge, a pressed line and a fixing in each corner, a dark rail that carries the line
// of light, and a pale cap under the glass. A dark post stands at every mullion of the glass above, a plain joint
// between. The relief is real to the light (the surface normal follows it) and everything thin is drawn by how
// much of a pixel it covers, so nothing shimmers at distance. Team colour is the line of light and nothing else.

import * as THREE from 'three';
import { ARENA_CM, BOARD_HEIGHT_M, BRIGHT_LIN, FRAME_DEPTH_M, FRAME_LIGHT_M, FRAME_M, FRAME_ROUND_M, GOAL_RINGS } from '../arenaMesh.ts';
import { MAX_OCCLUDERS, sharedOccluders } from './grass.ts';

export type TrimMaterials = {
  board: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  light: THREE.MeshBasicMaterial;
  boardMap: THREE.Texture;
};

// shared by the wall base and the goals' steelwork
const METAL_LIB = /* glsl */ `
float mHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float mNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mHash(i), mHash(i + vec2(1.0, 0.0)), f.x), mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// strokes of our diamond net, w wide and h tall cells, lw-wide strokes: how much of the pixel they cover (they melt
// into an even tone before the cells get as small as the pixels)
float mDiamonds(vec2 q, float w, float h, float lw) {
  float L = 1.0 / sqrt(1.0 / (w * w) + 1.0 / (h * h));
  vec2 m = vec2(q.x / w + q.y / h, q.x / w - q.y / h) * L;
  vec2 pm = fwidth(m) * 1.25 + 1e-5;
  vec2 d = (fract(m / L + 0.5) - 0.5) * L;
  vec2 ww = clamp(1.3 * pm, vec2(lw), vec2(3.0 * lw));
  vec2 c = clamp((min(d + 0.5 * pm, 0.5 * ww) - max(d - 0.5 * pm, -0.5 * ww)) / pm, 0.0, 1.0);
  c = mix(c, ww / L, smoothstep(0.1, 0.3, pm / L));
  return max(c.x, c.y);
}
// a fixing: a low dome of radius r at distance vector q from its middle. Adds its slope to g, returns its cover
float mBolt(vec2 q, float r, float pix, inout vec2 g) {
  float d = length(q);
  float in_ = 1.0 - smoothstep(r - pix, r + pix, d);
  g -= (q / r) * 1.3 * in_ * clamp(r / (pix * 2.0), 0.0, 1.0);
  return in_;
}
`;

const BOARD_HEAD = /* glsl */ `
varying vec2 vBuv;
varying vec4 vBext;
varying vec3 vBpos;
uniform vec3 uGlow0;
uniform vec3 uGlow1;
uniform vec3 uGlowN;
uniform vec4 uOccPos[${MAX_OCCLUDERS}];
uniform vec4 uOccSize[${MAX_OCCLUDERS}];
const float B_H = ${BOARD_HEIGHT_M.toFixed(4)};
// Two heights are used, both measured up the board's curve in metres. bT counts from the turf: the kick plate and
// the skirt (the wide plate over the first half of the curve). bH counts from the skirt's top half way up: the main
// panel, the rail with its line of light, the cap.
const float B_LOW = B_H * 0.5;
const float B_KICK1 = 0.285;
const float B_SKIRT0 = 0.33;
const float B_SKIRT1 = B_LOW + 0.285;
const vec3 B_SKIRT_COL = vec3(0.125, 0.135, 0.152); // the skirt's metal: red, green, blue, 0 dark .. 1 white
const float B_PAN0 = 0.33;
const float B_PAN1 = 1.5;
const float B_RAIL0 = 1.545;
const float B_RAIL1 = 1.845;
const float B_CAP0 = 1.88;
const float B_LIGHT = 1.695;
const float B_POST = 0.058; // half the width of a post
// the goal's portal, whose posts carry on down the curve to the turf
const float B_GW = ${(ARENA_CM.GW / 100).toFixed(3)};
const float B_HY = ${(ARENA_CM.HY / 100).toFixed(3)};
const float B_RF = ${(ARENA_CM.RF / 100).toFixed(3)};
const float B_FW = ${FRAME_M.toFixed(3)};
const float B_FD = ${FRAME_DEPTH_M.toFixed(3)};
${METAL_LIB}
// A raised plate between heights h0 and h1 whose sides stand ex in from this point. Returns how far inside its
// edge the point is (negative outside) and adds the slope of its rounded edge to g.
float bPlate(float ex, float sx, float h, float h0, float h1, float bev, float fade, inout vec2 g) {
  float ey0 = h - h0, ey1 = h1 - h;
  float ey = min(ey0, ey1);
  float e = min(ex, ey);
  if (e > 0.0 && e < bev) {
    float k = 1.7 * (1.0 - e / bev) * fade;
    if (ex < ey) g.x += k * sx;
    else g.y += k * (ey0 < ey1 ? 1.0 : -1.0);
  }
  return e;
}
`;

const BOARD_MAP = /* glsl */ `
float bZone = vBext.y;
float bLen = vBext.z;
float bEvery = max(vBext.w, 1.0);
vec2 bSt = vec2(vBuv.x * bLen, vBuv.y * B_H); // metres along the wall, metres up the board
float bPx = fwidth(bSt.x), bPh = fwidth(bSt.y);
float bPix = max(bPx, bPh) + 1e-5;
float bT = bSt.y;
float bH = bT - B_LOW;
// (inside a goal the lines are white: the team's colour there is the goal's own lights)
vec3 bGlowCol = bZone < 0.5 || bZone > 1.5 ? uGlowN : (vBext.x < 0.0 ? uGlow0 : uGlow1);
// the panel this point is on, the joints at its two ends, and which of them carry a post. The joints are straight
// up the panel and sweep forward over the last stretch to the turf, so each seam reads as one curved stroke.
float bSweep = 0.16 * pow(clamp(1.0 - bSt.y / 0.9, 0.0, 1.0), 2.0) * step(bZone, 1.5);
float bU = vBuv.x + bSweep / max(bLen, 0.1);
float bPanel = floor(bU);
float bXm = (bU - bPanel - 0.5) * bLen; // metres from the panel's middle
float bPostL = step(mod(bPanel + 0.25, bEvery), 0.5);
float bPostR = step(mod(bPanel + 1.25, bEvery), 0.5);
float bInL = mix(0.007, B_POST + 0.014, bPostL), bInR = mix(0.007, B_POST + 0.014, bPostR);
float bExL = bXm + 0.5 * bLen - bInL, bExR = 0.5 * bLen - bInR - bXm;
float bEx = min(bExL, bExR); // into the plates from their nearer end
float bSx = bExL < bExR ? 1.0 : -1.0;
float bXs = bXm > 0.0 ? bXm - 0.5 * bLen : bXm + 0.5 * bLen; // metres from the nearer joint, signed
float bIsPost = bXm > 0.0 ? bPostR : bPostL;
// relief that is thinner than a pixel is left out of the light
float bFade = clamp(0.02 / bPix, 0.0, 1.0);
vec2 bG = vec2(0.0); // slope of the relief: along the wall, up the board
float bSoft = bPix * 0.75;

// the five plates, bottom to top
float bEk = bPlate(bEx, bSx, bT, -1.0, B_KICK1, 0.016, bFade, bG);
float bEs = bPlate(bEx, bSx, bT, B_SKIRT0, B_SKIRT1, 0.024, bFade, bG);
float bEp = bPlate(bEx, bSx, bH, B_PAN0, B_PAN1, 0.024, bFade, bG);
float bEr = bPlate(bEx, bSx, bH, B_RAIL0, B_RAIL1, 0.014, bFade, bG);
float bEc = bPlate(1.0, 1.0, bH, B_CAP0, 9.0, 0.02, bFade, bG);
float bKick = smoothstep(-bSoft, bSoft, bEk);
float bSkirt = smoothstep(-bSoft, bSoft, bEs);
float bMain = smoothstep(-bSoft, bSoft, bEp);
float bRail = smoothstep(-bSoft, bSoft, bEr);
float bCap = smoothstep(-bSoft, bSoft, bEc);

// a post: a dark half-round rib from the turf to the cap, with four fixings
float bPostM = bIsPost * (1.0 - smoothstep(B_POST - bSoft, B_POST + bSoft, abs(bXs))) * (1.0 - smoothstep(-bSoft, bSoft, bH - (B_CAP0 - 0.012)));
bG.x -= bPostM * 2.2 * (bXs / B_POST) * bFade;
float bPostBolt = 0.0;
if (bPostM > 0.0) {
  float hb = bT < 1.2 ? 0.15 - B_LOW : bH < 0.5 ? 0.15 : (bH < 1.3 ? 0.92 : B_LIGHT + 0.085);
  bPostBolt = mBolt(vec2(bXs, bH - hb), 0.02, bPix, bG) * bPostM;
}

// the main panel: the plate above a raised edge stands proud of the one below; the edge runs level along the
// panel and steps down toward each joint (the line the eye follows along the wall), with a fixing in each corner
float bCrease = 0.0;
float bBolt = 0.0;
float bUpper = 0.0;
if (bEp > 0.0) {
  float ridgeY = 1.16 - 0.24 * (1.0 - smoothstep(0.24, 0.46, bEx));
  float cy = bH - ridgeY;
  float cEnd = smoothstep(0.06, 0.12, bEx);
  if (abs(cy) < 0.018) bG.y += 1.6 * sign(cy) * (1.0 - abs(cy) / 0.018) * cEnd * bFade;
  bCrease = (1.0 - smoothstep(0.0, 0.005 + bSoft, abs(cy))) * cEnd;
  bUpper = smoothstep(-bSoft, bSoft, cy) * cEnd;
  float ey = min(bH - B_PAN0, B_PAN1 - bH);
  vec2 q = vec2((bEx - 0.085) * bSx, (ey - 0.085) * (bH - B_PAN0 < B_PAN1 - bH ? 1.0 : -1.0));
  bBolt = mBolt(q, 0.014, bPix, bG);
}

// the foot: a strip of dark glass let into the kick plate, lit from behind in the colour of the line of light and
// leaded in our diamonds, brightest low down, framed by a pale lip top and bottom (blendi, 2026-11-25: the old
// game's lit strip along the floor, made ours)
float bHole = 0.0;
float bStrip = 0.0, bStripE = 0.0, bStripLip = 0.0;
const float B_F0 = 0.07, B_F1 = 0.235;
if (bEk > 0.0 && bT > B_F0 - 0.03 && bT < B_F1 + 0.03) {
  float inX = smoothstep(0.03 - bSoft, 0.03 + bSoft, bEk);
  bStrip = smoothstep(B_F0 - bSoft, B_F0 + bSoft, bT) * (1.0 - smoothstep(B_F1 - bSoft, B_F1 + bSoft, bT)) * inX;
  vec2 fq = vec2(bSt.x, bT - B_F0);
  float lead = mDiamonds(fq, 0.21, 0.0825, 0.006);
  vec2 dm = floor(vec2(fq.x / 0.21 + fq.y / 0.0825, fq.x / 0.21 - fq.y / 0.0825));
  float cellT = mHash(dm + vec2(bPanel * 3.1, 7.0));
  float fall = 1.0 - smoothstep(B_F0, B_F1, bT);
  bStripE = bStrip * (1.0 - lead) * (0.3 + 0.7 * fall) * (0.7 + 0.6 * cellT);
  float l0 = 1.0 - smoothstep(0.007, 0.007 + bSoft, abs(bT - B_F0 + 0.007));
  float l1 = 1.0 - smoothstep(0.007, 0.007 + bSoft, abs(bT - B_F1 - 0.007));
  bStripLip = max(l0, l1) * inX;
  bG.y += (l1 - l0) * 1.2 * bFade;
}

// a lamp at the top of each plain joint, with two dark cables from it curving away down the panels to the
// skirt (the old game's detail, made ours)
float bLamp = 0.0, bLampBox = 0.0, bCable = 0.0;
if (bIsPost < 0.5 && bZone < 1.5 && bH > B_PAN0 && bH < B_PAN1) {
  float lx = abs(bXs);
  float l0 = B_PAN1 - 0.125, l1 = B_PAN1 - 0.035;
  bLampBox = (1.0 - smoothstep(0.05 - bSoft, 0.05 + bSoft, lx)) * smoothstep(l0 - 0.012 - bSoft, l0 - 0.012 + bSoft, bH) * (1.0 - smoothstep(l1 + 0.012 - bSoft, l1 + 0.012 + bSoft, bH));
  bLamp = (1.0 - smoothstep(0.032 - bSoft, 0.032 + bSoft, lx)) * smoothstep(l0 - bSoft, l0 + bSoft, bH) * (1.0 - smoothstep(l1 - bSoft, l1 + bSoft, bH));
  float top = l0 - 0.015;
  float t = clamp((top - bH) / (top - B_PAN0), 0.0, 1.0);
  float xc = 0.026 + 0.36 * pow(t, 1.7);
  float slope = 0.36 * 1.7 * pow(max(t, 1e-3), 0.7) / (top - B_PAN0);
  float cd = (lx - xc) / sqrt(1.0 + slope * slope);
  float cw = 0.0075;
  bCable = (1.0 - smoothstep(cw - bSoft, cw + bSoft, abs(cd))) * step(bH, top) * smoothstep(0.0, 0.02, t + 0.02);
  bG.x -= bCable * 2.0 * clamp(cd / cw, -1.0, 1.0) * sign(bXs) * bFade;
}

// tyre marks: cars run along the wall base, so the skirt and the foot of the panels carry faint streaks of rubber in patches
float bScuff = 0.0;
{
  float patchN = smoothstep(0.52, 0.8, mNoise(vec2(bSt.x * 0.11, 3.0 + bZone)));
  float streak = mix(mNoise(vec2(bSt.x * 1.6, bH * 24.0)), 0.5, smoothstep(0.003, 0.009, bPh));
  bScuff = patchN * smoothstep(0.42, 0.75, streak) * smoothstep(B_SKIRT0, B_SKIRT0 + 0.15, bT) * (1.0 - smoothstep(0.75, 1.25, bH));
}

// the line of light, let into the rail (broken at every post)
float bLightW = clamp(1.3 * bPh, 0.05, 0.2);
float bLit = bRail * (1.0 - smoothstep(0.5 * bLightW - bSoft, 0.5 * bLightW + bSoft, abs(bH - B_LIGHT))) * smoothstep(0.02, 0.03 + bSoft, bEx);
// inside a goal each post carries a thin line of light on its crest: the goal's depth marks
float bCrest = step(1.5, bZone) * bPostM * (1.0 - smoothstep(0.009, 0.009 + bSoft, abs(bXs))) * step(B_PAN0, bH) * step(bH, B_PAN1);
bLit = max(bLit, bCrest);

// what each part is made of
float bStreak = (mNoise(vec2(bSt.x * 1.1 + bPanel * 7.13, bH * 150.0)) - 0.5) * (1.0 - smoothstep(0.25, 0.7, bPh * 150.0));
float bBlotch = mNoise(bSt * vec2(0.8, 2.1) + bPanel * 3.7) - 0.5;
float bTone = mHash(vec2(bPanel, bLen * 13.0)) - 0.5;
vec3 bCol = vec3(0.012, 0.013, 0.015); // the gaps between the parts
float bRough = 0.9;
float bMetal = 0.0;
// main panel: mid-grey satin metal (the reference's wall base reads light grey, never white, in full sun)
vec3 cMain = vec3(0.15, 0.163, 0.185) * (1.0 + 0.07 * bTone + 0.05 * bBlotch + 0.05 * bStreak);
cMain *= mix(0.84, 1.0, smoothstep(B_PAN0, B_PAN0 + 0.4, bH)); // a little grime low down
cMain *= mix(0.95, 1.05, bUpper);   // the upper plate stands proud, toward the sky
cMain *= 1.0 - 0.55 * bCrease;
cMain = mix(cMain, vec3(0.018, 0.018, 0.02), 0.45 * bScuff);
bCol = mix(bCol, cMain, bMain);
bRough = mix(bRough, 0.5 + 0.06 * bTone + 0.14 * bBlotch + 0.12 * bStreak, bMain);
bMetal = mix(bMetal, 0.18, bMain);
// the skirt: the same metal a shade darker, brushed along the wall
vec3 cSkirt = B_SKIRT_COL * (1.0 + 0.07 * bTone + 0.1 * bBlotch + 0.07 * bStreak);
cSkirt = mix(cSkirt, vec3(0.018, 0.018, 0.02), 0.3 * bScuff);
bCol = mix(bCol, cSkirt, bSkirt);
bRough = mix(bRough, 0.54 + 0.14 * bBlotch + 0.12 * bStreak, bSkirt);
bMetal = mix(bMetal, 0.18, bSkirt);
// kick plate: darker metal, holes, a stain where it meets the turf
vec3 cKick = vec3(0.1, 0.105, 0.115) * (1.0 + 0.1 * bBlotch + 0.06 * bStreak);
cKick = mix(cKick, vec3(0.05, 0.065, 0.03), 0.55 * (1.0 - smoothstep(0.0, 0.11, bT)) * (0.6 + 0.8 * (bBlotch + 0.5)));
cKick = mix(cKick, vec3(0.006), bHole);
cKick = mix(cKick, vec3(0.008, 0.009, 0.013), bStrip);       // the strip's dark glass (its light is added below)
cKick = mix(cKick, vec3(0.3, 0.31, 0.33), bStripLip);
bCol = mix(bCol, cKick, bKick);
bRough = mix(bRough, mix(0.46 + 0.14 * bBlotch, 1.0, bHole), bKick);
bMetal = mix(bMetal, 0.65 * (1.0 - bHole), bKick);
// rail: gunmetal
bCol = mix(bCol, vec3(0.035, 0.038, 0.045) * (1.0 + 0.1 * bStreak), bRail);
bRough = mix(bRough, 0.5 + 0.1 * bStreak, bRail);
bMetal = mix(bMetal, 0.5, bRail);
// cap: pale metal again
bCol = mix(bCol, vec3(0.2, 0.21, 0.225) * (1.0 + 0.05 * bStreak), bCap);
bRough = mix(bRough, 0.45 + 0.1 * bStreak, bCap);
bMetal = mix(bMetal, 0.22, bCap);
// the lamps' housings and the cables
bCol = mix(bCol, vec3(0.03, 0.032, 0.036), max(bLampBox, bCable));
bRough = mix(bRough, 0.42, max(bLampBox, bCable));
bMetal = mix(bMetal, 0.3, max(bLampBox, bCable));
// posts and fixings
bCol = mix(bCol, vec3(0.04, 0.043, 0.05), bPostM);
bRough = mix(bRough, 0.48, bPostM);
bMetal = mix(bMetal, 0.6, bPostM);
float bFix = max(bBolt, bPostBolt);
bCol = mix(bCol, vec3(0.3, 0.31, 0.33), bFix);
bRough = mix(bRough, 0.3, bFix);
bMetal = mix(bMetal, 0.9, bFix);
// a small pale tab on the cap over every seam (the seams' only light accent)
float bTab = (1.0 - smoothstep(0.035 - bSoft, 0.035 + bSoft, abs(bXs))) * smoothstep(B_CAP0 + 0.015 - bSoft, B_CAP0 + 0.015 + bSoft, bH) * (1.0 - smoothstep(B_CAP0 + 0.085 - bSoft, B_CAP0 + 0.085 + bSoft, bH)) * step(bZone, 1.5);
bCol = mix(bCol, vec3(0.62, 0.64, 0.66), bTab);
bRough = mix(bRough, 0.35, bTab);
bMetal = mix(bMetal, 0.1, bTab);
// shade gathers in the gaps, round the fixings, and where the board meets the turf
bCol *= mix(0.72, 1.0, smoothstep(0.0, 0.018, max(max(max(bEk, bEs), bEp), max(bEr, bEc)) + bPostM));
bCol *= mix(0.55, 1.0, smoothstep(0.0, 0.16, bT));

// The goal's portal carries on down the curve to the turf, so the goal stands on the ground: the layers of its face
// (dark lip, pale plate, groove, rolled edge; inside the goal the lip, the plate and a dark band), a heavier foot
// plate with fixings where it meets the turf, and no line of light across it.
{
  float ax = abs(vBpos.x), az = abs(vBpos.z);
  float pa = -1.0;
  bool pIn = false;
  if (az < B_HY && az > B_HY - B_RF - 0.05 && ax > B_GW && ax < B_GW + B_FW) pa = ax - B_GW;
  else if (az > B_HY && ax < B_GW && ax > B_GW - B_RF - 0.05 && az - B_HY < B_FD) { pa = az - B_HY; pIn = true; }
  else if (az <= B_HY && ax <= B_GW && ax > B_GW - B_RF - 0.05 && az > B_HY - B_RF - 0.05) pa = 0.0;
  if (pa >= 0.0) {
    float wide = pIn ? B_FD : B_FW;
    float eO = wide - pa;
    float lipW = pIn ? 0.3 : 0.32;
    float lip = 1.0 - smoothstep(lipW - bSoft, lipW + bSoft, pa);
    float grooveO = pIn ? 0.15 : 0.78;
    float groove = 1.0 - smoothstep(0.035 - bSoft, 0.035 + bSoft, abs(eO - grooveO + 0.035));
    float roll = pIn ? 0.0 : smoothstep(-bSoft, bSoft, 0.7 - eO);
    float tail = pIn ? smoothstep(-bSoft, bSoft, 0.15 - eO) : 0.0;
    float footP = 1.0 - smoothstep(0.42 - bSoft, 0.42 + bSoft, bT);
    float seam = 1.0 - smoothstep(0.005, 0.005 + bSoft, abs(bT - 0.42));
    float dark = max(lip, tail);
    vec3 pc = vec3(0.46, 0.475, 0.495) * (1.0 + 0.06 * bBlotch + 0.05 * bStreak);
    pc = mix(pc, pc * 1.08, roll);
    pc = mix(pc, vec3(0.045, 0.048, 0.056), dark);
    pc = mix(pc, pc * 0.5, footP * (1.0 - dark));
    pc *= 1.0 - 0.85 * max(groove, seam);
    vec2 gq = vec2(0.0);
    float fb = mBolt(vec2(eO - (pIn ? 0.45 : 1.1), bT - 0.21), 0.016, bPix, gq) * footP * (1.0 - dark);
    pc = mix(pc, vec3(0.22, 0.23, 0.25), fb);
    bCol = pc * mix(0.55, 1.0, smoothstep(0.0, 0.16, bT));
    bRough = mix(0.42 + 0.12 * bBlotch, 0.45, dark);
    bMetal = 0.4;
    bLit = 0.0;
    bStripE = 0.0;
    bLamp = 0.0;
  }
}
// the ball and the cars close to it take some of the sky away
float bOcc = 1.0;
for (int i = 0; i < ${MAX_OCCLUDERS}; i++) {
  vec4 o = uOccPos[i];
  if (o.w < 0.5) continue;
  vec3 d = o.xyz - vBpos;
  float r = o.w > 1.5 ? uOccSize[i].x : 0.75;
  if (o.w < 1.5) d.y += 0.35;
  float l2 = dot(d, d);
  if (l2 > 16.0) continue;
  float l = sqrt(l2);
  bOcc *= 1.0 - 0.7 * clamp(r * r / l2, 0.0, 1.0) * clamp(0.35 + 0.65 * dot(normalize(vNormal), (viewMatrix * vec4(d / l, 0.0)).xyz), 0.0, 1.0);
}
diffuseColor.rgb = bCol * bOcc * (1.0 - bLit) * (1.0 - bLamp);
`;

// the relief's slope tilts the normal (the same frame three builds for a normal map, from the board's own coordinates)
const BOARD_NORMAL = /* glsl */ `
{
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
  vec2 s0 = dFdx(bSt), s1 = dFdy(bSt);
  vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
  vec3 T = q1p * s0.x + q0p * s1.x;
  vec3 B = q1p * s0.y + q0p * s1.y;
  float det = max(dot(T, T), dot(B, B));
  float sc = det == 0.0 ? 0.0 : inversesqrt(det);
  normal = normalize(normal - (T * bG.x + B * bG.y) * sc);
}
`;

function boardMaterial(): THREE.MeshStandardMaterial {
  const board = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4, metalness: 0.5 });
  board.name = 'pitch-board';
  const occ = sharedOccluders();
  const uniforms = {
    uGlow0: { value: new THREE.Color().fromArray(BRIGHT_LIN[0]).multiplyScalar(0.9) },
    uGlow1: { value: new THREE.Color().fromArray(BRIGHT_LIN[1]).multiplyScalar(0.9) },
    uGlowN: { value: new THREE.Color(2.9, 3.0, 3.2) },
    uOccPos: { value: occ.pos },
    uOccSize: { value: occ.size },
  };
  board.userData.uniforms = uniforms;
  board.onBeforeCompile = (shader): void => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 ext;\nvarying vec2 vBuv;\nvarying vec4 vBext;\nvarying vec3 vBpos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBuv = uv;\nvBext = ext;\nvBpos = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + BOARD_HEAD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + BOARD_MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(bRough, 0.08, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = bMetal;')
      .replace('#include <normal_fragment_maps>', BOARD_NORMAL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bGlowCol * bLit + bGlowCol * bStripE * 0.22 + mix(vec3(2.3, 2.5, 2.8), bGlowCol, 0.3) * bLamp * 1.25;');
  };
  board.customProgramCacheKey = (): string => 'pitch-board-7';
  return board;
}

// ---- the goals' steelwork ----
// One material for the portal round each mouth and for the hoops, rails and braces behind it. The portal's face
// and its inside are flat faces on the walls the ball hits, so their make-up is drawn here: bevelled edges, plates
// with joints and fixings, and a channel with a strip light let into it. The beams are real and only need their
// edges eased and their ends fixed.
const STEEL_HEAD = /* glsl */ `
varying vec2 vTuv;
varying vec4 vText;
varying vec3 vTpos;
const float T_GW = ${(ARENA_CM.GW / 100).toFixed(3)};
const float T_GH = ${(ARENA_CM.GH / 100).toFixed(3)};
const float T_HY = ${(ARENA_CM.HY / 100).toFixed(3)};
const float T_HX = ${(ARENA_CM.HX / 100).toFixed(3)};
const float T_GD = ${(ARENA_CM.GD / 100).toFixed(3)};
const float T_RF = ${(ARENA_CM.RF / 100).toFixed(3)};
const float T_W = ${FRAME_M.toFixed(3)};
const float T_D = ${FRAME_DEPTH_M.toFixed(3)};
const float T_R = ${FRAME_ROUND_M.toFixed(3)};
const float T_EDGE = ${FRAME_LIGHT_M.toFixed(3)};
${METAL_LIB}
// a groove of half-width hw at distance d from its middle: returns its cover, adds the slope of its sides to g
float tGroove(float d, float hw, float pix, inout float g) {
  float in_ = 1.0 - smoothstep(hw - pix, hw + pix, abs(d));
  if (abs(d) < hw * 2.2) g += 1.5 * sign(d) * (1.0 - smoothstep(hw, hw * 2.2, abs(d))) * clamp(hw / pix, 0.0, 1.0);
  return in_;
}
`;

const STEEL_MAP = /* glsl */ `
float tKind = vText.x;
vec3 tCol = diffuseColor.rgb;
float tRough = 0.46;
float tMetal = 0.6;
float tLit = 0.0;
vec3 tGlowCol = uStrip;
vec2 tG = vec2(0.0); // slope of the relief in the face's own (along, across)
vec3 tGw = vec3(0.0); // or in the world's axes, for the portal and the goal's panels
vec2 tSt = vTuv;
float tPix = max(fwidth(vTpos.x), max(fwidth(vTpos.y), fwidth(vTpos.z))) * 0.75 + 1e-5;
float tFadeB = clamp(0.05 / tPix, 0.0, 1.0);
vec3 tTeam = vTpos.z < 0.0 ? uTeamGlow0 : uTeamGlow1;
if (tKind < 0.5) {
  // The steelwork stands outside the pitch. A camera that ends up out there too (behind the goal when you
  // defend, say) must not have a beam across its face: from outside, whatever is within a few metres melts away.
  vec3 cp = cameraPosition;
  bool camInside = (abs(cp.x) < T_HX && abs(cp.z) < T_HY) || (abs(cp.x) < T_GW && abs(cp.z) < T_HY + T_GD && cp.y < T_GH);
  if (!camInside) {
    diffuseColor.a = smoothstep(4.0, 8.0, length(vTpos - cp));
    if (diffuseColor.a < 0.02) discard;
  }
  // a plain face of a beam or a plate: eased long edges, a fixing plate at each end
  float w = vText.y, len = vText.z;
  float e = min(vTuv.y, w - vTuv.y);
  float bev = min(0.012, w * 0.22);
  if (e < bev) tG.y += 1.6 * (1.0 - e / bev) * (vTuv.y < 0.5 * w ? 1.0 : -1.0) * clamp(bev / tPix, 0.0, 1.0);
  float ends = min(vTuv.x, len - vTuv.x);
  if (len > 0.9 && w > 0.1) {
    float plate = 1.0 - smoothstep(0.16 - tPix, 0.16 + tPix, ends);
    float gap = (1.0 - smoothstep(0.004, 0.004 + tPix, abs(ends - 0.16)));
    tCol *= 1.0 - 0.6 * gap;
    float bolt = mBolt(vec2(ends - 0.08, vTuv.y - 0.5 * w), 0.013, tPix, tG) * plate;
    tCol = mix(tCol, vec3(0.22, 0.23, 0.25), bolt);
    tRough = mix(tRough, 0.32, bolt);
    // a joint every couple of metres on the long ones
    if (len > 4.0) tCol *= 1.0 - 0.55 * (1.0 - smoothstep(0.003, 0.003 + tPix, abs(fract(vTuv.x / 2.2 + 0.5) - 0.5) * 2.2));
  }
  float streak = (mNoise(vec2(vTuv.x * 1.3, vTuv.y * 160.0)) - 0.5) * (1.0 - smoothstep(0.2, 0.6, tPix * 160.0));
  float blotch = mNoise(vTuv * vec2(1.1, 5.0) + vTpos.xy) - 0.5;
  tCol *= 1.0 + 0.1 * streak + 0.1 * blotch;
  tRough += 0.12 * streak + 0.12 * blotch;
} else if (tKind < 2.5) {
  // The portal, in layers: a dark lip round the mouth with small lamps in it, the main plate in pale satin metal
  // with its joints and fixings, a deep groove, and a rolled outer edge that turns away towards the wall. On its
  // inside (into the goal): the lip, the plate and a dark band where it meets the goal. 'across' runs from the
  // mouth's edge outwards over its face, or into the goal over its inside; 'along' runs round the mouth.
  float sx = vTpos.x < 0.0 ? -1.0 : 1.0;
  float sz = vTpos.z < 0.0 ? -1.0 : 1.0;
  float ax = abs(vTpos.x) - T_GW, az = vTpos.y - T_GH;
  bool inside = tKind > 1.5;
  bool bar = inside ? az > -0.01 : az > ax;
  float across = inside ? abs(vTpos.z) - T_HY : max(ax, az);
  float along = bar ? vTpos.x : vTpos.y;
  vec3 dirAcross = inside ? vec3(0.0, 0.0, sz) : (bar ? vec3(0.0, 1.0, 0.0) : vec3(sx, 0.0, 0.0));
  vec3 dirAlong = bar ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  float pitch = bar ? T_GW * 0.5 : (T_GH - T_RF) / 2.0;
  float off = bar ? 0.0 : T_RF;
  float sj = (fract((along - off) / pitch + 0.5) - 0.5) * pitch; // metres from the nearest joint
  float gA = 0.0, gL = 0.0;
  float wide = inside ? T_D : T_W;
  // distance in from the outer edge, which is rounded at the top corners (outside it there is nothing)
  float eOut = wide - across;
  vec3 dirOut = dirAcross;
  if (!inside) {
    vec2 q = vec2(abs(vTpos.x) - (T_GW + T_W - T_R), vTpos.y - (T_GH + T_W - T_R));
    if (q.x > 0.0 && q.y > 0.0) {
      float l = length(q);
      eOut = T_R - l;
      vec2 od = q / max(l, 1e-4);
      dirOut = vec3(sx * od.x, od.y, 0.0);
      diffuseColor.a = 1.0 - smoothstep(-tPix, tPix, -eOut);
      if (diffuseColor.a < 0.02) discard;
    }
  }
  float lipW = inside ? 0.3 : 0.32;
  float rollW = inside ? 0.0 : 0.7; // the rolled edge
  float grooveO = inside ? 0.15 : 0.78; // where the groove before it lies, in from the outer edge
  // the lip: a step up from it onto the main plate
  float lip = 1.0 - smoothstep(lipW - tPix, lipW + tPix, across);
  float stepE = across - lipW;
  if (abs(stepE) < 0.03) gA += 1.6 * (1.0 - abs(stepE) / 0.03) * tFadeB;
  // the groove, and the rolled edge beyond it
  float grooveD = eOut - grooveO;
  float groove = 1.0 - smoothstep(0.035 - tPix, 0.035 + tPix, abs(grooveD + 0.035));
  float roll = rollW > 0.0 ? smoothstep(-tPix, tPix, rollW - eOut) : 0.0;
  float rollT = clamp(1.0 - eOut / max(rollW, 1e-3), 0.0, 1.0); // 0 where the roll starts, 1 at the outer edge
  vec3 tilt = vec3(0.0);
  if (roll > 0.0) tilt = -dirOut * tan(min(rollT * 1.25, 1.2)) * roll; // the surface turns away outward
  // inside: the dark band where the portal meets the goal
  float tail = inside ? smoothstep(-tPix, tPix, 0.15 - eOut) : 0.0;
  // joints, a fixing each side of a joint on the main plate, a pressed line along the plate
  float plate = (1.0 - lip) * (1.0 - roll) * (1.0 - tail) * (1.0 - groove);
  float joint = tGroove(sj, 0.005, tPix, gL) * (1.0 - groove) * (1.0 - lip);
  if (!inside) joint = max(joint, (1.0 - smoothstep(0.005, 0.005 + tPix, abs(ax - az) * 0.7071)) * step(0.0, min(ax, az)) * step(lipW, across) * (1.0 - roll));
  float pressed = tGroove(across - (inside ? 0.78 : 0.98), 0.005, tPix, gA) * plate;
  // On the face, between the satin band round the mouth and the rolled edge, an inset panel of our diamond net in
  // dark metal: it breaks the portal's mass into a band, a screen and a rim (each the reference's kind of part)
  float meshE = inside ? -1.0 : min(across - 1.0, eOut - 0.88);
  float meshP = smoothstep(-tPix, tPix, meshE) * (1.0 - joint);
  if (meshE > -0.02 && meshE < 0.025) gA += (across - 1.0 < eOut - 0.88 ? -1.0 : 1.0) * 1.4 * (1.0 - abs(meshE - 0.0025) / 0.0225) * tFadeB;
  vec2 gb = vec2(0.0);
  float bolt = mBolt(vec2(abs(sj) - 0.08, across - (inside ? 0.42 : 0.47)), 0.013, tPix, gb);
  bolt = max(bolt, mBolt(vec2(abs(sj) - 0.08, eOut - (inside ? 0.3 : 0.92)), 0.013, tPix, gb));
  bolt *= plate * (1.0 - meshP);
  gL += gb.x * sign(sj);
  gA += gb.y;
  float streak = (mNoise(vec2(along * 1.2, across * 150.0 + (bar ? 0.0 : 40.0))) - 0.5) * (1.0 - smoothstep(0.2, 0.6, tPix * 150.0));
  float blotch = mNoise(vec2(along, across * 3.0) * 1.3 + (inside ? 9.0 : 0.0)) - 0.5;
  float tone = mHash(vec2(floor((along - off) / pitch), bar ? 1.0 : sx * 3.0 + sz)) - 0.5;
  tCol *= 1.0 + 0.06 * tone + 0.06 * blotch + 0.06 * streak;
  tRough = 0.4 + 0.06 * tone + 0.14 * blotch + 0.12 * streak;
  tMetal = 0.35;
  // the lip and the tail in graphite, the roll a shade brighter than the plate (it faces the sky)
  float dark = max(lip, tail);
  tCol = mix(tCol, vec3(0.045, 0.048, 0.056) * (1.0 + 0.1 * streak), dark);
  tRough = mix(tRough, 0.42, dark);
  tMetal = mix(tMetal, 0.55, dark);
  tCol = mix(tCol, tCol * 1.08, roll);
  tCol *= 1.0 - 0.85 * max(groove, joint);
  tCol *= 1.0 - 0.4 * pressed;
  tCol = mix(tCol, vec3(0.2, 0.21, 0.23), bolt);
  tRough = mix(tRough, 0.3, bolt);
  if (meshP > 0.0) {
    float dmS = mDiamonds(vec2(along, across), 0.56, 0.34, 0.03);
    vec3 mc = mix(vec3(0.03, 0.032, 0.037), vec3(0.3, 0.315, 0.335), dmS) * (1.0 + 0.08 * streak);
    tCol = mix(tCol, mc, meshP);
    tRough = mix(tRough, mix(0.62, 0.4, dmS), meshP);
    tMetal = mix(tMetal, 0.5, meshP);
  }
  // a small white lamp in the lip either side of every joint
  float lampA = 1.0 - smoothstep(0.045 - tPix, 0.045 + tPix, abs(abs(sj) - 0.14));
  float lampB = 1.0 - smoothstep(0.022 - tPix, 0.022 + tPix, abs(across - 0.18));
  float lamp = lip * lampA * lampB;
  // a line of white light let into the groove, broken at the joints
  float gl = (1.0 - smoothstep(0.011 - tPix * 0.5, 0.011 + tPix, abs(grooveD + 0.035))) * smoothstep(0.05, 0.07, abs(sj)) * (inside ? 0.0 : 1.0);
  tLit = max(lamp * 0.8, gl * 0.85);
  tCol *= 1.0 - max(lamp, gl);
  tGw += dirAcross * gA + dirAlong * gL + tilt * tFadeB;
} else if (tKind < 3.5) {
  // The lit panel in a goal's roof: a diffuser in a grid of cells behind a dark frame
  float w = vText.y, len = vText.z;
  vec2 q = vTuv;
  float edge = min(min(q.x, len - q.x), min(q.y, w - q.y));
  float frame = 1.0 - smoothstep(0.14 - tPix, 0.14 + tPix, edge);
  vec2 cell = vec2(len / 6.0, w / 4.0);
  vec2 c = (fract(q / cell) - 0.5) * cell; // from the cell's middle
  vec2 ce = 0.5 * cell - abs(c);
  float rib = 1.0 - smoothstep(0.03 - tPix, 0.03 + tPix, min(ce.x, ce.y));
  float lit = (1.0 - frame) * (1.0 - rib);
  float glowAmt = mix(0.075, 0.1, smoothstep(0.0, 0.5, min(ce.x / cell.x, ce.y / cell.y) * 2.0));
  tLit = lit * glowAmt;
  tCol = vec3(0.03, 0.032, 0.036);
  tRough = 0.6;
  tMetal = 0.3;
} else {
  // The panels round the inside of a goal: a dark foot, pale panels with a mesh window, a dark rib at each of the
  // goal's depth steps (with a line of white light on its crest along the sides), and a dark rail along the top
  // with a line of light in the team's colour.
  float bandH = vText.y;
  bool backFace = vText.w > 0.5;
  float along = backFace ? vTpos.x : abs(vTpos.z) - T_HY;
  float stepM = backFace ? T_GW * 0.5 : T_GD / ${GOAL_RINGS}.0;
  float h = vTuv.y;
  float sj = (fract(along / stepM + 0.5) - 0.5) * stepM;
  float gA = 0.0, gL = 0.0;
  float rib = 1.0 - smoothstep(0.04 - tPix, 0.04 + tPix, abs(sj));
  if (abs(sj) < 0.04 + tPix) gL -= 1.4 * (sj / 0.04) * tFadeB;
  float foot = 1.0 - smoothstep(0.1 - tPix, 0.1 + tPix, h);
  float topR = smoothstep(bandH - 0.17 - tPix, bandH - 0.17 + tPix, h);
  float pan = (1.0 - rib) * (1.0 - foot) * (1.0 - topR);
  // the mesh window: a field of small holes that turns to an even tone before the holes get as fine as the pixels
  float wx = 0.5 * stepM - abs(sj) - 0.22;
  float wy = min(h - 0.24, bandH - 0.36 - h);
  float wEdge = min(wx, wy);
  float win = smoothstep(-tPix, tPix, wEdge) * pan;
  // (the window is a screen of our diamond net: dark behind, pale strokes)
  float hole = (1.0 - mDiamonds(vec2(along, h), 0.5, 0.3, 0.03)) * win;
  if (abs(wEdge) < 0.02 && pan > 0.0) gA += 0.8 * (1.0 - abs(wEdge) / 0.02) * tFadeB;
  float streak = (mNoise(vec2(along * 1.1, h * 140.0)) - 0.5) * (1.0 - smoothstep(0.2, 0.6, tPix * 140.0));
  float blotch = mNoise(vec2(along, h) * 1.7) - 0.5;
  tCol *= 1.0 + 0.06 * blotch + 0.05 * streak;
  tRough = 0.45 + 0.12 * blotch + 0.1 * streak;
  tMetal = 0.4;
  tCol = mix(tCol, vec3(0.012, 0.013, 0.016), hole);
  float darkP = max(max(rib, foot), topR);
  tCol = mix(tCol, vec3(0.04, 0.043, 0.05), darkP);
  tRough = mix(tRough, 0.45, darkP);
  float crest = rib * (1.0 - smoothstep(0.008, 0.008 + tPix, abs(sj))) * step(0.12, h) * step(h, bandH - 0.2) * (backFace ? 0.0 : 1.0);
  // a line of white light along the top rail (the goal's one line in the team's colour is round its mouth)
  float topLine = topR * (1.0 - smoothstep(0.016, 0.016 + tPix, abs(h - (bandH - 0.085))));
  tLit = max(crest * 0.75, topLine * 0.6);
  tCol *= 1.0 - tLit;
  float dz = backFace ? 1.0 : sign(vTpos.z);
  tGw += (backFace ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, dz)) * gL + vec3(0.0, 1.0, 0.0) * gA;
}
diffuseColor.rgb = tCol;
`;

const STEEL_NORMAL = /* glsl */ `
if (vText.x < 0.5 || (vText.x > 2.5 && vText.x < 3.5)) {
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
  vec2 s0 = dFdx(tSt), s1 = dFdy(tSt);
  vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
  vec3 T = q1p * s0.x + q0p * s1.x;
  vec3 B = q1p * s0.y + q0p * s1.y;
  float det = max(dot(T, T), dot(B, B));
  float sc = det == 0.0 ? 0.0 : inversesqrt(det);
  normal = normalize(normal - (T * tG.x + B * tG.y) * sc);
} else {
  normal = normalize(normal - (viewMatrix * vec4(tGw, 0.0)).xyz);
}
`;

function steelMaterial(): THREE.MeshStandardMaterial {
  const steel = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.46, metalness: 0.6, alphaToCoverage: true });
  steel.name = 'pitch-trim';
  const uniforms = {
    uStrip: { value: new THREE.Color(3.4, 3.5, 3.7) },
    uTeamGlow0: { value: new THREE.Color().fromArray(BRIGHT_LIN[0]).multiplyScalar(0.9) },
    uTeamGlow1: { value: new THREE.Color().fromArray(BRIGHT_LIN[1]).multiplyScalar(0.9) },
  };
  steel.userData.uniforms = uniforms;
  steel.onBeforeCompile = (shader): void => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 ext;\nvarying vec2 vTuv;\nvarying vec4 vText;\nvarying vec3 vTpos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTuv = uv;\nvText = ext;\nvTpos = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uStrip;\nuniform vec3 uTeamGlow0;\nuniform vec3 uTeamGlow1;\n' + STEEL_HEAD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + STEEL_MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(tRough, 0.08, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = tMetal;')
      .replace('#include <normal_fragment_maps>', STEEL_NORMAL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += tGlowCol * tLit;');
  };
  steel.customProgramCacheKey = (): string => 'pitch-steel-3';
  return steel;
}

export function createTrimMaterials(): TrimMaterials {
  const board = boardMaterial();
  // the scene sets the turf maps' sharpness on this too; the board itself is drawn without a picture
  const boardMap = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
  boardMap.needsUpdate = true;
  const trim = steelMaterial();
  // (the lines of light stand in the stadium's haze like everything else)
  const light = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true });
  light.name = 'pitch-light';
  return { board, trim, light, boardMap };
}
