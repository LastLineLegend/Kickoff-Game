// Draw calls of a frame (all of it, and without the sun's shadow pass) and the shader-program lookups three makes per
// frame (each one calls material.customProgramCacheKey: a material whose version changes every frame shows here).
//   node scripts/perf/lookups.mjs [--q medium] [--frames 300] [--size 1920,963]   
import { chromium } from 'playwright';
import { CHROME, ARGS, URL_BASE, arg } from '../lib.mjs';

const [w, h] = String(arg('size', '1920,963')).split(',').map(Number);
const frames = Number(arg('frames', 300));
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
await page.addInitScript(() => {
  let s = 0x2545f491;
  Math.random = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(`${URL_BASE}?manual=1&noaudio&mode=match&team=3&q=${arg('q', 'medium')}`, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__game && !!window.__ready, null, { timeout: 60000 });
await page.evaluate(() => window.__ready);
const r = await page.evaluate((frames) => {
  const g = window.__game;
  g.menuOpen = false; g.paused = false;
  g.input.script = (t) => ({ throttle: 1, boost: t % 240 < 120, steer: Math.sin(t / 70) * 0.5 });
  for (let i = 0; i < 200; i++) g.stepFrames(2);
  const R = g.bundle.renderer;
  const calls = [];
  for (let i = 0; i < 5; i++) { g.stepFrames(2); calls.push(R.info.render.calls); }
  R.shadowMap.autoUpdate = false;
  const main = [];
  for (let i = 0; i < 5; i++) { g.stepFrames(2); main.push(R.info.render.calls); }
  R.shadowMap.autoUpdate = true;
  // count program lookups
  const counts = new Map();
  const count = (m) => { const k = `${m.name || m.type}#${m.id}`; counts.set(k, (counts.get(k) || 0) + 1); };
  let any = null;
  g.bundle.scene.traverse((o) => { if (!any && o.material && !Array.isArray(o.material)) any = o.material; });
  let p = Object.getPrototypeOf(any);
  while (p && !Object.prototype.hasOwnProperty.call(p, 'customProgramCacheKey')) p = Object.getPrototypeOf(p);
  const base = p.customProgramCacheKey;
  p.customProgramCacheKey = function () { count(this); return base.call(this); };
  const seen = new Set();
  g.bundle.scene.traverse((o) => {
    for (const m of [].concat(o.material || [])) {
      if (seen.has(m)) continue;
      seen.add(m);
      if (Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey')) {
        const f = m.customProgramCacheKey;
        m.customProgramCacheKey = function () { count(this); return f.call(this); };
      }
    }
  });
  for (let i = 0; i < frames; i++) g.stepFrames(2);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25);
  return { calls, main, programs: R.info.programs.length, lookups: total, perFrame: total / frames, top };
}, frames);
console.log(JSON.stringify(r));
console.log(errors.length ? 'ERRORS ' + JSON.stringify(errors.slice(0, 4)) : 'no errors');
await browser.close();
