// Training maps: what one is made of, the maps that come with the game, and the ones made on this device.
//
// A map is only data: where the car and the ball start, and a list of ready-made pieces (ramps, blocks, walls, rings).
// Nothing in it is typed or drawn by hand, so a map from someone else can hold nothing but these numbers and words, and
// checkMap() makes sure of it. The server uses the same check (server/maps.ts).
//
// Lengths are in metres. x runs across the pitch (-40 to 40), y along it (-50 to 50, the orange goal is at +50), z is up.
// Directions are in degrees: 0 looks along +x, 90 looks at the orange goal.

import { type Extra, arenaDistance } from '../sim/arena.ts';
import * as K from '../sim/consts.ts';
import type { Lesson } from './lessons.ts';
import type { Sky } from './skycourses.ts';

// ---- the pieces ----
// size: [length, width, height] in metres for small, medium and large. A ring's three numbers are its inside radius.
// To change how steep a ramp is, change its height.
export const PIECES = {
  ramp: { label: 'Ramp', solid: true, sizes: [[7, 5, 1.8], [11, 8, 3.8], [16, 11, 7]] },
  block: { label: 'Block', solid: true, sizes: [[5, 5, 1.5], [9, 9, 3], [13, 13, 5.5]] },
  wall: { label: 'Wall', solid: true, sizes: [[1, 8, 3], [1, 14, 5], [1, 22, 8]] },
  ring: { label: 'Ring', solid: false, sizes: [[1.6, 1.6, 1.6], [2.4, 2.4, 2.4], [3.4, 3.4, 3.4]] },
} as const;
export type PieceKind = keyof typeof PIECES;
export const PIECE_KINDS = Object.keys(PIECES) as PieceKind[];

export type Piece = { kind: PieceKind; x: number; y: number; z: number; turn: number; size: 0 | 1 | 2; tilt?: number; dims?: readonly [number, number, number] }; // z: its bottom (a ring's: its middle)
// Only the game's own Sky Courses use the last two (checkPiece drops them): tilt leans a ring back, in degrees, and dims
// gives [length, width, height] of its own in place of a size.
export const dimsOf = (p: Piece): readonly [number, number, number] => p.dims ?? PIECES[p.kind].sizes[p.size];
export type TrainingMap = {
  name: string; // from the lists below
  goal: 'score' | 'rings'; // put the ball in the orange goal, or go through every ring
  time: number; // seconds allowed; 0 = no limit
  boost: 'none' | 'normal' | 'unlimited';
  car: { x: number; y: number; turn: number };
  ball: { x: number; y: number; z: number; turn: number; speed: number; lift: number }; // speed along the ground and upwards, metres a second
  pieces: Piece[];
};

export const MOST_PIECES = 24;
export const TIMES = [0, 10, 20, 30, 60];
export const BOOSTS = ['none', 'normal', 'unlimited'] as const;
export const LIMITS = { carX: 37, carY: 47, z: 17, speed: 40, lift: 25, pieceX: 39, pieceY: 49, turn: 15 };

// ---- names: two words and a number, never typed ----
export const MAP_FIRST = ['Sky', 'Turbo', 'Crazy', 'Tiny', 'Giant', 'Twisty', 'Bouncy', 'Secret', 'Frozen', 'Rocket', 'Lunar', 'Desert', 'Hidden', 'Double', 'Flying', 'Speedy', 'Tricky', 'Mega', 'Steep', 'Golden'];
export const MAP_SECOND = ['Ramps', 'Rings', 'Canyon', 'Towers', 'Jump', 'Course', 'Maze', 'Bridge', 'Launch', 'Shot', 'Drop', 'Climb', 'Loop', 'Valley', 'Castle', 'Dash', 'Garden', 'Tunnel', 'Summit', 'Factory'];
export type MapName = { first: number; second: number; number: number }; // places in the lists; number 0: none
export const mapNameText = (n: MapName): string => `${MAP_FIRST[n.first]} ${MAP_SECOND[n.second]}${n.number ? ` ${n.number}` : ''}`;
export function readMapName(text: unknown): MapName | null {
  const m = typeof text === 'string' ? /^([A-Za-z]+) ([A-Za-z]+)(?: ([1-9]\d?))?$/.exec(text) : null;
  if (!m) return null;
  const n = { first: MAP_FIRST.indexOf(m[1]), second: MAP_SECOND.indexOf(m[2]), number: Number(m[3] ?? 0) };
  return n.first >= 0 && n.second >= 0 ? n : null;
}

