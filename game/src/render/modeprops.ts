// What each game mode adds to the arena (sim/modes.ts has the list, sim/play.ts the rules and sizes): the hoops, the
// volleyball net and beach ball, and Floor Break's tiles. The arena those three are played in is in modearenas.ts. Looks only.
// It is all made once at the start and hidden, so choosing a mode never makes the picture stop, and only the mode
// being played is drawn.
// Metres here, as in all drawing: x across, y up, z from goal to goal.

import * as THREE from 'three';
import type { Subsystem } from '../game/systems.ts';
import type { Game } from '../game/game.ts';
import type { MatchEvent } from '../game/match.ts';
import { BEACH, OCTAGON } from '../sim/consts.ts';
import type { ModeId } from '../sim/modes.ts';
import { HOOP, NET, TILES, TILE_COUNT, isTile, tileCentre, tileTeam } from '../sim/play.ts';
import { BRIGHT_LIN, mergeSimple } from './arenaMesh.ts';
import { beachBall } from './ball.ts';
import { ModeArena } from './modearenas.ts';

const S = 0.5; // metres in a simulation unit
const HX = BEACH.halfX * S, HZ = OCTAGON.half * S; // the beach court's side walls, and the eight-sided arena's end walls (modearenas.ts)
type RGB = readonly number[];
// The end of the pitch a team attacks: blue scores at +z, so what stands there is orange, like the goal it replaces.
const ends: { side: number; color: RGB }[] = [{ side: -1, color: [0.03, 0.17, 0.8] }, { side: 1, color: [0.95, 0.24, 0.02] }]; // the hoops: blue's end, orange's end
const WHITE: RGB = [0.76, 0.76, 0.74];

function paint(g: THREE.BufferGeometry, c: RGB): THREE.BufferGeometry {
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function join(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeSimple(list);
  g.setAttribute('color', new THREE.Float32BufferAttribute(list.flatMap((p) => Array.from(p.attributes.color.array)), 3));
  return g;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: RGB): THREE.BufferGeometry => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);

function picture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, color = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d') as CanvasRenderingContext2D);
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
// the same "random" numbers every time, so the cracks look alike on every computer
function dice(seed: number): () => number {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
}

// ---- Hoops ----
const HOOP_Z = HZ - HOOP.FROM_WALL * S, HOOP_Y = HOOP.HEIGHT * S, HOOP_R = HOOP.RADIUS * S;
function hoopRims(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const { side, color } of ends) {
    parts.push(paint(new THREE.TorusGeometry(HOOP_R, HOOP.RIM * S, 10, 56).rotateX(Math.PI / 2).translate(0, HOOP_Y, side * HOOP_Z), color));
    // the target on the wall above it
    const w = HOOP.BOARD_W * S, lo = HOOP_Y + 0.7, hi = HOOP_Y + HOOP.BOARD_H * S, z = side * (HZ - 0.24), t = 0.16;
    // flat and only seen from the court, like the walls: a camera behind a car driving on the board looks straight through it
    const flat = (fw: number, fh: number, x: number, y: number, fz: number, c: RGB): void => {
      parts.push(paint(new THREE.PlaneGeometry(fw, fh).rotateY(side > 0 ? Math.PI : 0).translate(x, y, fz), c));
    };
    flat(w * 2 + 0.9, hi - lo + 0.9, 0, (lo + hi) / 2, side * (HZ - 0.11), WHITE); // the backboard
    for (const x of [-w, w]) flat(t, hi - lo + t, x, (lo + hi) / 2, z, color);
    for (const y of [lo, hi]) flat(w * 2, t, 0, y, z, color);
    // two arms holding the rim
    for (const x of [-1, 1]) parts.push(box(0.2, 0.2, HOOP.FROM_WALL * S * 0.5, x * HOOP_R * 0.86, HOOP_Y, side * (HZ - HOOP.FROM_WALL * S * 0.25), WHITE.map((c) => c * 0.35)));
  }
  return join(parts);
}
// *** YOUR SPOT: the basket's bars ***
const BAR_WIDTH = 5; // how thick the white bars are, in centimetres
const BAR_COUNT = 16; // how many go round each basket

