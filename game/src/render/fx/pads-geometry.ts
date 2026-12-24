// Boost pad housings, built in code. A pad is a heavy thing lying on the turf: a black rubber base on feet, a
// thick white enamel shell with a broad bevel, cast clamps bridging the shell from each foot to the bezel, a
// glass tube that shows the recharge, and a domed lens over a perforated plate. Every vertex carries what it is
// made of (`aMat`: zone, roughness, metalness, turned-finish flag; `color`: its own colour), so one material
// draws a whole pad in one call.
//
// Metres, Y up, the pad's centre on the turf at the origin. Each pad is drawn in its design units below, then
// scaled to its real size (`SCALE_SMALL`, `SCALE_BIG`): measured beside the car in the genre's reference stills,
// a small pad is about 1.0 m across and 5 cm high, a big one about 1.8 m tip to tip and 6 cm high, so ours lie
// low and flat on the turf (about 8 cm) and the big one, a full disc rather than three arms, is a little narrower
// than the reference's reach. Everything that gives light is convex and raised, because the chase camera sees a
// pad almost edge on and anything sunk into a channel would hide behind its own rim.

import * as THREE from 'three';

export const ZONE = { body: 0, tube: 1, lens: 2, strip: 3, dish: 4 } as const;

// `turned`: lathe rings in its finish; `accent`: dark satin paint with short white enamel segments between the clamps
// (the shader lays them out by angle, so the shape stays one piece)
type Stuff = { zone: number; rough: number; metal: number; col: readonly [number, number, number]; turned?: boolean; accent?: boolean };
type P2 = [number, number]; // radius, height

// what a pad is made of (colours are linear)
const RUBBER: Stuff = { zone: ZONE.body, rough: 0.86, metal: 0, col: [0.028, 0.028, 0.031] };
const ENAMEL: Stuff = { zone: ZONE.body, rough: 0.3, metal: 0.08, col: [0.64, 0.65, 0.665] }; // white, baked on, glossy (a touch grey, so it never reads as a lamp far away)
// the shell's top: dark satin with white segments (the colour here is the white's)
const SHELL: Stuff = { zone: ZONE.body, rough: 0.3, metal: 0.08, col: [0.64, 0.65, 0.665], accent: true };
// the shell's bevel: the same dark satin paint, plain
const SATIN: Stuff = { zone: ZONE.body, rough: 0.38, metal: 0.25, col: [0.045, 0.047, 0.053] };
const GUNMETAL: Stuff = { zone: ZONE.body, rough: 0.42, metal: 1, col: [0.2, 0.21, 0.235], turned: true };
const CAST: Stuff = { zone: ZONE.body, rough: 0.5, metal: 1, col: [0.15, 0.158, 0.178] }; // the clamps: cast, then blasted
// the shell's outer wall: dark satin, so from low and far the pad shows a dark edge under a white top
const TRIM: Stuff = { zone: ZONE.body, rough: 0.48, metal: 0.6, col: [0.07, 0.072, 0.08] };
const STEEL: Stuff = { zone: ZONE.body, rough: 0.27, metal: 1, col: [0.72, 0.73, 0.76] }; // bolts and cut edges
const SHADOW: Stuff = { zone: ZONE.body, rough: 0.9, metal: 0, col: [0.006, 0.006, 0.007] }; // the gap under the shell
const TUBE: Stuff = { zone: ZONE.tube, rough: 0.16, metal: 0, col: [0.045, 0.022, 0.008] };
const LENS: Stuff = { zone: ZONE.lens, rough: 0.08, metal: 0, col: [0.05, 0.04, 0.035] };
const STRIP: Stuff = { zone: ZONE.strip, rough: 0.3, metal: 1, col: [0.11, 0.115, 0.13] };
const DISH: Stuff = { zone: ZONE.dish, rough: 0.2, metal: 1, col: [0.34, 0.32, 0.29] };

