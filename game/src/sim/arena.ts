// The pitch as a distance function: positive in open space, negative inside walls.
// Everything that collides with the pitch (ball, car body, wheel rays) asks this one function,
// so there are no seams between triangles to snag on.

import { ARENA, BEACH, OCTAGON } from './consts.ts';
import type { V3 } from './vec.ts';

const A = ARENA;
const CORNER_SUM = A.halfX + A.halfY - A.cornerCut;
// Each corner wall runs into its neighbours through an arc. Centres of the two arcs, in the positive quarter of the plan.
const CR = A.cornerRadius;
export const CORNER_ARCS = {
  r: CR,
  sideX: A.halfX - CR, sideY: CORNER_SUM - (A.halfX - CR) - CR * Math.SQRT2, // joins the side wall
  endX: CORNER_SUM - (A.halfY - CR) - CR * Math.SQRT2, endY: A.halfY - CR, // joins the end wall
};
const { sideX: C1X, sideY: C1Y, endX: C2X, endY: C2Y } = CORNER_ARCS;

// Distance to a solid quarter-space { a > 0 and b > 0 }.
function quarter(a: number, b: number): number {
  if (a < 0 || b < 0) {
    const da = a < 0 ? -a : 0;
    const db = b < 0 ? -b : 0;
    return Math.sqrt(da * da + db * db);
  }
  return -(a < b ? a : b);
}

// Two surfaces meeting in an inside corner, joined by a curved ramp of radius r.
function fillet(a: number, b: number, r: number): number {
  if (a < r && b < r) {
    const u = r - a;
    const v = r - b;
    return r - Math.sqrt(u * u + v * v);
  }
  return a < b ? a : b;
}

// Distance to the nearest upright wall (side walls, corner walls, back walls with their goal mouths).
function wallDistance(ax: number, ay: number, z: number): number {
  let w: number;
  const v1x = ax - C1X, v1y = ay - C1Y;
  const v2x = ax - C2X, v2y = ay - C2Y;
  if (v1y > 0 && v1y < v1x) w = CR - Math.sqrt(v1x * v1x + v1y * v1y); // on the arc between side wall and corner wall
  else if (v2x > 0 && v2x < v2y) w = CR - Math.sqrt(v2x * v2x + v2y * v2y); // on the arc between corner wall and end wall
  else {
    w = A.halfX - ax;
    const corner = (CORNER_SUM - ax - ay) * Math.SQRT1_2;
    if (corner < w) w = corner;
  }
  const by = ay - A.halfY;
  const post = quarter(ax - A.goalHalfW, by);
  if (post < w) w = post;
  const bar = quarter(z - A.goalH, by);
  const back = A.halfY + A.goalDepth - ay;
  const goal = A.goalFillet > 0 ? fillet(bar, back, A.goalFillet) : Math.min(bar, back);
  if (goal < w) w = goal;
  return w;
}

// Solid things standing on the pitch (a training map's ramps, blocks and walls: game/maps.ts), as a distance function of
// their own. null: the plain pitch. Game.start() sets it, or clears it, each time something new starts.
export type Extra = (x: number, y: number, z: number) => number;
let extra: Extra | null = null;
let alone = false; // only those things are there: no floor, no walls, no roof (a Sky Course: game/skycourses.ts)
export function setArenaExtra(f: Extra | null, only = false): void { extra = f; alone = only && f !== null; }

// A mode with an arena of its own is being played (courtOf in play.ts): whoever asks for "the arena" (the camera, the
// effects, the leveling assist) gets that one. Game sets it as a match starts, null for the usual one. World does not go
// by it: a match's mode says which arena it is in.
export type Court = { halfX: number; halfY: number; distance: Distance };
let court: Court | null = null;
export function setArenaCourt(c: Court | null): void { court = c; }
export const arenaCourt = (): Court | null => court;

