// node scripts/jumpframes.mjs: twelve consecutive frames of a standing jump, cropped round the car (shots/vfx/jf_*.png)
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&nobot&noaudio', width: 1280, height: 720 });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
await page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.paused = false; g.ballCam = false; g.camInput.ballCam = false; g.player.place(-200, -2500, 17, Math.PI / 2 + 0.35); g.input.script = () => ({}); for (let i = 0; i < 50; i++) g.stepFrames(1); let k = 0; g.input.script = () => (k++ < 6 ? { jump: true } : {}); });
for (let f = 0; f < 14; f++) { await page.evaluate(() => window.__game.stepFrames(1)); await page.screenshot({ path: `shots/vfx/jf_${String(f).padStart(2, '0')}.png`, clip: { x: 380, y: 300, width: 520, height: 340 } }); }
await browser.close();