// Where things sit, shared with the shaders and with the light drawn round a pad: `base` is the rubber's radius
// at the turf, `feet` how far the feet reach, `tube` the middle of the glass tube, `lens` the lens's radius,
// `lensTop` where its rim stands, `segments` how many lengths the tube has (one a second). On the big pad
// `armLight` is how far out each arm's own light sits, and `armLightTop` how high.
// (These are the real sizes; the shapes are drawn in the design units of S0 and B0.)
const S0 = { base: 0.545, feet: 0.6, tube: 0.357, lens: 0.28, lensTop: 0.11, top: 0.138, segments: 4 } as const;
const B0 = { base: 0.945, feet: 1.03, tube: 0.748, lens: 0.252, lensTop: 0.11, top: 0.15, segments: 10, armLight: 0.6, armLightTop: 0.142 } as const;
// across, up
const SCALE_SMALL: P2 = [0.9, 0.58];
const SCALE_BIG: P2 = [0.84, 0.56];
export const SMALL = {
  base: S0.base * SCALE_SMALL[0], feet: S0.feet * SCALE_SMALL[0], tube: S0.tube * SCALE_SMALL[0], lens: S0.lens * SCALE_SMALL[0],
  lensTop: S0.lensTop * SCALE_SMALL[1], top: S0.top * SCALE_SMALL[1], segments: S0.segments,
} as const;
export const BIG = {
  base: B0.base * SCALE_BIG[0], feet: B0.feet * SCALE_BIG[0], tube: B0.tube * SCALE_BIG[0], lens: B0.lens * SCALE_BIG[0],
  lensTop: B0.lensTop * SCALE_BIG[1], top: B0.top * SCALE_BIG[1], segments: B0.segments,
  armLight: B0.armLight * SCALE_BIG[0], armLightTop: B0.armLightTop * SCALE_BIG[1],
} as const;

const unit = (x: number, y: number): P2 => {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
};

