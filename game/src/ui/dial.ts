// Ring instruments drawn on a canvas: a soft dark backing, a band of separate segments that light up to a value,
// guide lines, an inner scale and a pointer. The backing and the lit band (with its glow) are painted once per size into offscreen
// layers; a frame that changes only clips the lit layer to the value, so nothing is blurred or filtered during play.
// All sizes are in units of a box 200 across; angles are degrees clockwise from twelve o'clock.

export type RGB = [number, number, number];
export type Palette = { from: RGB; to: RGB; glow: RGB };

export type RingSpec = {
  segs: number; // separate segments in the band
  start: number; // where the band begins
  sweep: number; // how far round it runs (360 = a closed ring)
  r0: number; r1: number; // inner and outer radius of the band
  gap: number; // space between two segments
  disc: number; // radius the dark backing holds its depth to, before it fades out
  back: number; // 0-1, how dense the backing is
  scale: number; // radius of the inner scale line, 0 for none
  ticks: number; // divisions of the scale
  major: number; // every nth division is a long mark
  palettes: Palette[];
  // a stepped band (from our earlier game): the band in equal sectors, each further out and thicker than the
  // last, with a fine white line along the inner edge of what is lit, stepping out between sectors
  steps?: { r0: number[]; r1: number[] };
};

export type RingDraw = {
  mix: number; // 0 = first palette, 1 = second
  needle: number; // 0-1, the pointer at the value
  rail: number; // 0-1, the outer line that lights when the band is whole
  pulse: number; // 0-1, a flash over the lit band and a ring leaving the housing
  burn: number; // 0-1, the leading edge running hot
  high?: number; // 0-1, a nearly full tank: the middle glows
};

const TAU = Math.PI * 2;
const rad = (deg: number): number => ((deg - 90) * Math.PI) / 180;
const css = (c: RGB, a = 1): string => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const WHITE: RGB = [255, 255, 255];

export class Ring {
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private spec: RingSpec;
  private face: HTMLCanvasElement;
  private lit: HTMLCanvasElement[] = [];
  private px = 0;
  private a0: number;
  private a1: number;
  private stale = true;

  constructor(cv: HTMLCanvasElement, spec: RingSpec) {
    this.cv = cv;
    this.ctx = cv.getContext('2d') as CanvasRenderingContext2D;
    this.spec = spec;
    this.a0 = rad(spec.start);
    this.a1 = rad(spec.start + spec.sweep);
    this.face = document.createElement('canvas');
    for (let i = 0; i < spec.palettes.length; i++) this.lit.push(document.createElement('canvas'));
  }

  // The layout size may have changed: the next draw measures the canvas and paints the layers again.
  invalidate(): void {
    this.stale = true;
  }

  // which sector a share of the band (0-1) is in, and that sector's inner and outer radius
  private sector(f: number): number {
    const st = this.spec.steps;
    return st ? Math.min(st.r0.length - 1, Math.max(0, Math.floor(f * st.r0.length))) : 0;
  }
  private rIn(f: number): number { const st = this.spec.steps; return st ? st.r0[this.sector(f)] : this.spec.r0; }
  private rOut(f: number): number { const st = this.spec.steps; return st ? st.r1[this.sector(f)] : this.spec.r1; }
  private rMax(): number { const st = this.spec.steps; return st ? Math.max(...st.r1) : this.spec.r1; }

  private segPath(g: CanvasRenderingContext2D, i: number, c: number, u: number): void {
    const s = this.spec;
    const pitch = (this.a1 - this.a0) / s.segs;
    const a = this.a0 + (i + 0.5) * pitch;
    const ca = Math.cos(a), sa = Math.sin(a);
    const f = (i + 0.5) / s.segs;
    const r0 = this.rIn(f), r1 = this.rOut(f);
    const h0 = (pitch * r0 - s.gap) / 2, h1 = (pitch * r1 - s.gap) / 2;
    g.moveTo(c + (r0 * ca + h0 * sa) * u, c + (r0 * sa - h0 * ca) * u);
    g.lineTo(c + (r1 * ca + h1 * sa) * u, c + (r1 * sa - h1 * ca) * u);
    g.lineTo(c + (r1 * ca - h1 * sa) * u, c + (r1 * sa + h1 * ca) * u);
    g.lineTo(c + (r0 * ca - h0 * sa) * u, c + (r0 * sa + h0 * ca) * u);
    g.closePath();
  }

