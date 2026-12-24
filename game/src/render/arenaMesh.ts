// Builds the pitch's surfaces from the same numbers the collision uses, so what you see is what you hit.
// Output geometry is in render space: metres, Y up, simulation (x, y, z) -> (x, z, y).
//
// `buildArenaParts()` is what the scene draws: the same surfaces as the collision, cut into the parts that
// get their own material (grass, kick board, light strip, glass, the goals' see-through panels, goal frame).
// Nothing is stacked on anything else: every square centimetre of the shell belongs to exactly one part. The
// one surface that is not a wall is the sheet across each goal's mouth (part of `net`), which draws nothing
// until the ball comes near the line.

import * as THREE from 'three';
import { CORNER_ARCS, arenaNormal } from '../sim/arena.ts';
import { ARENA, TO_CM } from '../sim/consts.ts';

const cmA = {
  HX: ARENA.halfX * TO_CM, HY: ARENA.halfY * TO_CM, H: ARENA.height * TO_CM, C: ARENA.cornerCut * TO_CM,
  RF: ARENA.filletFloor * TO_CM, RC: ARENA.filletCeil * TO_CM,
  // corner arcs (plan view, positive quarter): radius, and the centres of the arc into the side wall and into the end wall
  RW: CORNER_ARCS.r * TO_CM,
  A1X: CORNER_ARCS.sideX * TO_CM, A1Y: CORNER_ARCS.sideY * TO_CM, A2X: CORNER_ARCS.endX * TO_CM, A2Y: CORNER_ARCS.endY * TO_CM,
  GW: ARENA.goalHalfW * TO_CM, GH: ARENA.goalH * TO_CM, GD: ARENA.goalDepth * TO_CM,
  // the curve inside each goal where its back wall meets its roof (the same radius the collision uses)
  GF: ARENA.goalFillet * TO_CM,
};
export const ARENA_CM = cmA;
const M = 0.01; // cm -> m

type P2 = [number, number];

// A stretch of wall can be made of several polygon segments (the chords of a corner arc). Every segment knows the
// stretch it belongs to (`group`), where it starts along that stretch and how long the stretch is (cm).
type SegInfo = { group: number; s0: number; len: number };
const SEG_INFO = new WeakMap<P2[], SegInfo[]>();
export const ARC_GROUP = 100; // groups from here up to 999 are corner arcs
export const ARC_STEPS = 8;
export const segInfo = (poly: P2[]): SegInfo[] | undefined => SEG_INFO.get(poly);

// Footprint of the open space, counter-clockwise, goals included.
// Group numbers with goals: 0 side, 1 corner wall, 2 end wall, 3-5 goal, 6 end wall, 7 corner wall, 8 side, 9 corner wall,
// 10 end wall, 11-13 goal, 14 end wall, 15 corner wall. Without goals: 0 side, 1 corner, 2 end, 3 corner, 4 side, 5 corner,
// 6 end, 7 corner.
export function footprint(withGoals: boolean): P2[] {
  const { HX, HY, GW, GD, RW, A1X, A1Y, A2X, A2Y } = cmA;
  // one corner, counter-clockwise, in the positive quarter: side-wall tangent, arc, corner wall, arc, end-wall tangent
  const q: P2[] = [];
  for (let i = 0; i <= ARC_STEPS; i++) {
    const t = (Math.PI / 4) * (i / ARC_STEPS);
    q.push(i === 0 ? [HX, A1Y] : [A1X + RW * Math.cos(t), A1Y + RW * Math.sin(t)]);
  }
  for (let i = 0; i <= ARC_STEPS; i++) {
    const t = Math.PI / 4 + (Math.PI / 4) * (i / ARC_STEPS);
    q.push(i === ARC_STEPS ? [A2X, HY] : [A2X + RW * Math.cos(t), A2Y + RW * Math.sin(t)]);
  }
  const corner = (sx: number, sy: number): P2[] => {
    const c = q.map(([x, y]) => [sx * x, sy * y] as P2);
    return sx * sy < 0 ? c.reverse() : c;
  };
  const p: P2[] = [];
  const info: SegInfo[] = [];
  let group = 0;
  let arcs = ARC_GROUP;
  // the wall stretch from the last point to `to`
  const line = (to: P2): void => {
    const from = p[p.length - 1];
    info.push({ group: group++, s0: 0, len: Math.hypot(to[0] - from[0], to[1] - from[1]) });
    p.push(to);
  };
  // a corner: arc, corner wall, arc. The first point of `c` is where we already stand.
  const round = (c: P2[]): void => {
    const run = (i0: number, i1: number): void => {
      let len = 0;
      for (let i = i0; i < i1; i++) len += Math.hypot(c[i + 1][0] - c[i][0], c[i + 1][1] - c[i][1]);
      let s0 = 0;
      for (let i = i0; i < i1; i++) {
        info.push({ group: arcs, s0, len });
        s0 += Math.hypot(c[i + 1][0] - c[i][0], c[i + 1][1] - c[i][1]);
        p.push(c[i + 1]);
      }
      arcs++;
    };
    run(0, ARC_STEPS);
    p.push(c[ARC_STEPS + 1]);
    const a = c[ARC_STEPS], b = c[ARC_STEPS + 1];
    info.push({ group: group++, s0: 0, len: Math.hypot(b[0] - a[0], b[1] - a[1]) });
    run(ARC_STEPS + 1, 2 * ARC_STEPS + 1);
  };
  const goal = (sgn: number): void => {
    if (!withGoals) return;
    line([sgn * GW, sgn * HY]);
    line([sgn * GW, sgn * (HY + GD)]);
    line([-sgn * GW, sgn * (HY + GD)]);
    line([-sgn * GW, sgn * HY]);
  };
  const c1 = corner(1, 1), c2 = corner(-1, 1), c3 = corner(-1, -1), c4 = corner(1, -1);
  p.push(c4[c4.length - 1]);
  line(c1[0]); // side wall
  round(c1);
  goal(1);
  line(c2[0]); // end wall (the rest of it)
  round(c2);
  line(c3[0]);
  round(c3);
  goal(-1);
  line(c4[0]);
  round(c4);
  p.pop(); // the last arc ends where the footprint started
  SEG_INFO.set(p, info);
  return p;
}

const norm2 = (v: P2): P2 => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};

// One ring of the footprint pushed inwards by `a`. Convex corners are mitred, reflex corners (the posts) rounded.
// `seg` is the polygon segment a point belongs to (1000 + vertex for the rounding at a post), `s` its distance along
// that segment's wall line and `len` the segment's length (cm), `nx, ny` the direction the point was pushed in.
type RingPoint = { x: number; y: number; u: number; seg: number; s: number; len: number; nx: number; ny: number };
// where a straight stretch gets extra vertices: fractions of its length, from 0 to 1
type SubFn = (seg: number, len: number) => number[];

