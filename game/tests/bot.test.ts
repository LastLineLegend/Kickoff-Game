// The computer player, checked by playing whole matches with no rendering. Run: node tests/bot.test.ts [quick]
// Prints the tables and fails (exit 1) if a check does not hold. Two minutes; `quick` plays under half of it and holds the levels to looser figures.
// Everything is seeded, so a run repeats exactly; other tools: bot-one.ts (one match), bot-ladder.ts (skill against
// skill), bot-kickoff.ts, bot-plot.ts (a stretch of play drawn from above), bot-trace.ts, bot-goals.ts, bot-sym.ts.
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
import { makePath, predictBall, PATH_N, PATH_STEP } from '../src/game/bot/predict.ts';
import { type MatchStats, type TeamStats, runMatch } from './bot-harness.ts';

const quick = process.argv[2] === 'quick';
let failed = 0;
function check(name: string, ok: boolean, detail: string): void {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'} ${name}: ${detail}`);
}

// ---- the ball predictor against the real simulation ----
{
  let seed = 4242;
  const rnd = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const path = makePath();
  let worst = 0;
  let us = 0;
  const n = 120;
  for (let trial = 0; trial < n; trial++) {
    const w = new World();
    w.goalsEnabled = false;
    w.ball.pos = { x: (rnd() - 0.5) * 140, y: (rnd() - 0.5) * 180, z: 2 + rnd() * 30 };
    const sp = 10 + rnd() * 80, a = rnd() * Math.PI * 2, e = (rnd() - 0.5) * 2;
    w.ball.vel = { x: Math.cos(a) * Math.cos(e) * sp, y: Math.sin(a) * Math.cos(e) * sp, z: Math.sin(e) * sp };
    w.ball.angVel = { x: (rnd() - 0.5) * 6, y: (rnd() - 0.5) * 6, z: (rnd() - 0.5) * 6 };
    const t0 = performance.now();
    predictBall(w, path);
    us += (performance.now() - t0) * 1000;
    for (let i = 1; i < PATH_N; i++) {
      for (let s = 0; s < PATH_STEP; s++) w.step();
      if (i >= path.n) break; // the prediction stops at a goal
      worst = Math.max(worst, Math.hypot(w.ball.pos.x - path.x[i], w.ball.pos.y - path.y[i], w.ball.pos.z - path.z[i]));
    }
  }
  check('ball prediction over 4 s matches the simulation', worst < 0.05, `worst error ${(worst * 50).toFixed(2)} cm over ${n} throws, ${(us / n).toFixed(0)} us each`);
}

