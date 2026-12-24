// Stills of the same moments of a scripted 3v3, for comparing a change's picture before and after (same steps, same
// random numbers: Math.random is seeded, so the bots and effects repeat exactly).
//   node scripts/perf/stills.mjs --out dir [--query '&nofx'] [--size 1920,1080] [--q medium]   
// Then: python3 scripts/perf/stilldiff.py dirA dirB
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { CHROME, ARGS, URL_BASE, arg } from '../lib.mjs';

const out = String(arg('out', 'shots/stills'));
const [w, h] = String(arg('size', '1920,1080')).split(',').map(Number);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
await page.addInitScript(() => {
  let s = 0x2545f491;
  Math.random = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  window.__reseed = () => { s = 0x2545f491; };
});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(`${URL_BASE}?manual=1&noaudio&mode=match&team=3&q=${arg('q', 'medium')}${arg('query', '')}`, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__game && !!window.__ready, null, { timeout: 60000 });
await page.evaluate(() => window.__ready);
await page.evaluate(() => {
  // the same numbers from here on even when loading took a different count of them (three gives every material,
  // geometry and object a random id, so a change that makes one more would shift everything after it)
  window.__reseed();
  const g = window.__game;
  g.menuOpen = false; g.paused = false;
  g.input.script = (t) => {
    const k = t % 480;
    if (k < 150) return { throttle: 1, boost: k > 40, steer: Math.sin(t / 70) * 0.5 };
    if (k < 160) return { throttle: 1, jump: true };
    if (k < 170) return { throttle: 1 };
    if (k < 178) return { throttle: 1, jump: true };
    if (k < 330) return { throttle: 1, boost: true, pitch: k < 200 ? 1 : 0.15 };
    return { throttle: 1, boost: k % 60 < 30, steer: -0.4 };
  };
});
// moments (in steps of 1/120 s): kickoff countdown, driving off, boosting, in the air on boost, landing, later play
const moments = (String(arg('at', '60,420,700,900,1100,1500,2200,3000'))).split(',').map(Number);
let at = 0;
for (const m of moments) {
  await page.evaluate((n) => { const g = window.__game; for (let i = 0; i < n; i += 2) g.stepFrames(2); }, m - at);
  at = m;
  await page.screenshot({ path: `${out}/s${String(m).padStart(5, '0')}.png` });
}
console.log('stills', moments.length, 'in', out, errors.length ? 'ERRORS ' + JSON.stringify(errors.slice(0, 4)) : 'no errors');
await browser.close();
