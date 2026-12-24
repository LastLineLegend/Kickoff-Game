// The boost's own sprite sheet (4 x 4, same layout rules as fx/textures.ts: tex.r brightness, tex.a coverage),
// drawn on a canvas at start-up. Shapes with hard, graphic edges: flame licks that point along +u (the shader
// turns them to face down the jet), shards, a needle star, broken and clean rings, puffs.

import * as THREE from 'three';
import { ATLAS_GRID, rng } from './textures.ts';

export const BSP = {
  lickA: 0, lickB: 1, lickC: 2, lickD: 3,
  shard: 4, shard2: 5, star: 6, streak: 7,
  ringBroken: 8, ring: 9, puffA: 10, puffB: 11,
  core: 12, ember: 13, spark: 14, wisp: 15,
} as const;

const CELL = 256;

function noise2(period: number, seed: number): (x: number, y: number) => number {
  const r = rng(seed);
  const g = new Float32Array(period * period);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const at = (x: number, y: number): number => g[((y % period) + period) % period * period + (((x % period) + period) % period)];
  return (x: number, y: number): number => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}
const fbm = (n: (x: number, y: number) => number, x: number, y: number): number =>
  (n(x, y) * 0.55 + n(x * 2 + 17.3, y * 2 + 9.1) * 0.3 + n(x * 4 + 3.7, y * 4 + 21.4) * 0.15);
const ss = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const edge = (r: number): number => 1 - ss(0.88, 0.99, r);

type Px = (u: number, v: number, r: number, ang: number) => [number, number];

// While prepareBoostAtlas runs, cells are queued and filled between breaths instead of all at once.
let queue: (() => void)[] | null = null;
let prepared: THREE.CanvasTexture | null = null;
let lastPut: (() => void) | null = null;

function cell(img: ImageData, index: number, fn: Px): void {
  if (queue) {
    queue.push(() => cellNow(img, index, fn));
    return;
  }
  cellNow(img, index, fn);
}
function cellNow(img: ImageData, index: number, fn: Px): void {
  const W = CELL * ATLAS_GRID;
  const ox = (index % ATLAS_GRID) * CELL, oy = Math.floor(index / ATLAS_GRID) * CELL;
  const d = img.data;
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < CELL; x++) {
      const u = ((x + 0.5) / CELL) * 2 - 1;
      const v = ((y + 0.5) / CELL) * 2 - 1;
      const r = Math.sqrt(u * u + v * v);
      const [b, a] = fn(u, v, r, Math.atan2(v, u));
      const i = ((oy + y) * W + ox + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(1, b)) * 255;
      d[i + 3] = Math.max(0, Math.min(1, a * edge(r))) * 255;
    }
  }
}

// a flame lick along +u: round at the root (u = -0.7), a point at the tip (u = +0.92); `fork` splits the tip,
// `bend` curls it, `tear` cuts a hole; the edge is noisy but hard
function lick(seed: number, fork: number, bend: number, tear: number): Px {
  const n = noise2(8, seed);
  return (u, v) => {
    const t = (u + 0.7) / 1.62; // 0 root .. 1 tip
    if (t < -0.15 || t > 1.02) return [0, 0];
    const yv = v - bend * t * t * 0.55 - (n(t * 3, 1.7) - 0.5) * 0.18 * t;
    const root = t < 0 ? Math.sqrt(Math.max(0, 1 - (t / 0.15) ** 2)) : 1;
    let w = 0.4 * Math.pow(Math.max(0, 1 - t), 0.75) * Math.min(1, (t + 0.15) / 0.25) * root;
    w *= 0.85 + (fbm(n, t * 4 + 3, yv * 3) - 0.5) * 0.7;
    let ay = Math.abs(yv);
    if (fork > 0 && t > 0.45) ay = Math.abs(ay - fork * (t - 0.45) * 0.5);
    const inside = w - ay;
    let a = ss(-0.012, 0.012, inside);
    if (tear > 0) {
      const hole = Math.hypot((t - 0.55) / 0.12, yv / (0.08 + 0.04 * n(2, 2))) < 1 ? 1 : 0;
      a *= 1 - hole * tear;
    }
    // a hot heart in the root half
    const heart = ss(0.0, 0.5, inside / Math.max(w, 1e-3)) * (1 - ss(0.2, 0.85, t));
    return [0.55 + 0.45 * heart + 0.15 * (1 - t), a];
  };
}

// the atlas made a cell at a time, the browser answering between them; the next makeBoostAtlas() hands it over
export async function prepareBoostAtlas(breathe: () => Promise<void>): Promise<void> {
  queue = [];
  let t: THREE.CanvasTexture;
  try {
    t = makeBoostAtlas();
  } finally {
    const q = queue;
    queue = null;
    for (const f of q) { f(); await breathe(); }
  }
  lastPut?.();
  t.needsUpdate = true;
  prepared = t;
}

