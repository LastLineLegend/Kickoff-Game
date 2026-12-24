// node scripts/boostblink.mjs: the BOOST label under the number blinks only with a nearly full tank
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?nobot&noaudio', width: 1280, height: 720 });
await page.waitForTimeout(800);
const r = await page.evaluate(async () => {
  const g = window.__game; g.menuOpen = false; g.paused = false; g.player.unlimitedBoost = false; g.input.script = () => ({});
  document.querySelectorAll('.menu').forEach((m) => m.classList.remove('on'));
  const sample = async (l) => { g.player.boost = l; await new Promise((res) => setTimeout(res, 600)); const v = []; for (let i = 0; i < 10; i++) { g.player.boost = l; v.push(+getComputedStyle(document.querySelector('.b-lab')).opacity); await new Promise((res) => setTimeout(res, 70)); } return v.map((x) => x.toFixed(2)).join(' '); };
  return { at50: await sample(50), at100: await sample(100), high: document.querySelector('.boost').className };
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
