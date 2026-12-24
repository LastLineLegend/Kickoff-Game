import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&nofx&noaudio' });
await page.evaluate(() => { const g = window.__game; g.ballCam = false; for (let i = 0; i < 60; i++) g.stepFrames(2); const t0 = g.world.tick; g.input.script = (t) => { const k = t - t0; return { swivelX: k < 120 ? 1 : 0, swivelY: k >= 240 && k < 360 ? -1 : 0 }; }; });
const yaw = [], pit = [];
for (let i = 0; i < 200; i++) { const v = await page.evaluate(() => { window.__game.stepFrames(2); const f = window.__game.view.forward; return [Math.atan2(f.y, f.x) * 57.2958, Math.asin(f.z) * 57.2958]; }); if (i % 2 === 0) { yaw.push(Math.round(v[0] - 90)); pit.push(+(v[1] + 3).toFixed(1)); } }
console.log('ours yaw  :', yaw.slice(0, 40).join(' '));
console.log('ours pitch:', pit.slice(58, 100).join(' '));
await browser.close();
