// What the in-play display costs per drawn frame, in the page's own script time (layout and paint are not in it).
// node scripts/ui/hudperf.mjs [--size 1920x1080]
// Prints the mean and worst time of Hud.frame, and how many DOM writes it made, for a few kinds of play.
import { arg } from '../lib.mjs';
import { launch } from './harness.mjs';

const [w, hgt] = String(arg('size', '1920x1080')).split('x').map(Number);
const h = await launch({ width: w, height: hgt, query: '&nobot', storage: { 'carball.ui.v1': { onboarded: true, teamSize: 3, bot: 1, unlimited: false } } });

await h.eval(() => {
  const hud = window.__ui.hud;
  const inner = hud.frame.bind(hud);
  const m = { n: 0, sum: 0, max: 0, writes: 0 };
  window.__hudPerf = m;
  hud.frame = (...a) => {
    const t = performance.now();
    inner(...a);
    const d = performance.now() - t;
    m.n++;
    m.sum += d;
    if (d > m.max) m.max = d;
  };
  // every change to the interface's own nodes: text, classes, inline styles
  new MutationObserver((list) => { m.writes += list.length; }).observe(document.querySelector('.hud'), { subtree: true, childList: true, characterData: true, attributes: true });
});
const run = async (label, frames) => {
  await h.eval(() => { const m = window.__hudPerf; m.n = 0; m.sum = 0; m.max = 0; m.writes = 0; });
  await h.frames(frames);
  await h.page.evaluate(() => new Promise((r) => setTimeout(r, 0)));
  const m = await h.eval(() => window.__hudPerf);
  console.log(`${label.padEnd(34)} ${(m.sum / m.n).toFixed(3)} ms mean  ${m.max.toFixed(2)} ms worst  ${(m.writes / m.n).toFixed(2)} DOM writes a frame  (${m.n} frames)`);
};

await h.eval(() => { const g = window.__game; g.start({ mode: 'match', teamSize: 3, botSkill: 0.6, unlimitedBoost: false }); g.ballCam = true; g.input.script = () => ({}); });
await h.frames(60);
await run('warm-up, nothing moving', 60);
await run('kickoff countdown', 240);
await h.frames(300);
await run('parked, clock running', 300);
await h.eval(() => { const g = window.__game; g.player.boost = 100; g.input.script = () => ({ throttle: 1, boost: true, steer: 0.3 }); });
await run('boosting from 100 to 0', 180);
await h.eval(() => { const g = window.__game; g.input.script = () => ({ throttle: 1, steer: 0.3 }); g.player.boost = 100; g.world.events.push({ type: 'pad', car: g.player.id, pad: 0, big: true }); });
await run('pad taken, meter refilling', 60);
await h.eval(() => { const g = window.__game; const b = g.world.ball; b.pos.x = 0; b.pos.y = 96; b.pos.z = 4; b.vel.x = 0; b.vel.y = 70; b.vel.z = 0; g.world.ballLastTouch.car = g.player.id; });
await run('goal: banner and score change', 120);
if (h.errors.length) console.log('CONSOLE', [...new Set(h.errors)].slice(0, 6));
await h.close();
