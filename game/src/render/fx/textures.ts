// Textures for the effects, all drawn on canvases at start-up: one sprite sheet and one tiling noise.

import * as THREE from 'three';

// Sprite sheet cells (4 x 4).
export const SPR = {
  glow: 0, smokeA: 1, smokeB: 2, smokeC: 3,
  spark: 4, ring: 5, shock: 6, flare: 7,
  chunkA: 8, chunkB: 9, confetti: 10, blade: 11,
  burst: 12, disc: 13, streak: 14, ember: 15,
} as const;

export const ATLAS_GRID = 4;
const CELL = 512;

// small deterministic generator, so captures repeat
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// tiling value noise on a lattice of `period` cells
function makeNoise(period: number, seed: number): (x: number, y: number) => number {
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

function fbm(n: (x: number, y: number) => number, x: number, y: number, oct: number): number {
  let s = 0, a = 0.5, f = 1, tot = 0;
  for (let i = 0; i < oct; i++) {
    s += a * n(x * f + i * 17.3, y * f + i * 9.1);
    tot += a;
    a *= 0.5;
    f *= 2;
  }
  return s / tot;
}

type PixelFn = (u: number, v: number, r: number, ang: number) => [number, number]; // -> [brightness, alpha]

// While prepareAtlas runs, cells are queued and filled between breaths instead of all at once.
let queue: (() => void)[] | null = null;
let prepared: THREE.CanvasTexture | null = null;

// Fill one cell from a per-pixel function, at `res` and scaled up smoothly to the cell.
function pixelCell(g: CanvasRenderingContext2D, cell: number, res: number, fn: PixelFn): void {
  if (queue) {
    queue.push(() => pixelCellNow(g, cell, res, fn));
    return;
  }
  pixelCellNow(g, cell, res, fn);
}
function pixelCellNow(g: CanvasRenderingContext2D, cell: number, res: number, fn: PixelFn): void {
  const c = document.createElement('canvas');
  c.width = c.height = res;
  const cg = c.getContext('2d')!;
  const img = cg.createImageData(res, res);
  const d = img.data;
  for (let y = 0; y < res; y++) {
    for (let x = 0; x < res; x++) {
      const u = ((x + 0.5) / res) * 2 - 1;
      const v = ((y + 0.5) / res) * 2 - 1;
      const r = Math.sqrt(u * u + v * v);
      const [b, a] = fn(u, v, r, Math.atan2(v, u));
      const i = (y * res + x) * 4;
      const bb = Math.max(0, Math.min(1, b)) * 255;
      d[i] = d[i + 1] = d[i + 2] = bb;
      d[i + 3] = Math.max(0, Math.min(1, a)) * 255;
    }
  }
  cg.putImageData(img, 0, 0);
  const cx = (cell % ATLAS_GRID) * CELL;
  const cy = Math.floor(cell / ATLAS_GRID) * CELL;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, cx, cy, CELL, CELL);
}

const sstep = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// fades everything to nothing just inside the cell border, so neighbours never bleed
const edge = (r: number): number => 1 - sstep(0.86, 0.98, r);

// the atlas made a cell at a time, the browser answering between them; the next makeAtlas() hands it over
export async function prepareAtlas(breathe: () => Promise<void>): Promise<void> {
  queue = [];
  let t: THREE.CanvasTexture;
  try {
    t = makeAtlas();
  } finally {
    const q = queue;
    queue = null;
    for (const f of q) { f(); await breathe(); }
  }
  t.needsUpdate = true;
  prepared = t;
}

