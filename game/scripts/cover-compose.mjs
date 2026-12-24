// Key art from a real frame: the game's wordmark (its own font, slant and colour mark) over a frame from
// scripts/coverframes.mjs, darkened a little behind the title so it reads. Writes the wide cover (2560 x 1440) and
// the tall one (1200 x 1800).
//   node scripts/cover-compose.mjs [frames folder, default shots/cover]
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHROME, ARGS } from './lib.mjs';

const dir = process.argv[2] ?? 'shots/cover';
const font = readFileSync(new URL('../public/ui/barlow-condensed-latin-800-italic.woff2', import.meta.url)).toString('base64');
const font6 = readFileSync(new URL('../public/ui/barlow-condensed-latin-600-normal.woff2', import.meta.url)).toString('base64');
const page = (img, w, h, tall) => `<!doctype html><html><head><style>
@font-face { font-family: B; font-style: italic; font-weight: 800; src: url(data:font/woff2;base64,${font}) format('woff2'); }
@font-face { font-family: B6; font-weight: 600; src: url(data:font/woff2;base64,${font6}) format('woff2'); }
html, body { margin: 0; width: ${w}px; height: ${h}px; overflow: hidden; background: #000; }
.bg { position: absolute; inset: 0; background: url(data:image/png;base64,${img}) center / cover; }
.shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(6,10,20,0.62) 0%, rgba(6,10,20,0.28) ${tall ? 30 : 34}%, rgba(6,10,20,0) ${tall ? 46 : 52}%); }
.wm { position: absolute; left: 0; right: 0; top: ${tall ? 7 : 8}%; display: flex; justify-content: center; align-items: center; gap: ${tall ? 30 : 44}px;
  font: italic 800 ${tall ? 250 : 300}px/0.9 B; letter-spacing: 0.01em; color: #fff; text-shadow: 0 6px 40px rgba(0,0,0,0.45); }
.wm i { width: ${tall ? 80 : 98}px; height: ${tall ? 176 : 214}px; margin-top: 14px; border-radius: 8px; transform: skewX(-12deg);
  background: linear-gradient(90deg, #2f7bff 0 42%, transparent 42% 58%, #ff8a1f 58% 100%); filter: drop-shadow(0 6px 30px rgba(0,0,0,0.4)); }
.sub { position: absolute; left: 0; right: 0; top: ${tall ? 22.5 : 30}%; text-align: center; font: 600 ${tall ? 56 : 64}px/1 B6; letter-spacing: 0.32em; color: rgba(255,255,255,0.92); text-shadow: 0 3px 20px rgba(0,0,0,0.5); }
</style></head><body><div class="bg"></div><div class="shade"></div><div class="wm"><i></i><span>KICKOFF</span></div><div class="sub">ROCKET-CAR FOOTBALL</div></body></html>`;

const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
for (const [name, w, h, tall] of [['wide', 2560, 1440, false], ['tall', 1200, 1800, true]]) {
  const img = readFileSync(join(dir, name, 'f00.png')).toString('base64');
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await p.setContent(page(img, w, h, tall));
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(200);
  await p.screenshot({ path: join(dir, `cover-${name}.png`) });
  await p.close();
}
await b.close();
console.log('wrote', join(dir, 'cover-wide.png'), join(dir, 'cover-tall.png'));
