// Free play's ball controls: each action from a car standing and a car driving, checked by where the ball goes.
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&noui&nobot', width: 960, height: 540 });
const r = await page.evaluate(() => {
  const g = window.__game, out = [];
  for (const moving of [false, true]) for (let a = 1; a <= 5; a++) {
    g.resetBall();
    g.player.place(-500, -1500, 17, 1.5708);
    if (moving) g.player.body.vel = { x: 0, y: 1400 / 50, z: 0 };
    g.stepFrames(2);
    g.freeplayBall(a);
    const b0 = { ...g.world.ball.pos };
    const seen = { maxZ: b0.z, minD: 1e9 };
    for (let i = 0; i < 240; i++) {
      if (moving) Object.assign(g.player.controls, { throttle: 1 });
      g.stepFrames(1);
      const b = g.world.ball.pos, c = g.player.body.pos;
      seen.maxZ = Math.max(seen.maxZ, b.z);
      seen.minD = Math.min(seen.minD, Math.hypot(b.x - c.x, b.y - c.y, b.z - c.z));
    }
    const c = g.player.body.pos, b = g.world.ball.pos;
    out.push({ a, moving, start: [b0.x * 50, b0.y * 50, b0.z * 50].map(Math.round), startFromCar: Math.round(Math.hypot(b0.x - c.x, b0.y - c.y) * 50), maxZcm: Math.round(seen.maxZ * 50), closestCm: Math.round(seen.minD * 50), endY: Math.round(b.y * 50), gone: g.world.ballGone });
  }
  return out;
});
for (const x of r) console.log(JSON.stringify(x));
if (errors.length) console.log('ERRORS', errors.slice(0, 3));
await browser.close();
