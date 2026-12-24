// A first visit, measured: every long task on the main thread (anything over 50 ms keeps the browser from answering),
// when the cover lifts, and the frame gaps for some seconds after it, in the menu and then in a match that starts at
// once (so shaders and pictures met for the first time in play show up as hitches).
//   node scripts/perf/load.mjs [--cpu 4] [--net] [--runs 2] [--profile out.json] [--size 1600x900]
// GAME_URL (default the built copy on 5581). A new browser profile each run: nothing cached.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { CHROME, ARGS, arg } from '../lib.mjs';

const url = process.env.GAME_URL ?? 'http://127.0.0.1:5581/';
const cpu = Number(arg('cpu', 1));
const net = !!arg('net', false);
const runs = Number(arg('runs', 1));
const prof = arg('profile', '');
const [W, H] = String(arg('size', '1600x900')).split('x').map(Number);

const INIT = () => {
  const L = (window.__perf = { long: [], frames: [], lift: 0, ready: 0, match: 0 });
  try {
    new PerformanceObserver((list) => { for (const e of list.getEntries()) L.long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true });
  } catch { /* */ }
  let last = 0;
  const f = (t) => { if (last) L.frames.push([Math.round(t), Math.round((t - last) * 10) / 10]); last = t; requestAnimationFrame(f); };
  requestAnimationFrame(f);
  const watch = setInterval(() => {
    const b = document.getElementById('boot');
    // the game's own record of when its cover lifted (an early check can run before the cover is even parsed)
    const own = window.__loadTimes?.lift;
    if (!L.lift && own) L.lift = own;
    else if (!L.lift && b && b.classList.contains('off')) L.lift = Math.round(performance.now());
    if (!L.ready && window.__ready) window.__ready.then(() => { if (!L.ready) L.ready = Math.round(performance.now()); });
    if (L.lift && L.ready) clearInterval(watch);
  }, 10);
};

const summary = [];
for (let r = 0; r < runs; r++) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  if (net) {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 30e6 / 8, uploadThroughput: 5e6 / 8 });
  }
  if (prof && r === 0) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__perf && window.__perf.lift > 0, null, { timeout: 120000, polling: 50 });
  await page.waitForTimeout(5000); // the menu, after the cover
  const tMatch = await page.evaluate(() => { const g = window.__game; window.__perf.match = Math.round(performance.now()); g.start({ mode: 'match', teamSize: 3 }); return window.__perf.match; });
  // drive: boost, jump, dodge, so the boost, jump and dodge effects and sounds are met
  await page.evaluate(() => {
    const g = window.__game;
    let t0 = -1;
    g.input.script = (tick) => {
      if (t0 < 0) t0 = tick;
      const i = (tick - t0) % 600;
      return { throttle: 1, steer: Math.sin(i / 40), boost: i > 60 && i < 400, jump: i % 150 > 140 || i % 150 === 120, pitch: i % 150 > 140 ? -1 : 0 };
    };
  });
  await page.waitForTimeout(7000);
  if (prof && r === 0) { const { profile } = await cdp.send('Profiler.stop'); writeFileSync(prof, JSON.stringify(profile)); }
  const P = await page.evaluate(() => ({ ...window.__perf, loadTimes: window.__loadTimes }));
  await browser.close();
  const before = P.long.filter(([s]) => s < P.lift);
  const after = P.long.filter(([s]) => s >= P.lift);
  const gaps = (a, b) => P.frames.filter(([t]) => t >= a && t < b).map(([, d]) => d);
  const st = (g) => { const s = [...g].sort((x, y) => x - y); return { frames: s.length, median: s[Math.floor(s.length / 2)] ?? 0, p99: s[Math.floor(s.length * 0.99)] ?? 0, max: s[s.length - 1] ?? 0, over50: s.filter((d) => d > 50).length, over100: s.filter((d) => d > 100).length }; };
  const res = {
    run: r + 1, cpu, net,
    ready_s: (P.ready / 1000).toFixed(2), lift_s: (P.lift / 1000).toFixed(2),
    longBefore: { count: before.length, total_ms: before.reduce((a, [, d]) => a + d, 0), worst: before.sort((a, b) => b[1] - a[1]).slice(0, 6) },
    menu: st(gaps(P.lift + 300, P.match)), longMenu: after.filter(([s]) => s < P.match).sort((a, b) => b[1] - a[1]).slice(0, 5),
    match: st(gaps(P.match, P.match + 7000)), longMatch: after.filter(([s]) => s >= P.match).sort((a, b) => b[1] - a[1]).slice(0, 6),
    loadTimes: P.loadTimes, errors,
  };
  summary.push(res);
  console.log(JSON.stringify(res));
}