  private build(): boolean {
    const size = this.cv.clientWidth;
    if (size < 8) return false;
    const px = Math.round(size * Math.min(2, window.devicePixelRatio || 1));
    this.stale = false;
    if (px === this.px) return true;
    this.px = px;
    const s = this.spec;
    const c = px / 2, u = px / 200;
    const closed = s.sweep >= 360;
    this.cv.width = px;
    this.cv.height = px;

    // ---- what never changes: backing, guide lines, empty sockets, scale ----
    const f = this.face;
    f.width = px;
    f.height = px;
    const g = f.getContext('2d') as CanvasRenderingContext2D;
    // a soft dark backing with no hard edge: dense under the instrument, gone by the edge of the box
    const k0 = s.disc / 100;
    const grad = g.createRadialGradient(c, c, 0, c, c, 100 * u);
    grad.addColorStop(0, `rgba(11,17,32,${0.9 * s.back})`);
    grad.addColorStop(k0 * 0.7, `rgba(6,9,16,${0.86 * s.back})`);
    grad.addColorStop(k0, `rgba(4,6,11,${0.66 * s.back})`);
    grad.addColorStop(k0 + (1 - k0) * 0.5, `rgba(3,5,9,${0.24 * s.back})`);
    grad.addColorStop(1, 'rgba(3,5,9,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, px, px);
    // guide lines: a fine line outside the band with a stop at each end, lit from above
    const guide = g.createLinearGradient(0, c - 100 * u, 0, c + 100 * u);
    guide.addColorStop(0, 'rgba(255,255,255,0.42)');
    guide.addColorStop(0.5, 'rgba(255,255,255,0.2)');
    guide.addColorStop(1, 'rgba(255,255,255,0.12)');
    g.strokeStyle = guide;
    g.lineWidth = 0.8 * u;
    g.beginPath();
    if (closed) g.arc(c, c, (this.rMax() + 3.1) * u, 0, TAU);
    else g.arc(c, c, (this.rMax() + 3.1) * u, this.a0, this.a1);
    g.stroke();
    if (!closed) {
      for (const [a, f] of [[this.a0, 0], [this.a1, 1]] as const) {
        g.beginPath();
        g.moveTo(c + Math.cos(a) * (this.rIn(f) - 1) * u, c + Math.sin(a) * (this.rIn(f) - 1) * u);
        g.lineTo(c + Math.cos(a) * (this.rMax() + 5.6) * u, c + Math.sin(a) * (this.rMax() + 5.6) * u);
        g.stroke();
      }
    }
    // the empty sockets
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.beginPath();
    for (let i = 0; i < s.segs; i++) this.segPath(g, i, c, u);
    g.fill();
    // inner scale
    if (s.scale > 0) {
      g.strokeStyle = 'rgba(255,255,255,0.2)';
      g.lineWidth = 0.9 * u;
      g.beginPath();
      g.arc(c, c, s.scale * u, this.a0, this.a1);
      g.stroke();
      for (let i = 0; i <= s.ticks; i++) {
        const big = i % s.major === 0;
        const a = this.a0 + ((this.a1 - this.a0) * i) / s.ticks;
        const ra = (s.scale - (big ? 5.2 : 2.4)) * u, rb = (s.scale + 0.45) * u;
        g.strokeStyle = big ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.26)';
        g.lineWidth = (big ? 1.3 : 0.9) * u;
        g.beginPath();
        g.moveTo(c + Math.cos(a) * ra, c + Math.sin(a) * ra);
        g.lineTo(c + Math.cos(a) * rb, c + Math.sin(a) * rb);
        g.stroke();
      }
    }

    // ---- the band fully lit, once per palette ----
    for (let p = 0; p < s.palettes.length; p++) {
      const pal = s.palettes[p];
      const l = this.lit[p];
      l.width = px;
      l.height = px;
      const k = l.getContext('2d') as CanvasRenderingContext2D;
      const pitch = (this.a1 - this.a0) / s.segs;
      // glow first, then each segment with a brighter outer end
      k.shadowColor = css(pal.glow, 0.95);
      k.shadowBlur = 11 * u;
      for (let i = 0; i < s.segs; i++) {
        k.fillStyle = css(mixRGB(pal.from, pal.to, s.segs > 1 ? i / (s.segs - 1) : 1));
        k.beginPath();
        this.segPath(k, i, c, u);
        k.fill();
      }
      k.shadowColor = 'transparent';
      k.shadowBlur = 0;
      for (let i = 0; i < s.segs; i++) {
        const col = mixRGB(pal.from, pal.to, s.segs > 1 ? i / (s.segs - 1) : 1);
        const a = this.a0 + (i + 0.5) * pitch;
        const f = (i + 0.5) / s.segs, r0 = this.rIn(f), r1 = this.rOut(f);
        const lg = k.createLinearGradient(c + Math.cos(a) * r0 * u, c + Math.sin(a) * r0 * u, c + Math.cos(a) * r1 * u, c + Math.sin(a) * r1 * u);
        lg.addColorStop(0, css(mixRGB(col, WHITE, 0.04)));
        lg.addColorStop(1, css(mixRGB(col, WHITE, 0.52)));
        k.fillStyle = lg;
        k.beginPath();
        this.segPath(k, i, c, u);
        k.fill();
      }
    }
    return true;
  }

