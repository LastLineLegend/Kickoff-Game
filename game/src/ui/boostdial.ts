// The boost meter's band, on the exact form of our earlier game's:
// a fine frame arc over 225 degrees from six o'clock clockwise, ticks where its five unequal sections meet, and
// each section a run of small blocks set further out and thicker than the last; a block lights in proportion to
// how much of it the value covers, the colour grows more intense along the band and the last section runs white,
// and a fine white line traces the inside of what is lit, stepping out between sections. Our colours, backing,
// number and label (blendi, 2026-11-25: "copy exactly the form ... not the exact colors or the number font").
// Units: the old game's, where o is the frame arc's radius (here 62.5 in a box 200 across).

import type { Palette, RGB, RingDraw } from './dial.ts';

const START = 180, END = 405; // degrees clockwise from twelve o'clock
const EDGES = [180, 220, 265, 315, 360, 405]; // where the sections meet
const R_IN = [0.9, 0.945, 0.985, 1.005, 1.075]; // each section's inner radius (x o)
const THICK = [0.1, 0.135, 0.165, 0.195, 0.27]; // and its thickness (x o)
const BLOCK = [3.1, 3.1, 3.2, 3.3, 4.1]; // a block's width (degrees)
const PITCH = 5; // about one block every 5 degrees
const O = 62.5;

const rad = (deg: number): number => ((deg - 90) * Math.PI) / 180;
const css = (c: RGB, a = 1): string => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const WHITE: RGB = [255, 255, 255];

type Block = { a0: number; a1: number; seg: number; f0: number; f1: number };
const BLOCKS: Block[] = (() => {
  const out: Block[] = [];
  for (let t = 0; t < 5; t++) {
    const s0 = EDGES[t], s1 = EDGES[t + 1];
    const n = Math.round((s1 - s0) / PITCH), step = (s1 - s0) / n;
    for (let k = 0; k < n; k++) {
      const mid = s0 + step * (k + 0.5), w = BLOCK[t];
      out.push({ a0: mid - w / 2, a1: mid + w / 2, seg: t, f0: (s0 + step * k - START) / (END - START), f1: (s0 + step * (k + 1) - START) / (END - START) });
    }
  }
  return out;
})();

export class BoostDial {
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private palettes: Palette[];
  private face: HTMLCanvasElement;
  private px = 0;
  private stale = true;

  constructor(cv: HTMLCanvasElement, palettes: Palette[]) {
    this.cv = cv;
    this.ctx = cv.getContext('2d') as CanvasRenderingContext2D;
    this.palettes = palettes;
    this.face = document.createElement('canvas');
  }

  invalidate(): void {
    this.stale = true;
  }