function offsetRing(poly: P2[], a: number, arcSteps: number, sub: SubFn = () => [0, 1]): RingPoint[] {
  const n = poly.length;
  const info = SEG_INFO.get(poly);
  const out: RingPoint[] = [];
  const dir: P2[] = [];
  const nrm: P2[] = [];
  const reflex: boolean[] = [];
  const cum: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const p1 = poly[i];
    const p2 = poly[(i + 1) % n];
    const d = norm2([p2[0] - p1[0], p2[1] - p1[1]]);
    dir.push(d);
    nrm.push([-d[1], d[0]]); // inward (left of travel)
    cum.push(total);
    total += Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
  }
  for (let i = 0; i < n; i++) {
    const d1 = dir[(i + n - 1) % n];
    const d2 = dir[i];
    reflex.push(d1[0] * d2[1] - d1[1] * d2[0] < 0);
  }
  // where segment i starts and ends once pushed in by `a`
  const corner = (i: number, forSeg: number): P2 => {
    const p = poly[i];
    if (reflex[i]) {
      const nn = nrm[forSeg];
      return [p[0] + nn[0] * a, p[1] + nn[1] * a];
    }
    const n1 = nrm[(i + n - 1) % n];
    const n2 = nrm[i];
    const k = 1 / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k * a, p[1] + (n1[1] + n2[1]) * k * a];
  };
  for (let i = 0; i < n; i++) {
    const p1 = poly[i];
    if (reflex[i]) {
      const n1 = nrm[(i + n - 1) % n];
      const n2 = nrm[i];
      const a1 = Math.atan2(n1[1], n1[0]);
      let a2 = Math.atan2(n2[1], n2[0]);
      while (a2 > a1) a2 -= Math.PI * 2;
      for (let s = 0; s <= arcSteps; s++) {
        const t = a1 + ((a2 - a1) * s) / arcSteps;
        const c = Math.cos(t), sn = Math.sin(t);
        out.push({ x: p1[0] + c * a, y: p1[1] + sn * a, u: cum[i], seg: 1000 + (info ? info[i].group : i), s: s / arcSteps, len: 1, nx: c, ny: sn });
      }
    }
    const j = (i + 1) % n;
    const len = Math.hypot(poly[j][0] - p1[0], poly[j][1] - p1[1]);
    const q0 = corner(i, i);
    const q1 = corner(j, i);
    const g = info ? info[i] : { group: i, s0: 0, len };
    const whole = g.len <= len + 1e-6; // a stretch of its own, not one chord of an arc
    for (const t of whole ? sub(g.group, len) : [0, 1]) {
      const x = q0[0] + (q1[0] - q0[0]) * t;
      const y = q0[1] + (q1[1] - q0[1]) * t;
      const s = (x - p1[0]) * dir[i][0] + (y - p1[1]) * dir[i][1];
      out.push({ x, y, u: cum[i] + s, seg: g.group, s: g.s0 + s, len: g.len, nx: nrm[i][0], ny: nrm[i][1] });
    }
  }
  return out;
}

type ProfilePoint = { a: number; z: number; v: number; t: number };

// ---- a growing triangle list with the attributes every part carries ----
// uv: part-specific surface coordinates in metres; ext: four part-specific numbers; col: linear RGB.
type Vert = { p: [number, number, number]; n: [number, number, number]; uv: [number, number]; ext?: [number, number, number, number]; col?: [number, number, number] };
class Geo {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  ext: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  private count = 0;
  vert(v: Vert): number {
    this.pos.push(v.p[0], v.p[1], v.p[2]);
    this.nor.push(v.n[0], v.n[1], v.n[2]);
    this.uv.push(v.uv[0], v.uv[1]);
    const e = v.ext ?? [0, 0, 0, 0];
    this.ext.push(e[0], e[1], e[2], e[3]);
    const c = v.col ?? [1, 1, 1];
    this.col.push(c[0], c[1], c[2]);
    return this.count++;
  }
  quad(a: Vert, b: Vert, c: Vert, d: Vert): void {
    const i = this.vert(a);
    this.vert(b);
    this.vert(c);
    this.vert(d);
    this.idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }
  get empty(): boolean {
    return this.count === 0;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('ext', new THREE.Float32BufferAttribute(this.ext, 4));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    fixWinding(g);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// Sweeps a profile (distance from the wall, height) round a footprint. `make` turns a ring point and a profile
// point into a vertex, or returns null to leave that part of the surface to another part.
function sweepInto(
  poly: P2[], profile: ProfilePoint[], opts: { arcSteps?: number; sub?: SubFn },
  // `sMid`: how far along its stretch of wall the middle of the quad being built is (cm)
  make: (rp: RingPoint, pp: ProfilePoint, sMid: number) => { geo: Geo; v: Omit<Vert, 'p' | 'n'> } | null,
): void {
  const rings = profile.map((pp) => offsetRing(poly, pp.a, opts.arcSteps ?? 8, opts.sub));
  const count = rings[0].length;
  const vertOf = (rp: RingPoint, pp: ProfilePoint, sMid: number): { geo: Geo; v: Vert } | null => {
    const p: [number, number, number] = [rp.x * M, pp.z * M, rp.y * M];
    // a hair inside the open space, so the normal is well defined on the surface
    const n0 = arenaNormal(rp.x / TO_CM, rp.y / TO_CM, pp.z / TO_CM);
    const q = arenaNormal(rp.x / TO_CM + n0.x * 0.02, rp.y / TO_CM + n0.y * 0.02, pp.z / TO_CM + n0.z * 0.02);
    const n: [number, number, number] = [q.x, q.z, q.y];
    const m = make(rp, pp, sMid);
    return m ? { geo: m.geo, v: { ...m.v, p, n } } : null;
  };
  for (let k = 0; k < profile.length - 1; k++) {
    for (let i = 0; i < count - 1; i++) {
      const a = rings[k][i];
      const b = rings[k][i + 1];
      if (a.seg !== b.seg) continue; // joint between segments: the two points coincide
      const sMid = (a.s + b.s) / 2;
      const va = vertOf(a, profile[k], sMid);
      const vb = vertOf(b, profile[k], sMid);
      const vc = vertOf(rings[k + 1][i + 1], profile[k + 1], sMid);
      const vd = vertOf(rings[k + 1][i], profile[k + 1], sMid);
      if (!va || !vb || !vc || !vd) continue;
      va.geo.quad(va.v, vb.v, vc.v, vd.v);
    }
  }
}

// Make every triangle's front face agree with its vertex normals.
function fixWinding(g: THREE.BufferGeometry): void {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const idx = g.getIndex()!;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), fn = new THREE.Vector3(), vn = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i < idx.count; i += 3) {
    const i0 = idx.getX(i), i1 = idx.getX(i + 1), i2 = idx.getX(i + 2);
    a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1); c.fromBufferAttribute(p, i2);
    fn.subVectors(b, a).cross(t.subVectors(c, a));
    vn.fromBufferAttribute(n, i0).add(t.fromBufferAttribute(n, i1)).add(t.fromBufferAttribute(n, i2));
    if (fn.dot(vn) < 0) {
      idx.setX(i + 1, i2);
      idx.setX(i + 2, i1);
    }
  }
  idx.needsUpdate = true;
}

function arc(n: number, f: (t: number) => { a: number; z: number }, v0: number, length: number, t0 = 0, t1 = 1): ProfilePoint[] {
  const out: ProfilePoint[] = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    out.push({ ...f(t), v: v0 + length * t, t });
  }
  return out;
}

function flatShape(poly: P2[], z: number, faceUp: boolean): THREE.BufferGeometry {
  const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x * M, y * M)));
  const g = new THREE.ShapeGeometry(shape);
  // ShapeGeometry lies in XY; map (x, y) -> (x, z, y)
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    p.setXYZ(i, x, z * M, y);
    uv.setXY(i, x, y);
  }
  g.computeVertexNormals();
  const n = g.getAttribute('normal');
  const want = faceUp ? 1 : -1;
  if (n.getY(0) * want < 0) {
    const idx = g.getIndex()!;
    for (let i = 0; i < idx.count; i += 3) {
      const t = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, t);
    }
    g.computeVertexNormals();
  }
  return g;
}

const dedupe = (ring: RingPoint[]): P2[] =>
  ring.filter((_, i, arr) => i === 0 || arr[i].x !== arr[i - 1].x || arr[i].y !== arr[i - 1].y).map((p) => [p.x, p.y] as P2);

// ---------------------------------------------------------------------------------------------------------------
// The parts the scene draws.

