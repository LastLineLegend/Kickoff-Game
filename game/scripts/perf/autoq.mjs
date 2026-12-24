// Auto quality, checked live in a visible (headed) browser on the real clock:
//   1. quiet: nothing changes;
//   2. other programs load the GPU hard (two headless pages drawing the game flat out, scripts/perf/gpuhog.mjs) for a
//      while: it draws fewer pixels (or every other frame on a fast display) within seconds, and climbs back once the
//      load is gone;
//   3. the page held back by its host (frames handed out every 50 ms, as a hidden or covered pane does): nothing changes;
//   4. the next visit starts from what the last one learned;
//   5. a slower graphics chip (?gpuslow work added per pixel) for a while, then a quick one: down, then back up.
//   node scripts/perf/autoq.mjs [--pos -2889,-1186] [--size 1920,1080] [--load 30] [--hogs 2] [--only 1,2,3,4,5] [--slow 5000]
// Needs the dev server or GAME_URL (the hogs use the same address).
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CHROME, ARGS, arg } from '../lib.mjs';

const base = process.env.GAME_URL ?? 'http://127.0.0.1:5580/';
const [px, py] = String(arg('pos', '0,0')).split(',').map(Number);
const [sw, sh] = String(arg('size', '1920,1080')).split(',').map(Number);
const loadSecs = +arg('load', 30), hogs = +arg('hogs', 2);
const only = String(arg('only', '1,2,3,4,5')).split(',').map(Number);
const query = '?mode=match&team=3&noaudio&autoqlog';
const browser = await chromium.launch({ executablePath: CHROME, headless: false, args: [...ARGS, `--window-position=${px},${py}`, `--window-size=${sw},${sh}`] });
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

