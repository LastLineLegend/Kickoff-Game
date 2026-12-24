// node scripts/boostnum.mjs: what the boost meter's number reads at a few boost levels
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&nobot&noaudio', width: 1280, height: 720 });
const out = await page.evaluate(() => {
  const g = window.__game; g.menuOpen = false; g.paused = false; g.player.unlimitedBoost = false; const r = [];
  for (const l of [33, 80, 100]) { for (let i = 0; i < 60; i++) { g.player.boost = l; g.stepFrames(1); } r.push([l, g.player.boost, document.querySelector('.b-num').textContent]); }
  return r;
});
console.log(JSON.stringify(out));
await browser.close();
