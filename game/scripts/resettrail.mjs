// node scripts/resettrail.mjs: boost across the pitch in free play, reset mid-boost: on the next frames no part of the
// boost trail may be far from the car (it used to streak back to where the car had been).
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&noui&nobot&noaudio', width: 640, height: 360 });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
const out = await page.evaluate(() => {
  const g = window.__game; g.menuOpen = false; g.paused = false;
  const fx = g.systems.find((s) => s.boost);
  g.input.script = () => ({ throttle: 1, boost: true });
  g.player.place(-2000, -3000, 17, 0.4);
  for (let i = 0; i < 90; i++) g.stepFrames(2);
  const far = () => {
    const T = fx.boost.trails, p = g.player.body.pos, S = 0.5 / 1; // sim units -> metres (0.5)
    const cx = p.x * 0.5, cy = p.z * 0.5, cz = p.y * 0.5; let m = 0;
    let newest = -1e9; for (let i = 0; i < T.tm.length; i++) newest = Math.max(newest, T.tm[i]);
    for (let i = 0; i < T.px.length; i++) if (T.tm[i] > newest - 0.6) m = Math.max(m, Math.hypot(T.px[i] - cx, T.py[i] - cy, T.pz[i] - cz)); // points laid in the last 0.6 s
    return m;
  };
  const before = far();
  g.freeplayReset();
  const after = [];
  for (let i = 0; i < 4; i++) { g.stepFrames(2); after.push(far()); }
  return { before, after };
});
console.log(`trail's farthest point from the car while boosting: ${out.before.toFixed(1)} m; after the reset, frames 1-4: ${out.after.map((v) => v.toFixed(1)).join(', ')} m`);
const ok = out.after[0] < 8;
console.log(ok ? 'ok' : 'FAIL: the trail still reaches back to the old place');
if (errors.length) console.log('console errors:', errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(ok ? 0 : 1);
