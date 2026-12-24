// Where the garbage comes from: a sampling allocation profile of a 3v3 on its real clock (headless, muted), added up
// by function and by source file. Garbage made every frame is what brings the collector in, a pause at a time.
//   node scripts/perf/garbage.mjs [--secs 10] [--query '?mode=match&team=3'] [--top 25]
// Needs the dev server (names and files are only readable unminified) or GAME_URL.
import { open, arg } from '../lib.mjs';

const secs = +arg('secs', 10), top = +arg('top', 25);
const { browser, page } = await open({ query: String(arg('query', '?mode=match&team=3')) + '&noaudio', width: 1280, height: 720 });
await page.evaluate(() => {
  const g = window.__game; g.menuOpen = false; g.paused = false;
  g.input.script = (t) => { const k = t % 480; return k < 150 ? { throttle: 1, boost: k > 40 } : k < 160 ? { throttle: 1, jump: true } : k < 178 && k >= 170 ? { jump: true } : { throttle: 1, boost: true, pitch: k < 200 ? 1 : 0.15 }; };
});
await page.waitForTimeout(3000);
const cdp = await page.context().newCDPSession(page);
await cdp.send('HeapProfiler.enable');
await cdp.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
await page.waitForTimeout(secs * 1000);
const { profile } = await cdp.send('HeapProfiler.stopSampling');
const byFn = new Map(), byFile = new Map();
let total = 0;
const walk = (n) => {
  const f = n.callFrame, file = (f.url || '(native)').replace(/^.*\/src\//, 'src/').replace(/\?.*$/, '').replace(/^.*node_modules\/(\.vite\/deps\/)?/, 'deps/');
  const key = `${f.functionName || '(anon)'}  ${file}:${f.lineNumber + 1}`;
  byFn.set(key, (byFn.get(key) ?? 0) + n.selfSize);
  byFile.set(file, (byFile.get(file) ?? 0) + n.selfSize);
  total += n.selfSize;
  for (const c of n.children) walk(c);
};
walk(profile.head);
const mb = (b) => (b / 1e6 / secs).toFixed(2).padStart(6) + ' MB/s';
console.log('allocated', mb(total));
console.log('\nby file');
for (const [k, v] of [...byFile].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(mb(v), k);
console.log('\nby function');
for (const [k, v] of [...byFn].sort((a, b) => b[1] - a[1]).slice(0, top)) console.log(mb(v), k);
await browser.close();
