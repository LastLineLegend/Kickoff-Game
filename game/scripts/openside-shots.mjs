// node scripts/openside-shots.mjs: the open side (+x) seen from play: a chase view toward it, from midfield, and close
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&nobot&noaudio' + (process.env.Q ?? ''), width: 1600, height: 900 });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
await page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.paused = true; g.player.place(0, -4600, 17, 0); g.stepFrames(0); });
const views = {
  chase: { pos: { x: 0, y: 0, z: 260 }, at: { x: 5000, y: 0, z: 900 }, fov: 80 },
  mid_high: { pos: { x: -3000, y: -2500, z: 900 }, at: { x: 6000, y: 0, z: 1200 }, fov: 70 },
  corner: { pos: { x: 2500, y: -4000, z: 300 }, at: { x: 6000, y: 0, z: 1300 }, fov: 75 },
  close: { pos: { x: 3600, y: 600, z: 400 }, at: { x: 7000, y: 300, z: 1800 }, fov: 70 },
};
for (const [n, v] of Object.entries(views)) {
  await page.evaluate((v) => { const g = window.__game; let fx = v.at.x - v.pos.x, fy = v.at.y - v.pos.y, fz = v.at.z - v.pos.z; const l = Math.hypot(fx, fy, fz); const view = { pos: v.pos, forward: { x: fx / l, y: fy / l, z: fz / l }, up: { x: 0, y: 0, z: 1 }, fov: v.fov }; g.render(1, 1 / 60, view); g.render(1, 1 / 60, view); }, v);
  await page.screenshot({ path: `shots/green/${process.argv[2] || "after"}/open_${n}.png` });
}
await browser.close();
