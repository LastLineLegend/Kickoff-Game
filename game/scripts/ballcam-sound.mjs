// node scripts/ballcam-sound.mjs: the ball camera's click is asked for once per switch the player makes (Space twice
// -> 2 clicks, back where it started), and not when free play's reset puts the camera back. Manual clock, dev server.
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&nobot', width: 640, height: 360 });
await page.waitForFunction(() => window.__audio && window.__audio.loaded, null, { timeout: 30000 });
await page.evaluate(() => {
  const g = window.__game; g.menuOpen = false; g.paused = false;
  const a = window.__audio; window.__ui = []; const o = a.ui.bind(a); a.ui = (n) => { window.__ui.push(n); o(n); };
});
const step = (n) => page.evaluate((n) => { for (let i = 0; i < n; i += 2) window.__game.stepFrames(2); }, n);
const state = () => page.evaluate(() => ({ cam: window.__game.ballCam, switches: window.__game.ballCamSwitches, clicks: window.__ui.filter((x) => x === 'ballcam').length }));
await page.bringToFront(); await page.evaluate(() => window.focus());
await step(60);
const start = await state();
// the button through the game's scripted input (a headless page's key focus comes and goes)
await page.evaluate(() => { const g = window.__game; let t0 = null; window.__press = []; g.input.script = (tick) => { if (t0 === null) t0 = tick; const f = tick - t0; return { ballCam: window.__press.some(([a, b]) => f >= a && f < b) }; }; });
await page.evaluate(() => { window.__press.push([20, 30], [100, 110]); });
await step(150);
const after = await state();
await page.evaluate(() => { window.__game.input.script = null; window.__game.freeplayReset(); }); await step(60);
const reset = await state();
const ok = after.clicks - start.clicks === 2 && after.cam === start.cam && reset.clicks === after.clicks;
console.log(`two presses: ${after.switches - start.switches} switches, ${after.clicks - start.clicks} clicks (want 2, 2); after a reset: ${reset.clicks - after.clicks} more (want 0) -> ${ok ? 'ok' : 'FAIL'}`);
if (errors.length) console.log('console errors:', errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(ok ? 0 : 1);
