// Stutters over a long match: a visible browser on the real clock, a 3v3 where the computer plays every car (so goals,
// explosions, replays and kickoffs happen), for --secs seconds. Logs every late frame with what was going on, every
// shader program built mid-game (each one freezes the frame it is built in), the JS heap, and a summary.
//   node scripts/perf/long.mjs [--secs 180] [--query ''] [--pos -2889,-1186] [--size 1920,1080] [--json out.json]
// Needs the dev server or GAME_URL.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { CHROME, ARGS, arg } from '../lib.mjs';

const base = process.env.GAME_URL ?? 'http://127.0.0.1:5580/';
const secs = +arg('secs', 180);
const [px, py] = String(arg('pos', '0,0')).split(',').map(Number);
const [sw, sh] = String(arg('size', '1920,1080')).split(',').map(Number);
const browser = await chromium.launch({ executablePath: CHROME, headless: false, args: [...ARGS, `--window-position=${px},${py}`, `--window-size=${sw},${sh}`] });
const ctx = await browser.newContext({ viewport: null });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base}?mode=match&team=3&noaudio${arg('query', '')}`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__loadTimes?.lift, null, { timeout: 90000 });
await page.bringToFront();
await page.evaluate(() => {
  const g = window.__game;
  g.menuOpen = false; g.paused = false;
  g.bots.add(g.player.id); // the computer plays the player's car too
  g.botSkill = 2;
  const R = g.bundle.renderer;
  const L = (window.__long = { iv: [], late: [], programs: [], heap: [], events: [], startPrograms: R.info.programs.length });
  const t0 = performance.now();
  let last = 0, nProg = R.info.programs.length, score = g.match.score.join('-'), replaying = g.replaying, phase = g.match.phase;
  const what = () => `${g.replaying ? 'replay' : g.match.phase}${g.paused ? ' paused' : ''}`;
  const f = (t) => {
    if (last) {
      const d = t - last;
      L.iv.push(d);
      if (d > 17.5) L.late.push({ at: +((t - t0) / 1000).toFixed(2), ms: Math.round(d), during: what() });
    }
    last = t;
    const progs = R.info.programs;
    if (progs.length !== nProg) {
      for (const p of progs.slice(nProg)) L.programs.push({ at: +((t - t0) / 1000).toFixed(2), name: p.name || p.cacheKey?.slice(0, 60), during: what() });
      nProg = progs.length;
    }
    const sc = g.match.score.join('-');
    if (sc !== score) { L.events.push({ at: +((t - t0) / 1000).toFixed(2), e: 'goal ' + sc }); score = sc; }
    if (g.replaying !== replaying) { L.events.push({ at: +((t - t0) / 1000).toFixed(2), e: g.replaying ? 'replay starts' : 'replay ends' }); replaying = g.replaying; }
    if (g.match.phase !== phase) { L.events.push({ at: +((t - t0) / 1000).toFixed(2), e: 'phase ' + g.match.phase }); phase = g.match.phase; }
    requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
  setInterval(() => { const m = performance.memory; if (m) L.heap.push([+((performance.now() - t0) / 1000).toFixed(0), Math.round(m.usedJSHeapSize / 1e6)]); }, 5000);
});
await page.waitForTimeout(secs * 1000);
const L = await page.evaluate(() => window.__long);
await browser.close();
const s = [...L.iv].sort((a, b) => a - b), q = (p) => +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1);
const out = {
  secs, frames: L.iv.length, fps: +(L.iv.length / secs).toFixed(1), p50: q(0.5), p99: q(0.99), p999: q(0.999), max: q(1),
  late: L.late.length, over33: L.late.filter((x) => x.ms > 33).length, over50: L.late.filter((x) => x.ms > 50).length,
  programsBuiltMidGame: L.programs.length, heapMB: [L.heap[0]?.[1], L.heap[L.heap.length - 1]?.[1]], events: L.events.length, errors,
};
console.log(JSON.stringify(out));
console.log('programs built mid-game:', JSON.stringify(L.programs));
console.log('late frames over 33 ms:', JSON.stringify(L.late.filter((x) => x.ms > 33)));
const byWhat = {};
for (const x of L.late) byWhat[x.during] = (byWhat[x.during] ?? 0) + 1;
console.log('late frames by what was going on:', JSON.stringify(byWhat));
console.log('events:', JSON.stringify(L.events.slice(0, 30)));
if (arg('json', '')) writeFileSync(String(arg('json', '')), JSON.stringify({ ...out, late: L.late, programs: L.programs, events: L.events, heap: L.heap }, null, 1));
