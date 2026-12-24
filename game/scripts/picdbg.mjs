// Picture helper's check: loads the game, prints console messages, renders a few frames and reports the centre pixel.
import { chromium } from 'playwright';
import { CHROME, ARGS, URL_BASE, arg } from './lib.mjs';
import { guard as noPointerLock } from './no-pointer-lock.mjs';
noPointerLock(chromium);
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() !== 'log' && m.type() !== 'debug' && m.type() !== 'info') console.log('[' + m.type() + ']', m.text().slice(0, 600)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(URL_BASE + '?manual=1&noui&nobot' + arg('query', ''), { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__game && !!window.__ready, null, { timeout: 30000 });
await page.evaluate(() => window.__ready);
for (let i = 0; i < 3; i++) {
  await page.evaluate(() => window.__game.stepFrames(2));
  const out = `shots/vq2/picture/dbg${i}.png`;
  await page.screenshot({ path: out });
}
if (arg('eval', '')) console.log(await page.evaluate(arg('eval', '')));
console.log(await page.evaluate(() => { const g = window.__game; const i = g.bundle.renderer.info; return JSON.stringify({ calls: i.render.calls, tris: i.render.triangles, programs: i.programs.length, q: g.bundle.quality }); }));
await browser.close();
