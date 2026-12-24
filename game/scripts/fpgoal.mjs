// Free play goal: put the ball just in front of the orange goal moving in, then check the replay starts, ends,
// and play comes back with the car on a kickoff spot.
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&noui&nobot&noaudio', width: 640, height: 360 });
const r = await page.evaluate(() => {
  const g = window.__game, seen = [];
  g.player.place(0, 3000, 17, 1.5708);
  g.world.ball.pos = { x: 0, y: 4700 / 50, z: 93 / 50 };
  g.world.ball.vel = { x: 0, y: 1500 / 50, z: 0 };
  let last = '';
  for (let i = 0; i < 60 * 25; i++) {
    g.stepFrames(2);
    const p = g.match.phase;
    if (p !== last) { seen.push({ t: +(i * 2 / 120).toFixed(2), phase: p }); last = p; }
    if (seen.length >= 4 && p === 'playing') break;
  }
  const c = g.player.body.pos, b = g.world.ball.pos;
  return { seen, car: [c.x * 50, c.y * 50].map(Math.round), ball: [b.x * 50, b.y * 50, b.z * 50].map(Math.round), score: g.match.score };
});
console.log(JSON.stringify(r));
if (errors.length) console.log('ERRORS', errors.slice(0, 3));
await browser.close();
