// node scripts/holesframes.mjs: the boost holes with throttle only (no boost) from a stop, then coasting
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&nobot&noaudio', width: 1280, height: 720 });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
await page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.paused = false; g.ballCam = false; g.camInput.ballCam = false; g.player.place(-2500, -4500, 17, Math.PI / 2); g.input.script = () => ({}); for (let i = 0; i < 60; i++) g.stepFrames(1); });
const marks = [[20, 1], [60, 1], [150, 1], [240, 1], [60, 0], [150, 0], [240, 0]];
let n = 0;
for (const [frames, thr] of marks) {
  const sp = await page.evaluate(([f, t]) => { const g = window.__game; g.input.script = () => ({ throttle: t }); for (let i = 0; i < f; i++) g.stepFrames(1); const v = g.player.body.vel; return Math.round(Math.hypot(v.x, v.y) * 0.5 * 10) / 10; }, [frames, thr]);
  await page.screenshot({ path: `shots/vfx/hf_${n}.png`, clip: { x: 540, y: 430, width: 200, height: 130 } });
  console.log(`still ${n}: ${thr ? 'throttle' : 'coasting'}, ${sp} m/s`);
  n++;
}
await browser.close();
