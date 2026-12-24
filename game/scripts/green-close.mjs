// node scripts/green-close.mjs [folder]: the open side's planting, paths and stair up close (stills for before/after)
import { open } from './lib.mjs';
const dir = process.argv[2] || 'after';
const { browser, page } = await open({ query: '?manual=1&noui&nobot&noaudio' + (process.env.Q ?? ''), width: 1600, height: 900 });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
await page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.paused = true; g.player.place(0, -4600, 17, 0); g.stepFrames(0); });
// game units are centimetres; the open side is +x, its front line at 47.5 m, the stair on the axis (y = 0)
const views = {
  walk: { pos: { x: 6380, y: -2400, z: 1300 }, at: { x: 6500, y: 600, z: 1150 }, fov: 70 }, // along the lower path
  bank: { pos: { x: 5600, y: -1800, z: 1000 }, at: { x: 8000, y: -600, z: 1500 }, fov: 70 }, // up the banks from the low stand
  stair: { pos: { x: 5400, y: 0, z: 900 }, at: { x: 8800, y: 0, z: 1900 }, fov: 60 }, // up the stair
  stair_side: { pos: { x: 6000, y: -1200, z: 1250 }, at: { x: 7400, y: 0, z: 1450 }, fov: 60 },
  prom: { pos: { x: 8500, y: -1800, z: 1990 }, at: { x: 8600, y: 1500, z: 1850 }, fov: 70 }, // along the promenade
  down: { pos: { x: 8800, y: -900, z: 2100 }, at: { x: 5000, y: 0, z: 600 }, fov: 70 }, // from the top looking down
};
for (const [n, v] of Object.entries(views)) {
  await page.evaluate((v) => { const g = window.__game; let fx = v.at.x - v.pos.x, fy = v.at.y - v.pos.y, fz = v.at.z - v.pos.z; const l = Math.hypot(fx, fy, fz); const view = { pos: v.pos, forward: { x: fx / l, y: fy / l, z: fz / l }, up: { x: 0, y: 0, z: 1 }, fov: v.fov }; g.render(1, 1 / 60, view); g.render(1, 1 / 60, view); }, v);
  await page.screenshot({ path: `shots/green2/${dir}/${n}.png` });
}
await browser.close();
