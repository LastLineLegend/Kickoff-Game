import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&nobot', width: 640, height: 360 });
console.log(JSON.stringify(await page.evaluate(() => {
  const g = window.__game; g.resetBall(); g.player.place(-500, -1500, 17, 1.5708); g.stepFrames(2);
  g.freeplayBall(5); const v = { ...g.world.ball.vel }, p = { ...g.world.ball.pos };
  const tr = []; for (let i = 0; i < 6; i++) { g.stepFrames(20); const b = g.world.ball; tr.push([b.pos.x * 50, b.pos.y * 50, b.pos.z * 50, b.vel.y * 50].map(Math.round)); }
  return { v: [v.x * 50, v.y * 50, v.z * 50].map(Math.round), p: [p.x * 50, p.y * 50, p.z * 50].map(Math.round), tr, phase: g.match.phase, ts: g.match.timeScale };
})));
await browser.close();
