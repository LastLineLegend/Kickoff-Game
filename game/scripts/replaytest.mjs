import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&mode=match&noui&noaudio' });
// push the ball into the far goal a few seconds in
let phase = '';
for (let i = 0; i < 2400; i++) {
  await page.evaluate(() => window.__game.stepFrames(2));
  const st = await page.evaluate(() => { const g = window.__game; return { p: g.match.phase, r: g.replaying, t: g.world.tick, i: g.replay.index | 0, n: g.replay.frames.length }; });
  if (i === 420) await page.evaluate(() => { const g = window.__game; g.world.ball.pos = { x: 4, y: 80, z: 4 }; g.world.ball.vel = { x: 1, y: 30, z: 4 }; });
  if (st.p !== phase) { console.log(i, JSON.stringify(st)); phase = st.p; }
  if (st.r && (st.i === 200 || st.i === Math.max(0, st.n - 150))) await page.screenshot({ path: `shots/replay_${st.i}.png` });
  if (phase === 'countdown' && i > 500) break;
}
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