  private build(): boolean {
    const size = this.cv.clientWidth;
    if (size < 8) return false;
    const px = Math.round(size * Math.min(2, window.devicePixelRatio || 1));
    this.stale = false;
    if (px === this.px) return true;
    this.px = px;
    this.cv.width = px;
    this.cv.height = px;
    const f = this.face;
    f.width = px;
    f.height = px;
    const g = f.getContext('2d') as CanvasRenderingContext2D;
    const c = px / 2, u = px / 200, o = O * u;
    // our soft dark backing
    const grad = g.createRadialGradient(c, c, 0, c, c, 100 * u);
    grad.addColorStop(0, 'rgba(11,17,32,0.9)');
    grad.addColorStop(0.62, 'rgba(6,9,16,0.86)');
    grad.addColorStop(0.88, 'rgba(4,6,11,0.66)');
    grad.addColorStop(0.94, 'rgba(3,5,9,0.24)');
    grad.addColorStop(1, 'rgba(3,5,9,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, px, px);
    // the frame arc and the ticks where the sections meet, with a dot at each tick's foot
    g.strokeStyle = 'rgba(190,206,235,0.62)';
    g.lineWidth = o * 0.018;
    g.lineCap = 'butt';
    g.beginPath();
    g.arc(c, c, o, rad(START), rad(END));
    g.stroke();
    EDGES.forEach((e, i) => {
      const long = e === 360 || e === 405, first = i === 0;
      const r2 = o * (long ? 1.42 : first ? 1.22 : 1.13);
      const a = rad(e);
      g.beginPath();
      g.moveTo(c + Math.cos(a) * o, c + Math.sin(a) * o);
      g.lineTo(c + Math.cos(a) * r2, c + Math.sin(a) * r2);
      g.stroke();
      if (!first && e !== 405) {
        g.beginPath();
        g.arc(c + Math.cos(a) * o, c + Math.sin(a) * o, o * 0.022, 0, Math.PI * 2);
        g.fillStyle = 'rgba(200,214,240,0.72)';
        g.fill();
      }
    });
    return true;
  }

  // the blocks' colour along the band (0 at the start, 1 by the fifth section), and the last section's
  private colour(p: Palette, blk: Block): { fill: RGB; glow: RGB } {
    if (blk.seg === 4) return { fill: WHITE, glow: mix(p.glow, WHITE, 0.6) };
    const a = Math.min(1, (blk.f0 + blk.f1) / 2 / 0.8);
    return { fill: mix(p.from, p.to, a), glow: mix(p.glow, p.to, a * 0.5) };
  }

  draw(v: number, o: RingDraw): boolean {
    if (this.stale && !this.build()) return false;
    const g = this.ctx, px = this.px, c = px / 2, u = px / 200, R = O * u;
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    g.clearRect(0, 0, px, px);
    g.drawImage(this.face, 0, 0);
    const high = o.high ?? 0;
    if (high > 0.01) {
      const rr = R * 0.95;
      const hg = g.createRadialGradient(c, c, 0, c, c, rr);
      hg.addColorStop(0, 'rgba(255,255,255,' + (0.3 * high).toFixed(3) + ')');
      hg.addColorStop(0.5, 'rgba(255,255,255,' + (0.13 * high).toFixed(3) + ')');
      hg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = hg;
      g.beginPath();
      g.arc(c, c, rr, 0, Math.PI * 2);
      g.fill();
    }
    // the blocks: each lit in proportion to how much of it the value covers, in the palette blended toward low
    const p0 = this.palettes[0], p1 = this.palettes[1] ?? p0;
    const k = o.mix;
    const pal: Palette = { from: mix(p0.from, p1.from, k), to: mix(p0.to, p1.to, k), glow: mix(p0.glow, p1.glow, k) };
    for (const blk of BLOCKS) {
      const t = v <= blk.f0 ? 0 : v >= blk.f1 ? 1 : (v - blk.f0) / (blk.f1 - blk.f0);
      if (t <= 0) continue;
      const r0 = R * (R_IN[blk.seg] + 0.035), r1 = r0 + R * THICK[blk.seg];
      const col = this.colour(pal, blk);
      g.shadowColor = css(col.glow, 0.85);
      g.shadowBlur = R * 0.09;
      g.fillStyle = css(col.fill, t);
      g.beginPath();
      g.arc(c, c, r1, rad(blk.a0), rad(blk.a1));
      g.arc(c, c, r0, rad(blk.a1), rad(blk.a0), true);
      g.closePath();
      g.fill();
      if (o.pulse > 0.01) {
        // a pickup: the lit blocks flash
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = css(mix(col.fill, WHITE, 0.5), t * Math.min(1, o.pulse) * 0.8);
        g.fill();
        g.globalCompositeOperation = 'source-over';
      }
    }
    g.shadowBlur = 0;
    // the white line along the inside of what is lit, stepping out between sections
    if (v > 0) {
      const av = START + (END - START) * v;
      g.strokeStyle = 'rgba(255,255,255,0.95)';
      g.lineWidth = R * 0.02;
      g.shadowColor = 'rgba(255,255,255,0.5)';
      g.shadowBlur = R * 0.04;
      for (let t = 0; t < 5; t++) {
        const s0 = EDGES[t], s1 = Math.min(EDGES[t + 1], av);
        if (s1 <= s0) break;
        const r = R * R_IN[t];
        g.beginPath();
        g.arc(c, c, r, rad(s0), rad(s1));
        g.stroke();
        if (av > EDGES[t + 1] && t < 4) {
          const a = rad(EDGES[t + 1]), r2 = R * R_IN[t + 1];
          g.beginPath();
          g.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
          g.lineTo(c + Math.cos(a) * r2, c + Math.sin(a) * r2);
          g.stroke();
        }
      }
      g.shadowBlur = 0;
    }
    return true;
  }
}
