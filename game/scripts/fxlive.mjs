// Effects check on the real clock (not the stepped one): boost, then a goal, watching for errors and for a
// long frame when an effect first appears. node scripts/fxlive.mjs
import { open } from './lib.mjs';
setTimeout(() => process.exit(2), 90000);
const { browser, page, errors } = await open({ query: '?noui&noaudio' });
const out = await page.evaluate(async () => {
  const g = window.__game;
  const fx = g.systems.find((s) => typeof s.render === 'function');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(1500);
  const t0 = fx.time;
  const deltas = [];
  let last = performance.now(), run = true;
  const tick = () => { const n = performance.now(); deltas.push(n - last); last = n; if (run) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  g.input.script = () => ({ throttle: 1, boost: true, steer: 0.3, handbrake: true });
  await wait(1200);
  g.world.ball.pos = { x: 6, y: 96, z: 5 };
  g.world.ball.vel = { x: 0, y: 60, z: 0 };
  await wait(2600);
  run = false;
  const d = deltas.slice(2).sort((a, b) => a - b);
  return { fxClockAdvanced: +(fx.time - t0).toFixed(2), frames: d.length, medianMs: +d[d.length >> 1].toFixed(1), maxMs: +d[d.length - 1].toFixed(1), second: +d[d.length - 2].toFixed(1), score: g.match.score, fps: Math.round(g.fps) };
});
console.log(JSON.stringify(out));
console.log(errors.length ? 'ERRORS ' + JSON.stringify(errors.slice(0, 6)) : 'no console errors');
await browser.close();
process.exit(0);