  // v: 0-1, how much of the band is lit. Segments light part by part, so the reading is exact.
  // Returns false when the canvas has no size yet (nothing was drawn).
  draw(v: number, o: RingDraw): boolean {
    if (this.stale && !this.build()) return false;
    const g = this.ctx, px = this.px, c = px / 2, u = px / 200, s = this.spec;
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    const av = this.a0 + (this.a1 - this.a0) * v;
    const closed = s.sweep >= 360;
    const pal = s.palettes[o.mix > 0.5 && s.palettes.length > 1 ? 1 : 0];
    g.clearRect(0, 0, px, px);
    g.drawImage(this.face, 0, 0);
    const high = o.high ?? 0;
    if (high > 0.01) {
      // a nearly full tank: the middle of the instrument glows
      const rr = (this.rIn(0) - 2) * u;
      const hg = g.createRadialGradient(c, c, 0, c, c, rr);
      hg.addColorStop(0, 'rgba(255,255,255,' + (0.3 * high).toFixed(3) + ')');
      hg.addColorStop(0.55, 'rgba(255,255,255,' + (0.12 * high).toFixed(3) + ')');
      hg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = hg;
      g.beginPath();
      g.arc(c, c, rr, 0, TAU);
      g.fill();
    }
    if (v > 0.0005) {
      g.save();
      g.beginPath();
      g.moveTo(c, c);
      g.arc(c, c, 100 * u, closed ? this.a0 : this.a0 - 0.22, v > 0.9995 && !closed ? this.a1 + 0.22 : av);
      g.closePath();
      g.clip();
      if (o.mix < 0.995 || this.lit.length < 2) {
        g.globalAlpha = this.lit.length < 2 ? 1 : 1 - o.mix;
        g.drawImage(this.lit[0], 0, 0);
      }
      if (o.mix > 0.005 && this.lit.length > 1) {
        g.globalAlpha = o.mix;
        g.drawImage(this.lit[1], 0, 0);
      }
      const hot = this.lit[o.mix > 0.5 && this.lit.length > 1 ? 1 : 0];
      if (o.pulse > 0.01) {
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = Math.min(1, o.pulse);
        g.drawImage(hot, 0, 0);
      }
      if (o.burn > 0.01) {
        // only the last stretch before the pointer
        g.beginPath();
        g.moveTo(c, c);
        g.arc(c, c, 100 * u, Math.max(this.a0 - 0.22, av - 0.5), av);
        g.closePath();
        g.clip();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = o.burn * 0.75;
        g.drawImage(hot, 0, 0);
      }
      g.restore();
      const st = s.steps;
      if (st) {
        // the fine white line along the inner edge of what is lit, stepping out at each sector
        g.save();
        g.strokeStyle = 'rgba(255,255,255,0.92)';
        g.lineWidth = 1.05 * u;
        g.shadowColor = 'rgba(255,255,255,0.5)';
        g.shadowBlur = 2.5 * u;
        const n = st.r0.length;
        for (let k = 0; k < n; k++) {
          const f0 = k / n, f1 = (k + 1) / n;
          if (v <= f0) break;
          const b0 = this.a0 + (this.a1 - this.a0) * f0, b1 = this.a0 + (this.a1 - this.a0) * Math.min(f1, v);
          const r = (st.r0[k] - 0.9) * u;
          g.beginPath();
          g.arc(c, c, r, b0, b1);
          g.stroke();
          if (v > f1 && k < n - 1) {
            const a = this.a0 + (this.a1 - this.a0) * f1, r2 = (st.r0[k + 1] - 0.9) * u;
            g.beginPath();
            g.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
            g.lineTo(c + Math.cos(a) * r2, c + Math.sin(a) * r2);
            g.stroke();
          }
        }
        g.restore();
      }
      // the exact value as a fine line on the scale
      if (s.scale > 0) {
        g.strokeStyle = css(mixRGB(mixRGB(pal.from, pal.to, v), WHITE, 0.25));
        g.lineWidth = 1.7 * u;
        g.beginPath();
        g.arc(c, c, s.scale * u, this.a0, av);
        g.stroke();
      }
    }
    if (o.rail > 0.01) {
      g.save();
      g.globalAlpha = o.rail;
      g.shadowColor = css(pal.glow, 0.9);
      g.shadowBlur = 5 * u;
      g.strokeStyle = css(mixRGB(pal.to, WHITE, 0.4));
      g.lineWidth = 1.1 * u;
      g.beginPath();
      if (closed) g.arc(c, c, (this.rMax() + 3.1) * u, 0, TAU);
      else g.arc(c, c, (this.rMax() + 3.1) * u, this.a0, this.a1);
      g.stroke();
      g.restore();
    }
    if (o.needle > 0.01) {
      const ra = (s.scale > 0 ? s.scale - 3.4 : s.r0 - 3) * u, rb = (this.rOut(Math.min(v, 0.9999)) + 2.6) * u;
      g.save();
      g.globalAlpha = o.needle;
      g.shadowColor = css(pal.glow, 1);
      g.shadowBlur = (5 + 5 * o.burn) * u;
      g.strokeStyle = '#fff';
      g.lineWidth = 1.5 * u;
      g.lineCap = 'butt';
      g.beginPath();
      g.moveTo(c + Math.cos(av) * ra, c + Math.sin(av) * ra);
      g.lineTo(c + Math.cos(av) * rb, c + Math.sin(av) * rb);
      g.stroke();
      g.restore();
    }
    if (o.pulse > 0.01) {
      g.save();
      g.globalAlpha = o.pulse * 0.75;
      g.strokeStyle = '#fff';
      g.lineWidth = 1.3 * u;
      g.beginPath();
      g.arc(c, c, Math.min(99, this.rMax() + 4.5 + (1 - o.pulse) * 9) * u, 0, TAU);
      g.stroke();
      g.restore();
    }
    return true;
  }
}
