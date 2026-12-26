// What makes each mode different (modes.ts has the list): the shape of the pitch, what the ball does by itself, and
// how a goal is scored. World asks these functions on every step, and the computer players' forecast of the ball
// (game/bot/predict.ts) asks the same ones, so both always agree.
// Like all of src/sim: no Math.random and no clocks, so every player online works out the same match.
//
// The numbers in capitals are the ones to play with. Lengths are cm and speeds cm a second, turned into the
// simulation's units by CM.

import { type Court, type Distance, arenaDistance, beachDistance, octagonDistance } from './arena.ts';
import * as K from './consts.ts';
import type { ModeId } from './modes.ts';
import type { Rules } from './rules.ts';
import type { V3 } from './vec.ts';

const { CM, DT } = K;
const HY = K.OCTAGON.half; // the end walls of the eight-sided arena

// The arena a mode is played in, when it isn't the usual one.
const OCTAGON: Court = { halfX: K.OCTAGON.half, halfY: K.OCTAGON.half, distance: octagonDistance };
const BEACH: Court = { halfX: K.BEACH.halfX, halfY: K.BEACH.halfY, distance: beachDistance };
export const courtOf = (mode: ModeId): Court | null => (goalsOpen(mode) ? null : mode === 'volleyball' ? BEACH : OCTAGON);

// The ball in each mode: times its normal bounce, its share of gravity (less is floatier), times its normal size, and how
// much the air slows it (its share of speed lost a second).
export const BALL_IN: Record<ModeId, { bounce: number; float: number; weight?: number; size?: number; air?: number }> = {
  soccer: { bounce: 1, float: 1 },
  homing: { bounce: 1, float: 1 },
  hoops: { bounce: 1.15, float: 0.85 },
  // *** YOUR SPOT: the beach ball *** In every line, 1 means "just like the normal ball".
  volleyball: {
    size: 1.6, // 2 is twice as wide, 0.5 is half as wide
    weight: 0.5, // 2 is twice as heavy, 0.5 is half as heavy
    float: 0.6, // how much gravity pulls on it: 0.5 is half as much
    bounce: 1.2,
    air: 0.45, // how much the air slows it down: 0 is not at all
  },
  floor: { bounce: 1.3, float: 0.8 },
};

// ---- A springy ball: hit near the floor in these modes, it pops up into the air, the harder the higher ----
export const POP: Partial<Record<ModeId, { share: number; most: number }>> = {
  hoops: { share: 0.6, most: 950 * CM }, // share: of its speed along the floor
  volleyball: { share: 0.6, most: 650 * CM },
  floor: { share: 0.4, most: 900 * CM },
};

// ---- Homing Ball: a touched ball flies at the other team's goal, faster after every hit. If it misses and meets the end
// wall instead, it turns round and hunts the goal at the other end ----
export const HOMING = {
  START: 2000 * CM, // its speed after the first touch
  FASTER: 250 * CM, // added by every hit after that
  MOST: 6000 * CM,
  PULL: 6000 * CM, // how quickly it gets back to that speed after a bounce
  // *** YOUR SPOT: the curve *** Change one number at a time, save, and play.
  CURVE: 40, // how far to one side of the goal the first shot sets off, in degrees: bigger is a wider swing, 0 is none
  DIP: 0.35, // how much gravity pulls on it: 0 is not at all (it floats), 1 is as much as on everything else
  SMOOTH: 0.5, // how gently a hit turns into the curve, in seconds: 0.1 snaps into it, 1 drifts into it (a faster ball takes less)
  // (Each shot flies along one big circle that ends in the goal. A faster ball sets off further to the side, in step with
  // its speed, so its circle is a smaller, sharper one.)
  CURVE_MOST: 65, // however fast it is: any more and it comes in along the goal line and hits the post
  LANDS: 600 * CM, // it comes down this far before the goal, so that there is a moment to save it
  HEIGHT: 95 * CM, // how high it is by then
  SERVE_Y: 1700 * CM, // where it starts, from the middle: on the side of the team that gets to hit it first
};

