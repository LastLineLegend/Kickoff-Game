// Shaders for the boost pads (see pads.ts).
//
// Everything here is written as light in the scene: about 1 is sunlit white. The picture's grade keeps a bright
// orange orange (it hardly whitens over-bright colour), and the glow pass spreads whatever is above 0.7 in its
// brightest channel, so lit glass can be bright all over: a lens, the tube and the clamp lights sit at about 1.5
// to 2.2 in amber, their cores and the orb's seams at 3 to 6. The housing and the light on the turf stay under 1.
// The picture is graded the same way whether the glow pass is on (the frame goes to an HDR buffer first) or off
// (straight to the screen); TONE_MAPPING is only defined in the second case, which is how the shaders that lay
// light over the picture tell the two apart.

export const PAD_COLORS = /* glsl */ `
const vec3 PAD_DEEP = vec3(0.95, 0.16, 0.0);
const vec3 PAD_ORANGE = vec3(1.0, 0.34, 0.0);
const vec3 PAD_AMBER = vec3(1.0, 0.52, 0.03);
const vec3 PAD_HOT = vec3(1.0, 0.74, 0.16);
const vec3 PAD_WHITE = vec3(1.0, 0.9, 0.5);
// Light of a given strength in the pads' colours, like anything hot: a deep red orange when dim, orange, then
// amber through most of its bright range, and only at its very brightest the yellow white of a core.
vec3 padHeat(float i) {
  i = max(0.0, i);
  vec3 c = mix(PAD_DEEP, PAD_ORANGE, smoothstep(0.1, 0.5, i));
  c = mix(c, PAD_AMBER, smoothstep(0.5, 1.4, i));
  c = mix(c, PAD_HOT, smoothstep(1.4, 3.0, i));
  c = mix(c, PAD_WHITE, smoothstep(3.0, 5.5, i));
  return c * i;
}
`;

// Light laid over the picture (pools on the turf, haloes, heat): adding it must look the same whether the
// buffer holds scene light or the finished picture, so on screen it is the difference it would make to a
// typical surface underneath.
export const PAD_LIGHT = /* glsl */ `
vec3 padLight(vec3 add, vec3 under) {
#ifdef TONE_MAPPING
  return linearToOutputTexel(vec4(toneMapping(under + add), 1.0)).rgb - linearToOutputTexel(vec4(toneMapping(under), 1.0)).rgb;
#else
  return linearToOutputTexel(vec4(under + add, 1.0)).rgb - linearToOutputTexel(vec4(under, 1.0)).rgb;
#endif
}
`;

