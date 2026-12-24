// Frames for key art: the game's own chase camera at a 1v1 kickoff, the player's car boosting at the ball, a frame
// every few steps, at the cover's size. The real game drawing itself (no interface), for covers built from real frames.
//   node scripts/coverframes.mjs [out folder] [--w 2560 --h 1440] [--from 300] [--every 4] [--n 16] [--ballcam]
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';
const out = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'shots/cover';
mkdirSync(out, { recursive: true });
const W = Number(arg('w', 2560)), H = Number(arg('h', 1440));
const from = Number(arg('from', 300)), every = Number(arg('every', 4)), n = Number(arg('n', 16));
const { browser, page } = await open({ query: '?manual=1&noui&noaudio&nobot&mode=match&team=1', width: W, height: H });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
await page.evaluate((ballcam) => {
  const g = window.__game;
  g.menuOpen = false;
  g.paused = false;
  g.ballCam = !!ballcam;
  g.input.script = () => ({ throttle: 1, boost: true, ballCam: !!ballcam });
  for (let i = 0; i < 40; i++) g.stepFrames(2);
}, !!arg('ballcam', false));
await page.evaluate((f) => { const g = window.__game; for (let i = 0; i < f; i++) g.stepFrames(1); }, from);
for (let k = 0; k < n; k++) {
  await page.evaluate((e) => { const g = window.__game; for (let i = 0; i < e; i++) g.stepFrames(1); }, every);
  await page.screenshot({ path: `${out}/f${String(k).padStart(2, '0')}.png` });
}
await browser.close();
