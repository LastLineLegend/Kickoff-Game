// Auto quality as it runs (src/render/autoquality.ts, not only its decisions): a made-up screen, graphics chip and clock.
//   node tests/autolive.test.ts
// A frame may start while fewer than two are still on the GPU, on the screen's next refresh, as in a browser.
let T = 1000;
const store = new Map<string, string>();
const G = globalThis as unknown as Record<string, unknown>;
G.window = G;
G.location = { search: '' };
G.__loadTimes = { lift: 1 };
G.addEventListener = () => {};
G.document = { hidden: false, addEventListener: () => {} };
Object.defineProperty(G, 'localStorage', { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) } });
performance.now = () => T;
const { AutoQuality } = await import('../src/render/autoquality.ts');

let fails = 0, passes = 0;
const ok = (c: boolean, m: string): void => { if (c) passes++; else { fails++; console.log('FAIL ' + m); } };

// ms a frame: JavaScript, the GPU whatever the resolution, the GPU at full resolution, and work no timer shows
type Load = { js: number; fixed: number; px: number; untimed?: number };
type Query = { ms: number; at: number; gen: number };
class Sim {
  scale = 1;
  gen = 0; // goes up when the context is lost: the answers waited for never come
  hz: number;
  auto: { auto: boolean };
  restored: () => void = () => {};
  private queue: number[] = [];
  private gpuFree = 0;
  private open: Query | null = null;
  private asked: Query[] = [];
  private js = 0;
  private drew = false;
  private game;

  constructor(hz: number, timer: boolean) {
    store.clear();
    this.hz = hz;
    const gl = {
      RENDERER: 1, QUERY_RESULT_AVAILABLE: 5, QUERY_RESULT: 6,
      canvas: { addEventListener: (_: string, f: () => void) => { this.restored = f; } },
      getExtension: (n: string) => (n.includes('timer') ? (timer ? { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 } : null) : { UNMASKED_RENDERER_WEBGL: 3 }),
      getParameter: (p: number) => (p === 2 ? false : 'a graphics card'),
      createQuery: (): Query => ({ ms: 0, at: Infinity, gen: this.gen }),
      beginQuery: (_: number, q: Query) => { this.open = q; q.at = Infinity; },
      endQuery: () => { if (this.open) this.asked.push(this.open); this.open = null; },
      getQueryParameter: (q: Query, p: number) => (q.gen !== this.gen ? null : p === 5 ? q.at <= T : q.ms * 1e6),
    };
    this.auto = { auto: true };
    const bundle = Object.assign(this.auto, { renderer: { getContext: () => gl }, quality: 'high', setAutoScale: (s: number) => { this.scale = s; } });
    this.game = { bundle, drawHeld: false, menuOpen: false, paused: false, frame: (_: number): void => { this.drew = true; T += this.js; } };
    new AutoQuality().init(this.game as never);
  }

  run(secs: number, l: Load): number {
    const end = T + secs * 1000, refresh = 1000 / this.hz;
    let n = 0;
    for (let k = Math.ceil(T / refresh); k * refresh < end;) {
      const now = (T = k * refresh);
      this.queue = this.queue.filter((x) => x > now);
      if (this.queue.length >= 2) { k++; continue; }
      this.drew = false;
      this.js = l.js;
      this.game.frame(now);
      if (this.drew) {
        n++;
        const ms = l.fixed + l.px * this.scale * this.scale;
        this.gpuFree = Math.max(T, this.gpuFree) + ms + (l.untimed ?? 0);
        this.queue.push(this.gpuFree);
        for (const q of this.asked) { q.ms = ms; q.at = this.gpuFree; }
        this.asked.length = 0;
      }
      k = Math.max(k + 1, Math.ceil(T / refresh - 1e-9));
    }
    T = end;
    return n / secs;
  }
}
const gpu = (ms: number, js = 3): Load => ({ js, fixed: ms * 0.3, px: ms * 0.7 });
const saved = (): string => JSON.parse(store.get('carball.auto.v3') ?? '{}').tier;

for (const [ms, least] of [[20, 55], [36, 55], [60, 33]]) {
  const s = new Sim(60, false);
  s.run(20, gpu(ms));
  const fps = s.run(10, gpu(ms));
  ok(fps >= least, `no GPU timer, ${ms} ms a frame: ${fps.toFixed(0)} fps at ${s.scale}`);
}
for (const ms of [26, 36]) {
  const s = new Sim(60, true);
  s.run(60, gpu(9));
  ok(s.scale === 1, 'a quick computer keeps full resolution');
  s.run(15, gpu(ms));
  const fps = s.run(10, gpu(ms));
  ok(fps > 55, `quick, then slow (${ms} ms, heat or a power saver): ${fps.toFixed(0)} fps within 15 s`);
}
{
  const s = new Sim(60, true);
  s.run(3, gpu(6));
  s.run(0.1, gpu(6));
  s.gen++;
  s.run(2, gpu(6));
  s.restored();
  s.run(30, gpu(36));
  ok((G.__autoq as { gpuMs: number | null }).gpuMs !== null, 'the GPU is still timed after a lost context comes back');
}
{
  const s = new Sim(30, true);
  s.run(60, gpu(6));
  ok(s.scale === 1, 'a real 30 Hz screen keeps full resolution');
}
for (const [js, ms] of [[9, 6], [3, 4]]) {
  G.screen = { width: 2560, height: 1440 };
  const s = new Sim(144, true);
  s.run(60, gpu(ms, js));
  s.hz = 60;
  G.screen = { width: 1920, height: 1080 };
  s.run(60, gpu(ms, js));
  ok(s.scale === 1, `moved from a 144 Hz screen to a 60 Hz one (JavaScript ${js} ms): full resolution (${s.scale})`);
}
{
  const s = new Sim(60, true);
  s.run(60, gpu(40));
  const settled = s.scale;
  s.auto.auto = false;
  s.scale = 1;
  s.run(3, gpu(40));
  s.auto.auto = true;
  s.run(3, gpu(40));
  ok(settled < 1 && s.scale === settled, `Auto, High, Auto: back to the resolution it had settled on (${settled}, ${s.scale})`);
}
{
  const s = new Sim(60, true);
  s.run(10, gpu(6));
  s.run(120, { ...gpu(6), untimed: 25 });
  ok(saved() === 'medium', `slow for a cause no timer shows: the next visit starts a tier down (${saved()})`);
}
console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
