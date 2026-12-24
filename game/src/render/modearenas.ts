// The arenas that Floor Break, Hoops and Volleyball are played in, with a place of its own for each: Floor Break a neon
// city at night and Hoops a wooden indoor hall full of fans, both eight-sided, and Volleyball a small rectangle on a sunny
// beach (their shapes for the cars and the ball are `octagonDistance` and `beachDistance` in sim/arena.ts). While one of them is on, the stadium, the grass and the usual sky
// are hidden (`hideArena`) and this is drawn in their place, so there is far less to draw than usual.
// It is made once at the start and stays hidden until it is wanted. Metres here: x across, y up, z from end to end.

import * as THREE from 'three';
import type { Game } from '../game/game.ts';
import { ARENA, BEACH, OCTAGON } from '../sim/consts.ts';
import type { ModeId } from '../sim/modes.ts';
import { HOOP, TILES } from '../sim/play.ts';
import { mergeSimple } from './arenaMesh.ts';

// ---- the colours to change: one look for each mode ----
// main and second: the frame, the lines and the patterns (in Floor Break they are lights: over 1 glows).
// low, high: the sky at the horizon and overhead (in Hoops, the hall's walls and roof). floor: the ground.
// sun and bright: the light that falls on the cars, the ball and the floor. around: how much light comes from all sides.
type Look = { main: number[]; second: number[]; low: number[]; high: number[]; floor: number[]; sun: string; bright: number; around: number };
export const LOOKS: Partial<Record<ModeId, Look>> = {
  floor: { main: [2.2, 0.12, 1.9], second: [0.1, 1.5, 2.2], low: [0.3, 0.03, 0.42], high: [0.012, 0.008, 0.05], floor: [0.012, 0.01, 0.03], sun: '#c8b4ff', bright: 1.3, around: 0.45 },
  hoops: { main: [0.8, 0.78, 0.72], second: [0.3, 0.135, 0.05], low: [0.16, 0.075, 0.032], high: [0.05, 0.026, 0.014], floor: [0.5, 0.255, 0.095], sun: '#fff0d6', bright: 2.3, around: 0.7 },
  volleyball: { main: [0.85, 0.87, 0.86], second: [0.5, 0.31, 0.15], low: [0.5, 0.75, 0.9], high: [0.035, 0.2, 0.62], floor: [0.6, 0.44, 0.25], sun: '#fff2d8', bright: 3.2, around: 1 },
};
const BLUE = [0.12, 0.7, 3.2], ORANGE = [3.0, 0.75, 0.05];

const S = 0.5; // metres in a simulation unit
const HALF = OCTAGON.half * S, ROUND = OCTAGON.corner * S, TOP = ARENA.height * S, FOOT = ARENA.filletFloor * S, CAP = ARENA.filletCeil * S;

// ---- hiding the usual arena: whoever wants it gone says so, and it comes back when nobody does ----
const who = new Set<string>();
let away: THREE.Object3D[] = [];
let shade: [number, number] | null = null;
export function hideArena(game: Game, name: string, on: boolean): void {
  if (on) who.add(name);
  else who.delete(name);
  const mask = game.bundle.sunMask.uniforms;
  if (who.size > 0 && shade === null) {
    away = game.bundle.scene.children.filter((o) => (o.name === 'stadium' || o.name.startsWith('pitch-')) && o.visible);
    for (const o of away) o.visible = false;
    shade = [mask.uSunShade.value, mask.uSkyShade.value];
    mask.uSunShade.value = mask.uSkyShade.value = 0; // the stadium's roof shades nothing now
  } else if (who.size === 0 && shade !== null) {
    for (const o of away) o.visible = true;
    away = [];
    [mask.uSunShade.value, mask.uSkyShade.value] = shade;
    shade = null;
  }
}

