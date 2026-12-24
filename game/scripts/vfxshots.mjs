// node scripts/vfxshots.mjs: stills of the jump's flash and heat, a dodge's wisps and the boost holes' glow.
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&noui&nobot&noaudio', width: 1280, height: 720 });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
const q = await page.evaluate(() => window.__game.bundle.quality);
console.log('quality', q);
const setup = (x, y, yaw) => page.evaluate(([x, y, yaw]) => { const g = window.__game; g.menuOpen = false; g.paused = false; g.ballCam = false; g.camInput.ballCam = false; g.player.place(x, y, 17, yaw); g.input.script = () => ({}); for (let i = 0; i < 30; i++) g.stepFrames(2); }, [x, y, yaw]);
const run = (frames, ctl) => page.evaluate(([n, c]) => { const g = window.__game; let k = 0; g.input.script = () => (k++ < c.len ? c.a : c.b); for (let i = 0; i < n; i++) g.stepFrames(1); }, [frames, ctl]);
const shot = async (name) => { await page.screenshot({ path: `shots/vfx/${name}.png` }); };
// 1. jump from standing: flash then shimmer
await setup(0, -2500, Math.PI / 2);
await page.evaluate(() => { const g = window.__game; g.input.script = () => ({ jump: true }); });
await page.evaluate(() => window.__game.stepFrames(2)); await shot('jump_f1');
await page.evaluate(() => window.__game.stepFrames(4)); await shot('jump_f3');
await page.evaluate(() => window.__game.stepFrames(8)); await shot('jump_f7');
await page.evaluate(() => { window.__game.input.script = () => ({}); for (let i = 0; i < 120; i++) window.__game.stepFrames(2); });
// 2. dodge while driving: jump, then a side flip
await setup(0, -3500, Math.PI / 2);
await page.evaluate(() => { const g = window.__game; let k = 0; g.input.script = () => { k++; return k < 80 ? { throttle: 1, boost: k < 60 } : k < 84 ? { throttle: 1, jump: true } : k < 92 ? { throttle: 1 } : k < 96 ? { throttle: 1, jump: true, roll: 1, yaw: 1 } : { throttle: 1 }; }; for (let i = 0; i < 104; i++) g.stepFrames(1); });
await shot('dodge_a');
await page.evaluate(() => { for (let i = 0; i < 8; i++) window.__game.stepFrames(1); }); await shot('dodge_b');
await page.evaluate(() => { for (let i = 0; i < 8; i++) window.__game.stepFrames(1); }); await shot('dodge_c');
// 3. boost holes: boost, let go, keep driving
await page.evaluate(() => { const g = window.__game; g.input.script = () => ({}); for (let i = 0; i < 200; i++) g.stepFrames(2); });
await setup(-1500, -3500, Math.PI / 2);
await page.evaluate(() => { const g = window.__game; let k = 0; g.input.script = () => { k++; return { throttle: 1, boost: k < 50 }; }; for (let i = 0; i < 90; i++) g.stepFrames(1); });
await shot('holes_after');
if (errors.length) console.log('console errors:', errors.slice(0, 4).join(' | '));
await browser.close();