// ---- Hoops: the ball has to drop through the other team's hoop from above ----
export const HOOP = {
  HEIGHT: 520 * CM,
  RADIUS: 450 * CM, // to the middle of the rim
  RIM: 14 * CM, // how thick the rim is
  FROM_WALL: 390 * CM, // the hoop's centre from the end wall: less than RADIUS, so a ball running up the wall comes out above it
  // *** YOUR SPOT: the basket ***
  // A solid basket hanging under the rim, so the ball can't come up through the hoop. This is how deep it is, from the
  // rim down to its floor. 0 means there is no basket. The game draws it and makes it solid from these numbers.
  // Two facts that help: the ball is about 180 cm across, and a point counts when its middle drops below the rim.
  BASKET: 520 * CM,
  BASKET_FLOOR: 1.6, // how wide its floor is: 1 is as wide as the rim, 0.5 is half as wide
  BASKET_WALL: 8 * CM, // how thick it is
  // The board above it, painted on the wall: a ball coming back off it goes dead, slides to the middle and drops.
  BOARD_W: 600 * CM, // from the middle to either side
  BOARD_H: 550 * CM, // up from the rim
  SLIDE: 700 * CM, // how fast it slides across
  DEAD: 0, // how quickly it loses its speed (times a second)
};

// *** YOUR SPOT: the Hoops kickoff ***
// This runs once, the moment the countdown says "go". The ball is in the middle of the court, on the floor, and still.
// `vel` is the ball's velocity: how fast it is going, and which way. It has three parts:
//   vel.x is sideways, vel.y is towards the hoops, and vel.z is up and down.
// They are all 0 now. Speeds in this file are written like this: 300 * CM means 300 centimetres a second.
export function hoopsKickoff(vel: V3): void {
  // write your line here
  vel.z = 1000 * CM;
}

// ---- Volleyball: over the net and onto their floor ----
export const NET = {
  HEIGHT: 300 * CM,
  HALF: 15 * CM, // half its thickness
  ROLL_OFF: 300 * CM, // how quickly a ball lying on top of it rolls off
  SERVE_Y: 1250 * CM, // where the serve hangs, from the net
  SERVE_Z: 1200 * CM,
};

// ---- Floor Break: tiles crack, then open, where the attackers make the ball land ----
export const TILES = {
  ACROSS: 10, DEEP: 5, // a side
  W: 740 * CM, L: 740 * CM,
  HARD: 150 * CM, // it must come down at least this fast to do any harm: to the tile it hits and the four beside it
  SMASH: 850 * CM, // and this fast to break the four at the corners too
  SUCK: 2600 * CM, // an open hole draws down a ball that crosses it low, so that it doesn't just skip over
};
export const TILE_COUNT = TILES.ACROSS * TILES.DEEP * 2;
export const WHOLE = 0, CRACKED = 1, OPEN = 2;
// Tiles are numbered across, then up the pitch: row 0 is by the blue goal, the middle line is between rows 4 and 5.
export const tileAt = (x: number, y: number): number => {
  const i = Math.floor(x / TILES.W + TILES.ACROSS / 2), j = Math.floor(y / TILES.L + TILES.DEEP);
  return i < 0 || j < 0 || i >= TILES.ACROSS || j >= TILES.DEEP * 2 ? -1 : j * TILES.ACROSS + i;
};
export const tileCentre = (t: number): { x: number; y: number } => ({ x: ((t % TILES.ACROSS) + 0.5 - TILES.ACROSS / 2) * TILES.W, y: (Math.floor(t / TILES.ACROSS) + 0.5 - TILES.DEEP) * TILES.L });
export const tileTeam = (t: number): 0 | 1 => (t < TILE_COUNT / 2 ? 0 : 1);
// the ones the octagon's slanting walls cut into are not tiles at all: that floor never breaks
export const isTile: boolean[] = Array.from({ length: TILE_COUNT }, (_, t) => {
  const c = tileCentre(t), r = K.ARENA.filletFloor;
  return [-1, 1].every((a) => [-1, 1].every((b) => octagonDistance(c.x + (a * TILES.W) / 2, c.y + (b * TILES.L) / 2, r) >= r - 1e-9));
});

// What a mode remembers from step to step. Saved with the world (state.ts) and sent online (net/wire.ts).
export type Play = {
  mode: ModeId;
  chaser: -1 | 0 | 1; // Homing Ball: the team the ball is flying for
  rally: number; //      and how many times it has been hit since the first touch
  eased: number; //      and how far it has come from the hit into its curve: 0 just hit, 1 all the way
  armed: boolean; // Floor Break: touched since it last broke something
  popped: boolean; // touched in this very step, in the modes that ask (never true between steps, so it is not saved)
  tiles: Uint8Array; //  and each tile's state
  ball: Distance; // the pitch as the ball meets it
  car: (team: 0 | 1) => Distance; // and as a car's body does
};