// ---- making anything safe ----
const num = (v: unknown, lo: number, hi: number, step: number, or: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : or;
  return Math.round(Math.max(lo, Math.min(hi, n)) / step) * step;
};
const turn = (v: unknown, or = 90): number => ((num(v, -3600, 3600, LIMITS.turn, or) % 360) + 360) % 360;
// Keep a spot inside the pitch, whose corners are cut off.
const CUT = (K.ARENA.halfX + K.ARENA.halfY - K.ARENA.cornerCut) / 2; // metres: |x| + |y| on a corner wall
export function inside(x: unknown, y: unknown, room: number): { x: number; y: number } {
  let px = num(x, -40 + room, 40 - room, 0.5, 0), py = num(y, -50 + room, 50 - room, 0.5, 0);
  const over = Math.abs(px) + Math.abs(py) - (CUT - room * Math.SQRT2);
  if (over > 0) {
    const back = Math.ceil(over) / 2;
    px -= Math.sign(px) * Math.min(Math.abs(px), back);
    py -= Math.sign(py) * Math.min(Math.abs(py), back);
  }
  return { x: px, y: py };
}
export function checkPiece(v: unknown): Piece | null {
  if (!v || typeof v !== 'object') return null;
  const p = v as Record<string, unknown>;
  if (typeof p.kind !== 'string' || !Object.hasOwn(PIECES, p.kind)) return null;
  const kind = p.kind as PieceKind;
  const size = (p.size === 0 || p.size === 2 ? p.size : 1) as 0 | 1 | 2;
  return { kind, ...inside(p.x, p.y, 1), z: num(p.z, kind === 'ring' ? 1 : 0, LIMITS.z, 0.5, 0), turn: turn(p.turn), size };
}
// Any value at all, made into a map that can be played, or null if it is not one.
export function checkMap(v: unknown): TrainingMap | null {
  if (!v || typeof v !== 'object') return null;
  const m = v as Record<string, unknown>;
  const name = readMapName(m.name);
  if (!name || !Array.isArray(m.pieces)) return null;
  const car = (m.car && typeof m.car === 'object' ? m.car : {}) as Record<string, unknown>;
  const ball = (m.ball && typeof m.ball === 'object' ? m.ball : {}) as Record<string, unknown>;
  const pieces = m.pieces.slice(0, MOST_PIECES).map(checkPiece).filter((p): p is Piece => p !== null);
  return {
    name: mapNameText(name),
    goal: m.goal === 'rings' ? 'rings' : 'score',
    time: TIMES.includes(m.time as number) ? m.time as number : 0,
    boost: BOOSTS.find((b) => b === m.boost) ?? 'normal',
    car: { ...inside(car.x, car.y, 3), turn: turn(car.turn) },
    ball: { ...inside(ball.x, ball.y, 3), z: num(ball.z, 0, LIMITS.z, 0.5, 0), turn: turn(ball.turn), speed: num(ball.speed, 0, LIMITS.speed, 1, 0), lift: num(ball.lift, 0, LIMITS.lift, 1, 0) },
    pieces,
  };
}
// Why a map can't be finished as it is, or '' when it can.
export const playProblem = (m: TrainingMap): string => (m.goal === 'rings' && !m.pieces.some((p) => p.kind === 'ring') ? 'Add a ring to go through' : '');
export const ringsOf = (m: TrainingMap): Piece[] => (m.goal === 'rings' ? m.pieces.filter((p) => p.kind === 'ring') : []);

