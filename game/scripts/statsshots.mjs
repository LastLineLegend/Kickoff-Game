// Stills of the stats on screen: award pop-ups and the feed, the held scoreboard, the end screen with the MVP.
// node scripts/statsshots.mjs   (shots/stats/)
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&mode=match&team=3' });
const step = (n) => page.evaluate((n) => { for (let i = 0; i < n; i += 2) window.__game.stepFrames(2); }, n);
await page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.paused = false; });
await step(900); // past the countdown, bots playing
await page.evaluate(() => {
  const s = window.__game.match.stats, me = window.__game.player.id;
  s.give(me, 'shot', 'shots');
  s.give(4, 'goal', 'goals'); s.give(1, 'assist', 'assists');
});
await step(30);
await page.screenshot({ path: 'shots/stats/awards.png' });
await page.keyboard.down('Tab');
await step(8);
await new Promise((r) => setTimeout(r, 300)); // its fade runs on real time
await page.screenshot({ path: 'shots/stats/board.png' });
await page.keyboard.up('Tab');
await page.evaluate(() => { const m = window.__game.match; m.score = [2, 1]; m.clock = 0.05; });
for (let i = 0; i < 40 && !(await page.evaluate(() => !!document.querySelector('[data-screen="end"]'))); i++) await step(120);
await step(60);
await page.screenshot({ path: 'shots/stats/end.png' });
console.log(await page.evaluate(() => ({ phase: window.__game.match.phase, mvp: window.__game.match.mvp, end: !!document.querySelector('[data-screen="end"]') })));
if (errors.length) console.log('ERRORS', errors.slice(0, 4));
await browser.close();