export function makeAtlas(): THREE.CanvasTexture {
  if (prepared) {
    const t = prepared;
    prepared = null;
    return t;
  }
  const c = document.createElement('canvas');
  c.width = c.height = CELL * ATLAS_GRID;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);

  // soft glow: bright centre, long smooth skirt
  pixelCell(g, SPR.glow, 256, (_u, _v, r) => {
    const core = Math.exp(-r * r * 9);
    const skirt = Math.pow(Math.max(0, 1 - r), 2.2);
    return [1, (core * 0.75 + skirt * 0.45) * edge(r)];
  });

  // three smoke puffs: billowed edge, lit from above
  for (let k = 0; k < 3; k++) {
    const n = makeNoise(16, 101 + k * 37);
    pixelCell(g, SPR.smokeA + k, 256, (u, v, r) => {
      const big = fbm(n, u * 2.2 + 8, v * 2.2 + 8, 4);
      const fine = fbm(n, u * 5 + 3, v * 5 + 11, 3);
      const body = 1 - r * (0.95 + (big - 0.5) * 1.5);
      const a = sstep(0.0, 0.55, body) * (0.72 + fine * 0.5);
      const light = 0.62 + 0.3 * (-v * 0.5 + 0.5) + (fine - 0.5) * 0.35 + (big - 0.5) * 0.2;
      return [light, a * edge(r)];
    });
  }

  // spark: a tight hot dot with a little halo
  pixelCell(g, SPR.spark, 128, (_u, _v, r) => [1, (Math.exp(-r * r * 26) + Math.exp(-r * r * 5) * 0.28) * edge(r)]);

  // thin ring
  pixelCell(g, SPR.ring, 512, (_u, _v, r) => {
    const d = Math.abs(r - 0.8);
    return [1, (Math.exp(-(d * d) / 0.0009) + Math.exp(-(d * d) / 0.006) * 0.3) * edge(r)];
  });

  // shock ring: hard leading edge, soft trailing inside
  pixelCell(g, SPR.shock, 512, (_u, _v, r) => {
    const out = 1 - sstep(0.8, 0.84, r);
    const inner = Math.pow(sstep(0.2, 0.82, r), 3.2);
    return [1, out * inner * edge(r)];
  });

  // flare: a soft four-point glint
  pixelCell(g, SPR.flare, 256, (u, v, r) => {
    const ax = Math.exp(-Math.abs(v) * 34) * Math.pow(Math.max(0, 1 - Math.abs(u)), 2.4);
    const ay = Math.exp(-Math.abs(u) * 34) * Math.pow(Math.max(0, 1 - Math.abs(v)), 2.4);
    const core = Math.exp(-r * r * 30);
    return [1, Math.min(1, ax + ay + core) * edge(r)];
  });

  // burst: uneven rays around a hot centre
  {
    const n = makeNoise(32, 77);
    pixelCell(g, SPR.burst, 256, (_u, _v, r, ang) => {
      const t = (ang / (Math.PI * 2) + 0.5) * 32;
      const rays = Math.pow(n(t, 0.5), 2.2) * 0.9 + Math.pow(n(t * 3, 7.5), 3) * 0.5;
      const reach = 0.25 + rays * 0.75;
      const a = Math.pow(Math.max(0, 1 - r / reach), 1.6) + Math.exp(-r * r * 14) * 0.9;
      return [1, Math.min(1, a) * edge(r)];
    });
  }

  // disc: a pool of light, flat in the middle
  pixelCell(g, SPR.disc, 128, (_u, _v, r) => [1, Math.pow(Math.max(0, 1 - r * r), 2) * edge(r)]);

  // streak: a long soft dash (stretched further by the shader)
  pixelCell(g, SPR.streak, 256, (u, v) => {
    const along = Math.pow(Math.max(0, 1 - Math.abs(u)), 1.4);
    const across = Math.exp(-v * v * 60);
    return [1, along * across];
  });

  // ember: a small uneven glowing bit
  {
    const n = makeNoise(8, 5);
    pixelCell(g, SPR.ember, 128, (u, v, r) => {
      const w = 0.55 + (n(u * 2 + 4, v * 2 + 4) - 0.5) * 0.5;
      return [1, (Math.exp(-(r * r) / (w * w * 0.16)) + Math.exp(-r * r * 4) * 0.2) * edge(r)];
    });
  }

  // shapes drawn with paths: debris chunks, confetti, grass blades
  const cellOrigin = (cell: number): [number, number] => [(cell % ATLAS_GRID) * CELL + CELL / 2, Math.floor(cell / ATLAS_GRID) * CELL + CELL / 2];
  const r = rng(9001);
  for (let k = 0; k < 2; k++) {
    const [ox, oy] = cellOrigin(SPR.chunkA + k);
    const pts: [number, number][] = [];
    const sides = 5 + k * 2;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + r() * 0.5;
      const rad = CELL * (0.2 + r() * 0.2);
      pts.push([ox + Math.cos(a) * rad, oy + Math.sin(a) * rad * (0.7 + k * 0.2)]);
    }
    const path = (): void => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    };
    const grad = g.createLinearGradient(ox - CELL * 0.3, oy - CELL * 0.3, ox + CELL * 0.3, oy + CELL * 0.3);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.55, '#b9b9b9');
    grad.addColorStop(1, '#6a6a6a');
    g.fillStyle = grad;
    path();
    g.fill();
    // one facet line so it reads as a solid piece
    g.save();
    path();
    g.clip();
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    g.lineTo(ox + CELL * 0.03, oy - CELL * 0.02);
    g.lineTo(pts[Math.floor(sides / 2)][0], pts[Math.floor(sides / 2)][1]);
    g.lineTo(ox + CELL * 0.5, oy + CELL * 0.5);
    g.closePath();
    g.fill();
    g.restore();
  }
  {
    const [ox, oy] = cellOrigin(SPR.confetti);
    const w = CELL * 0.62, h = CELL * 0.36;
    const grad = g.createLinearGradient(ox - w / 2, oy - h / 2, ox + w / 2, oy + h / 2);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, '#c8c8c8');
    g.fillStyle = grad;
    g.beginPath();
    g.roundRect(ox - w / 2, oy - h / 2, w, h, CELL * 0.05);
    g.fill();
  }
  {
    const [ox, oy] = cellOrigin(SPR.blade);
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 3; i++) {
      const bx = ox + (i - 1) * CELL * 0.17;
      const lean = (i - 1) * CELL * 0.1 + (r() - 0.5) * CELL * 0.08;
      const hgt = CELL * (0.26 + r() * 0.1);
      g.beginPath();
      g.moveTo(bx - CELL * 0.035, oy + hgt);
      g.quadraticCurveTo(bx + lean * 0.4, oy, bx + lean, oy - hgt);
      g.quadraticCurveTo(bx + lean * 0.5 + CELL * 0.03, oy, bx + CELL * 0.035, oy + hgt);
      g.closePath();
      g.fill();
    }
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace; // brightness and coverage, used as plain numbers
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.premultiplyAlpha = false;
  return t;
}

// Tiling noise for flames and plasma: R and G hold two unrelated fields, B a finer one.
export function makeNoiseTexture(): THREE.DataTexture {
  const N = 128;
  const a = makeNoise(8, 11), b = makeNoise(8, 23), c = makeNoise(16, 47);
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = (x / N) * 8, v = (y / N) * 8;
      // octaves double the lattice frequency, which keeps the tile seamless
      const fa = a(u, v) * 0.55 + a(u * 2, v * 2) * 0.3 + a(u * 4, v * 4) * 0.15;
      const fb = b(u, v) * 0.55 + b(u * 2, v * 2) * 0.3 + b(u * 4, v * 4) * 0.15;
      const fc = c(u * 2, v * 2) * 0.6 + c(u * 4, v * 4) * 0.4;
      const i = (y * N + x) * 4;
      data[i] = fa * 255;
      data[i + 1] = fb * 255;
      data[i + 2] = fc * 255;
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