// ---- the pieces as something to drive on and bounce off ----
// Every solid piece is a flat outline (seen from the side) with a width. The answer is how far a point is from it, below
// zero inside, just like the pitch's own walls (sim/arena.ts), so the ball, the wheels and the car's body all feel it.
const UNDER = 5; // metres: a piece that stands on the turf goes on below it, so nothing is ever pushed down and out of it
const U = 100 * K.CM; // one metre in the simulation's unit
export function outline(p: Piece, under = UNDER): [number, number][] {
  const [length, , height] = dimsOf(p);
  const h = length / 2, b = p.z > 0 ? 0 : -under;
  if (p.kind === 'ramp') return [[-h + (b * length) / height, b], [h, b], [h, height]];
  return [[-h, b], [h, b], [h, height], [-h, height]];
}
type Prism = { x: number; y: number; z: number; cos: number; sin: number; half: number; pts: number[]; reach: number };
export function mapSolids(m: TrainingMap): Extra | null {
  const list: Prism[] = m.pieces.filter((p) => PIECES[p.kind].solid).map((p) => {
    const pts = outline(p).flat().map((v) => v * U);
    const half = (dimsOf(p)[1] / 2) * U;
    let reach = 0;
    for (let i = 0; i < pts.length; i += 2) reach = Math.max(reach, Math.hypot(pts[i], pts[i + 1], half));
    const a = (p.turn * Math.PI) / 180;
    return { x: p.x * U, y: p.y * U, z: p.z * U, cos: Math.cos(a), sin: Math.sin(a), half, pts, reach };
  });
  if (!list.length) return null;
  return (x, y, z) => {
    let best = Infinity;
    for (const s of list) {
      const dx = x - s.x, dy = y - s.y, lz = z - s.z;
      // too far away to be the nearest: skip the exact sum
      const far = Math.sqrt(dx * dx + dy * dy + lz * lz) - s.reach;
      if (far >= best) continue;
      const lx = dx * s.cos + dy * s.sin, side = Math.abs(dy * s.cos - dx * s.sin) - s.half;
      // distance to the outline (corners in turn, anticlockwise)
      let d2 = Infinity, out = -Infinity;
      const q = s.pts, n = q.length;
      for (let i = 0; i < n; i += 2) {
        const ax = q[i], az = q[i + 1], j = (i + 2) % n;
        const ex = q[j] - ax, ez = q[j + 1] - az, wx = lx - ax, wz = lz - az;
        const t = Math.max(0, Math.min(1, (wx * ex + wz * ez) / (ex * ex + ez * ez)));
        const px = wx - ex * t, pz = wz - ez * t;
        d2 = Math.min(d2, px * px + pz * pz);
        out = Math.max(out, (wx * ez - wz * ex) / Math.sqrt(ex * ex + ez * ez)); // above zero: outside this edge
      }
      const flat = out > 0 ? Math.sqrt(d2) : out;
      const d = flat > 0 && side > 0 ? Math.sqrt(flat * flat + side * side) : Math.max(flat, side);
      if (d < best) best = d;
    }
    return best;
  };
}
// The lowest height (simulation units) from z upwards with this much room all round: a car set down on a block starts on top of it.
export function clearHeight(x: number, y: number, z: number, room: number): number {
  let h = z;
  for (let i = 0; i < 400 && arenaDistance(x, y, h) < room; i++) h += 0.1;
  return h;
}

// ---- the maps that come with the game ----
// To add one, copy a block and change its numbers (or make it in the map maker, then ask for it to be moved here).
export type GameMap = { id: string; title: string; map: TrainingMap; lesson?: Lesson; sky?: Sky }; // lesson: only on the Aerial Lessons (lessons.ts); sky: only on the Sky Courses (skycourses.ts)
const game = (id: string, title: string, map: Omit<TrainingMap, 'name'>): GameMap => ({ id, title, map: { ...map, name: 'Sky Course' } });
const NO_BALL = { x: 0, y: 0, z: 0, turn: 90, speed: 0, lift: 0 };
export const GAME_MAPS: GameMap[] = [
  // straight down the pitch: off three ramps, each a bit bigger, through the ring beyond
  game('ramp-run', 'Ramp Run', {
    goal: 'rings', time: 30, boost: 'unlimited', car: { x: 0, y: -46, turn: 90 }, ball: NO_BALL,
    pieces: [
      { kind: 'ramp', x: 0, y: -30, z: 0, turn: 90, size: 0 }, { kind: 'ring', x: 0, y: -17, z: 3.5, turn: 90, size: 2 },
      { kind: 'ramp', x: 0, y: 0, z: 0, turn: 90, size: 1 }, { kind: 'ring', x: 0, y: 17, z: 6, turn: 90, size: 2 },
    ],
  }),
  // left and right between the blocks, with only the boost on the pitch
  game('block-dash', 'Block Dash', {
    goal: 'rings', time: 30, boost: 'normal', car: { x: 0, y: -44, turn: 90 }, ball: NO_BALL,
    pieces: [
      { kind: 'block', x: 0, y: -28, z: 0, turn: 0, size: 1 }, { kind: 'ring', x: 10, y: -28, z: 1.5, turn: 90, size: 2 },
      { kind: 'block', x: 8, y: -8, z: 0, turn: 45, size: 1 }, { kind: 'ring', x: -4, y: -8, z: 1.5, turn: 90, size: 2 },
      { kind: 'block', x: -6, y: 12, z: 0, turn: 0, size: 1 }, { kind: 'ring', x: 6, y: 12, z: 1.5, turn: 90, size: 2 },
      { kind: 'block', x: 8, y: 32, z: 0, turn: 45, size: 1 }, { kind: 'ring', x: -4, y: 32, z: 1.5, turn: 90, size: 1 },
    ],
  }),
  // fly up through the air, ring after ring
  game('sky-ladder', 'Sky Ladder', {
    goal: 'rings', time: 30, boost: 'unlimited', car: { x: 0, y: -40, turn: 90 }, ball: NO_BALL,
    pieces: [
      { kind: 'ring', x: 0, y: -22, z: 4, turn: 90, size: 2 }, { kind: 'ring', x: 0, y: -4, z: 8, turn: 90, size: 2 },
      { kind: 'ring', x: 0, y: 14, z: 11.5, turn: 90, size: 2 }, { kind: 'ring', x: 0, y: 32, z: 13, turn: 90, size: 2 },
    ],
  }),
  // the ball rolls up the side wall: follow it and knock it at the goal
  game('off-the-wall', 'Off the Wall', {
    goal: 'score', time: 20, boost: 'unlimited', car: { x: 10, y: 0, turn: 30 }, ball: { x: 22, y: 8, z: 0, turn: 30, speed: 14, lift: 0 }, pieces: [],
  }),
  // a wall stands in front of the goal
  game('over-the-top', 'Over the Top', {
    goal: 'score', time: 30, boost: 'normal', car: { x: 0, y: -14, turn: 90 }, ball: { x: 0, y: 4, z: 0, turn: 90, speed: 3, lift: 12 },
    pieces: [{ kind: 'wall', x: 0, y: 34, z: 0, turn: 90, size: 0 }],
  }),
  // the ball comes across, high in front of the goal
  game('high-cross', 'High Cross', {
    goal: 'score', time: 10, boost: 'unlimited', car: { x: 0, y: 8, turn: 90 }, ball: { x: 26, y: 30, z: 3, turn: 180, speed: 12, lift: 11 }, pieces: [],
  }),
];