export function makeBoostAtlas(): THREE.CanvasTexture {
  if (prepared) {
    const t = prepared;
    prepared = null;
    return t;
  }
  const c = document.createElement('canvas');
  c.width = c.height = CELL * ATLAS_GRID;
  const g = c.getContext('2d')!;
  const img = g.createImageData(c.width, c.height);
  lastPut = () => g.putImageData(img, 0, 0);

  cell(img, BSP.lickA, lick(11, 0, 0.0, 0));
  cell(img, BSP.lickB, lick(23, 0.55, 0.15, 0));
  cell(img, BSP.lickC, lick(37, 0, 0.6, 0));
  cell(img, BSP.lickD, lick(53, 0.25, -0.35, 1));

  // shards: sharp irregular triangles with a bright leading edge
  const tri = (seed: number, sides: number): Px => {
    const r = rng(seed);
    const pts: number[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + (r() - 0.5) * 0.8;
      const rad = 0.45 + r() * 0.4;
      pts.push(Math.cos(a) * rad, Math.sin(a) * rad * (0.45 + r() * 0.3));
    }
    return (u, v) => {
      let inside = true, minD = 9;
      for (let i = 0; i < sides; i++) {
        const ax = pts[i * 2], ay = pts[i * 2 + 1];
        const bx = pts[((i + 1) % sides) * 2], by = pts[((i + 1) % sides) * 2 + 1];
        const ex = bx - ax, ey = by - ay;
        const cr = ex * (v - ay) - ey * (u - ax);
        const d = cr / Math.hypot(ex, ey);
        if (d < 0) inside = false;
        if (d < minD) minD = d;
      }
      const a = inside ? ss(0, 0.02, minD) : 0;
      return [0.7 + 0.3 * (1 - ss(0, 0.12, minD)) - 0.15 * v, a];
    };
  };
  cell(img, BSP.shard, tri(71, 3));
  cell(img, BSP.shard2, tri(97, 4));

  // a needle star: four hard spikes and a hot centre
  cell(img, BSP.star, (u, v, r) => {
    const au = Math.abs(u), av = Math.abs(v);
    const s1 = ss(0.02, 0.0, av - 0.07 * Math.pow(Math.max(0, 1 - au), 2.2));
    const s2 = ss(0.02, 0.0, au - 0.07 * Math.pow(Math.max(0, 1 - av), 2.2));
    const core = ss(0.2, 0.1, r);
    return [1, Math.max(s1, s2, core)];
  });

  // a sharp dash, pointed at both ends
  cell(img, BSP.streak, (u, v) => {
    const w = 0.12 * Math.pow(Math.max(0, 1 - u * u), 1.2);
    return [1, ss(0.015, -0.005, Math.abs(v) - w)];
  });

  // rings: one broken into uneven arcs (a crackling shock), one clean with a soft inside (a shock wave)
  {
    const n = noise2(16, 5);
    cell(img, BSP.ringBroken, (_u, _v, r, ang) => {
      const t = (ang / (Math.PI * 2) + 0.5) * 16;
      const k = n(t, 0.5);
      const w = 0.025 + 0.05 * k;
      const d = Math.abs(r - 0.78 - (n(t * 2, 3.5) - 0.5) * 0.06);
      const arc = ss(0.36, 0.42, k);
      return [1, ss(w, w * 0.6, d) * arc];
    });
  }
  cell(img, BSP.ring, (_u, _v, r) => {
    const d = Math.abs(r - 0.79);
    return [1, ss(0.035, 0.02, d) + Math.exp(-d * d * 300) * 0.25 * (r < 0.79 ? 1 : 0)];
  });

  // puffs: billowed smoke, lit from above
  for (let k = 0; k < 2; k++) {
    const n = noise2(16, 201 + k * 31);
    cell(img, BSP.puffA + k, (u, v, r) => {
      const big = fbm(n, u * 2.2 + 8, v * 2.2 + 8);
      const fine = fbm(n, u * 5 + 3, v * 5 + 11);
      const body = 1 - r * (0.95 + (big - 0.5) * 1.6);
      return [0.62 + 0.3 * (-v * 0.5 + 0.5) + (fine - 0.5) * 0.35, ss(0.0, 0.5, body) * (0.7 + fine * 0.5)];
    });
  }

  // a hard white disc with a short glow round it
  cell(img, BSP.core, (_u, _v, r) => [1, Math.max(ss(0.36, 0.3, r), Math.exp(-r * r * 6) * 0.5)]);

  // an uneven glowing bit
  {
    const n = noise2(8, 9);
    cell(img, BSP.ember, (u, v, r) => {
      const w = 0.4 + (n(u * 2 + 4, v * 2 + 4) - 0.5) * 0.4;
      return [1, ss(w, w - 0.08, r) + Math.exp(-r * r * 5) * 0.2];
    });
  }

  // a tight hot dot
  cell(img, BSP.spark, (_u, _v, r) => [1, ss(0.3, 0.18, r) + Math.exp(-r * r * 8) * 0.25]);

  // a wisp: a curling thread of gas along +u
  {
    const n = noise2(8, 77);
    cell(img, BSP.wisp, (u, v) => {
      const t = (u + 0.9) / 1.8;
      const y = v - Math.sin(t * 5.5 + 0.6) * 0.22 * t - (n(t * 4, 0.5) - 0.5) * 0.15;
      const w = 0.09 * Math.sin(Math.PI * Math.max(0, Math.min(1, t))) * (0.7 + n(t * 6, 3) * 0.6);
      return [0.8, ss(0.02, -0.01, Math.abs(y) - w)];
    });
  }

  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.premultiplyAlpha = false;
  return t;
}