// The basket under each rim (HOOP.BASKET): see-through sides and floor, so the ball can be watched dropping in, and
// solid bars and a ring round the floor, so nobody misses that it is there.
const BASKET_D = HOOP.BASKET * S, BASKET_R = HOOP_R * HOOP.BASKET_FLOOR;
function hoopBaskets(bars: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const { side, color } of ends) {
    const put = (g: THREE.BufferGeometry, c: RGB): void => { parts.push(paint(g.translate(0, HOOP_Y, side * HOOP_Z), c)); };
    if (!bars) {
      put(new THREE.CylinderGeometry(HOOP_R, BASKET_R, BASKET_D, 40, 1, true).translate(0, -BASKET_D / 2, 0), color);
      if (BASKET_D < HOOP_Y - 0.1) put(new THREE.CircleGeometry(BASKET_R, 40).rotateX(-Math.PI / 2).translate(0, -BASKET_D, 0), color);
      continue;
    }
    put(new THREE.TorusGeometry(BASKET_R, 0.09, 8, 48).rotateX(Math.PI / 2).translate(0, Math.max(-BASKET_D, 0.05 - HOOP_Y), 0), color); // one that reaches the ground stands on it
    const lean = HOOP_R - BASKET_R, long = Math.hypot(lean, BASKET_D);
    for (let i = 0; i < BAR_COUNT; i++) {
      put(new THREE.CylinderGeometry(BAR_WIDTH / 200, BAR_WIDTH / 200, long, 6).rotateZ(-Math.atan2(lean, BASKET_D)).translate((HOOP_R + BASKET_R) / 2, -BASKET_D / 2, 0).rotateY((i / BAR_COUNT) * Math.PI * 2), WHITE);
    }
  }
  return join(parts);
}
// a net's string pattern, drawn once and repeated: white where there is string
const strings = (): THREE.CanvasTexture => picture(64, 64, (g) => {
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.lineCap = 'square';
  g.beginPath(); g.moveTo(0, 32); g.lineTo(32, 0); g.lineTo(64, 32); g.lineTo(32, 64); g.closePath(); g.stroke();
});
const NET_DROP = 2.3;
function hoopNet(side: number, color: RGB): THREE.BufferGeometry {
  // hangs from y = 0, so that it can be stretched when a ball drops through
  const g = new THREE.CylinderGeometry(HOOP_R - 0.05, HOOP_R * 0.62, NET_DROP, 40, 4, true).translate(0, -NET_DROP / 2, side * HOOP_Z);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 30, uv.getY(i) * 3);
  return paint(g, color.map((c) => 0.45 + c * 0.2));
}

// ---- Volleyball ----
const TAPE: RGB = [0.95, 0.62, 0.04]; // the bands along the top and bottom of the net
const NET_Y = NET.HEIGHT * S, NET_LOW = 0.5;
function netFrame(): THREE.BufferGeometry {
  const parts = [
    box(HX * 2, 0.16, 0.14, 0, NET_Y - 0.08, 0, TAPE),
    box(HX * 2, 0.07, 0.08, 0, NET_LOW, 0, TAPE),
  ];
  for (const x of [-1, 1]) parts.push(paint(new THREE.CylinderGeometry(0.16, 0.2, NET_Y + 0.5, 12).translate(x * (HX - 1.5), (NET_Y + 0.5) / 2, 0), [0.3, 0.32, 0.36]));
  return join(parts);
}
function netStrings(): THREE.BufferGeometry {
  const h = NET_Y - NET_LOW, g = new THREE.PlaneGeometry(HX * 2, h).translate(0, NET_LOW + h / 2, 0);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 62, uv.getY(i) * 4);
  return paint(g, [0.03, 0.05, 0.1]);
}

// ---- Floor Break: one flat square a tile, all in one draw. The shader draws a thin frame on a whole tile, glowing
// cracks on a cracked one, and on an open one the inside of a hole, worked out from where the camera is ----
const TILE_VERT = /* glsl */ `
attribute vec4 aTile; // state, team, a number of its own, when it last changed
varying vec2 vP;
varying vec3 vEye;
varying vec4 vTile;
#include <common>
void main() {
  vP = position.xz;
  vTile = aTile;
  vec4 w = instanceMatrix * vec4(position, 1.0);
  vEye = w.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const TILE_FRAG = /* glsl */ `
