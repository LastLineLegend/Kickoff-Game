import { mkdirSync } from 'node:fs';
import { open } from './lib.mjs';
mkdirSync('shots/replay', { recursive: true });
const { browser, page, errors } = await open({ query: '?manual=1&mode=match&team=1', width: 1280, height: 720 });
await page.evaluate(() => { const g = window.__game; g.input.script = () => { const b = g.world.ball.pos, c = g.player, p = c.body.pos, f = c.forward; const a = Math.atan2(f.x * (b.y - p.y) - f.y * (b.x - p.x), f.x * (b.x - p.x) + f.y * (b.y - p.y)); return { throttle: 1, steer: Math.max(-1, Math.min(1, a * 3)), boost: Math.abs(a) < 0.25 }; }; });
let n = 0, was = false;
for (let i = 0; i < 60 * 240 && n < 8; i++) {
  await page.evaluate(() => window.__game.stepFrames(2));
  const st = await page.evaluate(() => { const g = window.__game; return { r: g.replaying, i: g.replay.index | 0, n: g.replay.frames.length }; });
  if (st.r) { was = true; const k = Math.floor((st.i / Math.max(1, st.n)) * 8); if (k >= n) { await page.screenshot({ path: `shots/replay/r${n}.png` }); n++; } }
  else if (was) break;
}
console.log('frames', n, errors.length ? errors.slice(0, 3) : 'no errors');
await browser.close();