export function arenaDistance(x: number, y: number, z: number): number {
  if (court !== null) return court.distance(x, y, z);
  if (alone && extra !== null) return extra(x, y, z);
  const d = pitchDistance(x, y, z);
  if (extra === null) return d;
  const e = extra(x, y, z);
  return e < d ? e : d;
}

function pitchDistance(x: number, y: number, z: number): number {
  const ax = x < 0 ? -x : x;
  const ay = y < 0 ? -y : y;
  const w = wallDistance(ax, ay, z);
  const d = fillet(w, z, A.filletFloor);
  return fillet(d, A.height - z, A.filletCeil);
}

// The eight-sided arena: a regular octagon with rounded corners and no goals, under the same roof. Every eighth of it is alike,
// so a point is first folded over into one: `u` out from the middle towards that wall, `v` along it from its middle.
// `floor` is how far the floor is below (it has holes in one mode, play.ts).
const INNER = OCTAGON.half - OCTAGON.corner, INNER_V = INNER * Math.tan(Math.PI / 8);
export function octagonDistance(x: number, y: number, z: number, floor = z): number {
  const ax = x < 0 ? -x : x, ay = y < 0 ? -y : y;
  let u = ax > ay ? ax : ay, v = ax > ay ? ay : ax;
  const slant = (u + v) * Math.SQRT1_2; // out towards the wall next to it, at 45 degrees
  if (slant > u) { v = (u - v) * Math.SQRT1_2; u = slant; }
  const a = u - INNER, b = v - INNER_V;
  const w = a > 0 && b > 0 ? OCTAGON.corner - Math.sqrt(a * a + b * b) : OCTAGON.half - u;
  return fillet(fillet(w, floor, A.filletFloor), A.height - z, A.filletCeil);
}

// The beach court: a rectangle with rounded corners.
export function beachDistance(x: number, y: number, z: number): number {
  const a = (x < 0 ? -x : x) - BEACH.halfX, b = (y < 0 ? -y : y) - BEACH.halfY, r = BEACH.corner;
  const w = a > -r && b > -r ? r - Math.sqrt((a + r) * (a + r) + (b + r) * (b + r)) : a > b ? -a : -b;
  return fillet(fillet(w, z, A.filletFloor), A.height - z, A.filletCeil);
}

export type Distance = (x: number, y: number, z: number) => number;
const H = 1e-3;
export function arenaNormal(x: number, y: number, z: number, f: Distance = arenaDistance): V3 {
  const nx = f(x + H, y, z) - f(x - H, y, z);
  const ny = f(x, y + H, z) - f(x, y - H, z);
  const nz = f(x, y, z + H) - f(x, y, z - H);
  const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (l < 1e-12) return { x: 0, y: 0, z: 1 };
  return { x: nx / l, y: ny / l, z: nz / l };
}

export type RayHit = { t: number; point: V3; normal: V3 };

// March a short ray through the distance field. `skin` thickens the surfaces.
export function arenaRaycast(origin: V3, dir: V3, maxDist: number, skin = 0, f: Distance = arenaDistance): RayHit | null {
  let t = 0;
  const d0 = f(origin.x, origin.y, origin.z) - skin;
  if (d0 <= 0) {
    return { t: 0, point: { x: origin.x, y: origin.y, z: origin.z }, normal: arenaNormal(origin.x, origin.y, origin.z, f) };
  }
  for (let i = 0; i < 48; i++) {
    const px = origin.x + dir.x * t;
    const py = origin.y + dir.y * t;
    const pz = origin.z + dir.z * t;
    const d = f(px, py, pz) - skin;
    if (d < 1e-5) {
      return { t, point: { x: px, y: py, z: pz }, normal: arenaNormal(px, py, pz, f) };
    }
    t += d;
    if (t > maxDist) return null;
  }
  if (t <= maxDist) {
    const px = origin.x + dir.x * t;
    const py = origin.y + dir.y * t;
    const pz = origin.z + dir.z * t;
    return { t, point: { x: px, y: py, z: pz }, normal: arenaNormal(px, py, pz, f) };
  }
  return null;
}