export const TEAM_LIN: [number, number, number][] = [[0.03, 0.22, 1.0], [1.0, 0.27, 0.02]]; // blue (-z), orange (+z), linear
export const GLOW_LIN: [number, number, number][] = [[0.14, 0.48, 1.5], [1.5, 0.42, 0.04]]; // the same two as light
// light that is meant to glow (well above sunlit white, so the picture's glow pass picks it up)
export const BRIGHT_LIN: [number, number, number][] = [[0.18, 0.95, 4.0], [3.1, 0.92, 0.07]];
export const WHITE_GLOW: [number, number, number] = [2.5, 2.6, 2.8]; // the white lines of light in the structure
// the board at the foot of the walls: enamel in its half's colour, graphite round the halfway line
export const BOARD_LIN: [number, number, number][] = [[0.02, 0.115, 0.58], [0.62, 0.135, 0.01]];
export const BOARD_NEUTRAL_LIN: [number, number, number] = [0.085, 0.095, 0.115];
export const FRAME_LIN: [number, number, number] = [0.46, 0.475, 0.495]; // the goal's portal: pale satin metal
export const STEEL_LIN: [number, number, number] = [0.085, 0.09, 0.1]; // the steelwork round the goal box
export const STEEL_DARK_LIN: [number, number, number] = [0.04, 0.043, 0.05]; // its braces
export const GRAPHITE_LIN: [number, number, number] = [0.13, 0.138, 0.155]; // the portal's collar and the frame on the end wall
export const ENAMEL_LIN: [number, number, number] = [0.36, 0.375, 0.395]; // the rail along the top of the wall base, the goal's inner panels
export const FRAME_M = 2.4; // width of the goal's portal on the end wall (m)
export const FRAME_DEPTH_M = 1.4; // how deep the portal stands, into the goal and behind the wall (m)
export const FRAME_ROUND_M = 1.6; // radius of its outer top corners (m)
export const COLLAR_M = 0.8; // the dark collar round the portal, set back behind the glass (m)
export const COLLAR_SET_M = 0.3; // how far behind the wall the collar's face stands (m)
export const PYLON_X_M = 16.6; // the frame on each end wall stands on two pylons this far either side of the middle (m)
export const TIER_M = 1.0; // the dark band on the glass above the wall base (m, measured up from the top of the curve)
export const RAIL_R_M = 0.2; // the rail along the top of that band, behind the glass (radius, m)
export const RAIL_SET_M = 0.22; // how far behind the glass the rail's middle runs (m)
export const RAIL_Z_M = ARENA.filletFloor * TO_CM * 0.01 + TIER_M + RAIL_R_M; // its middle's height (m)
export const GOAL_BAND_M = 1.25; // the panels round the inside of each goal, above its curve (m)
export const FRAME_LIGHT_M = 0.045; // of which this much, right at the mouth's edge, is a line of light in the team's colour
export const BOARD_HEIGHT_M = cmA.RF * (Math.PI / 2) * M; // the metal of the wall base, measured up its curve from the turf
export const UNDER_OUT_M = 3; // how far the plate under the walls carries on outside them
export const UNDER_LIN: [number, number, number] = [0.215, 0.222, 0.235]; // its metal, as light as the curve looks from up there
export const BOARD_NEUTRAL_M = 10; // the board is neutral this far either side of the halfway line
export const GOAL_RINGS = 4; // the goal's depth is marked off in this many equal steps (turf, board, walls, roof)
export const GOAL_FIELD_BACK_M = 0.0425; // the sheet across the mouth stands where a ball is wholly over the line (GOAL_SCORE_EXTRA)

// how many glass bays a stretch of wall gets: about five metres each, and an even count on the long sides so that
// one mullion stands on the halfway line
export function baysFor(lenCm: number): number {
  if (lenCm > 6000) return 14;
  return Math.max(1, Math.round(lenCm / 500));
}

export type ArenaParts = {
  // the flat floor only. uv = position on the pitch (m; x across, y goal to goal)
  grass: THREE.BufferGeometry;
  // the wall base, all metal, from where the flat turf ends up to the foot of the glass. uv = (panels along the wall, 0..1 up the
  // board), ext = (side of the pitch -1/+1, zone: 0 by the halfway line, 1 a team's half, 2 inside a goal, panel
  // length m, a post at every this-many joints)
  board: THREE.BufferGeometry;
  // what lies under the walls' curve and just outside it: a flat plate, seen only by a camera that is behind a wall
  under: THREE.BufferGeometry;
  // the goals' steelwork: the portal round each mouth (its face on the end wall, its inside, its outer sides) and
  // the hoops, rails and braces that stand round the goal box outside the pitch. col = the metal's colour, uv =
  // metres (along, across) on the face, ext = (kind: 0 a plain face, 1 the portal's face on the wall, 2 the
  // portal's inside, the face's width m, its length m, 0)
  trim: THREE.BufferGeometry;
  // lines of light in the team's colour: the inner edge of each portal, carried on down the ramp to the goal line
  light: THREE.BufferGeometry;
  // upright glass. uv = (m along its stretch of wall, height m), ext = (m along, stretch length m, bays, 0)
  glass: THREE.BufferGeometry;
  // the curved band into the roof. ext = (m along, stretch length m, bays, 0..1 across the band)
  cove: THREE.BufferGeometry;
  ceiling: THREE.BufferGeometry;
  // the goals' see-through faces. uv = m on the face, ext = (team sign, 0 mouth .. 1 back, face: 0 side, 1 roof,
  // 2 back, 3 the sheet across the mouth, 0)
  net: THREE.BufferGeometry;
};

