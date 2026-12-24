import { open, arg } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1' });
await page.evaluate((s) => { const g = window.__game; g.ballCam = false; for (let i = 0; i < 120; i++) g.stepFrames(2); const t0 = g.world.tick; const f = new Function('t', 'return (' + s + ')'); g.input.script = (tick) => f(tick - t0); }, arg('script', '{}'));
const out = [];
for (let i = 0; i < +arg('frames', 200); i++) {
  await page.evaluate(() => window.__game.stepFrames(2));
  if (i % 12 === 0) out.push(await page.evaluate(() => { const g = window.__game, c = g.cam, p = g.player; const car = [p.body.pos.x * 50, p.body.pos.y * 50, p.body.pos.z * 50]; const f = c.focusOffset; const tf = [car[0] + f.x, car[1] + f.y, car[2] + f.z]; const lf = c.laggedFocus; const v = g.view; const fw = p.forward; const carYaw = Math.atan2(fw.y, fw.x) * 57.3, camYaw = Math.atan2(v.forward.y, v.forward.x) * 57.3; let d = carYaw - camYaw; while (d > 180) d -= 360; while (d < -180) d += 360; const side = [-v.forward.y, v.forward.x]; const lag = [lf.x - tf[0], lf.y - tf[1]]; return { t: +((g.world.tick) / 120).toFixed(2), sp: Math.round(Math.hypot(p.body.vel.x, p.body.vel.y) * 50), yawRate: +p.body.angVel.z.toFixed(2), noseVsCam: +d.toFixed(1), lagLen: Math.round(Math.hypot(lag[0], lag[1])), lagSide: Math.round(lag[0] * side[0] + lag[1] * side[1]) }; }));
}
for (const o of out) console.log(JSON.stringify(o));
await browser.close();