uniform sampler2D uCracks;
uniform float uTime;
uniform vec3 uBlue;
uniform vec3 uOrange;
varying vec2 vP;
varying vec3 vEye;
varying vec4 vTile;
const vec2 HALF = vec2(${(TILES.W * S / 2).toFixed(4)}, ${(TILES.L * S / 2).toFixed(4)});
const float DEEP = 2.4;
void main() {
  vec3 team = mix(uBlue, uOrange, vTile.y);
  vec2 edge = HALF - abs(vP);
  float e = min(edge.x, edge.y);
  float aa = max(fwidth(e), 0.004);
  float frame = 1.0 - smoothstep(0.05, 0.05 + aa, e);
  float fresh = exp(-max(uTime - vTile.w, 0.0) * 3.0);
  vec4 c;
  if (vTile.x > 1.5) {
    // the hole: where this line of sight meets its walls or its bottom
    vec3 d = normalize(vEye);
    vec2 t2 = (sign(d.xz) * HALF - vP) / (d.xz + sign(d.xz) * 1e-5 + 1e-9);
    float t = min(min(t2.x, t2.y), DEEP / max(-d.y, 1e-3));
    float down = clamp(-d.y * t / DEEP, 0.0, 1.0);
    vec3 col = mix(team * 0.3, vec3(0.004, 0.005, 0.008), sqrt(down));
    c = vec4(mix(col, team * (1.0 + fresh * 2.0), 1.0 - smoothstep(0.12, 0.12 + aa, e)), 1.0);
  } else if (vTile.x > 0.5) {
    vec2 u = vP / (HALF * 2.0) + 0.5;
    if (vTile.z > 0.5) u = u.yx;
    if (fract(vTile.z * 2.0) > 0.5) u.x = 1.0 - u.x;
    float k = texture2D(uCracks, u).r;
    float a = max(max(k, 0.42), frame);
    c = vec4(mix(vec3(0.012, 0.014, 0.02), team * (1.0 + fresh * 3.0), max(k * k, frame * 0.8)), a);
  } else {
    c = vec4(team * 0.35, frame * 0.5);
  }
  gl_FragColor = linearToOutputTexel(c);
}
`;
const cracks = (): THREE.CanvasTexture => picture(512, 512, (g) => {
  const R = dice(7);
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
  const crack = (x: number, y: number, a: number, w: number, left: number): void => {
    while (left > 0 && w > 1) {
      const l = 22 + R() * 34, nx = x + Math.cos(a) * l, ny = y + Math.sin(a) * l;
      g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
      if (R() < 0.4) crack(nx, ny, a + (R() < 0.5 ? -1 : 1) * (0.6 + R() * 0.6), w * 0.65, left * 0.5);
      x = nx; y = ny; a += (R() - 0.5) * 0.9; w *= 0.93; left -= l;
    }
  };
  for (let i = 0; i < 9; i++) crack(256, 256, (i / 9) * Math.PI * 2 + R() * 0.5, 11, 330);
}, false);

class Tiles {
  readonly mesh: THREE.InstancedMesh;
  private ids: number[] = [];
  private data: THREE.InstancedBufferAttribute;
  private mat: THREE.ShaderMaterial;
  constructor() {
    for (let t = 0; t < TILE_COUNT; t++) if (isTile[t]) this.ids.push(t);
    const g = new THREE.PlaneGeometry(TILES.W * S, TILES.L * S).rotateX(-Math.PI / 2);
    g.deleteAttribute('normal'); g.deleteAttribute('uv');
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(this.ids.length * 4), 4);
    this.data.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aTile', this.data);
    const [b, o] = BRIGHT_LIN;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uCracks: { value: cracks() }, uTime: { value: 0 }, uBlue: { value: new THREE.Vector3(...b) }, uOrange: { value: new THREE.Vector3(...o) } },
      vertexShader: TILE_VERT, fragmentShader: TILE_FRAG,
      transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(g, this.mat, this.ids.length);
    const m = new THREE.Matrix4(), R = dice(3);
    this.ids.forEach((t, i) => {
      const c = tileCentre(t);
      this.mesh.setMatrixAt(i, m.makeTranslation(c.x * S, 0.012, c.y * S));
      this.data.setXYZW(i, 0, tileTeam(t), R(), -100);
    });
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1; // on the grass, under the skid marks' lights, the ball's ring and everything else
  }
  show(tiles: Uint8Array, dt: number): void {
    const now = (this.mat.uniforms.uTime.value += dt), a = this.data.array as Float32Array;
    let changed = false;
    for (let i = 0; i < this.ids.length; i++) {
      const v = tiles[this.ids[i]] ?? 0, k = i * 4;
      if (a[k] === v) continue;
      a[k + 3] = v > a[k] ? now : -100;
      a[k] = v;
      changed = true;
    }
    if (changed) this.data.needsUpdate = true;
  }
}

export class ModeProps implements Subsystem {
  private groups: Partial<Record<ModeId, THREE.Object3D[]>> = {};
  private all: THREE.Object3D[] = [];
  private shown: ModeId | null = null;
  private arena: ModeArena | null = null;
  private tiles = new Tiles();
  private nets: THREE.Mesh[] = [];
  private balls: THREE.Material[] = []; // the usual ball's look, and the beach ball's
  private swish = [9, 9]; // seconds since a ball dropped through each hoop

  init(game: Game): void {
    const B = game.bundle, root = new THREE.Group();
    root.name = 'modes';
    const lights = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const net = new THREE.MeshBasicMaterial({ map: strings(), vertexColors: true, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
    this.arena = new ModeArena(game);
    this.nets = ends.map((e) => { const m = new THREE.Mesh(hoopNet(e.side, e.color), net); m.position.y = HOOP_Y; return m; });
    const rims = new THREE.Mesh(hoopRims(), lights);
    const frame = new THREE.Mesh(netFrame(), lights), mesh = new THREE.Mesh(netStrings(), net);
    for (const m of [...this.nets, mesh]) m.renderOrder = 5;
    this.balls = [B.ball.material as THREE.Material, beachBall()];
    const spare = new THREE.Mesh(new THREE.SphereGeometry(0.01, 4, 3), this.balls[1]); // never seen: so that its look is made ready with the rest
    spare.visible = false;
    root.add(spare);
    let under: THREE.Object3D[] = this.nets; // what hangs from the rims: the nets, or the baskets
    if (HOOP.BASKET > 0) {
      const glass = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.4, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
      const panes = new THREE.Mesh(hoopBaskets(false), glass);
      panes.renderOrder = 5;
      under = [panes, new THREE.Mesh(hoopBaskets(true), lights)];
    }
    this.groups = { hoops: [rims, ...under], volleyball: [frame, mesh], floor: [this.tiles.mesh] };
    this.all = [...new Set(Object.values(this.groups).flat())];
    for (const o of this.all) { o.visible = false; root.add(o); }
    B.scene.add(root);
  }

  onMatchEvent(e: MatchEvent, game: Game): void {
    if (e.type === 'goal' && game.world.rules.mode === 'hoops') this.swish[e.pos.y > 0 ? 1 : 0] = 0;
  }

  onReset(game: Game): void { this.arena?.set(game, game.world.play.mode); }

  frame(game: Game, dt: number): void {
    const play = game.world.play;
    this.arena?.set(game, play.mode);
    this.arena?.frame(dt);
    if (this.shown !== play.mode) {
      this.shown = play.mode;
      const on = this.groups[play.mode] ?? [];
      for (const o of this.all) o.visible = on.includes(o);
      game.bundle.ball.material = this.balls[play.mode === 'volleyball' ? 1 : 0];
    }
    if (play.mode === 'floor') this.tiles.show(play.tiles, dt);
    if (play.mode === 'hoops') {
      this.nets.forEach((n, i) => {
        const t = (this.swish[i] += dt);
        n.scale.y = t > 2 ? 1 : 1 + 0.45 * Math.exp(-t * 2.5) * Math.cos(t * 11 - 0.6);
      });
    }
  }
}
