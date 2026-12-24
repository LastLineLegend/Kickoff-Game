// Plays a match headless (player on a simple chase script) and saves a frame every few seconds for review.
import { mkdirSync, rmSync } from 'node:fs';
import { open, arg } from './lib.mjs';
const dir = 'shots/match';
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const { browser, page, errors } = await open({ query: '?manual=1&mode=match&team=' + arg('team', '2'), width: 1280, height: 720 });
await page.evaluate(() => {
  const g = window.__game;
  g.input.script = () => {
    const b = g.world.ball.pos, c = g.player, p = c.body.pos, f = c.forward;
    const ang = Math.atan2(f.x * (b.y - p.y) - f.y * (b.x - p.x), f.x * (b.x - p.x) + f.y * (b.y - p.y));
    return { throttle: 1, steer: Math.max(-1, Math.min(1, ang * 3)), boost: Math.abs(ang) < 0.25, handbrake: Math.abs(ang) > 1.6, jump: false };
  };
});
const secs = +arg('secs', 120); const every = +arg('every', 6); const log = [];
let last = '';
for (let s = 0, n = 0; s < secs * 60; s++) {
  await page.evaluate(() => window.__game.stepFrames(2));
  const st = await page.evaluate(() => { const g = window.__game; return g.match.phase + (g.replaying ? '+replay' : '') + ' ' + g.match.score.join('-') + ' ' + g.match.clockText(); });
  const phase = st.split(' ')[0];
  if (s % (every * 60) === 0 || (phase !== last && ['goal', 'replay+replay', 'ended'].includes(phase))) { await page.screenshot({ path: `${dir}/m${String(n++).padStart(3, '0')}.png` }); log.push(`${(s / 60).toFixed(0)}s ${st}`); }
  last = phase;
}
console.log(log.join(' | '));
console.log(errors.length ? 'ERRORS ' + JSON.stringify(errors.slice(0, 5)) : 'no console errors');
await browser.close();