// ---- the housing: added to a standard lit material ----
export const BODY_VERT_HEAD = /* glsl */ `
attribute vec4 aMat;
attribute vec4 aPad; // x, z, big, phase
attribute vec4 aState; // on, progress, phase, flash
varying vec4 vPadMat;
varying vec4 vPadState;
varying vec3 vPadLocal;
varying vec2 vPadUv;
varying vec3 vPadToCam;
`;
export const BODY_VERT = /* glsl */ `
transformed.xz += aPad.xy;
vPadLocal = position;
vPadMat = aMat;
vPadState = aState;
vPadUv = uv;
vPadToCam = cameraPosition - (modelMatrix * vec4(transformed, 1.0)).xyz;
`;
export const BODY_FRAG_HEAD = /* glsl */ `
uniform float uPadTime;
uniform float uPadSegs;
uniform float uPadLens;
uniform float uPadTube;
uniform float uPadBig;
uniform sampler2D tPadNoise;
varying vec4 vPadMat;
varying vec4 vPadState;
varying vec3 vPadLocal;
varying vec2 vPadUv;
varying vec3 vPadToCam;
float padHole = 0.0; // 1 where the lens's plate is open
vec2 padLensQ = vec2(0.0); // the point of that plate seen through the glass
${PAD_COLORS}
`;
// the lathe's fine rings in turned metal: they only change how the light runs across it
export const BODY_ROUGH = /* glsl */ `
float roughnessFactor = vPadMat.y;
{
  float pr = length(vPadLocal.xz);
  float keep = clamp(1.0 - fwidth(pr) * 400.0, 0.0, 1.0);
  roughnessFactor += step(0.5, vPadMat.w) * step(vPadMat.w, 1.5) * keep * 0.1 * sin(pr * 1250.0);
}
`;
export const BODY_METAL = /* glsl */ `
float metalnessFactor = vPadMat.z;
{
  float zone = vPadMat.x;
  if (zone < 0.5 && vPadMat.w > 1.5) {
    // the shell's top: dark satin paint, white enamel only in a short segment between each pair of clamps, so
    // from high up or far off the pad is a dark mark round its amber lens rather than a white ring
    float sa = (atan(vPadLocal.x, vPadLocal.z + 1e-6) / 6.2831853 + 0.5) * uPadSegs;
    float sf = abs(fract(sa) - 0.5);
    float saa = clamp(fwidth(sa), 1e-4, 0.12);
    float white = clamp((mix(0.19, 0.16, uPadBig) - sf) / saa + 0.5, 0.0, 1.0);
    diffuseColor.rgb = mix(vec3(0.045, 0.047, 0.053), diffuseColor.rgb, white);
    roughnessFactor = mix(0.38, roughnessFactor, white);
    metalnessFactor = mix(0.25, metalnessFactor, white);
  }
  if (zone < 0.5 || zone > 3.5) {
    // paint, rubber and metal are never quite even: a little wear in their colour and in their gloss
    vec3 wear = texture2D(tPadNoise, vPadLocal.xz * 1.3 + vPadState.z * 0.37).rgb;
    float grain = texture2D(tPadNoise, vPadLocal.xz * 7.0 + vPadLocal.y * 9.0).b;
    diffuseColor.rgb *= 0.86 + 0.2 * wear.r + 0.08 * (grain - 0.5);
    roughnessFactor = clamp(roughnessFactor + (wear.g - 0.5) * 0.26 + (grain - 0.5) * 0.1, 0.06, 1.0);
  } else if (zone > 1.5 && zone < 2.5) {
    // the lens: a perforated plate lying a little way under the glass (it shifts as the eye moves)
    vec3 V = normalize(vPadToCam);
    padLensQ = vPadLocal.xz - V.xz * min(0.018 / max(V.y, 0.12), uPadLens * 0.3);
    vec2 g = vec2(padLensQ.x + padLensQ.y, padLensQ.x - padLensQ.y) * (0.7071 / 0.019);
    float fw = max(length(fwidth(vPadLocal)), 1e-4);
    float keep = clamp(1.0 - fw / 0.019 * 1.5, 0.0, 1.0); // too fine to draw: its average instead
    float hole = 1.0 - smoothstep(0.24, 0.34, length(fract(g) - 0.5));
    padHole = mix(0.3, hole, keep);
    diffuseColor.rgb = mix(vec3(0.1, 0.085, 0.075), vec3(0.01), padHole);
  }
}
`;
export const BODY_EMISSIVE = /* glsl */ `
{
  float zone = vPadMat.x;
  float on = vPadState.x, prog = vPadState.y, ph = vPadState.z, flash = vPadState.w;
  float pr = length(vPadLocal.xz);
  float ang = atan(vPadLocal.x, vPadLocal.z + 1e-6) / 6.2831853 + 0.5;
  float fw = max(length(fwidth(vPadLocal)), 1e-4); // metres of pad under one pixel
  float breathe = 0.5 + 0.5 * sin(uPadTime * 2.1 + ph);
  vec3 e = vec3(0.0);
  if (zone < 0.5) {
    // the housing catches the light of the tube beside it, of the lens, and of the orb over the big one
    float spill = exp(-abs(pr - uPadTube) * 16.0) * 0.5 + exp(-max(pr - uPadLens, 0.0) * 9.0) * 0.45 + uPadBig * 0.1 * (1.0 - smoothstep(0.2, 0.9, pr));
    e = PAD_AMBER * spill * on * (0.06 + 0.5 * dot(diffuseColor.rgb, vec3(0.333)));
  } else if (zone < 1.5) {
    // the tube: full and alive when ready; while the pad recharges it fills round from the first clamp,
    // one length a second, with a bright head
    float aa = fw / (6.2831853 * max(pr, 0.05));
    float filled = smoothstep(-aa, aa, prog - ang);
    float lead = (prog - ang) * uPadSegs;
    float head = exp(-lead * lead * 9.0) * step(-0.02, lead) * (1.0 - on) * step(0.001, prog);
    float crown = max(sin(3.14159 * vPadUv.x), 0.0); // (never below nothing: a negative base to pow() is not a number)
    float flow = 0.5 + 0.5 * sin((ang * uPadSegs - uPadTime * 0.22) * 6.2831853 + ph);
    // a saturated body with a hot line along its crown, and slow pulses running round it
    vec3 ready = padHeat((1.5 + 0.12 * breathe + 0.3 * flow) * (0.55 + 0.45 * crown) + pow(crown, 14.0) * (1.6 + 1.2 * flow));
    vec3 charging = padHeat((0.015 + 0.8 * filled) * (0.55 + 0.45 * crown)) + PAD_HOT * head * 2.6;
    e = mix(charging, ready, on);
    e += PAD_HOT * flash * flash * 3.0;
    // thinner than a pixel it is held down, so it cannot sparkle
    e *= mix(0.4, 1.0, clamp(0.05 / fw, 0.0, 1.0));
  } else if (zone < 2.5) {
    // the lens: fire under the plate. It shows through the holes and bleeds into the glass over the middle.
    float rho = length(padLensQ) / uPadLens;
    float core = exp(-rho * rho * 2.4);
    float churn = texture2D(tPadNoise, padLensQ * 1.6 + vec2(uPadTime * 0.07, -uPadTime * 0.05) + ph).r;
    float under = (0.55 + 1.5 * core) * (0.7 + 0.6 * churn);
    vec3 ready = padHeat((padHole * under * 1.5 + 0.35 * under + 2.6 * pow(core, 6.0)) * (0.9 + 0.1 * breathe));
    vec3 charging = PAD_DEEP * (0.012 + 0.5 * prog * prog * prog) * (padHole + 0.15) * (0.3 + core);
    e = mix(charging, ready, on) + PAD_HOT * flash * flash * 3.0 * (0.3 + core);
    e *= mix(0.6, 1.0, clamp(0.25 / fw, 0.0, 1.0));
  } else if (zone < 3.5) {
    // the light on each clamp: a status line on the small pad, a panel on the big pad's arms. It fills inwards
    // while the pad recharges.
    float halfW = mix(0.13, 0.36, uPadBig);
    float v0 = mix(0.1, 0.3, uPadBig);
    float aaU = max(fwidth(vPadUv.x), 1e-4), aaV = max(fwidth(vPadUv.y), 1e-4);
    float mask = clamp((halfW - abs(vPadUv.x - 0.5)) / aaU + 0.5, 0.0, 1.0) * clamp((vPadUv.y - v0) / aaV + 0.5, 0.0, 1.0) * clamp((0.9 - vPadUv.y) / aaV + 0.5, 0.0, 1.0);
    float along = (vPadUv.y - v0) / (0.9 - v0);
    float lit = mix(smoothstep(-0.02, 0.02, prog - along) * 0.75, 1.0, on);
    e = (mix(PAD_ORANGE * 0.9, padHeat(mix(1.8, 2.2, uPadBig) + 0.25 * breathe), on) * lit + PAD_HOT * flash * flash * 3.0) * mask;
    e *= mix(0.5, 1.0, clamp(0.06 / fw, 0.0, 1.0));
  } else {
    // the bowl shows the orb that hangs over it
    float k = 1.0 - smoothstep(uPadLens, uPadLens * 1.8, pr);
    e = PAD_AMBER * on * (0.04 + 0.5 * k * k) * (0.85 + 0.15 * breathe) + PAD_DEEP * (1.0 - on) * prog * prog * 0.1 * k * k;
  }
  // far across the pitch the lights settle to a warm mark, so the glow pass does not swell every pad into a blob
  e *= mix(1.0, 0.55, smoothstep(14.0, 50.0, length(vPadToCam)));
  totalEmissiveRadiance += max(vec3(0.0), e);
}
`;
// Glossy paint and polished metal would throw the sun back brighter than white, and the glow pass would smear
// it: what the housing reflects is held just under white. Only the glass that gives out light may go above.
export const BODY_CAP = /* glsl */ `
{
  bool glass = vPadMat.x > 0.5 && vPadMat.x < 3.5;
  vec3 lit = glass ? outgoingLight - totalEmissiveRadiance : outgoingLight;
  float m = max(lit.r, max(lit.g, lit.b));
  lit *= min(1.0, 0.92 / max(m, 1e-4));
  outgoingLight = glass ? lit + totalEmissiveRadiance : lit;
}
`;

