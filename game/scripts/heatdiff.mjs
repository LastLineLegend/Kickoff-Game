// node scripts/heatdiff.mjs: how far the heat shimmer moves the picture after a jump (frame with it vs without)
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&nobot&noaudio', width: 1280, height: 720 });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
await page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.paused = false; g.ballCam = false; g.camInput.ballCam = false; g.player.place(0, -2500, 17, Math.PI / 2); g.input.script = () => ({}); for (let i = 0; i < 40; i++) g.stepFrames(1); });
await page.evaluate(() => { const g = window.__game; let k = 0; g.input.script = () => (k++ < 4 ? { jump: true } : {}); for (let i = 0; i < 4; i++) g.stepFrames(1); });
for (const n of [3, 8]) {
  await page.evaluate((n) => { const g = window.__game; g.paused = false; for (let i = 0; i < (n === 3 ? 0 : 5); i++) g.stepFrames(1); g.paused = true; g.stepFrames(0); }, n);
  await page.screenshot({ path: `shots/vfx/heat_on_${n}.png` });
  const saved = await page.evaluate(async () => { const m = await import('/src/render/fx/heat.ts'); const s = m.HEAT.spots.slice(); m.HEAT.spots.length = 0; window.__game.stepFrames(0); window.__saved = s; return s.length; });
  await page.screenshot({ path: `shots/vfx/heat_off_${n}.png` });
  await page.evaluate(async () => { const m = await import('/src/render/fx/heat.ts'); m.HEAT.spots.push(...window.__saved); });
  console.log(`frame ${n}: ${saved} heat spot(s)`);
}
await browser.close();