// ---- the pitch in each mode ----
const hoopY = HY - HOOP.FROM_WALL;
function hoopsDistance(x: number, y: number, z: number): number {
  const d = octagonDistance(x, y, z);
  const a = Math.sqrt(x * x + (Math.abs(y) - hoopY) ** 2) - HOOP.RADIUS;
  const rim = Math.sqrt(a * a + (z - HOOP.HEIGHT) ** 2) - HOOP.RIM;
  const near = rim < d ? rim : d;
  return HOOP.BASKET > 0 ? Math.min(near, basketDistance(a, z - HOOP.HEIGHT)) : near;
}
// The basket, cut down the middle: a sloping side from the rim to the floor, then the floor. `a` is how far out from the
// rim, and `h` how far above it.
function basketDistance(a: number, h: number): number {
  const inX = -HOOP.RADIUS * (1 - HOOP.BASKET_FLOOR), inY = -HOOP.BASKET; // from the rim to the floor's edge
  const t = Math.max(0, Math.min(1, (a * inX + h * inY) / (inX * inX + inY * inY)));
  const side = Math.sqrt((a - inX * t) ** 2 + (h - inY * t) ** 2);
  const out = Math.max(0, a - inX), floor = Math.sqrt(out * out + (h - inY) ** 2);
  return Math.min(side, floor) - HOOP.BASKET_WALL;
}
function netDistance(x: number, y: number, z: number): number {
  const d = beachDistance(x, y, z);
  const a = Math.abs(y) - NET.HALF, b = z - NET.HEIGHT;
  const net = b <= 0 ? a : a <= 0 ? b : Math.sqrt(a * a + b * b);
  return net < d ? net : d;
}
// Volleyball's cars stay on their own side, however high they fly.
const ownSide: Distance[] = [-1, 1].map((s) => (x: number, y: number, z: number) => Math.min(beachDistance(x, y, z), s * y - NET.HALF));
// The floor with holes in it: how far the nearest closed part is.
function floorBelow(tiles: Uint8Array, x: number, y: number, z: number): number {
  const t = tileAt(x, y);
  const here = t >= 0 && tiles[t] === OPEN;
  if (z >= 0 && !here) return z;
  const u = x / TILES.W + TILES.ACROSS / 2, v = y / TILES.L + TILES.DEEP;
  const i = Math.floor(u), j = Math.floor(v);
  let near = 1e9; // squared, sideways to the nearest tile of the other kind (open when this one is closed)
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      if (di === 0 && dj === 0) continue;
      const a = i + di, b = j + dj;
      const open = a >= 0 && b >= 0 && a < TILES.ACROSS && b < TILES.DEEP * 2 && tiles[b * TILES.ACROSS + a] === OPEN;
      if (open === here) continue;
      const dx = di === 0 ? 0 : (di > 0 ? i + 1 - u : u - i) * TILES.W;
      const dy = dj === 0 ? 0 : (dj > 0 ? j + 1 - v : v - j) * TILES.L;
      near = Math.min(near, dx * dx + dy * dy);
    }
  }
  if (!here) return Math.max(z, -Math.sqrt(near)); // inside the floor: out by the shorter way
  if (near > 1e8) return TILES.W; // open all round
  return z > 0 ? Math.sqrt(near + z * z) : Math.sqrt(near);
}

export function makePlay(mode: ModeId): Play {
  const tiles = new Uint8Array(mode === 'floor' ? TILE_COUNT : 0);
  const closed = (): Distance => octagonDistance;
  const open = (): Distance => arenaDistance;
  const p: Play = { mode, chaser: -1, rally: 0, eased: 1, armed: false, popped: false, tiles, ball: arenaDistance, car: open };
  if (mode === 'hoops') { p.ball = hoopsDistance; p.car = closed; }
  if (mode === 'volleyball') { p.ball = netDistance; p.car = (team) => ownSide[team]; }
  if (mode === 'floor') { p.ball = (x, y, z) => octagonDistance(x, y, z, floorBelow(tiles, x, y, z)); p.car = closed; }
  return p;
}
export const goalsOpen = (mode: ModeId): boolean => mode === 'soccer' || mode === 'homing';

// Everything as it is at a kickoff.
export function resetPlay(p: Play): void {
  p.chaser = -1;
  p.rally = 0;
  p.eased = 1;
  p.armed = false;
  p.popped = false;
  p.tiles.fill(WHOLE);
}

// ---- what happens to the ball ----
// A car of `team` touched it. `fresh`: nobody had touched it for a moment (not the same push, nor two cars fighting over it).
export function touchPlay(p: Play, team: 0 | 1, fresh: boolean): void {
  if (p.mode === 'homing') {
    if (p.chaser >= 0 && fresh) p.rally++;
    if (fresh || p.chaser !== team) p.eased = 0;
    p.chaser = team;
  }
  if (p.mode === 'floor' && fresh) p.armed = true;
  if (fresh && POP[p.mode]) p.popped = true;
}

