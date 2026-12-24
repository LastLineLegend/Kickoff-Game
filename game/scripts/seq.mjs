// Renders a scripted run frame by frame. node scripts/seq.mjs --name boost --script "<expr of t (ticks)>" --frames 180 [--eval "..."] [--pre 240]
// Frames land in shots/seq/<name>/f0000.png at 60 per second (2 simulation steps each).
import { mkdirSync, rmSync } from 'node:fs';
import { open, arg } from './lib.mjs';
const name = arg('name', 'run');
const frames = +arg('frames', 120);
const every = +arg('every', 1);
const pre = +arg('pre', 240);
const dir = `shots/seq/${name}`;
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const { browser, page, errors } = await open({ query: '?manual=1&hitbox=1' + arg('query', ''), width: +arg('width', 1280), height: +arg('height', 720) });
const ev = arg('eval', '');
if (ev) await page.evaluate(ev);
// settle first with no input, then start the script at t = 0
await page.evaluate((n) => { for (let i = 0; i < n; i += 2) window.__game.stepFrames(2); }, pre);
await page.evaluate((s) => { const g = window.__game; const t0 = g.world.tick; const f = new Function('t', 'return (' + s + ')'); g.input.script = (tick) => f(tick - t0); }, arg('script', '{}'));
const log = [];
for (let i = 0; i < frames; i++) {
  if (i > 0) await page.evaluate(() => window.__game.stepFrames(2));
  else await page.evaluate(() => window.__game.stepFrames(0));
  if (i % every === 0) await page.screenshot({ path: `${dir}/f${String(i).padStart(4, '0')}.png` });
  if (i % +arg('log', 15) === 0) log.push(await page.evaluate(() => { const s = window.__game.state(); const v = s.view; return { f: s.tick, sp: s.car.speed, z: Math.round(s.car.pos[2]), fov: +v.fov.toFixed(1), pit: +(Math.asin(v.forward.z) * 57.2958).toFixed(1), yaw: +(Math.atan2(v.forward.y, v.forward.x) * 57.2958).toFixed(1), cz: Math.round(v.pos.z), d: Math.round(Math.hypot(v.pos.x - s.car.pos[0], v.pos.y - s.car.pos[1], v.pos.z - s.car.pos[2])) }; }));
}
console.log(JSON.stringify(log));
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