class Builder {
  private segs: number;
  private pos: number[] = [];
  private nrm: number[] = [];
  private col: number[] = [];
  private mat: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];

  constructor(segs: number) {
    this.segs = segs;
  }

  private vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, s: Stuff, u: number, v: number): number {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.col.push(s.col[0], s.col[1], s.col[2]);
    this.mat.push(s.zone, s.rough, s.metal, s.accent ? 2 : s.turned ? 1 : 0);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }

  // wound so the face looks the way its normals do; slivers of no area are left out
  private tri(a: number, b: number, c: number): void {
    const p = this.pos, n = this.nrm;
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-18) return;
    const d = cx * (n[a * 3] + n[b * 3] + n[c * 3]) + cy * (n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1]) + cz * (n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2]);
    if (d >= 0) this.idx.push(a, b, c);
    else this.idx.push(a, c, b);
  }

  // one straight piece of the profile, from the outside in, turned about the axis. Without normals of its own
  // it keeps the piece's own, so it meets its neighbours in a hard edge.
  band(r0: number, y0: number, r1: number, y1: number, s: Stuff, n0?: P2, n1?: P2, u0 = 0, u1 = 1): void {
    const own = unit(y1 - y0, r0 - r1);
    const a = n0 ?? own, b = n1 ?? own;
    const N = this.segs;
    const base = this.pos.length / 3;
    for (let i = 0; i <= N; i++) {
      const t = (i / N - 0.5) * Math.PI * 2, sn = Math.sin(t), cs = Math.cos(t);
      this.vert(r0 * sn, y0, r0 * cs, a[0] * sn, a[1], a[0] * cs, s, u0, i / N);
      this.vert(r1 * sn, y1, r1 * cs, b[0] * sn, b[1], b[0] * cs, s, u1, i / N);
    }
    for (let i = 0; i < N; i++) {
      const k = base + i * 2;
      this.tri(k, k + 1, k + 2);
      this.tri(k + 2, k + 1, k + 3);
    }
  }

  // straight pieces through a run of points, each of its own material: hard edges all the way
  run(pts: P2[], stuff: Stuff[]): void {
    for (let i = 0; i + 1 < pts.length; i++) this.band(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], stuff[Math.min(i, stuff.length - 1)]);
  }

  // a rounded piece of the profile: one smooth surface through the points
  curve(pts: P2[], s: Stuff): void {
    const seg: P2[] = [];
    for (let i = 0; i + 1 < pts.length; i++) seg.push(unit(pts[i + 1][1] - pts[i][1], pts[i][0] - pts[i + 1][0]));
    const at = (i: number): P2 => {
      if (pts[i][0] < 1e-6) return [0, 1];
      if (i === 0) return seg[0];
      if (i === pts.length - 1) return seg[seg.length - 1];
      return unit(seg[i - 1][0] + seg[i][0], seg[i - 1][1] + seg[i][1]);
    };
    const last = pts.length - 1;
    for (let i = 0; i < last; i++) this.band(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], s, at(i), at(i + 1), i / last, (i + 1) / last);
  }

  // A block standing on the pad, laid out along a radius: `t` is where it points, `rOut`..`rIn` its length,
  // `wOut`/`wIn` its half width at either end (metres), `yOut`/`yIn` the height of its top at either end.
  // Its top edge is broken by a bevel; `top` is what the top face is made of (uv: across, outer to inner).
  block(t: number, rOut: number, rIn: number, wOut: number, wIn: number, yBase: number, yOut: number, yIn: number, bevel: number, side: Stuff, top: Stuff, edge: Stuff = side): void {
    const sn = Math.sin(t), cs = Math.cos(t);
    // along the radius (sn, cs), across it (cs, -sn)
    const corner = (r: number, w: number): P2 => [r * sn + w * cs, r * cs - w * sn];
    const c: P2[] = [corner(rOut, -wOut), corner(rOut, wOut), corner(rIn, wIn), corner(rIn, -wIn)];
    const h = [yOut, yOut, yIn, yIn];
    const mx = (c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4, mz = (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4;
    const my = (yBase + (yOut + yIn) / 2) / 2;
    // the top face, drawn in from the walls by the bevel
    const inset = c.map((p): P2 => {
      const dx = mx - p[0], dz = mz - p[1], l = Math.hypot(dx, dz) || 1;
      return [p[0] + (dx / l) * bevel * 1.4, p[1] + (dz / l) * bevel * 1.4];
    });
    const quad = (q: [number, number, number][], s: Stuff, uvs?: P2[]): void => {
      const ux = q[1][0] - q[0][0], uy = q[1][1] - q[0][1], uz = q[1][2] - q[0][2];
      const vx = q[3][0] - q[0][0], vy = q[3][1] - q[0][1], vz = q[3][2] - q[0][2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      // facing away from the middle of the block
      const fx = (q[0][0] + q[2][0]) / 2 - mx, fy = (q[0][1] + q[2][1]) / 2 - my, fz = (q[0][2] + q[2][2]) / 2 - mz;
      if (nx * fx + ny * fy + nz * fz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const v = q.map((p, i) => this.vert(p[0], p[1], p[2], nx, ny, nz, s, uvs ? uvs[i][0] : 0, uvs ? uvs[i][1] : 0));
      this.tri(v[0], v[1], v[2]);
      this.tri(v[0], v[2], v[3]);
    };
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad([[c[i][0], yBase, c[i][1]], [c[j][0], yBase, c[j][1]], [c[j][0], h[j] - bevel, c[j][1]], [c[i][0], h[i] - bevel, c[i][1]]], side);
      quad([[c[i][0], h[i] - bevel, c[i][1]], [c[j][0], h[j] - bevel, c[j][1]], [inset[j][0], h[j], inset[j][1]], [inset[i][0], h[i], inset[i][1]]], edge);
    }
    quad([[inset[0][0], h[0], inset[0][1]], [inset[1][0], h[1], inset[1][1]], [inset[2][0], h[2], inset[2][1]], [inset[3][0], h[3], inset[3][1]]], top, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }

  // a bolt head: a low six-sided post
  bolt(t: number, r: number, y: number, size: number, height: number, s: Stuff): void {
    const cx = r * Math.sin(t), cz = r * Math.cos(t);
    const top = this.vert(cx, y + height, cz, 0, 1, 0, s, 0.5, 0.5);
    for (let i = 0; i < 6; i++) {
      const a0 = t + (i / 6) * Math.PI * 2, a1 = t + ((i + 1) / 6) * Math.PI * 2, am = (a0 + a1) / 2;
      const x0 = cx + Math.sin(a0) * size, z0 = cz + Math.cos(a0) * size, x1 = cx + Math.sin(a1) * size, z1 = cz + Math.cos(a1) * size;
      const nx = Math.sin(am), nz = Math.cos(am);
      const v0 = this.vert(x0, y, z0, nx, 0, nz, s, 0, 0), v1 = this.vert(x1, y, z1, nx, 0, nz, s, 1, 0);
      const v2 = this.vert(x1, y + height, z1, nx, 0, nz, s, 1, 1), v3 = this.vert(x0, y + height, z0, nx, 0, nz, s, 0, 1);
      this.tri(v0, v1, v2);
      this.tri(v0, v2, v3);
      const t0 = this.vert(x0, y + height, z0, 0, 1, 0, s, 0, 0), t1 = this.vert(x1, y + height, z1, 0, 1, 0, s, 1, 0);
      this.tri(top, t0, t1);
    }
  }

  // scaled to its real size: `across` on x and z, `up` on y (normals follow the inverse)
  build(scale: P2 = [1, 1]): THREE.BufferGeometry {
    const [sx, sy] = scale;
    const pos = new Float32Array(this.pos), nrm = new Float32Array(this.nrm);
    for (let i = 0; i < pos.length; i += 3) {
      pos[i] *= sx; pos[i + 1] *= sy; pos[i + 2] *= sx;
      const nx = nrm[i] / sx, ny = nrm[i + 1] / sy, nz = nrm[i + 2] / sx, l = Math.hypot(nx, ny, nz) || 1;
      nrm[i] = nx / l; nrm[i + 1] = ny / l; nrm[i + 2] = nz / l;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(this.mat), 4));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setIndex(this.idx);
    return g;
  }
}

// half an ellipse standing on the pad: the glass tube
const bead = (rc: number, y: number, halfW: number, h: number, n: number): P2[] => {
  const pts: P2[] = [];
  for (let k = 0; k <= n; k++) {
    const a = (Math.PI * k) / n;
    pts.push([rc + halfW * Math.cos(a), y + h * Math.sin(a)]);
  }
  return pts;
};
// a shallow dome closing the middle
const dome = (r: number, y: number, h: number, n: number): P2[] => {
  const pts: P2[] = [];
  for (let k = 0; k <= n; k++) {
    const a = (Math.PI * 0.5 * k) / n;
    pts.push([k === n ? 0 : r * Math.cos(a), y + h * Math.sin(a)]);
  }
  return pts;
};
// a bowl falling from its rim to a flat middle
const bowl = (r0: number, y0: number, r1: number, y1: number, n: number): P2[] => {
  const pts: P2[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    pts.push([r0 + (r1 - r0) * t, y1 + (y0 - y1) * (1 - t) * (1 - t)]);
  }
  return pts;
};

// `detail` is 1 on the high tier; lower tiers turn the profile in fewer steps and leave the bolts off.
const steps = (detail: number, full: number): number => Math.max(3, Math.round(full * (detail < 1 ? 0.7 : 1)));

// The small pad: a round white puck on four rubber feet, clamped at the quarters, with a wide lens.
export function smallPadGeometry(detail: number): THREE.BufferGeometry {
  const b = new Builder(Math.round(48 * detail));
  // the rubber base, the dark gap under the shell, then the enamel shell: wall, broad bevel, top, inner lip
  b.run(
    [[0.553, -0.02], [0.538, 0.036], [0.514, 0.036], [0.52, 0.043], [0.52, 0.071], [0.494, 0.097], [0.402, 0.104], [0.388, 0.093], [0.388, 0.086]],
    [RUBBER, SHADOW, SHADOW, TRIM, SATIN, SHELL, ENAMEL, GUNMETAL],
  );
  // the channel the tube lies in, and the tube
  b.band(0.388, 0.086, 0.326, 0.086, GUNMETAL);
  b.curve(bead(S0.tube, 0.086, 0.025, 0.033, steps(detail, 5)), TUBE);
  // the bezel round the lens
  b.run([[0.326, 0.086], [0.322, 0.111], [0.313, 0.12], [0.292, 0.12], [S0.lens, S0.lensTop]], [GUNMETAL, STEEL, GUNMETAL, STEEL]);
  b.curve(dome(S0.lens, S0.lensTop, S0.top - S0.lensTop, steps(detail, 6)), LENS);
  for (let k = 0; k < S0.segments; k++) {
    const t = (k / S0.segments - 0.5) * Math.PI * 2;
    // a rubber foot, and the clamp that runs from it over the shell and the tube to the bezel
    b.block(t, S0.feet, 0.49, 0.1, 0.085, -0.02, 0.04, 0.058, 0.012, RUBBER, RUBBER);
    b.block(t, 0.556, 0.318, 0.06, 0.046, 0.03, 0.1, 0.132, 0.01, CAST, STRIP);
    if (detail >= 0.6) {
      // two bolts through each quarter of the shell
      for (const off of [-0.42, 0.42]) b.bolt(t + Math.PI / 4 + off, 0.452, 0.099, 0.016, 0.009, STEEL);
    }
  }
  return b.build(SCALE_SMALL);
}

// The big pad: the same family, wider, on five feet. Five arms climb in from the feet over the shell and the tube
// towards a polished bowl, each carrying a light of its own; the emitter the orb floats over sits in the middle.
export function bigPadGeometry(detail: number): THREE.BufferGeometry {
  const b = new Builder(Math.round(72 * detail));
  b.run(
    [[0.955, -0.02], [0.938, 0.04], [0.912, 0.04], [0.92, 0.048], [0.92, 0.078], [0.89, 0.107], [0.802, 0.115], [0.787, 0.103], [0.787, 0.092]],
    [RUBBER, SHADOW, SHADOW, TRIM, SATIN, SHELL, ENAMEL, GUNMETAL],
  );
  b.band(0.787, 0.092, 0.709, 0.092, GUNMETAL);
  b.curve(bead(B0.tube, 0.092, 0.031, 0.038, steps(detail, 5)), TUBE);
  // the inner ring and the deck the arms stand on, falling towards the bowl
  b.run([[0.709, 0.092], [0.704, 0.12], [0.694, 0.128], [0.462, 0.106], [0.452, 0.12], [0.43, 0.12]], [GUNMETAL, STEEL, GUNMETAL, STEEL, GUNMETAL]);
  b.curve(bowl(0.43, 0.12, 0.3, 0.088, steps(detail, 4)), DISH);
  b.run([[0.3, 0.088], [0.296, 0.112], [0.287, 0.12], [0.264, 0.12], [B0.lens, B0.lensTop]], [GUNMETAL, STEEL, GUNMETAL, STEEL]);
  b.curve(dome(B0.lens, B0.lensTop, 0.028, steps(detail, 6)), LENS);
  for (let k = 0; k < B0.segments; k++) {
    const t = (k / B0.segments - 0.5) * Math.PI * 2;
    if (k % 2 === 0) {
      b.block(t, B0.feet, 0.89, 0.13, 0.115, -0.02, 0.046, 0.066, 0.014, RUBBER, RUBBER);
      b.block(t, 0.958, 0.47, 0.074, 0.05, 0.03, 0.115, 0.15, 0.012, CAST, STRIP);
    } else {
      // between the arms, a plain clasp over the tube
      b.block(t, 0.812, 0.69, 0.04, 0.036, 0.08, 0.142, 0.142, 0.008, CAST, GUNMETAL);
    }
    if (detail >= 0.6) {
      b.bolt(t + 0.11, 0.848, 0.11, 0.019, 0.01, STEEL);
      b.bolt(t - 0.11, 0.848, 0.11, 0.019, 0.01, STEEL);
    }
  }
  return b.build(SCALE_BIG);
}

// The orb's sphere (its depth is the shader's work).
export function orbGeometry(detail: number): THREE.BufferGeometry {
  const sphere = new THREE.SphereGeometry(1, Math.round(32 * detail), Math.round(20 * detail));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', sphere.getAttribute('position'));
  g.setIndex(sphere.getIndex());
  return g;
}

// The heat that stands over a lit lens: an open tube, one unit across and one high, shaped and moved by its shader.
export function flameGeometry(detail: number): THREE.BufferGeometry {
  const segs = Math.round(20 * detail), rows = Math.max(3, Math.round(5 * detail));
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * Math.PI * 2;
      pos.push(Math.sin(t), j / rows, Math.cos(t));
      uv.push(i / segs, j / rows);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * (segs + 1) + i, c = a + segs + 1;
      idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  return g;
}