// Each step, after the ball has moved: what this mode adds to its speed.
export function pullBall(p: Play, rules: Rules, pos: V3, vel: V3): void {
  if (rules.ballFloat !== 1) vel.z -= rules.gravity * (1 - rules.ballFloat) * DT;
  if (rules.ballAir > 0) { const k = 1 - rules.ballAir * DT; vel.x *= k; vel.y *= k; vel.z *= k; }
  if (p.popped) {
    p.popped = false;
    const pop = POP[p.mode];
    if (pop && pos.z < rules.ballRadius * 2.2) vel.z = Math.max(vel.z, Math.min(pop.most, Math.sqrt(vel.x * vel.x + vel.y * vel.y) * pop.share));
  }
  // a ball can't balance on top of the net: it rolls off to the side it is nearer to
  if (p.mode === 'volleyball' && Math.abs(pos.y) < rules.ballRadius && pos.z > NET.HEIGHT && pos.z < NET.HEIGHT + rules.ballRadius * 1.2) {
    vel.y += (pos.y < 0 ? -1 : 1) * NET.ROLL_OFF * DT;
  }
  if (p.mode === 'floor' && pos.z < rules.ballRadius * 2) {
    const t = tileAt(pos.x, pos.y);
    if (t >= 0 && p.tiles[t] === OPEN) vel.z -= TILES.SUCK * DT;
  }
  if (p.mode === 'hoops') {
    const s = pos.y < 0 ? -1 : 1, out = HY - s * pos.y; // from the end wall
    if (s * vel.y < 0 && out < HOOP.FROM_WALL + HOOP.RADIUS && Math.abs(pos.x) < HOOP.BOARD_W && pos.z > HOOP.HEIGHT && pos.z < HOOP.HEIGHT + HOOP.BOARD_H) {
      vel.x += ((-pos.x / HOOP.BOARD_W) * HOOP.SLIDE - vel.x) * HOOP.DEAD * DT;
      vel.y -= vel.y * HOOP.DEAD * DT;
    }
  }
  if (p.mode !== 'homing' || p.chaser < 0) return;
  // it has come to the end wall and not gone in: now it is after the other goal
  const end = p.chaser === 0 ? 1 : -1;
  if (end * pos.y > K.ARENA.halfY - rules.ballRadius - 25 * CM && end * vel.y <= 0) { p.chaser = p.chaser === 0 ? 1 : 0; p.eased = 0; }
  const s = Math.sqrt(vel.x * vel.x + vel.y * vel.y);
  const tx = -pos.x, ty = (p.chaser === 0 ? 1 : -1) * (K.ARENA.halfY + 200 * CM) - pos.y;
  const far = Math.max(1, Math.sqrt(tx * tx + ty * ty));
  const want = Math.min(HOMING.MOST, HOMING.START + HOMING.FASTER * p.rally, rules.ballMaxSpeed);
  // Just hit, it flies on the way it was hit, and eases into its new speed and its curve: slowly, then quicker, then
  // slowly again. `part` is the share of what is left to change that this step changes.
  let part = 1, sway = 1;
  if (p.eased < 1) {
    const from = p.eased * p.eased * (3 - 2 * p.eased);
    p.eased = Math.min(1, p.eased + (DT / Math.max(DT, HOMING.SMOOTH)) * (want / HOMING.START));
    sway = p.eased * p.eased * (3 - 2 * p.eased);
    part = p.eased < 1 ? (sway - from) / (1 - from) : 1;
  }
  const most = (HOMING.CURVE_MOST * Math.PI) / 180;
  const step = HOMING.PULL * DT;
  const speed = s + Math.max(-step, Math.min(step, (want - s) * part));
  // Along the floor. `goal` is the way to the goal, `way` the way it is going, and `off` the angle between them.
  const goal = Math.atan2(ty, tx);
  let way = s > 0.5 ? Math.atan2(vel.y, vel.x) : goal;
  const off = Math.atan2(Math.sin(goal - way), Math.cos(goal - way));
  // while it eases in, it swings out to at least this far to the side it was hit towards
  const least = Math.min(most, ((HOMING.CURVE * Math.PI) / 180) * (want / HOMING.START));
  const side = Math.abs(off) < 0.02 ? (p.rally % 2 ? 1 : -1) : Math.sign(off);
  if (part < 1 && Math.abs(off) < least) way += (off - side * least) * part;
  else {
    // Exactly one circle leaves this way and passes through the goal. Turning at that circle's rate now, and at every
    // step after, keeps the ball on it: the bend stays the same all the way in. Hit away from the goal, it first comes round.
    if (Math.abs(off) > most) way += (Math.sign(off) * speed * DT * sway) / Math.min(TURN_BACK, far / (2 * Math.sin(most)));
    else way += (2 * Math.sin(off) * speed * DT * sway) / Math.max(far, 6);
  }
  vel.x = Math.cos(way) * speed;
  vel.y = Math.sin(way) * speed;
  // Up and down: thrown just high enough for gravity to bring it down a little before the goal.
  const a = Math.max(-most, Math.min(most, off));
  const along = far * (Math.abs(a) < 0.01 ? 1 : a / Math.sin(a)); // the way still to go, round the circle
  const time = Math.max(0.05, (along * (1 - Math.min(0.95, HOMING.LANDS / far))) / Math.max(speed, 1));
  const up = (HOMING.HEIGHT - pos.z) / time - (rules.gravity * HOMING.DIP * time) / 2;
  vel.z += Math.max(-1, Math.min(1, (up - vel.z) * part));
}
const TURN_BACK = 1500 * CM; // hit away from the goal, it comes round in a circle of this size