// ---- on the turf round a pad: its light, and its shadow ----
export const POOL_VERT = /* glsl */ `
attribute vec4 aPad; // x, z, big, phase
attribute vec4 aState; // on, progress, phase, flash
uniform vec2 uReach; // small, big (metres)
varying vec2 vP;
varying vec2 vW;
varying vec4 vState;
varying float vBig;
void main() {
  float R = mix(uReach.x, uReach.y, aPad.z);
  vP = position.xy * 2.0 * R;
  vec3 world = vec3(aPad.x + vP.x, 0.02, aPad.y + vP.y);
  vW = world.xz;
  vState = aState;
  vBig = aPad.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;
export const POOL_FRAG = /* glsl */ `
uniform float uTime;
uniform vec2 uReach;
uniform vec2 uRim; // radius of the housing at the turf: small, big
uniform vec2 uHigh; // how high the housing stands: small, big
uniform vec2 uSunOff; // how far a shadow falls for each metre of height (world x, z)
uniform sampler2D tNoise;
uniform sampler2D tSunMask; // the stadium's shade on the pitch (see pitch/sunmask.ts)
uniform vec2 uSunMaskHalf;
varying vec2 vP;
varying vec2 vW;
varying vec4 vState;
varying float vBig;
${PAD_LIGHT}
void main() {
  float d = length(vP);
  float R = mix(uReach.x, uReach.y, vBig);
  float rim = mix(uRim.x, uRim.y, vBig);
  float on = vState.x, prog = vState.y, ph = vState.z, flash = vState.w;
  float x = max(d - rim, 0.0);
  float edge = 1.0 - smoothstep(R * 0.5, R, d);
  float fall = 1.0 / (1.0 + x * x * mix(7.0, 1.6, vBig));
  float breathe = 0.5 + 0.5 * sin(uTime * 2.1 + ph);
  float light = on * mix(0.2, 0.25, vBig) * (0.9 + 0.1 * breathe);
  // a pad that is nearly back shows it on the ground first
  light += (1.0 - on) * prog * prog * prog * mix(0.03, 0.09, vBig);
  // the orb's light moves on the ground
  float a = uTime * 0.25 + ph;
  vec2 rp = vec2(vP.x * cos(a) - vP.y * sin(a), vP.x * sin(a) + vP.y * cos(a));
  float drift = texture2D(tNoise, rp * 0.13 + vec2(ph, uTime * 0.02)).r;
  light *= mix(1.0, 0.62 + 0.76 * drift, vBig);
  // turf does not take light evenly
  float blades = texture2D(tNoise, vW * 2.3).b;
  light *= 0.78 + 0.44 * blades;
  // taken, or back: a ring of light runs out over the grass
  float ringR = mix(R * 0.85, rim, flash);
  float ringW = 0.1 + 0.3 * (1.0 - flash);
  float ring = exp(-(d - ringR) * (d - ringR) / (ringW * ringW)) * flash * flash * 0.5;
  vec3 add = vec3(0.7, 0.3, 0.012) * (light * fall * 0.55 * smoothstep(rim, rim + 0.05, d) + ring) * edge;
  // The housing's shadow: close where it meets the turf (on top of the picture's own occlusion pass),
  // and thrown a little way down-sun wherever the roof is not already shading the pitch.
  float contact = 0.3 * exp(-x / 0.04) * step(rim - 0.06, d);
  float sunlit = 1.0 - texture2D(tSunMask, vW / uSunMaskHalf * 0.5 + 0.5).r;
  float dc = length(vP - uSunOff * mix(uHigh.x, uHigh.y, vBig));
  float thrown = 0.24 * sunlit * (1.0 - smoothstep(rim - 0.04, rim + 0.03, dc));
  float shade = max(contact, thrown);
  if (max(add.r, shade) < 0.003) discard;
  gl_FragColor = vec4(padLight(add, vec3(0.08, 0.16, 0.04)), shade);
}
`;

// ---- the orb over a big pad ----
// One sphere, shaded as if it had depth: a dark crust the colour of cooling iron, cracked into a fine net of
// white-hot seams with molten pools where the cracks gather, hotter towards the core, and a burning rim.
export const ORB_VERT = /* glsl */ `
attribute vec4 aOrb; // x, y, z, radius
attribute vec4 aOrbS; // phase, flash, charge, unused
varying vec3 vN;
varying vec3 vV;
varying vec3 vS;
void main() {
  vec3 world = aOrb.xyz + position * aOrb.w;
  vN = position;
  vV = cameraPosition - world;
  vS = aOrbS.xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;
export const ORB_FRAG = /* glsl */ `
uniform float uTime;
varying vec3 vN;
varying vec3 vV;
varying vec3 vS;
${PAD_COLORS}
float orbHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float orbNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(orbHash(i), orbHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(orbHash(i + vec3(0.0, 1.0, 0.0)), orbHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(orbHash(i + vec3(0.0, 0.0, 1.0)), orbHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(orbHash(i + vec3(0.0, 1.0, 1.0)), orbHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
vec3 orbTurn(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x);
}
// How much of the fire inside shows at a point of the sphere: thin seams where the crust has cracked (the
// ridges of a noise), finer ones branching off them, and pools where it has melted through. The whole pattern
// crawls and turns slowly about a leaning axis.
float orbFire(vec3 p, float ph) {
  p = vec3(p.x, p.y * 0.94 + p.z * 0.34, p.z * 0.94 - p.y * 0.34);
  p = orbTurn(p, uTime * 0.28 + ph);
  float warp = orbNoise(p * 2.0 + vec3(0.0, uTime * 0.1, ph));
  vec3 q = p * 3.6 + warp * 1.5;
  float a = orbNoise(q + vec3(0.0, -uTime * 0.12, 0.0));
  float b = orbNoise(q * 2.3 + vec3(ph, uTime * 0.16, 0.0));
  float seams = pow(1.0 - abs(2.0 * a - 1.0), 16.0);
  float fine = pow(1.0 - abs(2.0 * b - 1.0), 12.0);
  float pools = smoothstep(0.66, 0.8, a * 0.62 + b * 0.38);
  return clamp(seams + fine * 0.5 + pools, 0.0, 1.0);
}
void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(vV);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float b2 = 1.0 - ndv * ndv; // how far from the middle of the disc, squared
  float ph = vS.x, flash = vS.y, charge = vS.z;
  float fire = orbFire(n, ph);
  float fres = pow(1.0 - ndv, 4.5);
  float beat = 0.9 + 0.1 * sin(uTime * 5.3 + ph) * sin(uTime * 3.1 + ph * 2.0);
  float core = exp(-b2 * 4.5) * beat;
  // the crust barely glows; the seams and pools show the fire, hottest over the core; the rim burns
  float light = 0.1 + 0.3 * core * core + fire * (1.9 + 2.8 * core) + fres * (2.6 + 0.5 * beat);
  // growing back it is an ember, dimmer and so redder; just back, it burns brighter for a moment
  float k = charge * charge;
  vec3 col = padHeat(light * mix(0.2, 1.0, k) * (1.0 + 1.6 * flash * flash));
  float cover = clamp(0.9 + 0.1 * fres, 0.0, 0.98) * mix(0.8, 1.0, k);
  gl_FragColor = vec4(col, cover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ---- the heat standing over a lit lens ----
// An open tube of light over each lens, drawn in as it rises and broken into soft tongues that climb and fade.
// Both its faces are drawn and added to the picture, and each fades where it turns edge on, so from any side it
// reads as a soft column with no outline.
export const FLAME_VERT = /* glsl */ `
attribute vec4 aF0; // foot: x, y, z; radius
attribute vec4 aF1; // height, phase, strength, unused
uniform float uTime;
varying vec2 vFuv;
varying vec3 vFn;
varying vec3 vFv;
varying vec2 vFs;
void main() {
  float h = position.y;
  float lift = aF1.x * (0.82 + 0.18 * sin(uTime * 1.7 + position.x * 2.0 + position.z * 3.0 + aF1.y));
  float r = aF0.w * (1.0 - 0.3 * h * h);
  float sway = sin(uTime * 2.1 + aF1.y + h * 2.5) * 0.07 * h * h * aF0.w;
  vec3 world = vec3(aF0.x + position.x * r + sway, aF0.y + h * lift, aF0.z + position.z * r + sway * 0.6);
  vFuv = uv;
  vFn = vec3(position.x, 0.25, position.z);
  vFv = cameraPosition - world;
  // right at the lens it fades, so driving through one never washes the screen; far away it thins to a faint
  // shimmer, so a view down the pitch shows warm marks on the turf rather than a field of columns
  float dist = length(vFv);
  vFs = vec2(aF1.z * smoothstep(0.5, 1.8, dist) * mix(1.0, 0.25, smoothstep(9.0, 40.0, dist)), aF1.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;
export const FLAME_FRAG = /* glsl */ `
uniform float uTime;
uniform sampler2D tNoise;
varying vec2 vFuv;
varying vec3 vFn;
varying vec3 vFv;
varying vec2 vFs;
${PAD_COLORS}
${PAD_LIGHT}
void main() {
  float h = clamp(vFuv.y, 0.0, 1.0);
  float ph = vFs.y;
  // stretched upright, so the heat rises in thin streaks rather than a round tuft
  float n1 = texture2D(tNoise, vec2(vFuv.x * 6.0 + ph, h * 0.16 - uTime * 0.3)).r;
  float n2 = texture2D(tNoise, vec2(vFuv.x * 13.0 - ph, h * 0.4 - uTime * 0.62)).g;
  // whole at the foot, breaking into long tongues as it climbs
  float tongues = smoothstep(0.0, 0.55, n1 * 0.6 + n2 * 0.4 - h * 0.6 + 0.2);
  float fade = pow(1.0 - h, 1.5) * smoothstep(0.0, 0.08, h);
  float facing = abs(dot(normalize(vFn), normalize(vFv)));
  float i = vFs.x * fade * tongues * smoothstep(0.04, 0.8, facing);
  if (i < 0.004) discard;
  float heat = 0.45 + 1.35 * fade;
  vec3 add = padHeat(heat) * (i * 0.85 / heat);
  gl_FragColor = vec4(padLight(add, vec3(0.1, 0.14, 0.07)), 0.0);
}
`;

// ---- soft light in the air round a lit pad or an orb ----
export const GLINT_VERT = /* glsl */ `
attribute vec4 aG0; // x, y, z, size (metres)
attribute vec4 aG1; // r, g, b, how far it may grow to keep a size on screen far away
attribute vec4 aG2; // unused, fade above the turf (metres), unused, pull towards the camera
varying vec2 vQ;
varying vec3 vCol;
varying vec2 vPar;
void main() {
  vec3 p = aG0.xyz;
  float dist = length(cameraPosition - p);
  // far away it keeps a size on screen, so a ready pad can still be picked out across the pitch
  vec2 c = position.xy * aG0.w * clamp(dist / 30.0, 1.0, max(aG1.w, 1.0));
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 world = p + camRight * c.x + camUp * c.y + normalize(cameraPosition - p) * aG2.w;
  vQ = position.xy * 2.0;
  // (and right at the lens it fades)
  vCol = aG1.rgb * smoothstep(0.4, 1.6, dist);
  vPar = vec2(world.y, aG2.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;
export const GLINT_FRAG = /* glsl */ `
varying vec2 vQ;
varying vec3 vCol;
varying vec2 vPar;
${PAD_LIGHT}
void main() {
  float r2 = dot(vQ, vQ);
  float I = max(exp(-r2 * 4.0) - 0.0183, 0.0) / 0.9817;
  I = I * (0.6 + 0.4 * I);
  if (vPar.y > 0.0) I *= smoothstep(0.0, vPar.y, vPar.x);
  vec3 add = vCol * I;
#ifndef TONE_MAPPING
  // with the glow pass on, bright things already spread their own light
  add *= 0.7;
#endif
  if (max(add.r, add.g) < 0.002) discard;
  gl_FragColor = vec4(padLight(add, vec3(0.12, 0.17, 0.09)), 0.0);
}
`;
