// node scripts/flipframes.mjs: frames of a side dodge at speed, every second frame (shots/vfx/ff_*.png)
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&nobot&noaudio', width: 1280, height: 720 });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
await page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.paused = false; g.ballCam = false; g.camInput.ballCam = false; g.player.place(-1500, -4200, 17, Math.PI / 2 + 0.25); let k = 0; g.input.script = () => { k++; return k < 90 ? { throttle: 1, boost: k < 75 } : k < 94 ? { throttle: 1, jump: true } : k < 102 ? { throttle: 1 } : k < 106 ? { throttle: 1, jump: true, roll: -1, yaw: -1 } : { throttle: 1 }; }; for (let i = 0; i < 106; i++) g.stepFrames(1); });
for (let f = 0; f < 18; f++) { await page.evaluate(() => { window.__game.stepFrames(1); window.__game.stepFrames(1); }); await page.screenshot({ path: `shots/vfx/ff_${String(f).padStart(2, '0')}.png` }); }
await browser.close();