// ---- matches ----
type Row = { name: string; n: number; minutes: number; size: number; a: TeamStats; b: TeamStats; winsA: number; winsB: number; draws: number; stuck: number; ko: number; botMs: number; calls: number; steer: number; taps: number; demos: number; log: string[] };
const add = (t: TeamStats, s: TeamStats): void => {
  for (const k of ['goals', 'ownGoals', 'touches', 'shots', 'saves', 'pads', 'jumps', 'dodges', 'highTouches', 'quickGoals'] as const) t[k] += s[k];
  for (const k of ['pile', 'boostAvg', 'boosting', 'upside', 'air'] as const) t[k] += s[k];
};
const zero = (): TeamStats => ({ goals: 0, ownGoals: 0, touches: 0, shots: 0, saves: 0, pile: 0, boostAvg: 0, boosting: 0, pads: 0, upside: 0, air: 0, jumps: 0, dodges: 0, highTouches: 0, quickGoals: 0, states: {} });
let seedBase = 1000;
function series(name: string, count: number, size: 1 | 2 | 3, skillA: number, skillB: number, idleB = false, seconds = 300): Row {
  const n = Math.max(1, Math.round(count));
  const row: Row = { name, n, minutes: 0, size, a: zero(), b: zero(), winsA: 0, winsB: 0, draws: 0, stuck: 0, ko: 0, botMs: 0, calls: 0, steer: 0, taps: 0, demos: 0, log: [] };
  for (let i = 0; i < n; i++) {
    // Which end each side defends, and whose cars the simulation handles first, change from match to match:
    // the solver favours one car slightly when two meet the ball at the very same moment.
    const flip = !idleB && i % 2 === 1;
    const s: MatchStats = runMatch({ size, skill: flip ? [skillB, skillA] : [skillA, skillB], seconds, seed: seedBase++, idle: idleB ? 1 : undefined, swap: !idleB && i % 4 >= 2 });
    const A = s.teams[flip ? 1 : 0], B = s.teams[flip ? 0 : 1];
    add(row.a, A); add(row.b, B);
    if (A.goals > B.goals) row.winsA++; else if (B.goals > A.goals) row.winsB++; else row.draws++;
    row.minutes += s.minutes;
    row.stuck += s.stuck;
    row.log.push(...s.stuckLog);
    row.ko += s.kickoffTouch;
    row.botMs += s.botMs; row.calls += s.botCalls;
    row.steer += s.steerDelta; row.taps += s.boostTaps;
    row.demos += s.demos;
  }
  return row;
}
const f = (x: number, d = 1): string => x.toFixed(d);
const pct = (x: number, n: number): string => `${((x / n) * 100).toFixed(1)}%`;
function show(rows: Row[]): void {
  console.log('\n' + ['matchup', 'n', 'goals', 'W-D-L', 'shots', 'saves', 'own goals', 'touches/min', 'two within 5 m', 'upside down', 'in the air', 'boost held', 'boosting', 'pads/min', 'jumps/min', 'dodges/min', 'touches over 2 m up', 'first touch', 'stuck'].join(' | '));
  for (const r of rows) {
    const m = r.minutes;
    console.log([
      r.name, r.n, `${r.a.goals}-${r.b.goals}`, `${r.winsA}-${r.draws}-${r.winsB}`, `${r.a.shots}-${r.b.shots}`, `${r.a.saves}-${r.b.saves}`, `${r.a.ownGoals}-${r.b.ownGoals}`,
      `${f(r.a.touches / m)}-${f(r.b.touches / m)}`, `${pct(r.a.pile, r.n)} ${pct(r.b.pile, r.n)}`, `${pct(r.a.upside, r.n)} ${pct(r.b.upside, r.n)}`, `${pct(r.a.air, r.n)} ${pct(r.b.air, r.n)}`,
      `${f(r.a.boostAvg / r.n, 0)} ${f(r.b.boostAvg / r.n, 0)}`, `${pct(r.a.boosting, r.n)} ${pct(r.b.boosting, r.n)}`, `${f(r.a.pads / m / r.size)} ${f(r.b.pads / m / r.size)}`,
      `${f(r.a.jumps / m / r.size)} ${f(r.b.jumps / m / r.size)}`, `${f(r.a.dodges / m / r.size)} ${f(r.b.dodges / m / r.size)}`, `${r.a.highTouches} ${r.b.highTouches}`, `${f(r.ko / r.n, 2)} s`, r.stuck,
    ].join(' | '));
  }
}

const k = quick ? 1.5 : 3; // match counts below are for k = 3
const t0 = performance.now();
const idle = [
  series('rookie 0.3 v idle car', k, 1, 0.3, 0, true),
  series('pro 0.6 v idle car', k, 1, 0.6, 0, true),
  series('all-star 0.9 v idle car', k, 1, 0.9, 0, true),
];
const even = [
  series('1v1 rookie v rookie', 8 * k / 3, 1, 0.3, 0.3),
  series('1v1 pro v pro', 8 * k / 3, 1, 0.6, 0.6),
  series('1v1 all-star v all-star', 8 * k / 3, 1, 0.9, 0.9),
];
const ladder = [
  series('1v1 all-star v rookie', 8 * k, 1, 0.9, 0.3),
  series('1v1 pro v rookie', 8 * k, 1, 0.6, 0.3),
  series('1v1 all-star v pro', quick ? 24 : 96, 1, 0.9, 0.6),
];
const teams = [
  series('2v2 pro v pro', 2 * k, 2, 0.6, 0.6),
  series('2v2 all-star v rookie', k, 2, 0.9, 0.3),
  series('3v3 pro v pro', 2 * k, 3, 0.6, 0.6),
  series('3v3 all-star v all-star', k, 3, 0.9, 0.9),
  series('3v3 rookie v rookie', k, 3, 0.3, 0.3),
];
const all = [...idle, ...even, ...ladder, ...teams];
const matches = all.reduce((n, r) => n + r.n, 0);
console.log(`\n${matches} matches of 5 minutes in ${((performance.now() - t0) / 1000).toFixed(0)} s. In "a-b" columns the first-named side is first; in the others the two sides are side by side.`);
show(all);

