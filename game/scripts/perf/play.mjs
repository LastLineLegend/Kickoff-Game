// Frame times as a player gets them: a visible (headed) browser on its real clock, a 3v3 match, the player driving,
// boosting, jumping and flying. Per frame: the time between frames (what the eye gets), the JavaScript time of the
// frame (game.frame: simulation, animation, effects and handing the draw to the GPU) and, where the browser has GPU
// timer queries, the GPU time of the frame. Also long tasks, the JS heap's growth (garbage) and what a frame draws.
//   node scripts/perf/play.mjs [--query '?mode=match&team=3'] [--secs 20] [--warm 4] [--pos -2889,-1186]
//                              [--size 1920,1080] [--fullscreen] [--label name] [--json out.json]
// Needs the dev server or GAME_URL. Muted (?noaudio is added). The window opens where --pos says (screen pixels,
// top-left of the main display is 0,0), so it can stay off the screen you are working on.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { CHROME, ARGS, arg } from '../lib.mjs';

const base = process.env.GAME_URL ?? 'http://127.0.0.1:5580/';
let query = String(arg('query', '?mode=match&team=3'));
// muted
for (const f of ['noaudio']) if (!new RegExp(f).test(query)) query += (query.includes('?') ? '&' : '?') + f;
const secs = +arg('secs', 20), warmSecs = +arg('warm', 4);
const [px, py] = String(arg('pos', '0,0')).split(',').map(Number);
const [sw, sh] = String(arg('size', '1920,1080')).split(',').map(Number);
const full = !!arg('fullscreen', false);
const args = [...ARGS, `--window-position=${px},${py}`, `--window-size=${sw},${sh}`, ...(full ? ['--start-fullscreen'] : [])];
const browser = await chromium.launch({ executablePath: CHROME, headless: false, args });
const ctx = await browser.newContext({ viewport: null, deviceScaleFactor: undefined });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(base + query, { waitUntil: 'load' });
await page.waitForFunction(() => window.__loadTimes?.lift, null, { timeout: 90000 });
await page.bringToFront();

const info = await page.evaluate(() => {
  const g = window.__game, r = g.bundle.renderer, gl = r.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?', dpr: devicePixelRatio, css: [innerWidth, innerHeight],
    buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], tier: g.bundle.quality, auto: g.bundle.auto, ratio: r.getPixelRatio(),
    timer: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'), screen: [screen.width, screen.height],
  };
});

// the player: drive and boost, jump, double jump and fly on boost nose-up, land, again; the bots play the rest
await page.evaluate(() => {
  const g = window.__game;
  g.menuOpen = false; g.paused = false;
  g.input.script = (t) => {
    const k = t % 480; // 4 s at 120 steps a second
    if (k < 150) return { throttle: 1, boost: k > 40, steer: Math.sin(t / 70) * 0.5 };
    if (k < 160) return { throttle: 1, jump: true };
    if (k < 170) return { throttle: 1 };
    if (k < 178) return { throttle: 1, jump: true, pitch: 0 };
    if (k < 330) return { throttle: 1, boost: true, pitch: k < 200 ? 1 : 0.15, roll: 0 };
    return { throttle: 1, boost: k % 60 < 30, steer: -0.4 };
  };
});

await page.waitForTimeout(warmSecs * 1000);
const r = await page.evaluate(async (secs) => {
  const g = window.__game, R = g.bundle.renderer, gl = R.getContext();
  // with the new Auto quality running, its own GPU timer is read (WebGL allows one timer query at a time)
  const fromAuto = !!window.__autoq?.gpuTimer;
  if (fromAuto) window.__autoqGpuSamples = [];
  const ext = fromAuto ? null : gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const frameTimes = [], cpu = [], gpu = [], calls = [], tris = [], longTasks = [];
  const heap = [];
  const pending = [];
  const orig = g.frame.bind(g);
  let collecting = true;
  g.frame = (t) => {
    let q = null;
    if (ext && collecting && pending.length < 6) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
    const a = performance.now();
    orig(t);
    cpu.push(performance.now() - a);
    if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q); }
    calls.push(R.info.render.calls); tris.push(R.info.render.triangles);
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = pending[i];
      if (gl.getQueryParameter(p, gl.QUERY_RESULT_AVAILABLE)) {
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(p, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(p); pending.splice(i, 1);
      }
    }
  };
  const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) longTasks.push(Math.round(e.duration)); });
  try { po.observe({ type: 'longtask', buffered: false }); } catch { /* none */ }
  let last = 0;
  const end = performance.now() + secs * 1000;
  let heapTimer = setInterval(() => { const m = performance.memory; if (m) heap.push([performance.now(), m.usedJSHeapSize]); }, 50);
  await new Promise((done) => {
    const tick = (t) => {
      if (last) frameTimes.push(t - last);
      last = t;
      if (performance.now() < end) requestAnimationFrame(tick); else done();
    };
    requestAnimationFrame(tick);
  });
  collecting = false;
  if (fromAuto) { gpu.push(...window.__autoqGpuSamples); window.__autoqGpuSamples = undefined; }
  clearInterval(heapTimer);
  po.disconnect();
  g.frame = orig;
  // garbage: add up every rise of the heap between samples (a fall is a collection)
  let made = 0, gcs = 0;
  for (let i = 1; i < heap.length; i++) { const d = heap[i][1] - heap[i - 1][1]; if (d > 0) made += d; else if (d < -1e6) gcs++; }
  const span = heap.length > 1 ? (heap[heap.length - 1][0] - heap[0][0]) / 1000 : 1;
  const q = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2); };
  const stat = (a) => ({ n: a.length, p50: q(a, 0.5), p95: q(a, 0.95), p99: q(a, 0.99), max: q(a, 1) });
  const over = (a, ms) => a.filter((x) => x > ms).length;
  // when the late frames came (seconds into the sample) and how late: a pattern says what caused them
  let acc = 0; const lateAt = [];
  for (const x of frameTimes) { acc += x; if (x > 17.5 && lateAt.length < 40) lateAt.push(`${(acc / 1000).toFixed(2)}:${Math.round(x)}`); }
  return {
    frame: stat(frameTimes), fps: +(frameTimes.length / secs).toFixed(1),
    over: { '8.3ms': over(frameTimes, 8.6), '16.7ms': over(frameTimes, 17.5), '33ms': over(frameTimes, 34), '50ms': over(frameTimes, 50) },
    cpu: stat(cpu), gpu: stat(gpu), calls: q(calls, 0.5), tris: q(tris, 0.5), longTasks: longTasks.sort((a, b) => b - a).slice(0, 12),
    garbageMBs: +(made / 1e6 / span).toFixed(2), bigGcs: gcs, lateAt,
    tier: g.bundle.quality, ratio: R.getPixelRatio(), phase: g.match.phase, score: g.match.score.join('-'),
  };
}, secs);

let load = '';
try { load = (await import('node:os')).loadavg().map((x) => x.toFixed(1)).join(' '); } catch { /* none */ }
const out = { label: arg('label', query), query, info, ...r, load, errors: errors.slice(0, 5) };
console.log(JSON.stringify(out));
const json = arg('json', '');
if (json) writeFileSync(String(json), JSON.stringify(out, null, 1));
await browser.close();
