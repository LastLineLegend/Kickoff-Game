// Free-play goal drawn every two steps (as real play): stills of the far goal's big screen 0.5, 1.0, 1.5 and 2.0 s after the goal.
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';
const out = arg('out', 'shots/night/boardchk');
mkdirSync(out, { recursive: true });
const { browser, page, errors } = await open({ query: '?manual=1&nobot&noaudio', width: 1280, height: 720 });
await page.evaluate(() => {
  const g = window.__game;
  g.player.place(0, 1500, 17, 1.5708);
  g.world.ball.pos = { x: 0, y: 4600 / 50, z: 93 / 50 };
  g.world.ball.vel = { x: 0, y: 1500 / 50, z: 0 };
  g.input.script = () => ({});
});
// step until the goal
let goalAt = await page.evaluate(() => { const g = window.__game; for (let i = 0; i < 600; i += 2) { g.stepFrames(2); if (g.match.phase === 'goal') return i; } return -1; });
console.log('goal at step', goalAt);
for (const s of [0.5, 1.0, 1.5, 2.0]) {
  await page.evaluate((n) => { for (let i = 0; i < n; i += 2) window.__game.stepFrames(2); }, Math.round(0.5 * 120));
  await page.screenshot({ path: `${out}/t${s.toFixed(1)}.png` });
}
if (errors.length) console.log('ERRORS', errors.slice(0, 3));
await browser.close();