// ---- the shape ----
type RingPoint = { x: number; z: number; s: number }; // s: metres along the wall, so that patterns meet all the way round
const PER_CORNER = 6;
const BX = BEACH.halfX * S, BZ = BEACH.halfY * S, BR = BEACH.corner * S;
// (`into`: how far in from the walls)
type Ring = (into: number) => RingPoint[];
const octagon: Ring = (into) => {
  const out: RingPoint[] = [], r = ROUND - into, reach = (HALF - ROUND) / Math.cos(Math.PI / 8);
  const flat = 2 * (HALF - ROUND) * Math.tan(Math.PI / 8), bend = (ROUND * Math.PI) / 4;
  for (let k = 0; k < 8; k++) {
    const mid = (k + 0.5) * (Math.PI / 4), cx = reach * Math.cos(mid), cz = reach * Math.sin(mid);
    for (let i = 0; i <= PER_CORNER; i++) {
      const t = i / PER_CORNER, a = mid + (t - 0.5) * (Math.PI / 4);
      out.push({ x: cx + r * Math.cos(a), z: cz + r * Math.sin(a), s: k * (flat + bend) + t * bend });
    }
  }
  out.push({ ...out[0], s: 8 * (flat + bend) });
  return out;
};
const rectangle: Ring = (into) => {
  const out: RingPoint[] = [], r = BR - into, bend = (BR * Math.PI) / 2;
  let s = 0;
  for (let k = 0; k < 4; k++) {
    const cx = (k === 0 || k === 3 ? 1 : -1) * (BX - BR), cz = (k < 2 ? 1 : -1) * (BZ - BR);
    for (let i = 0; i <= PER_CORNER * 2; i++) {
      const t = i / (PER_CORNER * 2), a = (k + t) * (Math.PI / 2);
      out.push({ x: cx + r * Math.cos(a), z: cz + r * Math.sin(a), s: s + t * bend });
    }
    s += bend + 2 * (k % 2 ? BZ - BR : BX - BR);
  }
  out.push({ ...out[0], s });
  return out;
};
const around = (ring: Ring): number => ring(0).at(-1)!.s;
function flat(ring: Ring, into: number, y: number, up: boolean): THREE.BufferGeometry {
  const pts = ring(into), pos = [0, y, 0], idx: number[] = [];
  for (const p of pts) pos.push(p.x, y, p.z);
  for (let i = 1; i < pts.length; i++) idx.push(0, up ? i + 1 : i, up ? i : i + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? (up ? 1 : -1) : 0)), 3));
  g.setIndex(idx);
  return g;
}
// The walls: a curve up from the floor, straight up, and over into the roof. uv: metres along and metres up the surface.
function walls(ring: Ring): THREE.BufferGeometry {
  const line: [number, number][] = [];
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * (Math.PI / 2); line.push([FOOT * (1 - Math.sin(a)), FOOT * (1 - Math.cos(a))]); }
  for (let i = 0; i <= 10; i++) { const a = (i / 10) * (Math.PI / 2); line.push([CAP * (1 - Math.cos(a)), TOP - CAP * (1 - Math.sin(a))]); }
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let up = 0;
  line.forEach(([into, y], j) => {
    if (j) up += Math.hypot(into - line[j - 1][0], y - line[j - 1][1]);
    const pts = ring(into), n = pts.length;
    pts.forEach((p, i) => {
      pos.push(p.x, y, p.z);
      uv.push(p.s, up);
      if (j && i) { const a = (j - 1) * n + i - 1, b = j * n + i - 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
// Tubes of light: up the corners, round the top of the curve, and three rings hanging under the roof.
function tubes(ring: Ring): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], tone: number[] = [];
  const add = (g: THREE.BufferGeometry, second: number): void => { parts.push(g); for (let i = 0; i < g.attributes.position.count; i++) tone.push(second); };
  const loop = (into: number, y: number, r: number, second: number): void => {
    const pts = ring(into).slice(0, -1).map((p) => new THREE.Vector3(p.x, y, p.z));
    const path = new THREE.CurvePath<THREE.Vector3>();
    pts.forEach((p, i) => path.add(new THREE.LineCurve3(p, pts[(i + 1) % pts.length])));
    add(new THREE.TubeGeometry(path as unknown as THREE.Curve<THREE.Vector3>, 160, r, 6, true), second);
  };
  loop(-0.12, FOOT + 0.05, 0.1, 0);
  loop(-0.12, TOP - CAP, 0.1, 1);
  const out = ring(-0.35), step = ring === octagon ? PER_CORNER + 1 : PER_CORNER * 2 + 1; // points in a corner
  for (let k = 0; k * step + 1 < out.length; k++) {
    const p = out[k * step + (step - 1) / 2];
    add(new THREE.CylinderGeometry(0.16, 0.16, TOP - CAP - FOOT, 8).translate(p.x, (TOP - CAP + FOOT) / 2, p.z), k % 2);
  }
  if (ring === octagon) for (const [half, y, second] of [[16, TOP - 0.5, 0], [11, TOP - 0.8, 1], [6, TOP - 1.1, 0]]) {
    const flatRing = new THREE.TorusGeometry(half, 0.13, 6, 8).rotateX(Math.PI / 2).rotateY(Math.PI / 8).translate(0, y, 0);
    add(flatRing, second + 2);
  }
  const g = mergeSimple(parts);
  g.setAttribute('aSecond', new THREE.Float32BufferAttribute(tone, 1));
  return g;
}

// ---- what every shader here shares ----
const shared = {
  uTime: { value: 0 }, uLook: { value: 0 }, uAround: { value: 1 }, uMain: { value: new THREE.Vector3() }, uSecond: { value: new THREE.Vector3() },
  uLow: { value: new THREE.Vector3() }, uHigh: { value: new THREE.Vector3() }, uGround: { value: new THREE.Vector3() },
};
const HEAD = /* glsl */ `
uniform float uTime, uLook, uAround; // uAround: metres round the walls
uniform vec3 uMain, uSecond, uLow, uHigh, uGround;
const vec3 BLUE = vec3(${BLUE.map((c) => c.toFixed(3)).join(', ')});
const vec3 ORANGE = vec3(${ORANGE.map((c) => c.toFixed(3)).join(', ')});
const vec3 BLUE_PAINT = vec3(0.025, 0.13, 0.55);
const vec3 ORANGE_PAINT = vec3(0.75, 0.2, 0.02);
// a line of light w wide where d is 0, never thinner than a pixel, with a soft glow beside it
float tube(float d, float w) {
  float aa = fwidth(d) + 1e-4;
  d = abs(d);
  return (1.0 - smoothstep(max(w, aa * 0.6) - aa * 0.5, max(w, aa * 0.6) + aa * 0.5, d)) * min(1.0, w / (aa * 0.6)) + 0.16 * exp(-d / (w * 5.0)) ;
}
float every(float x, float n) { return (abs(fract(x / n - 0.5) - 0.5)) * n; } // how far to the nearest multiple of n
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float cloudy(vec2 p) { return soft(p) * 0.5 + soft(p * 2.1 + 7.0) * 0.27 + soft(p * 4.3 + 3.0) * 0.15 + soft(p * 8.9) * 0.08; }
// paint w wide where d is 0: a clean edge, no glow
float line(float d, float w) { float aa = fwidth(d) + 1e-4; return (1.0 - smoothstep(max(w, aa * 0.6) - aa * 0.5, max(w, aa * 0.6) + aa * 0.5, abs(d))) * min(1.0, w / (aa * 0.6)); }
// wooden boards running along y, w wide: the wood's shade there, about 1
float boards(vec2 p, float w) {
  float n = floor(p.x / w), y = p.y / 5.0 + hash(vec2(n, 2.0)) * 7.0, near = clamp(1.4 - fwidth(p.x) / w, 0.0, 1.0);
  float grain = soft(vec2(p.x * 14.0, p.y * 0.9 + n * 5.0)) - 0.5;
  return 1.0 + near * ((hash(vec2(n, floor(y))) - 0.5) * 0.4 + grain * 0.22 - 0.35 * line(every(p.x, w), 0.012) - 0.3 * line(every(y, 1.0) * 5.0, 0.012));
}
float eight(vec2 p) { p = abs(p); float m = max(p.x, p.y); return max(m, (p.x + p.y) * 0.70710678); } // an octagon's "radius"
`;

const WALL_VERT = /* glsl */ `
varying vec2 vU; varying vec3 vP;
void main() { vU = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
// the walls: solid up the curve, then clear with the mode's pattern on it
const WALL_FRAG = HEAD + /* glsl */ `
varying vec2 vU; varying vec3 vP;
const float CURVE = ${((FOOT * Math.PI) / 2).toFixed(4)};
void main() {
  float s = vU.x, up = vU.y - CURVE;
  vec3 team = vP.z < 0.0 ? BLUE : ORANGE;
  float away = smoothstep(1.0, 3.0, abs(vP.z));
  vec3 col; float a;
  if (uLook > 0.5) {
    vec3 paint = mix(uSecond, vP.z < 0.0 ? BLUE_PAINT : ORANGE_PAINT, step(0.8, abs(vP.z)));
    if (up < 0.0) {
      float t = (up + CURVE) / CURVE, lit = 0.62 + 0.38 * (1.0 - t);
      if (uLook < 1.5) {
        // Hoops: padded mats in the team's colour, with a wooden step under them
        float w = uAround / 96.0, x = every(s, w);
        col = paint * (0.72 + 0.28 * smoothstep(0.0, 0.35, x)) * (0.7 + 0.5 * smoothstep(0.2, 0.75, t));
        col = mix(col, uMain * 0.75, line(up + 0.18, 0.1));
        col = mix(col, uSecond * boards(vec2(up + CURVE, s), 0.35), step(t, 0.2));
      } else {
        // Volleyball: sun-bleached boards, painted in the team's colour half way up
        col = uSecond * 1.15 * boards(vec2(up + CURVE, s), CURVE / 8.0);
        col = mix(col, mix(paint, uSecond, 0.12) * boards(vec2(up + CURVE, s), CURVE / 8.0) * 1.2, step(0.25, t) * step(t, 0.75));
        lit = 0.8 + 0.3 * (1.0 - t);
      }
      col *= lit;
      a = 1.0;
    } else {
      // Hoops: a fine wire fence. Volleyball: a wide rope net. Both fade with height, and there is a hint of glass
      float w = uLook < 1.5 ? uAround / 224.0 : uAround / 80.0, k = uLook < 1.5 ? 0.018 : 0.03;
      float net = max(line(every(s + up, w), k), line(every(s - up, w), k));
      float rail = line(up - 0.12, 0.09);
      col = uLook < 1.5 ? vec3(0.62, 0.6, 0.56) : vec3(0.9, 0.86, 0.74);
      a = max(net * mix(0.5, 0.14, smoothstep(1.0, 13.0, up)), 0.05);
      col = mix(col, uMain, rail);
      a = max(a, rail);
    }
  } else if (up < 0.0) {
    float ribs = every(s, uAround / 128.0);
    col = uGround * 1.4 + uMain * 0.012 + team * away * 0.42 * tube(up + CURVE * 0.42, 0.05) + uSecond * 0.12 * tube(ribs, 0.02);
    col += team * away * 0.03 * smoothstep(-CURVE, 0.0, up);
    a = 1.0;
  } else {
    float light, light2 = 0.0;
    // Floor Break: a circuit, with pulses running up it
    float col8 = uAround / 64.0, id = floor(s / col8), r = hash(vec2(id, 3.0));
    float row = floor(up / 2.4), jog = step(0.62, hash(vec2(id, row)));
    light = tube(every(up, 2.4), 0.03) * jog + tube(every(s, col8), 0.03) * 0.8;
    float run = fract(up / 16.0 - uTime * (0.1 + r * 0.12) - r);
    light2 = tube(every(s, col8), 0.05) * smoothstep(0.86, 1.0, run) * 2.4;
    float fade = mix(1.0, 0.3, smoothstep(2.0, 15.0, up));
    col = (uMain * light + uSecond * light2) * 0.55 * fade;
    a = clamp(max(light, light2) * 0.6 * fade, 0.0, 0.8);
    float glass = 0.1 + 0.25 * exp(-up * 0.7);
    col = col * 1.0 + uMain * 0.03 * exp(-up * 0.5);
    col = mix(uGround, col / max(a, 0.05), clamp(a / (a + glass * (1.0 - a)), 0.0, 1.0));
    a = a + glass * (1.0 - a);
  }
  gl_FragColor = linearToOutputTexel(vec4(col, a));
}
`;

// the frame: tubes of light in Floor Break, painted beams in Hoops, white poles on the beach
const TUBE_VERT = /* glsl */ `
attribute float aSecond; varying float vSecond; varying vec3 vP; varying vec3 vN;
void main() {
  vSecond = mod(aSecond, 2.0); vP = position; vN = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const TUBE_FRAG = HEAD + /* glsl */ `
varying float vSecond; varying vec3 vP; varying vec3 vN;
void main() {
  vec3 col = mix(uMain, uSecond, vSecond) * (0.92 + 0.08 * sin(uTime * 1.7 + vSecond * 2.0));
  if (uLook > 0.5) {
    col = (uLook < 1.5 ? uSecond * 1.3 : uMain) * (0.62 + 0.38 * normalize(vN).y);
    // the lamps under the hall's roof rings
    if (uLook < 1.5 && vP.y > ${(TOP - 2).toFixed(1)} && vN.y < 0.2) col = mix(col, vec3(1.5, 1.32, 1.0), smoothstep(0.2, 0.1, abs(fract(atan(vP.z, vP.x) * 40.0 / 6.2831853) - 0.5) - 0.1));
  }
  gl_FragColor = linearToOutputTexel(vec4(col, 1.0));
}
`;

const SKY_VERT = /* glsl */ `
varying vec3 vD;
void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }
`;
const SKY_FRAG = HEAD + /* glsl */ `
varying vec3 vD;
// a row of towers: how far round, how tall, and their lit windows
vec3 towers(float az, float el, float n, float tall, float seed, vec3 body, out float hit) {
  float x = az / 6.2831853 * n, id = floor(x), fx = fract(x);
  float h = tall * (0.25 + 0.75 * pow(hash(vec2(id, seed)), 1.6));
  float side = 0.08 + 0.12 * hash(vec2(id, seed + 1.0));
  hit = step(el, h) * step(side, fx) * step(fx, 1.0 - side);
  vec2 cell = vec2(floor(fx * 9.0), floor(el * 190.0));
  float win = step(0.62, hash(cell + id * 7.0 + seed)) * step(0.25, fract(fx * 9.0)) * step(0.35, fract(el * 190.0));
  vec3 tint = hash(vec2(id, seed + 2.0)) > 0.5 ? uMain : uSecond;
  float rim = step(h - 0.004, el);
  return body + tint * (win * 0.16 + rim * 0.5);
}
// Hoops: the hall round the arena. The line of sight is followed to the hall's round wall, or to its roof.
vec3 hall(vec3 d) {
  const float R = 74.0, ROOF = 40.0;
  vec2 o = cameraPosition.xz, h = d.xz;
  float hh = max(dot(h, h), 1e-5), b = dot(o, h), t = (-b + sqrt(max(b * b - hh * (dot(o, o) - R * R), 0.0))) / hh;
  float y = cameraPosition.y + d.y * t;
  if (y > ROOF - 6.0) {
    // boards, and beams meeting in the middle, with lamps along them
    vec2 p = o + h * ((ROOF - cameraPosition.y) / max(d.y, 1e-3));
    float l = min(length(p), R), a = atan(p.y, p.x), k = 6.2831853 / 24.0;
    float beam = every(a, k) * l, hoop = every(l + 6.0, 14.0);
    vec3 c = uHigh * boards(vec2(l, a * 20.0), 1.1) * (1.0 + 0.8 * smoothstep(40.0, 74.0, l));
    c = mix(c, uSecond * 0.62, max(step(beam, 0.5), step(hoop, 0.35)));
    float lamp = length(vec2(beam, hoop));
    c += vec3(1.0, 0.82, 0.55) * (1.6 * smoothstep(0.95, 0.75, lamp) + 0.22 * exp(-lamp * 0.5)) * step(12.0, l);
    if (y < ROOF) c = mix(uSecond * 0.5, c, smoothstep(ROOF - 0.5, ROOF, y));
    return c;
  }
  vec2 w = o + h * t;
  float along = atan(w.y, w.x) * R;
  vec3 team = w.y < 0.0 ? BLUE_PAINT : ORANGE_PAINT;
  if (y > 25.0) {
    // above the stands: wooden panels lit from below, and long banners
    float x = every(along, 9.6869);
    team = sin(floor(along / 9.6869 + 0.5) * 9.6869 / R) < 0.0 ? BLUE_PAINT : ORANGE_PAINT;
    vec3 c = uLow * boards(vec2(along, y), 1.2) * (0.7 + 1.6 * exp(-(y - 25.0) * 0.22));
    if (x < 1.5 && y > 26.6 && y < 32.6) c = team * (0.75 + 0.15 * sin(x * 4.0)) * (abs(y - 31.6) < 0.25 || abs(y - 27.4) < 0.25 ? 1.8 : 1.0);
    return mix(c, uMain * 0.6, step(y, 25.35));
  }
  if (y > -1.0) {
    // the stands: rows of fans, each their own colours, and the odd one jumping
    float row = floor(y / 1.5), id = floor(along / 1.05 + 0.5 * mod(row, 2.0)), r = hash(vec2(id, row));
    vec2 q = vec2(fract(along / 1.05 + 0.5 * mod(row, 2.0)) - 0.5, fract(y / 1.5));
    q.y -= max(0.0, sin(uTime * (3.0 + r * 3.0) + r * 60.0)) * 0.12 * step(0.55, r);
    float px = fwidth(y) / 1.5;
    vec3 shirt = r < 0.45 ? team * 1.1 : r < 0.62 ? vec3(0.6) : 0.5 * vec3(hash(vec2(id, 9.0)), hash(vec2(id, 4.0)) * 0.7, hash(vec2(row, id)) * 0.7);
    vec3 skin = mix(vec3(0.16, 0.075, 0.04), vec3(0.62, 0.4, 0.28), hash(vec2(id + 3.0, row)));
    vec3 c = uSecond * 0.22;
    float body = smoothstep(px, -px, max(abs(q.x) - 0.36, q.y - 0.5)), head = smoothstep(px, -px, length(vec2(q.x * 0.72, q.y - 0.66)) - 0.15);
    float here = step(0.07, hash(vec2(id, row + 20.0)));
    c = mix(c, shirt, body * here);
    c = mix(c, skin, head * here);
    float stair = every(along, 19.3738);
    if (stair < 0.9) c = uMain * 0.16 * (0.6 + 0.4 * step(0.5, fract(y / 0.75)));
    return c * (0.26 + 0.3 * exp(-y * 0.08));
  }
  vec2 p = o + h * (cameraPosition.y + 1.0) / max(-d.y, 1e-3);
  return uSecond * 0.5 * boards(p, 1.5);
}
// Volleyball: sea and sky. Sand up to the water's edge, then shallows, then deep water out to the horizon.
vec3 beach(vec3 d) {
  float el = d.y;
  vec3 sun = normalize(vec3(-0.62 * sign(d.z), 0.62, sign(d.z)));
  if (el > 0.0) {
    vec3 c = mix(uLow, uHigh, pow(clamp(el * 1.5, 0.0, 1.0), 0.6));
    vec2 p = d.xz / (el + 0.12);
    float cl = cloudy(p * 1.3 + uTime * 0.01), thick = smoothstep(0.5, 0.78, cl);
    c = mix(c, mix(vec3(0.95), vec3(0.62, 0.7, 0.8), smoothstep(0.6, 0.95, cloudy(p * 1.3 + 0.12 + uTime * 0.01)) * 0.6), thick * smoothstep(0.02, 0.22, el));
    float s = max(dot(d, sun), 0.0);
    // far islands
    float isle = 0.018 + 0.05 * soft(vec2(atan(d.z, d.x) * 5.0, 1.0)) * smoothstep(0.45, 0.7, soft(vec2(atan(d.z, d.x) * 1.9, 5.0)));
    c = mix(c, mix(vec3(0.1, 0.3, 0.3), uLow, 0.45), smoothstep(0.002, 0.0, el - isle) * step(0.02, isle));
    return c + vec3(1.0, 0.85, 0.6) * (pow(s, 900.0) * 1.5 + 0.18 * pow(s, 12.0));
  }
  vec2 p = cameraPosition.xz + d.xz * (cameraPosition.y + 0.5) / max(-el, 1e-3);
  float far = length(p), edge = 62.0 + 9.0 * (soft(p * 0.035) - 0.5) * 2.0 + sin(uTime * 0.6 + p.x * 0.03) * 1.2, out_ = far - edge;
  float blur = clamp(fwidth(far) * 0.12, 0.0, 1.0);
  vec3 sand = uGround * (0.9 + (0.25 * (soft(p * 0.6) - 0.5) + 0.12 * (soft(p * 3.0) - 0.5)) * (1.0 - blur));
  sand *= mix(1.0, 0.6, smoothstep(-6.0, -1.0, out_));
  float chop = (soft(p * vec2(0.25, 0.5) + uTime * 0.3) - 0.5) * (1.0 - blur);
  vec3 sea = mix(vec3(0.12, 0.58, 0.56), vec3(0.015, 0.2, 0.36), smoothstep(0.0, 70.0, out_ + chop * 25.0)) * (1.0 + chop * 0.25);
  float glint = pow(max(dot(normalize(vec3(d.x, -d.y, d.z)), sun), 0.0), 14.0);
  sea += vec3(0.9, 0.8, 0.6) * glint * smoothstep(0.62, 0.8, soft(p * vec2(1.1, 1.7) + uTime * 0.8)) * (1.0 - blur) ;
  float wave = smoothstep(1.6, 0.0, abs(out_ - 0.8)) + 0.6 * smoothstep(0.8, 0.0, abs(out_ - 9.0 - 4.0 * soft(p * 0.08 + uTime * 0.1))) * soft(p * 0.3);
  vec3 c = mix(sand, sea, smoothstep(-0.3, 0.5, out_));
  c = mix(c, vec3(0.92), clamp(wave, 0.0, 1.0) * 0.85);
  return mix(c, uLow * 0.95, exp(el * 30.0) * smoothstep(60.0, 500.0, far));
}
void main() {
  vec3 d = normalize(vD);
  if (uLook > 0.5) { gl_FragColor = linearToOutputTexel(vec4(uLook < 1.5 ? hall(d) : beach(d), 1.0)); return; }
  float el = d.y, az = atan(d.z, d.x);
  vec3 col = mix(uLow, uHigh, pow(clamp(el * 1.7, 0.0, 1.0), 0.45));
  // stars
  vec2 g = vec2(az * 60.0, el * 90.0), id = floor(g);
  float r = hash(id), star = smoothstep(0.12, 0.0, length(fract(g) - 0.5)) * step(0.972, r) * smoothstep(0.05, 0.4, el);
  col += star * (0.5 + 0.5 * sin(uTime * (0.6 + r) + r * 40.0)) * vec3(0.9, 0.95, 1.1);
  if (el > 0.0) {
    float hit;
    vec3 far = towers(az, el, 74.0, 0.3, 1.0, uLow * 0.35, hit); col = mix(col, far, hit);
    vec3 near = towers(az + 0.4, el, 46.0, 0.2, 5.0, uHigh * 0.7, hit); col = mix(col, near, hit);
  }
  if (el <= 0.0) {
    // the ground far below, seen along this line of sight
    vec2 p = cameraPosition.xz + d.xz * (cameraPosition.y + 14.0) / max(-el, 1e-3);
    float far = exp(-length(p) / 260.0);
    vec3 ground = mix(uLow, uHigh, 0.75);
    vec2 w = fwidth(p) + 1e-3, e = vec2(every(p.x, 12.0), every(p.y, 12.0));
    vec2 k = clamp(1.0 - (e - 0.12) / (w * 1.2), 0.0, 1.0) * min(vec2(1.0), 0.6 / w);
    ground += uMain * max(k.x, k.y) * 0.4 * far;
    col = mix(ground, uLow, exp(el * 40.0));
  }
  gl_FragColor = linearToOutputTexel(vec4(col, 1.0));
}
`;

// The floor is an ordinary lit material, so that the cars' and the ball's shadows fall on it. This gives its colour
// (wood, sand, paint), and in Floor Break the light that shines out of it.
const FLOOR = /* glsl */ `
vec3 floorPaint(vec2 p) {
  if (uLook < 0.5) return uGround * 1.4;
  float e = eight(p) - ${(HALF - FOOT).toFixed(3)}, far = length(p);
  vec3 team = p.y < 0.0 ? BLUE_PAINT : ORANGE_PAINT, c;
  if (uLook < 1.5) {
    // a court: half way line, middle circle, and at each end the key and the long shot's arc round the hoop
    vec2 h = vec2(p.x, ${(HALF - HOOP.FROM_WALL * S).toFixed(3)} - abs(p.y));
    float wood = boards(p, 0.55), key = max(abs(h.x) - 5.0, h.y - 13.0), arc = length(h) - 20.0;
    c = uGround * mix(0.72, 1.0, smoothstep(-0.05, 0.05, arc)); // darker wood inside the arc
    c = mix(c, team, 0.88 * smoothstep(0.03, -0.03, key));
    c = mix(c, uSecond * 0.55, 0.85 * smoothstep(0.03, -0.03, far - 7.0));
    c = mix(c, team, 0.88 * smoothstep(0.03, -0.03, far - 2.2));
    c = mix(c, team, 0.88 * smoothstep(-2.55, -2.45, e)); // the edge all round
    float white = max(max(line(far - 7.0, 0.09), line(far - 2.2, 0.07)), max(line(p.y, 0.09), line(arc, 0.1)));
    white = max(white, max(line(key, 0.09), line(length(vec2(h.x, h.y - 13.0)) - 5.0, 0.07)));
    white = max(white, max(line(e + 2.5, 0.09), line(length(h) - ${(HOOP.RADIUS * S).toFixed(3)}, 0.08))); // the last is straight under the hoop
    return mix(c, uMain, white * 0.95) * wood;
  }
  // sand, raked in soft ripples, with a court laid out in blue and orange tape
  float near = clamp(1.0 - fwidth(p.x + p.y) * 1.2, 0.0, 1.0);
  float ripple = sin((p.y + 1.6 * soft(p * 0.22)) * 5.0 + soft(p * 0.7) * 3.0);
  c = uGround * (0.95 + 0.07 * ripple * near + 0.22 * (soft(p * 0.35) - 0.5) + 0.1 * (soft(p * 5.0) - 0.5) * near);
  vec2 q = abs(p) - vec2(${(BX - FOOT).toFixed(3)}, ${(BZ - FOOT).toFixed(3)});
  c *= mix(1.0, 0.82, smoothstep(-3.0, 0.0, max(q.x, q.y)));
  c = mix(c, team, 0.16 * smoothstep(0.2, 0.6, abs(p.y)));
  float tape = max(line(max(q.x, q.y) + 1.6, 0.14), line(abs(p.y) - 8.0, 0.1) * step(q.x, -1.6));
  return mix(c, team * 1.3, tape);
}
vec3 floorLight(vec2 p) {
  if (uLook > 0.5) return vec3(0.0);
  float e = eight(p);
  vec3 team = p.y < 0.0 ? BLUE : ORANGE;
  vec3 c = team * smoothstep(0.3, 1.2, abs(p.y)) * 0.5 * tube(e - ${(HALF - FOOT - 0.35).toFixed(3)}, 0.09); // round the edge
  c += (uMain * 0.09 + uSecond * 0.05) * max(tube(every(p.x, ${((TILES.W * S) / 4).toFixed(4)}), 0.015), tube(every(p.y, ${((TILES.L * S) / 4).toFixed(4)}), 0.015));
  return c + uMain * 0.05 * tube(e - fract(uTime * 0.12) * 40.0, 0.18);
}
`;

// Palm trees and parasols on the sand round the volleyball court: all one mesh, coloured by hand.
function beachThings(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], col: number[] = [];
  let seed = 11;
  const R = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const add = (g: THREE.BufferGeometry, c: number[], shade = 0.35): void => {
    parts.push(g);
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) { const l = 1 - shade + shade * n.getY(i); col.push(c[0] * l, c[1] * l, c[2] * l); }
  };
  const spot = (r: number, x: number, z: number): void => add(new THREE.CircleGeometry(r, 14).rotateX(-Math.PI / 2).translate(x, -0.42, z), [0.36, 0.26, 0.15], 0);
  for (let i = 0; i < 22; i++) {
    const a = ((i + 0.25 + R() * 0.5) / 22) * Math.PI * 2, far = R() * 13, x = Math.cos(a) * (BX + 13 + far), z = Math.sin(a) * (BZ + 13 + far);
    if (i % 4 === 3) {
      // a parasol and a towel
      const c = [[0.8, 0.09, 0.06], [0.85, 0.55, 0.04], [0.04, 0.35, 0.6]][Math.floor(R() * 3)];
      spot(2.6, x, z);
      add(new THREE.CylinderGeometry(0.07, 0.07, 4, 6).translate(x, 1.5, z), [0.8, 0.8, 0.78]);
      for (let k = 0; k < 8; k++) add(new THREE.ConeGeometry(2.7, 1.1, 1, 1, true, (k * Math.PI) / 4, Math.PI / 4).translate(x, 3.6, z), k % 2 ? [0.85, 0.84, 0.8] : c);
      add(new THREE.BoxGeometry(1.4, 0.08, 2.8).rotateY(a).translate(x + 2.4, -0.4, z + 1), c);
      continue;
    }
    const tall = 9 + R() * 6, lean = (R() - 0.5) * 5, lz = (R() - 0.5) * 5;
    const path = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, -0.5, z), new THREE.Vector3(x, tall * 0.55, z), new THREE.Vector3(x + lean, tall, z + lz));
    spot(3.2, x + lean * 0.6, z + lz * 0.6);
    add(new THREE.TubeGeometry(path, 8, 0.27, 6), [0.36, 0.23, 0.12]);
    const leaves = 11, turn = R() * 6;
    for (let k = 0; k < leaves; k++) {
      // a leaf: a long strip that rises, then hangs, wide in the middle and pointed at the end, folded along its spine
      const long = 4.2 + R() * 1.6, up = 0.35 + R() * 0.5, pos: number[] = [], idx: number[] = [], seg = 6;
      for (let q = 0; q <= seg; q++) {
        const t = q / seg, w = 0.75 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)) , lx = t * long * (1 - 0.16 * t), ly = long * (up * t - (up + 0.42) * t * t);
        pos.push(lx, ly - w * 0.45, -w, lx, ly, 0, lx, ly - w * 0.45, w);
        if (q) { const b = q * 3, p = b - 3; idx.push(p, p + 1, b, b, p + 1, b + 1, p + 1, p + 2, b + 1, b + 1, p + 2, b + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.rotateY(turn + (k / leaves) * Math.PI * 2).translate(x + lean, tall, z + lz);
      const v = 0.75 + R() * 0.5;
      add(g, [0.09 * v, 0.3 * v, 0.06 * v], 0.45);
    }
    for (let k = 0; k < 3; k++) add(new THREE.SphereGeometry(0.28, 6, 5).translate(x + lean + Math.cos(k * 2.1) * 0.4, tall - 0.35, z + lz + Math.sin(k * 2.1) * 0.4), [0.2, 0.1, 0.04]);
  }
  const g = mergeSimple(parts);
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

const ORDER: ModeId[] = ['floor', 'hoops', 'volleyball'];

export class ModeArena {
  private root = new THREE.Group();
  private on = false;
  private look: ModeId | null = null;
  private floor: THREE.MeshStandardMaterial;
  private shape: { mesh: THREE.Mesh; eight: THREE.BufferGeometry; four: THREE.BufferGeometry }[]; // the parts that differ between the two shapes
  private beach: THREE.Mesh;
  private day: { color: THREE.Color; intensity: number; env: number } | null = null; // the usual light, to put back

  constructor(game: Game) {
    const shader = (vertexShader: string, fragmentShader: string, more: Partial<THREE.ShaderMaterialParameters> = {}): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({ uniforms: shared, vertexShader, fragmentShader, toneMapped: false, ...more });
    this.floor = new THREE.MeshStandardMaterial({ color: '#000000', roughness: 0.5, metalness: 0, fog: false, envMapIntensity: 0.12 });
    this.floor.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFloor;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = position.xz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vFloor;\n${HEAD}${FLOOR}`)
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = floorPaint(vFloor);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += floorLight(vFloor);');
    };
    this.floor.customProgramCacheKey = () => 'mode-floor';
    const floor = new THREE.Mesh(flat(octagon, FOOT, 0, true), this.floor);
    floor.receiveShadow = true;
    const wall = new THREE.Mesh(walls(octagon), shader(WALL_VERT, WALL_FRAG, { transparent: true, depthWrite: false }));
    wall.renderOrder = 4;
    const light = new THREE.Mesh(tubes(octagon), shader(TUBE_VERT, TUBE_FRAG));
    this.shape = [[floor, flat(rectangle, FOOT, 0, true)], [wall, walls(rectangle)], [light, tubes(rectangle)]].map(([m, four]) => ({ mesh: m as THREE.Mesh, eight: (m as THREE.Mesh).geometry, four: four as THREE.BufferGeometry }));
    const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), shader(SKY_VERT, SKY_FRAG, { side: THREE.BackSide, depthWrite: false, depthFunc: THREE.LessEqualDepth }));
    sky.renderOrder = -10;
    for (const [m, name] of [[floor, 'floor'], [wall, 'wall'], [light, 'light'], [sky, 'sky']] as const) {
      m.name = `arena-${name}`;
      m.frustumCulled = false;
      this.root.add(m);
    }
    this.beach = new THREE.Mesh(beachThings(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false, toneMapped: false }));
    this.beach.name = 'arena-beach';
    this.root.add(this.beach);
    this.root.name = 'mode-arena';
    this.root.visible = false; // (still made ready behind the loading cover: render/warm.ts)
    game.bundle.scene.add(this.root);
  }

  set(game: Game, mode: ModeId): void {
    const look = LOOKS[mode] ?? null;
    if ((look !== null) !== this.on) {
      this.on = this.root.visible = look !== null;
      hideArena(game, 'mode', this.on);
    }
    if (mode === this.look) return;
    this.look = mode;
    const { sun, scene } = game.bundle;
    if (look) {
      this.day ??= { color: sun.color.clone(), intensity: sun.intensity, env: scene.environmentIntensity };
      sun.color.set(look.sun);
      sun.intensity = look.bright;
      scene.environmentIntensity = look.around;
      this.beach.visible = mode === 'volleyball';
      for (const s of this.shape) s.mesh.geometry = mode === 'volleyball' ? s.four : s.eight;
      shared.uAround.value = around(mode === 'volleyball' ? rectangle : octagon);
      this.floor.roughness = mode === 'hoops' ? 0.38 : mode === 'volleyball' ? 1 : 0.5;
      this.floor.envMapIntensity = mode === 'hoops' ? 0.5 : mode === 'volleyball' ? 0.7 : 0.12;
      shared.uLook.value = ORDER.indexOf(mode);
      for (const [u, c] of [[shared.uMain, look.main], [shared.uSecond, look.second], [shared.uLow, look.low], [shared.uHigh, look.high], [shared.uGround, look.floor]] as const) u.value.fromArray(c);
    } else if (this.day) {
      sun.color.copy(this.day.color);
      sun.intensity = this.day.intensity;
      scene.environmentIntensity = this.day.env;
      this.day = null;
    }
  }
  frame(dt: number): void {
    if (this.on) shared.uTime.value = (shared.uTime.value + dt) % 3600;
  }
}
