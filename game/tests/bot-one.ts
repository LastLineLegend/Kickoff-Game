// One match for tuning. Run: node tests/bot-one.ts <size> <skillA> <skillB> <seconds> <seed> [idle]
import { line, runMatch } from './bot-harness.ts';

const [size, sa, sb, seconds, seed, idle] = process.argv.slice(2);
const t0 = performance.now();
const s = runMatch({
  size: (Number(size) || 1) as 1 | 2 | 3,
  skill: [Number(sa ?? 0.6), Number(sb ?? 0.6)],
  seconds: Number(seconds ?? 300),
  seed: Number(seed ?? 1),
  idle: idle === undefined ? undefined : (Number(idle) as 0 | 1),
  log: true,
});
console.log(line('match', s));
console.log('  states %', JSON.stringify(s.teams[0].states), JSON.stringify(s.teams[1].states));
for (const l of s.stuckLog.slice(0, 10)) console.log('  stuck:', l);
console.log(`steer change per step ${s.steerDelta.toFixed(4)}, boost presses per bot per minute ${s.boostTaps.toFixed(1)}, demos ${s.demos}, wall ${(performance.now() - t0).toFixed(0)} ms`);
