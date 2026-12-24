// What a first visit shows while loading: stills at set times from a cold cache, and when everything was ready.
// node scripts/coldload.mjs [--out shots/load] [--throttle]   (GAME_URL, default the built copy on 5581)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { CHROME, ARGS, arg } from './lib.mjs';
const out = arg('out', 'shots/load'); mkdirSync(out, { recursive: true });
const url = process.env.GAME_URL ?? 'http://127.0.0.1:5581/';
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
if (arg('throttle', false)) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: (20e6) / 8, uploadThroughput: 5e6 / 8 });
}
const t0 = Date.now();
await page.goto(url, { waitUntil: 'commit' });
page.waitForFunction(() => window.__ready, null, { timeout: 60000, polling: 20 }).then(() => page.evaluate(() => window.__ready)).then(() => console.log('ready at', ((Date.now() - t0) / 1000).toFixed(2), 's')).catch(() => {});
page.waitForFunction(() => { const b = document.getElementById('boot'); return !b || b.classList.contains('off'); }, null, { timeout: 60000, polling: 20 }).then(() => console.log('cover lifted at', ((Date.now() - t0) / 1000).toFixed(2), 's')).catch(() => {});
for (const s of [0.6, 1, 1.5, 2, 3, 4, 6, 9]) {
  const wait = s * 1000 - (Date.now() - t0); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  await page.screenshot({ path: `${out}/t${String(s).replace('.', '_')}.png` }).catch(() => {});
}
console.log(JSON.stringify(await page.evaluate(() => window.__loadTimes)));
await browser.close();