// ---- checks ----
console.log('');
for (const r of idle.slice(1)) check(`${r.name}: scores often`, r.a.goals / r.n >= 5, `${f(r.a.goals / r.n)} goals per 5 minutes`);
check('rookie v idle car scores too', idle[0].a.goals / idle[0].n >= 3, `${f(idle[0].a.goals / idle[0].n)} goals per 5 minutes`);
for (const r of even) {
  const g = r.a.goals + r.b.goals;
  check(`${r.name}: real goals at both ends`, r.a.goals > 0 && r.b.goals > 0 && g / r.n >= 1.5, `${r.a.goals}-${r.b.goals} over ${r.n} matches`);
  // matches between equals swing a long way either way; this only catches one end being favoured outright
  check(`${r.name}: roughly even`, Math.abs(r.a.goals - r.b.goals) <= Math.max(8, g * 0.45), `${r.a.goals}-${r.b.goals}, matches ${r.winsA}-${r.draws}-${r.winsB}`);
  check(`${r.name}: touches`, (r.a.touches + r.b.touches) / r.minutes >= 12, `${f((r.a.touches + r.b.touches) / r.minutes)} a minute between them`);
  check(`${r.name}: saves happen`, r.a.saves + r.b.saves > 0 || quick, `${r.a.saves + r.b.saves} saves, ${r.a.shots + r.b.shots} shots on target`);
}
{
  const r = ladder[0];
  const share = (x: Row): number => x.a.goals / Math.max(1, x.a.goals + x.b.goals);
  const line = (x: Row): string => `${(share(x) * 100).toFixed(0)}% of the goals (${x.a.goals}-${x.b.goals}), matches ${x.winsA}-${x.draws}-${x.winsB}`;
  // three levels that feel like three levels: about 60 to 65% of the goals for each step up, more across two
  // (`quick` plays too few matches to hold these to the full figures: a batch of 24 swings by five points or more)
  const slack = quick ? 0.1 : 0;
  check('all-star beats rookie heavily', share(r) >= 0.75 - slack && r.winsA >= r.winsB * (quick ? 2 : 4), line(r));
  check('pro beats rookie clearly', share(ladder[1]) >= 0.6 - slack && ladder[1].winsA >= ladder[1].winsB * (quick ? 1 : 2), line(ladder[1]));
  // (the target is 60 to 65% of the goals; 96 matches land within about three points of the long-run figure)
  check('all-star beats pro clearly', share(ladder[2]) >= 0.57 - slack && ladder[2].winsA >= ladder[2].winsB * (quick ? 1.2 : 1.6), line(ladder[2]));
}
for (const r of teams) {
  const worstPile = Math.max(r.a.pile, r.b.pile) / r.n;
  check(`${r.name}: team-mates do not pile onto the ball`, worstPile < 0.05, `two or more within 5 m of it ${(worstPile * 100).toFixed(1)}% of the time at worst`);
}
{
  const stuck = all.reduce((n, r) => n + r.stuck, 0);
  check('no car sits within 3 m of one spot for 6 s with the ball elsewhere (15 m or more away)', stuck === 0, `${stuck} times in ${matches} matches`);
  for (const r of all) for (const l of r.log.slice(0, 3)) console.log(`     ${r.name}: ${l.slice(0, 160)}`);
  const goals = all.reduce((n, r) => n + r.a.goals + r.b.goals, 0);
  const own = all.reduce((n, r) => n + r.a.ownGoals + r.b.ownGoals, 0);
  check('own goals are rare', own <= goals * 0.12, `${own} of ${goals} goals`);
  let up = 0, air = 0, n = 0;
  for (const r of all) { up += r.a.upside + (r === idle[0] || r === idle[1] || r === idle[2] ? 0 : r.b.upside); air += r.a.air; n += r.n + (idle.includes(r) ? 0 : r.n); }
  check('little time upside down', up / n < 0.04, `${((up / n) * 100).toFixed(1)}% of play (dodges included)`);
  const calls = all.reduce((c, r) => c + r.calls, 0);
  const ms = all.reduce((c, r) => c + r.botMs, 0);
  check('botControls is cheap', ms / calls < 0.05, `${((ms / calls) * 1000).toFixed(1)} us a call on average over ${(calls / 1e6).toFixed(1)} million calls (limit 50 us)`);
  const steer = all.reduce((c, r) => c + r.steer, 0) / matches;
  const taps = all.reduce((c, r) => c + r.taps, 0) / matches;
  check('hands are not twitchy', steer < 0.04 && taps < 40, `steering moves ${steer.toFixed(3)} of full travel a step on average; boost is pressed ${taps.toFixed(0)} times a minute per bot`);
  void K;
}
console.log(failed === 0 ? '\nall passed' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