export function buildArenaParts(): ArenaParts {
  const { HY, H, RF, RC, GW, GH, GD, A2X, GF } = cmA;
  // The curve between a goal's back wall and its roof: a quarter circle round (d, z) = (GD - GF, GH - GF), from the
  // back wall (a = 0) to the roof (a = 1). With no curve the corner is sharp and these steps draw nothing.
  const GF_STEPS = 10;
  const curveAt = (a: number, out = 0): [number, number] => {
    const t = a * Math.PI * 0.5;
    return [GD - GF + (GF + out) * Math.cos(t), GH - GF + (GF + out) * Math.sin(t)];
  };
  // top of a goal's side wall at depth d (the curve cuts its back top corner)
  const sideTop = (d: number): number => (d <= GD - GF ? GH : GH - GF + Math.sqrt(Math.max(0, GF * GF - (d - (GD - GF)) ** 2)));
  const full = footprint(true);
  const hall = footprint(false);
  const quarter = Math.PI / 2;
  const fw = FRAME_M * 100;
  const fd = FRAME_DEPTH_M * 100;
  const fl = FRAME_LIGHT_M * 100;
  // the goal's one line in its team's colour, round the mouth: lit enough to glow, not so much that it reads as a band
  const glowCol = (team: number): [number, number, number] => GLOW_LIN[team];
  const isGoalSeg = (seg: number): boolean => (seg >= 3 && seg <= 5) || (seg >= 11 && seg <= 13);
  const teamOf = (ySim: number): number => (ySim < 0 ? 0 : 1);
  // which end of a stretch of wall a goal post stands at (the frame's foot is cut out of the board there)
  const postAtEnd = (seg: number): boolean => seg === 2 || seg === 10 || seg === 5 || seg === 13;
  const postAtStart = (seg: number): boolean => seg === 6 || seg === 14 || seg === 3 || seg === 11;
  // the strip of light at a goal's mouth carries on down the ramp, on the goal's side of the line
  const inLineLight = (seg: number, sMid: number, len: number): boolean =>
    isGoalSeg(seg) && ((postAtEnd(seg) && sMid > len - fl) || (postAtStart(seg) && sMid < fl));
  // how many panels of board a stretch of wall gets: inside a goal they follow the goal's depth marks
  const panelsFor = (seg: number, len: number): number =>
    seg >= 1000 ? 1 : seg === 4 || seg === 12 ? 2 * GOAL_RINGS : isGoalSeg(seg) ? GOAL_RINGS : baysFor(len);
  const sub: SubFn = (seg, len) => {
    const n = panelsFor(seg, len);
    const out: number[] = [];
    for (let k = 0; k <= n; k++) out.push(k / n);
    if (isGoalSeg(seg) && postAtEnd(seg)) out.push(1 - fl / len);
    if (isGoalSeg(seg) && postAtStart(seg)) out.push(fl / len);
    return out.sort((a, b) => a - b);
  };

  const under = new Geo();
  const grass = new Geo(), board = new Geo(), trim = new Geo(), light = new Geo();
  const glass = new Geo(), cove = new Geo(), net = new Geo();

  // ---- floor ----
  const floorG = flatShape(dedupe(offsetRing(full, RF, 8)), 0, true);
  {
    const p = floorG.getAttribute('position');
    const ix = floorG.getIndex()!;
    const verts: Vert[] = [];
    for (let i = 0; i < p.count; i++) verts.push({ p: [p.getX(i), 0, p.getZ(i)], n: [0, 1, 0], uv: [p.getX(i), p.getZ(i)] });
    const base: number[] = verts.map((v) => grass.vert(v));
    for (let i = 0; i < ix.count; i++) grass.idx.push(base[ix.getX(i)]);
    floorG.dispose();
  }

  // ---- ramp: metal from the turf up, then the light strip ----
  const rampPoint = (t: number): { a: number; z: number } => ({ a: RF * (1 - Math.sin(t * quarter)), z: RF * (1 - Math.cos(t * quarter)) });
  const rampLen = RF * quarter;
  sweepInto(full, arc(20, rampPoint, 0, rampLen, 0, 1), { sub }, (rp, pp, sMid) => {
    const v = pp.t;
    if (inLineLight(rp.seg, sMid, rp.len)) return { geo: light, v: { uv: [rp.u * M, v], col: glowCol(teamOf(rp.y)) } };
    // The board is metal panels all the way round; only its line of light takes a colour: its half's, or white by
    // the halfway line. `yMid` is the middle of the stretch being built (so the two that meet on the halfway line
    // fall on their own sides).
    const n = panelsFor(rp.seg, rp.len);
    const yMid = rp.seg >= 1000 ? rp.y - Math.sign(rp.y) : rp.y - rp.nx * (sMid - rp.s);
    const side = yMid < 0 ? -1 : 1;
    const inGoal = rp.seg >= 1000 || isGoalSeg(rp.seg);
    // (the flare round a post belongs to the pitch's side of the line)
    const zone = isGoalSeg(rp.seg) ? 2 : inGoal || Math.abs(yMid) * M >= BOARD_NEUTRAL_M ? 1 : 0;
    // panels of about two and a half metres, with a post wherever the glass above has a mullion; inside a goal a
    // panel to each depth step, and on its back wall a post at every second joint
    const perBay = rp.seg >= 1000 || isGoalSeg(rp.seg) ? 1 : Math.max(1, Math.round(rp.len / n / 250));
    const postEvery = rp.seg === 4 || rp.seg === 12 ? 2 : perBay;
    const panels = n * perBay;
    const panelLen = rp.seg >= 1000 ? RF * quarter * 0.5 * M : (rp.len / panels) * M;
    return { geo: board, v: { uv: [(rp.s / rp.len) * panels, v], ext: [side, zone, panelLen, postEvery] } };
  });

  // ---- under the walls ----
  // A wall is drawn from the inside only, so a camera behind it looks straight through, and under the curve there was
  // nothing: a strip of sky, then the dark ground outside. This plate closes that gap in the metal's own tone.
  // (A flare round a goal post has no outside to carry on into.)
  sweepInto(full, [{ a: RF, z: -1.5, v: 0, t: 0 }, { a: 0, z: -1.5, v: RF, t: 1 }], { sub }, () => ({ geo: under, v: { uv: [0, 0], col: UNDER_LIN } }));
  sweepInto(full, [{ a: 0, z: -1.5, v: RF, t: 0 }, { a: -UNDER_OUT_M * 100, z: -1.5, v: 0, t: 1 }], { sub }, (rp) => (rp.seg >= 1000 ? null : { geo: under, v: { uv: [0, 0], col: UNDER_LIN } }));

  // ---- flat upright panels ----
  // A panel is a stretch of wall from p0 to p1 (cm, on the footprint), cut into cells by the given heights and
  // distances along it; `kind` says what each cell is.
  type Cell = 'glass' | 'frame' | 'light' | 'net' | 'none';
  // `run`: this panel is one chord of a curved stretch that started `s0` back and is `len` long in all
  const panel = (p0: P2, p1: P2, sBreaks: number[], zBreaks: number[], kind: (sMid: number, zMid: number) => Cell, bays: number, netDepth?: (s: number) => number, run?: { s0: number; len: number }, face = 0): void => {
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const d: P2 = [(p1[0] - p0[0]) / len, (p1[1] - p0[1]) / len];
    const flat: [number, number, number] = [-d[1], 0, d[0]]; // inward for a counter-clockwise footprint, in render axes
    const sOff = run ? run.s0 : 0;
    const gLen = run ? run.len : len;
    const team = teamOf((p0[1] + p1[1]) / 2);
    for (let i = 0; i < sBreaks.length - 1; i++) {
      for (let j = 0; j < zBreaks.length - 1; j++) {
        const s0 = sBreaks[i], s1 = sBreaks[i + 1], z0 = zBreaks[j], z1 = zBreaks[j + 1];
        const k = kind((s0 + s1) / 2, (z0 + z1) / 2);
        if (k === 'none') continue;
        const at = (s: number, z: number): Vert => {
          const p: [number, number, number] = [(p0[0] + d[0] * s) * M, z * M, (p0[1] + d[1] * s) * M];
          let n = flat;
          if (run) {
            // on a curve the glass takes the curve's own normal, so the chords do not show
            const q = arenaNormal((p0[0] + d[0] * s) / TO_CM + flat[0] * 0.02, (p0[1] + d[1] * s) / TO_CM + flat[2] * 0.02, z / TO_CM);
            n = [q.x, q.z, q.y];
          }
          if (k === 'glass') return { p, n, uv: [(sOff + s) * M, z * M], ext: [(sOff + s) * M, gLen * M, bays, 0] };
          if (k === 'net') return { p, n, uv: [s * M, z * M], ext: [team ? 1 : -1, netDepth ? netDepth(s) : 1, face >= 10 ? 0 : face, 0] };
          return { p, n, uv: [s * M, z * M], ext: [face >= 10 ? 2 : 1, 0, 0, 0], col: k === 'light' ? glowCol(team) : FRAME_LIN };
        };
        (k === 'glass' ? glass : k === 'net' ? net : k === 'light' ? light : trim).quad(at(s0, z0), at(s1, z0), at(s1, z1), at(s0, z1));
      }
    }
  };
  // ---- the goals' steelwork ----
  // Everything here stands outside the space the cars and the ball move in: behind the end wall's plane and round
  // the outside of the goal box. Lengths in cm, in the goal's own axes: x across, z up, d behind the goal line.
  type V3 = [number, number, number];
  const goalSteel = (sgn: number): void => {
    const P = (v: V3): V3 => [v[0] * M, v[1] * M, sgn * (HY + v[2]) * M];
    const add3 = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
    const len3 = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
    const unit = (a: V3): V3 => { const l = len3(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
    const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    // a flat face from corner a along u (its length) and v (its width), facing n. `ext` overrides the plain face's
    // (0, width, length, 0) for the faces with a make-up of their own
    const face = (a: V3, u: V3, v: V3, n: V3, col: V3, ext?: [number, number, number, number]): void => {
      const lu = len3(u) * M, lv = len3(v) * M;
      const e: [number, number, number, number] = ext ?? [0, lv, lu, 0];
      const at = (s: number, t: number): Vert => ({ p: P(add3(add3(a, u, s), v, t)), n: [n[0], n[1], sgn * n[2]], uv: [s * lu, t * lv], ext: e, col });
      trim.quad(at(0, 0), at(1, 0), at(1, 1), at(0, 1));
    };
    // the same, as a line of light
    const glow = (a: V3, u: V3, v: V3, n: V3, col: V3): void => {
      const at = (s: number, t: number): Vert => ({ p: P(add3(add3(a, u, s), v, t)), n: [n[0], n[1], sgn * n[2]], uv: [s, t], col });
      light.quad(at(0, 0), at(1, 0), at(1, 1), at(0, 1));
    };
    // a beam from a to b: w wide along `side`, t thick the other way. `lit`: the face that looks along lit.n carries a
    // line of light between fractions f0 and f1 of its width
    type Lit = { n: V3; f0: number; f1: number };
    const beam = (a: V3, b: V3, side: V3, w: number, t: number, col: V3, lit?: Lit): void => {
      const run: V3 = add3(b, a, -1);
      const s = unit(side), up = unit(cross3(unit(run), s));
      for (const [e1, h1, e2, h2] of [[s, w / 2, up, t / 2], [up, t / 2, s, w / 2]] as [V3, number, V3, number][]) {
        for (const k of [1, -1]) {
          const n: V3 = [e2[0] * k, e2[1] * k, e2[2] * k];
          const a0 = add3(add3(a, e2, k * h2), e1, -h1);
          const across: V3 = [e1[0] * 2 * h1, e1[1] * 2 * h1, e1[2] * 2 * h1];
          if (lit && n[0] * lit.n[0] + n[1] * lit.n[1] + n[2] * lit.n[2] > 0.9) {
            const part = (f0: number, f1: number): [V3, V3] => [add3(a0, across, f0), [across[0] * (f1 - f0), across[1] * (f1 - f0), across[2] * (f1 - f0)]];
            const [p0, v0] = part(0, lit.f0), [p1, v1] = part(lit.f0, lit.f1), [p2, v2] = part(lit.f1, 1);
            face(p0, run, v0, n, col);
            glow(p1, run, v1, n, WHITE_GLOW);
            face(p2, run, v2, n, col);
          } else face(a0, run, across, n, col);
        }
      }
    };
    const W = fd, o = 6, bw = 16, bt = 20;
    const xo = GW + fw, zo = GH + fw, R = FRAME_ROUND_M * 100;
    // A path round the mouth, `r` out from the portal's outer edge: up one side, round the corner, over the top,
    // round the other corner and down. Each point: x, z, and the way it faces.
    const uPath = (r: number): [number, number, number, number][] => {
      const X = xo + r, Z = zo + r, Rr = R + r;
      const out: [number, number, number, number][] = [[X, 0, 1, 0], [X, Z - Rr, 1, 0]];
      for (let i = 1; i <= 8; i++) { const t = (i / 8) * quarter; out.push([X - Rr + Rr * Math.cos(t), Z - Rr + Rr * Math.sin(t), Math.cos(t), Math.sin(t)]); }
      out.push([-(X - Rr), Z, 0, 1]);
      for (let i = 1; i <= 8; i++) { const t = (i / 8) * quarter; out.push([-(X - Rr) - Rr * Math.sin(t), Z - Rr + Rr * Math.cos(t), -Math.sin(t), Math.cos(t)]); }
      out.push([-X, 0, -1, 0]);
      return out;
    };
    // The portal's outer shell (its face and its inside are built with the walls), then its back.
    const rim = uPath(0);
    let rimLen = 0;
    for (let i = 0; i < rim.length - 1; i++) rimLen += Math.hypot(rim[i + 1][0] - rim[i][0], rim[i + 1][1] - rim[i][1]);
    // where the back of the shell meets the goal box, for each point of the rim
    const boxAt = (p: [number, number, number, number]): [number, number] => (p[1] <= GH ? [Math.sign(p[0]) * GW, p[1]] : [Math.max(-GW, Math.min(GW, p[0])), GH]);
    let run = 0;
    for (let i = 0; i < rim.length - 1; i++) {
      const a = rim[i], b = rim[i + 1];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const out = (p: [number, number, number, number], d: number, s: number): Vert => ({ p: P([p[0], p[1], d]), n: [p[2], p[3], 0], uv: [s * M, d * M], ext: [0, W * M, rimLen * M, 0], col: FRAME_LIN });
      trim.quad(out(a, 0, run), out(b, 0, run + l), out(b, W, run + l), out(a, W, run));
      const back = (x: number, z: number): Vert => ({ p: P([x, z, W]), n: [0, 0, sgn], uv: [x * M, 5], ext: [0, 10, 0.5, 0], col: FRAME_LIN });
      const ia = boxAt(a), ib = boxAt(b);
      trim.quad(back(ia[0], ia[1]), back(ib[0], ib[1]), back(b[0], b[1]), back(a[0], a[1]));
      run += l;
    }
    // The collar: a dark band round the portal, set back behind the glass, with a line of white light let into its
    // face. Its face, its outer side and its back.
    {
      const cw = COLLAR_M * 100, c0 = COLLAR_SET_M * 100;
      const lit0 = 20, lit1 = 27;
      const ring = (r0: number, r1: number, d: number, lit: boolean): void => {
        const pa = uPath(r0), pb = uPath(r1);
        let s = 0;
        for (let i = 0; i < pa.length - 1; i++) {
          const l = Math.hypot(pa[i + 1][0] - pa[i][0], pa[i + 1][1] - pa[i][1]);
          const at = (p: [number, number, number, number], ss: number, t: number): Vert => ({
            p: P([p[0], p[1], d]), n: [0, 0, -sgn], uv: [ss * M, t * M], ext: [0, (r1 - r0) * M, 30, 0], col: lit ? WHITE_GLOW : GRAPHITE_LIN,
          });
          (lit ? light : trim).quad(at(pa[i], s, 0), at(pa[i + 1], s + l, 0), at(pb[i + 1], s + l, r1 - r0), at(pb[i], s, r1 - r0));
          s += l;
        }
      };
      ring(0, lit0, c0, false);
      ring(lit0, lit1, c0, true);
      ring(lit1, cw, c0, false);
      const po = uPath(cw);
      let s = 0;
      for (let i = 0; i < po.length - 1; i++) {
        const a = po[i], b = po[i + 1];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const side = (p: [number, number, number, number], d: number, ss: number): Vert => ({ p: P([p[0], p[1], d]), n: [p[2], p[3], 0], uv: [ss * M, (d - c0) * M], ext: [0, (W - c0) * M, 30, 0], col: GRAPHITE_LIN });
        trim.quad(side(a, c0, s), side(b, c0, s + l), side(b, W, s + l), side(a, W, s));
        const pi = rim[i], pj = rim[i + 1];
        const back = (p: [number, number, number, number]): Vert => ({ p: P([p[0], p[1], W]), n: [0, 0, sgn], uv: [p[0] * M, 5], ext: [0, 10, 0.5, 0], col: GRAPHITE_LIN });
        trim.quad(back(pi), back(pj), back(b), back(a));
        s += l;
      }
    }
    // The frame on the end wall that the goal hangs in: a pylon each side, a lit girder resting on the collar, ties
    // and braces between. All of it just behind the glass.
    {
      const PX = PYLON_X_M * 100, dm = 50; // pylons' middle, and the depth all of it stands at
      const xc = xo + COLLAR_M * 100; // the collar's outer edge
      const zc = zo + COLLAR_M * 100;
      const gz = zc + 42, gh = 64; // the girder's middle and height: it rests on the collar
      const face0: V3 = [0, 0, -1];
      const ptop = gz + gh / 2 + 12;
      for (const sx of [1, -1]) beam([sx * PX, RF - 30, dm], [sx * PX, ptop, dm], [1, 0, 0], 50, 60, GRAPHITE_LIN);
      beam([-PX + 25, gz, dm], [PX - 25, gz, dm], [0, 1, 0], gh, 56, GRAPHITE_LIN, { n: face0, f0: 0.16, f1: 0.27 });
      // (nothing rises above the girder: the stadium's screen over each goal stays in view)
      for (const sx of [1, -1]) {
        // a knee brace under each end of the girder, a tie and a brace out from the collar to the pylon
        const k0: V3 = [sx * (PX - 25), gz - 190, dm], k1: V3 = [sx * (PX - 190), gz - gh / 2, dm];
        beam(k0, k1, cross3(unit(add3(k1, k0, -1)), [0, 0, 1]), 22, 30, STEEL_LIN);
        beam([sx * (xc - 10), 760, dm], [sx * (PX - 25), 760, dm], [0, 1, 0], 30, 40, STEEL_LIN);
        const a: V3 = [sx * (PX - 25), RF + 40, dm], b: V3 = [sx * (xc - 10), 745, dm];
        beam(a, b, cross3(unit(add3(b, a, -1)), [0, 0, 1]), 22, 30, STEEL_LIN);
      }
    }
    // Inside the goal: a band of panels round its sides and back above the curve, and a lit panel in its roof,
    // just behind the clear faces
    {
      const band = GOAL_BAND_M * 100, g = 1.5;
      for (const sx of [1, -1]) face([sx * (GW + g), RF, fd], [0, 0, GD - fd], [0, band, 0], [-sx, 0, 0], ENAMEL_LIN, [4, band * M, (GD - fd) * M, 0]);
      face([-GW, RF, GD + g], [2 * GW, 0, 0], [0, band, 0], [0, 0, -1], ENAMEL_LIN, [4, band * M, 2 * GW * M, 1]);
      const rx = GW - 160, r0 = fd + 130, r1 = Math.min(GD - 110, GD - GF - 25);
      face([-rx, GH + g, r0], [2 * rx, 0, 0], [0, 0, r1 - r0], [0, -1, 0], [0.05, 0.052, 0.058], [3, (r1 - r0) * M, 2 * rx * M, 0]);
    }
    // hoops at each step of the goal's depth (the last one frames the back), rails between them, braces in the bays
    const step = GD / GOAL_RINGS;
    const dk = (k: number): number => (k === 0 ? W : k === GOAL_RINGS ? GD + o + bw / 2 : k * step);
    const dEnd = dk(GOAL_RINGS);
    const xs = GW + o + bt / 2, zr = GH + o + bt / 2;
    const curved = GF > 1;
    // where the roof's steel stops and bends down round the curve, and how high the back's steel reaches
    const dBend = curved ? GD - GF : dEnd;
    const zBack = curved ? GH - GF : GH;
    // a rail bent round the curve, `out` beyond the glass, from the roof (at dBend) down to the back (at zBack)
    const bend = (x: number, out: number, side: V3, w: number, t: number): void => {
      if (!curved) return;
      const n = 8;
      for (let i = 0; i < n; i++) {
        // (each piece runs a little past its ends so the joints close on the outside of the bend)
        const a0 = Math.max(0, (i - 0.15) / n), a1 = Math.min(1, (i + 1.15) / n);
        const [d0, z0] = curveAt(1 - a0, out), [d1, z1] = curveAt(1 - a1, out);
        beam([x, z0, d0], [x, z1, d1], side, w, t, STEEL_LIN);
      }
    };
    for (let k = 1; k <= GOAL_RINGS; k++) {
      // (the last hoop frames the back: under a curved corner it stops where the curve starts)
      const top = k === GOAL_RINGS && curved ? zBack : zr + bt / 2;
      const bar = k === GOAL_RINGS && curved ? zBack : zr;
      for (const sx of [1, -1]) beam([sx * xs, 0, dk(k)], [sx * xs, top, dk(k)], [0, 0, 1], bw, bt, STEEL_LIN);
      beam([-xs - bt / 2, bar, dk(k)], [xs + bt / 2, bar, dk(k)], [0, 0, 1], bw, bt, STEEL_LIN);
    }
    const zMid = 448;
    for (const sx of [1, -1]) {
      beam([sx * xs, zr, W], [sx * xs, zr, dBend], [1, 0, 0], bt, bt, STEEL_LIN);
      bend(sx * xs, o + bt / 2, [1, 0, 0], bt, bt);
      beam([sx * (GW + o + 7), zMid, W], [sx * (GW + o + 7), zMid, dEnd], [0, 1, 0], 14, 14, STEEL_LIN);
      beam([sx * (GW + o + 9), RF + 7, W], [sx * (GW + o + 9), RF + 7, dEnd], [0, 1, 0], 14, 18, STEEL_LIN);
      for (let k = 0; k < GOAL_RINGS; k++) {
        const z0 = k % 2 ? GH : zMid + 9, z1 = k % 2 ? zMid + 9 : GH;
        beam([sx * (GW + o + 4), z0, dk(k) + 9], [sx * (GW + o + 4), z1, dk(k + 1) - 9], cross3(unit([0, z1 - z0, dk(k + 1) - dk(k) - 18]), [1, 0, 0]), 9, 4, STEEL_DARK_LIN);
      }
    }
    const railX = [-GW / 2, 0, GW / 2];
    for (const x of railX) {
      beam([x, GH + o + 7, W], [x, GH + o + 7, dBend], [1, 0, 0], 14, 14, STEEL_LIN);
      bend(x, o + 7, [1, 0, 0], 14, 14);
    }
    const spans = [-GW, ...railX, GW];
    for (let k = 0; k < GOAL_RINGS; k++) {
      for (let i = 0; i < spans.length - 1; i++) {
        const flip = (i + k) % 2 === 1;
        const x0 = (flip ? spans[i + 1] : spans[i]) + (flip ? -8 : 8), x1 = (flip ? spans[i] : spans[i + 1]) + (flip ? 8 : -8);
        const e0 = dk(k) + 9, e1 = Math.min(dk(k + 1), dBend) - 9;
        beam([x0, GH + o + 3, e0], [x1, GH + o + 3, e1], cross3(unit([x1 - x0, 0, e1 - e0]), [0, 1, 0]), 9, 4, STEEL_DARK_LIN);
      }
    }
    // the back: uprights under the roof rails, a rail across, braces above it (below it under a curved corner)
    for (const x of railX) beam([x, 0, dEnd], [x, curved ? zBack : GH + o, dEnd], [1, 0, 0], 14, bw, STEEL_LIN);
    beam([-GW, zMid, dEnd], [GW, zMid, dEnd], [0, 1, 0], 14, 14, STEEL_LIN);
    beam([-GW, RF + 7, dEnd], [GW, RF + 7, dEnd], [0, 1, 0], 14, 14, STEEL_LIN);
    for (let i = 0; i < spans.length - 1; i++) {
      const flip = i % 2 === 1;
      const x0 = (flip ? spans[i + 1] : spans[i]) + (flip ? -8 : 8), x1 = (flip ? spans[i] : spans[i + 1]) + (flip ? 8 : -8);
      const b0 = curved ? RF + 16 : zMid + 9, b1 = curved ? zMid - 9 : GH;
      beam([x0, b0, dEnd], [x1, b1, dEnd], cross3(unit([x1 - x0, b1 - b0, 0]), [0, 0, 1]), 9, 4, STEEL_DARK_LIN);
    }
  };

  const top = H - RC;
  // long sides and corners: plain glass from the top of the ramp to the start of the roof curve
  const hallInfo = segInfo(hall)!;
  for (let i = 0; i < hall.length; i++) {
    const g = hallInfo[i];
    if (g.group === 2 || g.group === 6) continue; // the end walls, built below round their goals
    const p0 = hall[i], p1 = hall[(i + 1) % hall.length];
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    if (g.group >= ARC_GROUP) panel(p0, p1, [0, len], [RF, top], () => 'glass', baysFor(g.len), undefined, { s0: g.s0, len: g.len });
    else panel(p0, p1, [0, len], [RF, top], () => 'glass', baysFor(len));
  }
  for (const sgn of [1, -1]) {
    // end wall, walked counter-clockwise: three stretches (beside the goal, over it, beside it), so the posts carry
    // on up the wall as ribs
    const y = sgn * HY;
    const xa = sgn * A2X, xg = sgn * GW;
    const side = A2X - GW;
    // d = distance from the mouth's edge, along the wall and up it: light right at the edge, frame round that
    const beside = (d: number, z: number): Cell => (d > fw || z > GH + fw ? 'glass' : d < fl && z < GH + fl ? 'light' : 'frame');
    const zs = [RF, GH + fl, GH + fw, top];
    panel([xa, y], [xg, y], [0, side - fw, side - fl, side], zs, (s, z) => beside(side - s, z), baysFor(side));
    panel([xg, y], [-xg, y], [0, 2 * GW], [RF, GH, GH + fl, GH + fw, top], (_s, z) => (z < GH ? 'none' : z < GH + fl ? 'light' : z < GH + fw ? 'frame' : 'glass'), baysFor(2 * GW));
    panel([-xg, y], [-xa, y], [0, fl, fw, side], zs, (s, z) => beside(s, z), baysFor(side));
    // inside the goal: the light and the frame turn the corner, net behind them
    const yb = sgn * (HY + GD);
    const inside = (d: number): Cell => (d < fl ? 'light' : d < fd ? 'frame' : 'net');
    // (the side walls pass face 10: their frame cells are the portal's inside; their net cells count as face 0)
    // (the stretch of each side under the curve is built below, its top following the curve)
    const sideCut = GF > 1 ? GD - GF : GD;
    panel([xg, y], [xg, yb], [0, fl, fd, sideCut, GD], [RF, GH], (s) => (s > sideCut ? 'none' : inside(s)), 1, (s) => s / GD, undefined, 10);
    panel([xg, yb], [-xg, yb], [0, 2 * GW], [RF, GH - GF], () => 'net', 1, () => 1, undefined, 2);
    panel([-xg, yb], [-xg, y], [0, GD - sideCut, GD - fd, GD - fl, GD], [RF, GH], (s) => (s < GD - sideCut ? 'none' : inside(GD - s)), 1, (s) => 1 - s / GD, undefined, 10);
    if (GF > 1) {
      // the curve itself (face 2, as the back wall it carries on from), and each side's stretch beneath it
      for (let i = 0; i < GF_STEPS; i++) {
        const a0 = i / GF_STEPS, a1 = (i + 1) / GF_STEPS;
        const cv = (a: number, x: number): Vert => {
          const [d, z] = curveAt(a);
          const t = a * Math.PI * 0.5;
          return { p: [x * M, z * M, sgn * (HY + d) * M], n: [0, -Math.sin(t), -sgn * Math.cos(t)], uv: [x * M, z * M], ext: [sgn, 1, 2, 0] };
        };
        net.quad(cv(a0, -GW), cv(a0, GW), cv(a1, GW), cv(a1, -GW));
        for (const sx of [1, -1]) {
          const d0 = GD - GF + (GF * i) / GF_STEPS;
          const d1 = GD - GF + (GF * (i + 1)) / GF_STEPS;
          const sv = (d: number, z: number): Vert => ({ p: [sx * GW * M, z * M, sgn * (HY + d) * M], n: [-sx, 0, 0], uv: [d * M, z * M], ext: [sgn, d / GD, 0, 0] });
          net.quad(sv(d0, RF), sv(d1, RF), sv(d1, sideTop(d1)), sv(d0, sideTop(d0)));
        }
      }
    }
    // the goal's roof
    const team = sgn > 0 ? 1 : 0;
    const roof = (d0: number, d1: number, k: Cell): void => {
      const at = (x: number, dd: number): Vert => {
        const p: [number, number, number] = [x * M, GH * M, sgn * (HY + dd) * M];
        return k === 'net'
          ? { p, n: [0, -1, 0], uv: [x * M, dd * M], ext: [sgn, dd / GD, 1, 0] }
          : { p, n: [0, -1, 0], uv: [x * M, dd * M], ext: [2, 0, 0, 0], col: k === 'light' ? glowCol(team) : FRAME_LIN };
      };
      (k === 'net' ? net : k === 'light' ? light : trim).quad(at(-GW, d0), at(GW, d0), at(GW, d1), at(-GW, d1));
    };
    roof(0, fl, 'light');
    roof(fl, fd, 'frame');
    roof(fd, GD - GF, 'net');
    goalSteel(sgn);
    // the sheet across the mouth, where a ball is wholly over the line: it shows how near the ball is (see shell.ts)
    {
      const yf = sgn * (HY + GOAL_FIELD_BACK_M * 100) * M;
      const at = (x: number, z: number): Vert => ({ p: [x * M, z * M, yf], n: [0, 0, -sgn], uv: [x * M, z * M], ext: [sgn, 0, 3, 0] });
      net.quad(at(-GW, 0), at(GW, 0), at(GW, GH), at(-GW, GH));
    }
  }

  // ---- the rail along the top of the dark band above the wall base ----
  // A half-round rail just behind the glass, all the way round the hall, with a line of white light along its
  // face. On the end walls it runs past the pylons of the frame round the goal and into the portal's side. Where the stadium's posts stand
  // behind the glass it is held in a clamp that reaches back to the post.
  {
    const PX = (GW + FRAME_M * 100); // the rail runs into the side of the portal
    const r = RAIL_R_M * 100, set = RAIL_SET_M * 100, zc = RAIL_Z_M * 100;
    const find = (x: number, y: number): number => hall.findIndex((p) => Math.abs(p[0] - x) < 0.5 && Math.abs(p[1] - y) < 0.5);
    const iBack = find(-A2X, -HY), iFront = find(A2X, HY);
    const n = hall.length;
    const walk = (from: number, to: number): P2[] => {
      const out: P2[] = [];
      for (let i = from; ; i = (i + 1) % n) {
        out.push(hall[i]);
        if (i === to) break;
      }
      return out;
    };
    const runs: P2[][] = [
      [[PX, -HY], ...walk((iBack + 1) % n, iFront), [PX, HY]],
      [[-PX, HY], ...walk((iFront + 1) % n, iBack), [-PX, -HY]],
    ];
    // the rail's cross-section: angles from its foot (-90) over its face (0) to its top (90); the light is the middle band
    const phis = [-90, -64, -40, -24, -11, 11, 24, 40, 64, 90].map((d) => (d * Math.PI) / 180);
    const arcW = Math.PI * r * M;
    for (const pts of runs) {
      // outward normals of each stretch, and the mitred offset direction at each point
      const segN: P2[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const d = norm2([pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]]);
        segN.push([d[1], -d[0]]);
      }
      const off: P2[] = pts.map((_, i) => {
        const a = segN[Math.max(0, i - 1)], b = segN[Math.min(segN.length - 1, i)];
        const m = norm2([a[0] + b[0], a[1] + b[1]]);
        const k = 1 / Math.max(0.5, m[0] * b[0] + m[1] * b[1]);
        return [m[0] * k, m[1] * k];
      });
      const sAt: number[] = [0];
      for (let i = 1; i < pts.length; i++) sAt.push(sAt[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const total = sAt[sAt.length - 1] * M;
      const vAt = (i: number, phi: number): Vert => {
        const o = off[i], nn = norm2(o);
        const c = Math.cos(phi), s = Math.sin(phi);
        const out = set - r * c; // distance behind the glass
        return {
          p: [(pts[i][0] + o[0] * out) * M, (zc + r * s) * M, (pts[i][1] + o[1] * out) * M],
          n: [-nn[0] * c, s, -nn[1] * c],
          uv: [sAt[i] * M, (phi / Math.PI + 0.5) * arcW],
          ext: [0, arcW, total, 0],
          col: ENAMEL_LIN,
        };
      };
      for (let i = 0; i < pts.length - 1; i++) {
        for (let k = 0; k < phis.length - 1; k++) {
          const lit = k === 4;
          const q = [vAt(i, phis[k]), vAt(i + 1, phis[k]), vAt(i + 1, phis[k + 1]), vAt(i, phis[k + 1])];
          if (lit) for (const v of q) v.col = WHITE_GLOW;
          (lit ? light : trim).quad(q[0], q[1], q[2], q[3]);
        }
        // its back, a flat plate
        const bk = (j: number, z: number): Vert => {
          const o = off[j], nn = norm2(o);
          return { p: [(pts[j][0] + o[0] * set) * M, z * M, (pts[j][1] + o[1] * set) * M], n: [nn[0], 0, nn[1]], uv: [sAt[j] * M, (z - zc + r) * M], ext: [0, 2 * r * M, total, 0], col: STEEL_LIN };
        };
        trim.quad(bk(i, zc - r), bk(i + 1, zc - r), bk(i + 1, zc + r), bk(i, zc + r));
      }
    }
    // the clamps where the stadium's posts stand behind the glass (side walls: along y; end walls: along x)
    const box = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number): void => {
      const corner = (sx: number, sy: number, sz: number): [number, number, number] => [cx + sx * hx, cy + sy * hy, cz + sz * hz];
      const quadF = (a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], nrm: [number, number, number], w: number, l: number): void => {
        const v = (p: [number, number, number], u: number, t: number): Vert => ({ p: [p[0] * M, p[2] * M, p[1] * M], n: [nrm[0], nrm[2], nrm[1]], uv: [u * l, t * w], ext: [0, w, l, 0], col: GRAPHITE_LIN });
        trim.quad(v(a, 0, 0), v(b, 1, 0), v(c, 1, 1), v(d, 0, 1));
      };
      for (const s of [1, -1]) {
        quadF(corner(s, -1, -1), corner(s, 1, -1), corner(s, 1, 1), corner(s, -1, 1), [s, 0, 0], 2 * hz * M, 2 * hy * M);
        quadF(corner(-1, s, -1), corner(1, s, -1), corner(1, s, 1), corner(-1, s, 1), [0, s, 0], 2 * hz * M, 2 * hx * M);
        quadF(corner(-1, -1, s), corner(1, -1, s), corner(1, 1, s), corner(-1, 1, s), [0, 0, s], 2 * hy * M, 2 * hx * M);
      }
    };
    const back0 = 0.8, back1 = 68; // from just behind the glass to the posts
    const hz = r + 7;
    for (const sx of [1, -1]) for (const y of [480, 1440, 2400, 3360]) for (const sy of [1, -1]) box(sx * (cmA.HX + (back0 + back1) / 2), sy * y, zc, (back1 - back0) / 2, 21, hz);
    for (const sy of [1, -1]) for (const x of [2340]) for (const sx of [1, -1]) box(sx * x, sy * (HY + (back0 + back1) / 2), zc, 21, (back1 - back0) / 2, hz);
  }

  // ---- the curve into the roof, and the roof ----
  const coveLen = RC * quarter;
  const coveProfile = arc(10, (t) => ({ a: RC * (1 - Math.cos(t * quarter)), z: H - RC + RC * Math.sin(t * quarter) }), 0, coveLen);
  sweepInto(hall, coveProfile, {}, (rp, pp) => ({ geo: cove, v: { uv: [rp.u * M, pp.v * M], ext: [rp.s * M, rp.len * M, baysFor(rp.len), pp.t] } }));
  const ceiling = flatShape(dedupe(offsetRing(hall, RC, 8)), H, false);

  return {
    grass: grass.build(), board: board.build(), under: under.build(), trim: trim.build(), light: light.build(),
    glass: glass.build(), cove: cove.build(), ceiling, net: net.build(),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The plain surfaces, as first built (kept for anything that wants the bare shapes).

export type ArenaGeometry = {
  floor: THREE.BufferGeometry; // flat grass, goals included
  ramp: THREE.BufferGeometry; // curved floor-to-wall band, all the way round and into the goals
  wallLow: THREE.BufferGeometry; // upright wall up to goal height (includes goal interiors)
  wallHigh: THREE.BufferGeometry; // upright wall above goal height, and the curve into the roof
  ceiling: THREE.BufferGeometry;
  goalRoofs: THREE.BufferGeometry;
};

function sweep(poly: P2[], profile: ProfilePoint[]): THREE.BufferGeometry {
  const g = new Geo();
  sweepInto(poly, profile, {}, (rp, pp) => ({ geo: g, v: { uv: [rp.u * M, pp.v * M] } }));
  return g.build();
}

export function buildArenaGeometry(): ArenaGeometry {
  const { H, RF, RC, GW, GH, GD, HY } = cmA;
  const full = footprint(true);
  const hall = footprint(false);
  const quarter = Math.PI / 2;
  const rampProfile = arc(10, (t) => ({ a: RF * (1 - Math.sin(t * quarter)), z: RF * (1 - Math.cos(t * quarter)) }), 0, RF * quarter);
  const v1 = RF * quarter;
  const lowProfile: ProfilePoint[] = [{ a: 0, z: RF, v: v1, t: 0 }, { a: 0, z: GH, v: v1 + (GH - RF), t: 1 }];
  const v2 = v1 + (GH - RF);
  const highProfile: ProfilePoint[] = [
    { a: 0, z: GH, v: v2, t: 0 },
    ...arc(10, (t) => ({ a: RC * (1 - Math.cos(t * quarter)), z: H - RC + RC * Math.sin(t * quarter) }), v2 + (H - RC - GH), RC * quarter),
  ];
  const floor = flatShape(dedupe(offsetRing(full, RF, 8)), 0, true);
  const ceiling = flatShape(dedupe(offsetRing(hall, RC, 8)), H, false);
  const roofs: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    const y0 = s * HY;
    const y1 = s * (HY + GD);
    roofs.push(flatShape([[-GW, Math.min(y0, y1)], [GW, Math.min(y0, y1)], [GW, Math.max(y0, y1)], [-GW, Math.max(y0, y1)]], GH, false));
  }
  return {
    floor,
    ramp: sweep(full, rampProfile),
    wallLow: sweep(full, lowProfile),
    wallHigh: sweep(hall, highProfile),
    ceiling,
    goalRoofs: mergeSimple(roofs),
  };
}

export function mergeSimple(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  let base = 0;
  for (const g of list) {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), u = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    const ix = g.getIndex();
    if (ix) for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + base);
    else for (let i = 0; i < p.count; i++) idx.push(i + base);
    base += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}
