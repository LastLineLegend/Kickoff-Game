// node scripts/ringshots.mjs: the ball marker with the ball at rest and held at 1, 3, 6 and 10 m (shots/vfx/ring_*.png)
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&nobot&noaudio', width: 1280, height: 720 });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
await page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.paused = false; g.ballCam = true; g.camInput.ballCam = true; g.player.place(0, -900, 17, Math.PI / 2); g.input.script = () => ({}); for (let i = 0; i < 40; i++) g.stepFrames(1); });
for (const h of [0, 1, 3, 6, 10]) {
  await page.evaluate((h) => {
    const g = window.__game; const B = g.world.ball; const z = (91.25 + h * 100) / 50;
    for (let i = 0; i < 20; i++) { B.pos = { x: 0, y: 0, z }; B.vel = { x: 0, y: 0, z: 0 }; B.angVel = { x: 0, y: 0, z: 0 }; g.stepFrames(1); }
    B.pos = { x: 0, y: 0, z }; g.ballPrev = { pos: { ...B.pos }, quat: { ...B.quat } }; g.ballCur = { ...g.ballPrev };
    g.player.place(-2500, -2500, 17, 0); g.stepFrames(0);
    // a fixed camera close and low, looking at the ground under the ball (cm)
    const cp = { x: 0, y: -300, z: 190 }, tg = { x: 0, y: 0, z: 0 };
    let fx = tg.x - cp.x, fy = tg.y - cp.y, fz = tg.z - cp.z; const fl = Math.hypot(fx, fy, fz); fx /= fl; fy /= fl; fz /= fl;
    g.render(1, 1 / 60, { pos: cp, forward: { x: fx, y: fy, z: fz }, up: { x: 0, y: 0, z: 1 }, fov: 70 });
  }, h);
  await page.screenshot({ path: `shots/vfx/ring_${h}.png` });
}
await browser.close();
