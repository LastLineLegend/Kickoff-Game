// node scripts/outlineshots.mjs: the ball seen from 10, 20, 30, 50 and 80 m, with its far outline and without
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&nobot&noaudio', width: 1280, height: 720 });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
await page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.paused = true; g.player.place(-3000, -4000, 17, 0); g.stepFrames(0); });
for (const d of [10, 20, 30, 50, 80]) {
  for (const on of [1, 0]) {
    await page.evaluate(([d, on]) => {
      const g = window.__game; const fx = g.systems.find((s) => s.boost);
      fx.outlineOff = !on;
      const cp = { x: 0, y: -d * 100 * 0.96, z: 100 + d * 100 * 0.28 }, tg = { x: 0, y: 0, z: 92 };
      let fx_ = tg.x - cp.x, fy = tg.y - cp.y, fz = tg.z - cp.z; const fl = Math.hypot(fx_, fy, fz);
      const view = { pos: cp, forward: { x: fx_ / fl, y: fy / fl, z: fz / fl }, up: { x: 0, y: 0, z: 1 }, fov: 75 };
      g.render(1, 1 / 60, view); g.render(1, 1 / 60, view);
    }, [d, on]);
    await page.screenshot({ path: `shots/vfx/ol_${d}_${on}.png`, clip: { x: 590, y: 310, width: 100, height: 100 } });
  }
}
await browser.close();
