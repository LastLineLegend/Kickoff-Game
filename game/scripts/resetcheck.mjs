// Free play's reset: drive away, press reset, check the ball is on the centre spot and the car on a kickoff spot.
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&noui&nobot', width: 640, height: 360 });
const r = await page.evaluate(() => {
  const g = window.__game, out = [];
  for (let n = 0; n < 6; n++) {
    g.player.place(1500, 2000, 17, 0); g.world.ball.pos = { x: 30, y: 50, z: 10 };
    g.stepFrames(10);
    g.freeplayReset();
    g.stepFrames(30);
    const c = g.player.body.pos, b = g.world.ball.pos, v = g.player.body.vel;
    out.push({ car: [c.x * 50, c.y * 50].map(Math.round), speed: Math.round(Math.hypot(v.x, v.y) * 50), ball: [b.x * 50, b.y * 50, b.z * 50].map(Math.round) });
  }
  return out;
});
for (const x of r) console.log(JSON.stringify(x));
if (errors.length) console.log('ERRORS', errors.slice(0, 3));
await browser.close();
