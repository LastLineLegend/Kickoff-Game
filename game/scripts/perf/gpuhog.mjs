// A stand-in for another program using the GPU hard (another tab, a test browser, a video export): a headless page of
// the game in manual mode, drawing frames back to back as fast as the GPU takes them, for --secs seconds.
//   node scripts/perf/gpuhog.mjs [--secs 40] [--size 1920,1080] [--query '?mode=match&team=3&q=high']
import { open, arg } from '../lib.mjs';
const [w, h] = String(arg('size', '1920,1080')).split(',').map(Number);
const { browser, page } = await open({ query: '?manual=1&noaudio' + String(arg('query', '&mode=match&team=3&q=high')).replace(/^\?/, '&'), width: w, height: h });
const n = await page.evaluate(async (secs) => {
  const g = window.__game, gl = g.bundle.renderer.getContext();
  const end = performance.now() + secs * 1000; let n = 0;
  while (performance.now() < end) { for (let i = 0; i < 4; i++) { g.stepFrames(2); n++; } gl.finish(); await new Promise((r) => setTimeout(r, 0)); }
  return n;
}, +arg('secs', 40));
console.log('hog frames', n, 'per second', Math.round(n / +arg('secs', 40)));
await browser.close();
