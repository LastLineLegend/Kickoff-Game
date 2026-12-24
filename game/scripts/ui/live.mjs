// The interface in the real-time loop (no ?manual): title over the background match, a match started with keys,
// pause and resume, and how long the interface's own frame work takes.
// node scripts/ui/live.mjs
import { mkdirSync } from 'node:fs';
import { open } from '../lib.mjs';
mkdirSync('shots/ui/live', { recursive: true });
const { browser, page, errors } = await open({ query: '?uitest=1' });
const wait = (ms) => page.waitForTimeout(ms);
const ui = () => page.evaluate(() => ({ screen: window.__ui.screen, focus: window.__ui.focusId, menuOpen: window.__game.menuOpen, paused: window.__game.paused, phase: window.__game.match.phase, mode: window.__game.match.mode, tick: window.__game.world.tick }));
const tap = async (k) => { await page.keyboard.down(k); await wait(70); await page.keyboard.up(k); await wait(260); };
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL', what); } else console.log('ok  ', what); };
await page.evaluate(() => { localStorage.removeItem('carball.ui.v1'); });
await page.routeWebSocket(/.*/, () => {}); // no dev-server reloads while this runs
await page.reload({ waitUntil: 'load' });
await page.waitForFunction(() => !!window.__game && !!window.__ready && !!window.__ui, null, { timeout: 30000 });
await page.evaluate(() => window.__ready);
await wait(7000);
let s = await ui();
ok(s.screen === 'title' && s.menuOpen && !s.paused && s.tick > 300, 'title opens on load and the match behind it is running');
await page.screenshot({ path: 'shots/ui/live/title.png' });
// time the interface's own work per frame
const cost = await page.evaluate(() => new Promise((res) => {
  const u = window.__ui; const f = u.frame.bind(u); const t = [];
  u.frame = (g, dt) => { const a = performance.now(); f(g, dt); t.push(performance.now() - a); };
  setTimeout(() => { u.frame = f; t.sort((a, b) => a - b); res({ n: t.length, mean: t.reduce((a, b) => a + b, 0) / t.length, p95: t[Math.floor(t.length * 0.95)], max: t[t.length - 1], fps: window.__game.fps }); }, 3000);
}));
console.log('title frame cost (ms):', JSON.stringify(cost));
await tap('Enter');
s = await ui();
ok(s.screen === 'match', 'Enter opens match setup');
await tap('ArrowDown'); await tap('ArrowDown'); await tap('ArrowDown'); await tap('ArrowUp'); await tap('ArrowDown');
for (let i = 0; i < 4 && (await ui()).focus !== 'start'; i++) await tap('ArrowDown');
await tap('Enter');
s = await ui();
ok(s.screen === 'firstrun', 'first start asks about the tutorial');
await tap('ArrowDown');
await tap('Enter');
await wait(600);
s = await ui();
ok(s.screen === '' && !s.menuOpen && s.mode === 'match', 'the match starts');
await wait(3200);
await page.screenshot({ path: 'shots/ui/live/countdown.png' });
await wait(3000);
const cost2 = await page.evaluate(() => new Promise((res) => {
  const u = window.__ui; const f = u.frame.bind(u); const t = [];
  u.frame = (g, dt) => { const a = performance.now(); f(g, dt); t.push(performance.now() - a); };
  setTimeout(() => { u.frame = f; t.sort((a, b) => a - b); res({ n: t.length, mean: t.reduce((a, b) => a + b, 0) / t.length, p95: t[Math.floor(t.length * 0.95)], max: t[t.length - 1], fps: window.__game.fps }); }, 3000);
}));
console.log('in-play frame cost (ms):', JSON.stringify(cost2));
await page.screenshot({ path: 'shots/ui/live/playing.png' });
// pause with Esc in the real loop, ten times over: every press must register
let good = 0;
for (let i = 0; i < 10; i++) {
  await tap('Escape');
  const a = await ui();
  await tap('Escape');
  await wait(150);
  const b = await ui();
  if (a.screen === 'pause' && a.paused && b.screen === '' && !b.paused && !b.menuOpen) good++;
}
ok(good === 10, `Esc pauses and resumes every time (${good}/10)`);
await tap('Escape');
await page.screenshot({ path: 'shots/ui/live/pause.png' });
if (errors.length) { fails++; console.log('CONSOLE', [...new Set(errors)].slice(0, 8)); }
console.log(fails ? `${fails} failure(s)` : 'live run clean');
await browser.close();
process.exit(fails ? 1 : 0);