async function visit(ctx, extra = '') {
  const page = await ctx.newPage();
  await page.goto(base + query + extra, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__loadTimes?.lift && window.__autoq, null, { timeout: 90000 });
  await page.bringToFront();
  await page.evaluate(() => {
    const g = window.__game; g.menuOpen = false; g.paused = false;
    g.input.script = (t) => { const k = t % 480; return k < 150 ? { throttle: 1, boost: k > 40, steer: Math.sin(t / 70) * 0.5 } : k < 160 ? { throttle: 1, jump: true } : k < 170 ? { throttle: 1 } : k < 178 ? { throttle: 1, jump: true } : k < 330 ? { throttle: 1, boost: true, pitch: k < 200 ? 1 : 0.15 } : { throttle: 1, boost: k % 60 < 30, steer: -0.4 }; };
    // every frame's interval, for hitches around the changes
    window.__iv = []; let last = 0;
    const f = (t) => { if (last) window.__iv.push([Math.round(t), +(t - last).toFixed(1)]); last = t; requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
  return page;
}
const view = (page) => page.evaluate(() => { const a = window.__autoq; return { hz: a.displayHz, scale: a.scale, div: a.divider, tier: a.tier, gpu: a.gpuMs, cpu: a.cpuMs, late: a.missed, frames: a.frames, v: a.verdict, changes: a.changes.length, ratio: window.__game.bundle.renderer.getPixelRatio() }; });
// a line a second for `secs`
async function watch(page, secs, label) {
  const rows = [];
  for (let i = 0; i < secs; i++) {
    await page.waitForTimeout(1000);
    const v = await view(page);
    rows.push(v);
    console.log(`  ${label} ${String(i + 1).padStart(3)}s  ${v.hz}Hz /${v.div} scale ${v.scale.toFixed(2)}  frames ${String(v.frames).padStart(3)} late ${String(v.late).padStart(3)}  gpu ${v.gpu ?? '-'} cpu ${v.cpu}  ${v.v}`);
  }
  return rows;
}
const hog = (secs) => spawn(process.execPath, [fileURLToPath(new URL('./gpuhog.mjs', import.meta.url)), '--secs', String(secs), '--size', '1920,1080'], { stdio: 'ignore', env: process.env });

if (only.includes(1)) {
  console.log('1. quiet');
  const ctx = await browser.newContext({ viewport: null });
  const page = await visit(ctx);
  await watch(page, 15, 'quiet');
  const v = await view(page);
  ok(v.changes === 0 && v.scale === 1 && v.div === 1, `quiet: no change (scale ${v.scale}, /${v.div}, ${v.changes} changes, display ${v.hz} Hz)`);
  await ctx.close();
}

if (only.includes(2)) {
  console.log(`2. ${hogs} other pages loading the GPU for ${loadSecs} s`);
  const ctx = await browser.newContext({ viewport: null });
  const page = await visit(ctx);
  await watch(page, 4, 'before');
  const kids = Array.from({ length: hogs }, () => hog(loadSecs + 12)); // the hogs take ~10 s to load
  const during = await watch(page, loadSecs + 12, 'load  ');
  await Promise.all(kids.map((k) => new Promise((r) => (k.exitCode !== null ? r() : k.on('exit', r)))));
  const after = await watch(page, 40, 'after ');
  const minScale = Math.min(...during.map((r) => r.scale)), maxDiv = Math.max(...during.map((r) => r.div));
  const lateDuring = during.slice(-15).reduce((a, r) => a + r.late, 0), framesDuring = during.slice(-15).reduce((a, r) => a + r.frames, 0);
  console.log(`  under load: lowest scale ${minScale}, divider up to ${maxDiv} (it steps down only if frames go late)`);
  ok(lateDuring / Math.max(1, framesDuring) < 0.1, `under load: ${lateDuring} late of ${framesDuring} frames in its last 15 s`);
  const end = after[after.length - 1];
  ok(end.scale === 1 && end.div === 1, `load gone: back to full (scale ${end.scale}, /${end.div})`);
  const iv = await page.evaluate(() => window.__iv);
  const changes = await page.evaluate(() => window.__autoq.changes);
  let worst = 0;
  for (const c of changes) for (const [t, d] of iv) if (t > c.t && t < c.t + 200) worst = Math.max(worst, d);
  console.log('  changes:', changes.map((c) => `${c.scale}/${c.divider} ${c.why}`).join(' | '));
  ok(worst < 50, `a change costs no visible hitch (worst frame right after one: ${worst} ms)`);
  await ctx.close();
}

if (only.includes(3)) {
  console.log('3. frames held back by the host (one every 50 ms)');
  const ctx = await browser.newContext({ viewport: null });
  await ctx.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => setTimeout(() => raf(cb), 50);
  });
  const page = await visit(ctx);
  await watch(page, 15, 'held  ');
  const v = await view(page);
  ok(v.changes === 0 && v.scale === 1, `held back: no change (scale ${v.scale}, ${v.changes} changes)`);
  await ctx.close();
}

if (only.includes(5)) {
  const n = +arg('slow', 5000);
  console.log(`5. a slower graphics chip (?gpuslow: ${n} loops a pixel), then a quick one again`);
  const ctx = await browser.newContext({ viewport: null });
  const page = await visit(ctx);
  await watch(page, 3, 'before');
  await page.evaluate((n) => { window.__autoqGpuSlow = n; }, n);
  const during = await watch(page, 25, 'slow  ');
  const quickFrom = await page.evaluate(() => { window.__autoqGpuSlow = 0; return performance.now(); });
  const after = await watch(page, 45, 'quick ');
  const first = during.slice(0, 3).reduce((a, r) => a + r.late, 0);
  const lastLate = during.slice(-10).reduce((a, r) => a + r.late, 0), lastFrames = during.slice(-10).reduce((a, r) => a + r.frames, 0);
  const minScale = Math.min(...during.map((r) => r.scale)), maxDiv = Math.max(...during.map((r) => r.div));
  ok(minScale < 1 || maxDiv > 1, `slow chip: stepped down (lowest scale ${minScale}, divider up to ${maxDiv}); late frames in its first 3 s: ${first}`);
  ok(lastLate / Math.max(1, lastFrames) < 0.05, `slow chip, settled: ${lastLate} late of ${lastFrames} frames in the last 10 s`);
  const settleAt = during.findIndex((r, i) => during.slice(i).every((x) => x.late <= 2));
  console.log(`  frames on time again after ${settleAt + 1} s`);
  const end = after[after.length - 1];
  ok(end.scale === 1 && end.div === 1, `quick again: back to full (scale ${end.scale}, /${end.div}) after ${after.findIndex((r) => r.scale === 1 && r.div === 1) + 1} s`);
  const iv = await page.evaluate(() => window.__iv);
  const changes = await page.evaluate(() => window.__autoq.changes);
  // a change's own cost, where the frames around it are otherwise quick (the steps back up)
  let worst = 0;
  for (const c of changes) if (c.t > quickFrom + 1500) for (const [t, d] of iv) if (t > c.t && t < c.t + 200) worst = Math.max(worst, d);
  console.log('  changes:', changes.map((c) => `${c.scale}/${c.divider} ${c.why}`).join(' | '));
  ok(worst < 25, `a change costs no visible hitch (worst frame right after a step up: ${worst} ms)`);
  await ctx.close();
}

if (only.includes(4)) {
  console.log('4. the next visit');
  const ctx = await browser.newContext({ viewport: null });
  // a first visit forced low on resolution, then left alone long enough to save
  let page = await visit(ctx, '&autostart=4&autoslow=0');
  await page.evaluate(() => { window.__game.bundle.setAutoScale(0.6); });
  await watch(page, 12, 'visit1');
  const saved = await page.evaluate(() => localStorage.getItem('carball.auto.v3'));
  console.log('  saved', saved);
  await page.close();
  page = await visit(ctx);
  const v = await view(page);
  console.log('  second visit starts', JSON.stringify(v));
  ok(!!saved, 'what a visit settled on is kept');
  const st = JSON.parse(saved ?? '{}');
  ok(st.tier === v.tier, `the next visit starts on the kept tier (${st.tier} / ${v.tier})`);
  await ctx.close();
}

await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