// The ball came down on the floor at `speed`, last touched by `team`. Returns the tile it broke, or -1.
export function landBall(p: Play, pos: V3, speed: number, team: 0 | 1): number {
  if (p.mode !== 'floor' || !p.armed || speed < TILES.HARD) return -1;
  const t = tileAt(pos.x, pos.y);
  if (t < 0 || !isTile[t] || tileTeam(t) === team) return -1;
  p.armed = false;
  const hit = (k: number): void => { if (isTile[k] && tileTeam(k) !== team && p.tiles[k] < OPEN) p.tiles[k]++; };
  const i = t % TILES.ACROSS;
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      if (i + di < 0 || i + di >= TILES.ACROSS || (di !== 0 && dj !== 0 && speed < TILES.SMASH)) continue;
      const k = t + dj * TILES.ACROSS + di;
      if (k >= 0 && k < TILE_COUNT) hit(k);
    }
  }
  return t;
}

// The team that has just scored as the ball went from height `z0` to `pos`, or -1.
export function scoredBy(p: Play, rules: Rules, z0: number, pos: V3): -1 | 0 | 1 {
  switch (p.mode) {
    case 'hoops':
      if (z0 > HOOP.HEIGHT && pos.z <= HOOP.HEIGHT && Math.sqrt(pos.x * pos.x + (Math.abs(pos.y) - hoopY) ** 2) < HOOP.RADIUS) return pos.y > 0 ? 0 : 1;
      return -1;
    case 'volleyball': return pos.z < rules.ballRadius + K.ARENA.margin + 0.06 ? (pos.y > 0 ? 0 : 1) : -1;
    case 'floor': return pos.z < -rules.ballRadius ? (pos.y > 0 ? 0 : 1) : -1;
    default: return Math.abs(pos.y) > K.ARENA.halfY + K.GOAL_SCORE_EXTRA + rules.ballRadius ? (pos.y > 0 ? 0 : 1) : -1;
  }
}

// Where the ball starts. In Homing Ball it lies on the side of the team that serves; Volleyball's hangs over the side of
// the team that gets the serve until it is let go.
export function startPos(mode: ModeId, rules: Rules, serve: 0 | 1): V3 {
  if (mode === 'volleyball') return { x: 0, y: (serve === 0 ? -1 : 1) * NET.SERVE_Y, z: NET.SERVE_Z };
  return { x: 0, y: mode === 'homing' ? (serve === 0 ? -1 : 1) * HOMING.SERVE_Y : 0, z: rules.ballRadius + K.ARENA.margin };
}
// and the cars: everybody on their own side of the net, close enough to reach the serve
const NET_SPOTS: [number, number, number][] = [
  [-800, -1900, Math.PI / 2], [800, -1900, Math.PI / 2], [-300, -2150, Math.PI / 2], [300, -2150, Math.PI / 2], [0, -2350, Math.PI / 2],
];
export const startSpots = (mode: ModeId): [number, number, number][] => (mode === 'volleyball' ? NET_SPOTS : goalsOpen(mode) ? K.KICKOFF_SPOTS : K.OCTAGON_KICKOFF_SPOTS);
export const respawnSpots = (mode: ModeId): [number, number, number][] => (goalsOpen(mode) ? K.RESPAWN_SPOTS : mode === 'volleyball' ? K.BEACH_RESPAWN_SPOTS : K.OCTAGON_RESPAWN_SPOTS);
