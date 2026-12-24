// node scripts/wall-shots.mjs [folder]: the lower walls as a player sees them (stills for before/after)
import { open } from './lib.mjs';
const dir = process.argv[2] || 'after';
const { browser, page } = await open({ query: '?manual=1&noui&nobot&noaudio' + (process.env.Q ?? ''), width: 1600, height: 900 });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
await page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.paused = true; g.player.place(0, -4600, 17, 0); g.stepFrames(0); });
const views = {
  mid: { pos: { x: 1200, y: -400, z: 230 }, at: { x: 4096, y: 300, z: 300 }, fov: 75 }, // from the centre circle to the side wall
  near: { pos: { x: 3000, y: -600, z: 160 }, at: { x: 4096, y: 200, z: 140 }, fov: 70 }, // a few metres off it
  along: { pos: { x: 3500, y: -3000, z: 200 }, at: { x: 4096, y: 1500, z: 180 }, fov: 70 }, // along it
  corner: { pos: { x: 2500, y: 3000, z: 250 }, at: { x: 4096, y: 4600, z: 200 }, fov: 75 }, // into a corner
};
for (const [n, v] of Object.entries(views)) {
  await page.evaluate((v) => { const g = window.__game; let fx = v.at.x - v.pos.x, fy = v.at.y - v.pos.y, fz = v.at.z - v.pos.z; const l = Math.hypot(fx, fy, fz); const view = { pos: v.pos, forward: { x: fx / l, y: fy / l, z: fz / l }, up: { x: 0, y: 0, z: 1 }, fov: v.fov }; g.render(1, 1 / 60, view); g.render(1, 1 / 60, view); }, v);
  await page.screenshot({ path: `shots/wall/${dir}/${n}.png` });
}
await browser.close();
