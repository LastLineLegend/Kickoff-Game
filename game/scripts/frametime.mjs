// GPU-side cost: frames per second with vsync off cannot be had headless, so time the draw call itself.
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&mode=match&team=3', width: 2560, height: 1440 });
const r = await page.evaluate(async () => {
  const g = window.__game; for (let i = 0; i < 400; i++) g.stepFrames(2);
  const gl = g.bundle.renderer.getContext(); const t = [];
  for (let i = 0; i < 60; i++) { const a = performance.now(); g.stepFrames(2); gl.finish(); t.push(performance.now() - a); }
  t.sort((x, y) => x - y); return { median: t[30], p90: t[54], max: t[59] };
});
console.log('2560x1440 3v3: one step pair + draw + GPU finish (ms)', JSON.stringify(r));
await browser.close();