// ---- the player's own maps, kept on this device only ----
export type OwnMap = { id: string; map: TrainingMap; shared?: string }; // shared: its id in Community Maps
export const MOST_OWN = 20;
const OWN = 'kickoff.maps.1', BEST = 'kickoff.map.best.1', KEY = 'kickoff.map.key.1';
const read = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
const write = (key: string, v: unknown): void => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* a private window keeps nothing */ } };
const code = (n: number): string => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
let own: OwnMap[] | null = null;
export function ownMaps(): OwnMap[] {
  if (own) return own;
  own = [];
  const saved = read(OWN);
  if (Array.isArray(saved)) {
    for (const v of saved.slice(0, MOST_OWN) as Record<string, unknown>[]) {
      const map = checkMap(v?.map);
      if (map && typeof v.id === 'string') own.push({ id: v.id, map, ...(typeof v.shared === 'string' ? { shared: v.shared } : {}) });
    }
  }
  return own;
}
export const saveOwn = (): void => write(OWN, ownMaps());
export function newMap(): OwnMap {
  const any = (n: number): number => Math.floor(Math.random() * n);
  const map: TrainingMap = {
    name: mapNameText({ first: any(MAP_FIRST.length), second: any(MAP_SECOND.length), number: 0 }), goal: 'score', time: 0, boost: 'unlimited',
    car: { x: 0, y: -20, turn: 90 }, ball: { ...NO_BALL }, pieces: [],
  };
  const o = { id: `own-${code(6)}`, map };
  ownMaps().push(o);
  saveOwn();
  return o;
}
export function deleteOwn(id: string): void {
  own = ownMaps().filter((o) => o.id !== id);
  saveOwn();
  setBest(id, 0);
}
// the best time for each map, in seconds
const bests = (): Record<string, number> => { const b = read(BEST); return b && typeof b === 'object' && !Array.isArray(b) ? b as Record<string, number> : {}; };
export const bestOf = (id: string): number => { const n = bests()[id]; return typeof n === 'number' && n > 0 ? n : 0; };
export function setBest(id: string, seconds: number): void {
  const b = bests();
  if (seconds > 0) b[id] = seconds; else delete b[id];
  write(BEST, b);
}
// A secret made on this device: it shows the server that a published map is this player's own, so only they can change it.
let key = '';
export function mapKey(): string {
  if (key) return key;
  const saved = read(KEY);
  key = typeof saved === 'string' && /^[0-9a-f]{32}$/.test(saved) ? saved : code(16);
  write(KEY, key);
  return key;
}
export const timeText = (s: number): string => s.toFixed(2);
