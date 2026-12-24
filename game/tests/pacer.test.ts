// The frame pacer (src/game/pacer.ts): late frames must not throw the cars forward, and no time may go missing.
//   node tests/pacer.test.ts
import { Pacer } from '../src/game/pacer.ts';

let fails = 0, passes = 0;
const ok = (c: boolean, m: string): void => { if (c) passes++; else { fails++; console.log('FAIL ' + m); } };
const play = (gaps: number[]): { out: number[]; lag: number; worst: number } => {
  const p = new Pacer();
  const out: number[] = [];
  let lag = 0, worst = 0;
  for (const g of gaps) { const o = p.step(g / 1000) * 1000; out.push(o); lag += g - o; worst = Math.max(worst, Math.abs(lag)); }
  return { out, lag, worst };
};
const steady = (ms: number, n: number): number[] => Array.from({ length: n }, () => ms);
const D = 1000 / 144;

{
  const r = play(steady(D, 300));
  ok(r.out.every((x) => Math.abs(x - D) < 1e-6), 'steady frames pass through unchanged');
}
{
  const r = play([...steady(D, 50), D * 3, ...steady(D, 60)]);
  const top = Math.max(...r.out);
  ok(top < D * 1.6, `a frame two refreshes late moves things ${(top / D).toFixed(2)} steps at once, not 3`);
  ok(Math.abs(r.lag) < 0.2, `and the time is paid back (${r.lag.toFixed(3)} ms left)`);
}
{
  const r = play([...steady(D, 50), 150, ...steady(D, 60)]);
  ok(Math.max(...r.out) < D * 1.6, 'a 150 ms stall does not leap ahead');
}
{
  // other programs on the GPU: one frame in eight late by one to three refreshes
  let seed = 7;
  const rnd = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const gaps = Array.from({ length: 3000 }, () => D * (rnd() < 0.125 ? 2 + Math.floor(rnd() * 3) : 1));
  const r = play(gaps);
  const big = (a: number[]): number => a.filter((x) => x > D * 1.9).length;
  ok(big(r.out) < big(gaps) * 0.1, `busy computer: ${big(gaps)} jumps of two steps or more become ${big(r.out)}`);
  ok(r.worst < 50, `busy computer: never more than ${r.worst.toFixed(1)} ms off the clock`);
}
for (const ms of [16.7, 33.3, 48, 66.7, 100]) {
  const r = play(steady(ms, 200));
  ok(Math.abs(r.lag) < 1, `a computer that always takes ${ms} ms a frame plays at full speed`);
}
const speed = (gaps: number[]): number => play(gaps).out.reduce((x, y) => x + y, 0) / gaps.reduce((x, y) => x + y, 0);
ok(speed(steady(125, 200)) > 0.75, `8 frames a second: ${Math.round(speed(steady(125, 200)) * 100)}% speed, as before the pacer`);
{
  // about 9 frames a second, unevenly: still a slow computer, not one held back
  let seed = 11;
  const rnd = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const v = speed(Array.from({ length: 400 }, () => 85 + rnd() * 55));
  ok(v > 0.75, `an uneven 9 frames a second: ${Math.round(v * 100)}% speed`);
}
{
  // a single 90 ms stall on a quick computer: the match waits for it
  const r = play([...steady(D, 50), 90, ...steady(D, 60)]);
  ok(Math.max(...r.out) < D * 1.6 && r.lag > 70, `a 90 ms stall does not leap ahead (${(Math.max(...r.out) / D).toFixed(2)} steps at once)`);
}
{
  // ten frames a second, then 144: no run ahead of the clock
  const r = play([...steady(100, 60), ...steady(D, 100)]);
  ok(Math.abs(r.lag) < 1 && r.worst < 45, `a slow spell ending: at most ${r.worst.toFixed(0)} ms off the clock`);
}
{
  // the frame rate halves for good, then comes back
  const r = play([...steady(D, 100), ...steady(D * 2, 100), ...steady(D, 100)]);
  ok(Math.abs(r.lag) < 0.2, 'a change of frame rate loses no time');
}
{
  // the page is held back: frames 100 to 500 ms apart for 20 s, as measured in a covered browser pane
  let seed = 3;
  const rnd = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const held = Array.from({ length: 100 }, () => 100 + rnd() * 400);
  const r = play([...steady(D, 50), ...held, ...steady(D, 50)]);
  ok(Math.max(...r.out) <= 50.1, `held back: never more than 50 ms of play between two pictures (${Math.max(...r.out).toFixed(0)})`);
  ok(r.out.slice(160).every((x) => x < D * 1.6), 'held back: straight back to normal afterwards');
}
{
  // one refresh, then two, over and over (40 frames a second on a 60 Hz display): each plays exactly its own time
  const gaps = Array.from({ length: 300 }, (_, i) => (i % 2 ? 100 / 3 : 50 / 3));
  const r = play(gaps);
  ok(r.out.slice(20).every((x, i) => Math.abs(x - gaps[i + 20]) < 1), 'a regular uneven rate plays evenly');
}
for (const [ms, every] of [[66.7, 4], [60, 5], [60, 10], [60, 20], [110, 10], [140, 10]]) {
  const gaps = Array.from({ length: 6000 }, (_, i) => (i % every ? 16.7 : ms));
  const before = gaps.reduce((a, g) => a + Math.min(100, g), 0) / gaps.reduce((a, g) => a + g, 0); // the original's speed
  ok(speed(gaps) > before - 0.07, `a hitch of ${ms} ms every ${every} frames: ${Math.round(speed(gaps) * 100)}% speed, not slow motion`);
}
for (const ms of [161, 200]) ok(speed(steady(ms, 200)) > 95 / ms, `${ms} ms a frame from the start: ${Math.round(speed(steady(ms, 200)) * 100)}% speed, as before the pacer`);
console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
