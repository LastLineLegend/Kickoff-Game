// Free-play goal replay drawn frame by frame (every 2 steps, as real time does), to check it is not black.
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';
const out = arg('out', 'shots/night/replaychk');
mkdirSync(out, { recursive: true });
const { browser, page, errors } = await open({ query: '?manual=1&nobot&noaudio', width: 1280, height: 720 });
await page.evaluate(() => {
  const g = window.__game;
  g.player.place(0, 2600, 17, 1.5708);
  g.world.ball.pos = { x: 0, y: 3400 / 50, z: 93 / 50 };
  g.world.ball.vel = { x: 0, y: 2200 / 50, z: 0 };
  g.input.script = () => ({ throttle: 1 });
});
const marks = [300, 500, 700, 900];
let t = 0;
for (const m of marks) {
  await page.evaluate((n) => { for (let i = 0; i < n; i += 2) window.__game.stepFrames(2); }, m - t);
  t = m;
  const ph = await page.evaluate(() => window.__game.match.phase + (window.__game.replaying ? ' replaying' : ''));
  console.log(m, ph);
  await page.screenshot({ path: `${out}/f${m}.png` });
}
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
