// Free play: score, reset (Backspace, as d-pad left / Share) 1 s later, then play on: no replay may come up.
// Then the plain case (no reset): the replay still comes up. node scripts/fpgoalreset.mjs
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&noui&nobot&noaudio', width: 640, height: 360 });
const run = async (reset) => {
  await page.evaluate(() => {
    const g = window.__game;
    g.menuOpen = false; g.paused = false;
    g.player.place(0, 3000, 17, 1.5708);
    g.world.ball.pos = { x: 0, y: 4700 / 50, z: 93 / 50 };
    g.world.ball.vel = { x: 0, y: 1500 / 50, z: 0 };
    window.__seen = []; window.__last = '';
  });
  const step = (n) => page.evaluate((n) => {
    const g = window.__game;
    for (let i = 0; i < n; i += 2) { g.stepFrames(2); const p = g.match.phase; if (p !== window.__last) { window.__seen.push(p); window.__last = p; } }
  }, n);
  await step(240); // the goal goes in within 2 s
  if (reset) { await page.keyboard.down('Backspace'); await step(2); await page.keyboard.up('Backspace'); }
  await step(1200); // 10 s more
  return page.evaluate(() => ({ seen: window.__seen, phase: window.__game.match.phase, score: window.__game.match.score }));
};
const a = await run(true);
const b = await run(false);
const okA = a.seen.includes('goal') && !a.seen.includes('replay') && a.phase === 'playing';
const okB = b.seen.includes('goal') && b.seen.includes('replay');
console.log(`${okA ? 'pass' : 'FAIL'} reset after a goal: no replay (phases ${a.seen.join(' > ')}, score ${a.score})`);
console.log(`${okB ? 'pass' : 'FAIL'} no reset: the replay still comes up (phases ${b.seen.join(' > ')})`);
if (errors.length) console.log('ERRORS', errors.slice(0, 3));
await browser.close();
process.exit(okA && okB ? 0 : 1);
