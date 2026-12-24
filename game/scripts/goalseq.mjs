// Stills of a goal (the blast, then the replay) from the game camera: node scripts/goalseq.mjs --out shots/night/goal
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';
const out = arg('out', 'shots/night/goal');
mkdirSync(out, { recursive: true });
const { browser, page, errors } = await open({ query: '?manual=1' + arg('query', '&nobot'), width: 1280, height: 720 });
await page.evaluate(() => {
  const g = window.__game;
  g.menuOpen = false; g.paused = false;
  g.player.place(0, 2600, 17, 1.5708);
  g.world.ball.pos = { x: 0, y: 3400 / 50, z: 93 / 50 };
  g.world.ball.vel = { x: 0, y: 2200 / 50, z: 0 };
  g.world.ball.angVel = { x: 0, y: 0, z: 0 };
  g.input.script = (t) => ({ throttle: 1, ballCam: false });
});
const marks = [40, 70, 90, 110, 140, 200, 300, 420, 600, 800];
let t = 0;
for (const m of marks) {
  // two steps per drawn frame, as real play: effects, screens and HUD fades run on drawn-frame time
  await page.evaluate((n) => { for (let i = 0; i < n; i += 2) window.__game.stepFrames(2); }, m - t);
  t = m;
  await page.screenshot({ path: `${out}/f${String(m).padStart(4, '0')}.png` });
}
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
