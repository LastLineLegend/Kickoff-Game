// Player stats: every rule of game/stats.ts tried in the real simulation (ball physics, goals, the match).
// A "touch" here is the ball given a new velocity with that car as its last toucher on that step, as the car's own hit
// would; cars otherwise stand well away from the ball. node --experimental-strip-types tests/stats.test.ts
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
import { Match } from '../src/game/match.ts';
import { STATS_RULES } from '../src/game/stats.ts';
import { Writer, Reader } from '../src/net/bytes.ts';
import { newHead, packState, readBody, readHead } from '../src/net/wire.ts';
import { botControls } from '../src/game/bot.ts';
import { noControls } from '../src/sim/car.ts';

const C = K.CM;
let fails = 0, passes = 0;
const ok = (c: boolean, m: string): void => { if (c) passes++; else { fails++; console.log('FAIL ' + m); } };

type T = { w: World; m: Match; demos: { car: number; other: number }[]; goals: number };
const SAFE: [number, number][] = [[-3700, -1500], [3700, -1500], [-3700, 1500], [3700, 1500], [-3700, 0], [3700, 0]];
function setup(size: 1 | 2 | 3 = 1): T {
  const w = new World();
  for (let i = 0; i < size; i++) w.addCar(0, { ...K.CAR_HATCH });
  for (let i = 0; i < size; i++) w.addCar(1, { ...K.CAR_HATCH });
  const m = new Match();
  m.replaysEnabled = false;
  m.start(w, 'match');
  m.phase = 'playing';
  m.phaseTime = 0;
  m.clockRunning = true;
  park(w);
  return { w, m, demos: [], goals: 0 };
}
function park(w: World): void {
  w.cars.forEach((c, i) => { c.place(SAFE[i][0], SAFE[i][1], 17, Math.PI / 2); c.body.vel = { x: 0, y: 0, z: 0 }; c.body.angVel = { x: 0, y: 0, z: 0 }; });
}
function step(t: T, n = 1): void {
  for (let k = 0; k < n; k++) {
    t.m.pre(t.w);
    t.w.step();
    const goals = t.w.events.filter((e) => e.type === 'goal') as { type: 'goal'; team: 0 | 1; pos: { x: number; y: number; z: number }; speed: number }[];
    t.goals += goals.length;
    t.m.post(t.w, goals, t.demos);
    t.demos = [];
    t.w.events.length = 0;
    for (const c of t.w.cars) c.events.length = 0;
    t.m.events.length = 0;
  }
}
const secs = (t: T, s: number): void => step(t, Math.round(s * K.TICK_RATE));
// the ball at `pos` (cm) is touched by `car` and leaves at `vel` (cm/s)
function touch(t: T, car: number, pos: [number, number, number] | null, vel: [number, number, number]): void {
  const b = t.w.ball;
  if (pos) b.pos = { x: pos[0] * C, y: pos[1] * C, z: pos[2] * C };
  b.vel = { x: vel[0] * C, y: vel[1] * C, z: vel[2] * C };
  b.angVel = { x: 0, y: 0, z: 0 };
  t.w.ballLastTouch = { car, tick: t.w.tick };
  step(t);
}
// the ball placed and moving with nobody touching it (its last toucher stays whoever it was)
function place(t: T, pos: [number, number, number], vel: [number, number, number]): void {
  const b = t.w.ball;
  b.pos = { x: pos[0] * C, y: pos[1] * C, z: pos[2] * C };
  b.vel = { x: vel[0] * C, y: vel[1] * C, z: vel[2] * C };
  b.angVel = { x: 0, y: 0, z: 0 };
  step(t);
}
const kinds = (t: T, car?: number): string => t.m.stats.awards.filter((a) => car === undefined || a.car === car).map((a) => a.kind).join(',');
const P = (t: T, car: number) => t.m.stats.players[car];

// ---- shots ----
{ // 1. a shot that goes in: a shot and a goal, and the goal is not a second shot
  const t = setup();
  place(t, [0, 2800, 93], [0, 0, 0]);
  touch(t, 0, [0, 3000, 93], [0, 2500, 0]);
  secs(t, 2);
  ok(t.goals === 1 && kinds(t) === 'shot,goal' && P(t, 0).shots === 1 && P(t, 0).goals === 1 && P(t, 0).score === 112, `shot then goal: ${kinds(t)} shots ${P(t, 0).shots} score ${P(t, 0).score}`);
}
{ // 2. a slow roll from deep that would only trickle in long after: not a shot
  const t = setup();
  place(t, [0, -3200, 93], [0, 0, 0]);
  touch(t, 0, [0, -3000, 93], [0, 1100, 0]);
  secs(t, 2);
  ok(!kinds(t).includes('shot'), `slow roll from deep is no shot: ${kinds(t)}`);
}
{ // 3. wide: no shot
  const t = setup();
  place(t, [0, 2800, 93], [0, 0, 0]);
  touch(t, 0, [0, 3000, 93], [1500, 2500, 0]);
  secs(t, 2.5);
  ok(t.goals === 0 && !kinds(t).includes('shot'), `wide is no shot: goals ${t.goals}, ${kinds(t)}`);
}
{ // 4. over the bar (lobbed high and long, off the back wall above the goal): no shot
  const t = setup();
  place(t, [0, 3000, 93], [0, 0, 0]);
  touch(t, 0, [0, 3200, 93], [0, 2600, 1100]);
  secs(t, 3);
  ok(kinds(t).includes('shot') === (t.goals > 0), `a high ball is a shot only if it goes in: goals ${t.goals}, ${kinds(t)}`);
}
{ // 5. a dribble (touch after touch) then a shot: one shot
  const t = setup();
  place(t, [0, 1500, 93], [0, 0, 0]);
  for (let k = 0; k < 40; k++) touch(t, 0, null, [0, 600, 0]);
  touch(t, 0, null, [0, 2800, 200]);
  secs(t, 2.5);
  ok(P(t, 0).shots === 1 && t.m.stats.awards.filter((a) => a.kind === 'shot').length <= 1, `a dribble then a shot is one shot: shots ${P(t, 0).shots}, ${kinds(t)}`);
}
{ // 6. agreement: hundreds of free touches in the attacking half, nobody near: a shot exactly when it goes in within SHOT_S
  let agree = 0, n = 0, shotsGoals = 0;
  const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (let k = 0; k < 160; k++) {
    const t = setup();
    const x = (rnd() * 2 - 1) * 3200, y = 600 + rnd() * 3700, z = 93 + rnd() * 600;
    const tx = (rnd() * 2 - 1) * 1600, ty = 5200, tz = rnd() * 900;
    const d = Math.hypot(tx - x, ty - y, tz - z), sp = 1200 + rnd() * 3200;
    place(t, [x, y - 200, z], [0, 0, 0]);
    touch(t, 0, [x, y, z], [(tx - x) / d * sp, (ty - y) / d * sp, (tz - z) / d * sp + 300]);
    const t0 = t.w.tick;
    let inAt = -1;
    for (let s = 0; s < (STATS_RULES.SHOT_S + 0.3) * K.TICK_RATE && t.goals === 0; s++) step(t);
    if (t.goals) inAt = (t.w.tick - t0) / K.TICK_RATE;
    const shot = kinds(t, 0).includes('shot');
    const avg = inAt > 0 ? Math.hypot(0 - x, 5000 - y) / inAt : 0; // roughly how fast it got there (cm/s)
    if (inAt > 0 && Math.abs(avg - STATS_RULES.SHOT_SPEED / C) < 250) continue; // (near the pace limit: either side)
    const wentIn = inAt >= 0 && inAt <= STATS_RULES.SHOT_S && avg >= STATS_RULES.SHOT_SPEED / C;
    // (a ball that goes in just past the limit may fall either side of it)
    if (inAt > STATS_RULES.SHOT_S - 0.1 && inAt <= STATS_RULES.SHOT_S + 0.3) continue;
    n++;
    if (shot === wentIn) agree++;
    if (shot && wentIn) shotsGoals++;
  }
  ok(agree === n && shotsGoals > 20, `shot on goal agrees with the ball going in: ${agree}/${n} (${shotsGoals} goals)`);
}
{ // 7. a tap on a ball already going in: no new shot; the tapper scores, the shooter assists
  const t = setup(2);
  place(t, [0, 1800, 93], [0, 0, 0]);
  touch(t, 0, [0, 2000, 93], [0, 1500, 0]); // car 0's shot, going in
  secs(t, 0.4);
  touch(t, 1, null, [0, 1700, 0]); // car 1 (same team) taps it on
  secs(t, 2.5);
  ok(t.goals === 1 && kinds(t, 1) === 'goal' && kinds(t, 0) === 'shot,assist', `tap-in: car 1 ${kinds(t, 1)}, car 0 ${kinds(t, 0)}`);
}

{ // 7b. a kickoff hit straight at goal (from the centre spot): not a shot, even if it goes in
  const t = setup();
  touch(t, 0, [0, 0, 93], [0, 3600, 200]);
  secs(t, 2.5);
  ok(!t.m.stats.awards.some((a) => a.kind === 'shot'), `a kickoff hit is no shot pop-up: ${kinds(t, 0)} (${t.goals} goals)`);
  const u = setup();
  touch(u, 0, [0, 400, 93], [0, 3200, 150]);
  secs(u, 2.5);
  ok(!kinds(u, 0).includes('shot'), `nor a hit just past halfway: ${kinds(u, 0)}`);
}

// ---- saves ----
{ // 8. a save, and an epic one
  const t = setup();
  place(t, [0, 2800, 93], [0, 0, 0]);
  touch(t, 0, [0, 3000, 93], [0, 2000, 0]);
  secs(t, 0.2);
  touch(t, 1, null, [0, -2000, 300]);
  secs(t, 1);
  ok(kinds(t, 1) === 'save' && P(t, 1).saves === 1 && P(t, 1).score === 52, `save: ${kinds(t, 1)}`);
  const u = setup();
  place(u, [0, 4000, 93], [0, 0, 0]);
  touch(u, 0, [0, 4200, 93], [0, 2500, 0]);
  secs(u, 0.05);
  touch(u, 1, null, [0, -2000, 300]);
  secs(u, 1);
  ok(kinds(u, 1) === 'epicSave' && P(u, 1).score === 77, `epic save: ${kinds(u, 1)} (${u.goals} goals)`);
}
{ // 9. touched but still goes in: no save, and the goal is the shooter's
  const t = setup();
  place(t, [0, 2800, 93], [0, 0, 0]);
  touch(t, 0, [0, 3000, 93], [0, 2000, 0]);
  secs(t, 0.3);
  touch(t, 1, null, [150, 1900, 100]);
  secs(t, 2);
  ok(t.goals === 1 && kinds(t, 1) === '' && kinds(t, 0) === 'shot,goal', `deflected in: defender ${kinds(t, 1) || 'nothing'}, shooter ${kinds(t, 0)}`);
}
{ // 10. a block of a ball that was going wide: no save
  const t = setup();
  place(t, [0, 2800, 93], [0, 0, 0]);
  touch(t, 0, [0, 3000, 93], [1700, 2000, 0]);
  secs(t, 0.3);
  touch(t, 1, null, [0, -1500, 0]);
  secs(t, 1);
  ok(!kinds(t, 1).includes('ave'), `blocking a wide ball is no save (a clear is fine): ${kinds(t, 1)}`);
}
{ // 11. two defenders: only the first touch is the save
  const t = setup(2);
  place(t, [0, 2800, 93], [0, 0, 0]);
  touch(t, 0, [0, 3000, 93], [0, 2000, 0]);
  secs(t, 0.3);
  touch(t, 2, null, [0, -300, 600]);
  secs(t, 0.2);
  touch(t, 3, null, [0, -1500, 200]);
  secs(t, 1);
  ok(kinds(t, 2) === 'save' && !kinds(t, 3).includes('ave'), `two defenders: first ${kinds(t, 2)}, second ${kinds(t, 3) || 'nothing'} (no save)`);
}
{ // 12. a save is from the ball just before the touch: a defender touching a ball sitting still in front of goal is no save
  const t = setup();
  place(t, [0, 4300, 93], [0, 0, 0]);
  secs(t, 0.5);
  touch(t, 1, null, [0, -1500, 0]);
  secs(t, 1);
  ok(kinds(t, 1) === '' || kinds(t, 1) === 'clear', `a still ball is no save: ${kinds(t, 1)}`);
}

// ---- goals and assists ----
{ // 13. an own goal nobody on the scoring side touched: no scorer
  const t = setup();
  place(t, [0, 3800, 93], [0, 0, 0]);
  touch(t, 1, null, [0, 2000, 0]); // orange knocks it into its own goal
  secs(t, 1.5);
  ok(t.goals === 1 && t.m.lastGoal?.scorer === -1 && kinds(t) === '', `own goal: scorer ${t.m.lastGoal?.scorer}, ${kinds(t) || 'no awards'}`);
}
{ // 14. ... but one a blue player touched before: theirs
  const t = setup();
  place(t, [0, 2000, 93], [0, 0, 0]);
  touch(t, 0, null, [1500, 900, 0]); // not on target
  secs(t, 0.5);
  touch(t, 1, null, [-600, 2200, 0]); // orange turns it into its own goal
  secs(t, 2);
  ok(t.goals === 1 && t.m.lastGoal?.scorer === 0 && kinds(t, 0).endsWith('goal'), `own goal after a blue touch: scorer ${t.m.lastGoal?.scorer}, blue ${kinds(t, 0)}`);
}
{ // 15. assists: a pass then a goal; not with an opponent's touch in between; not after ASSIST_S
  const t = setup(2);
  place(t, [0, 0, 93], [0, 0, 0]);
  touch(t, 0, null, [0, 1500, 0]);
  secs(t, 1);
  touch(t, 1, null, [0, 2800, 0]);
  secs(t, 2);
  ok(t.goals === 1 && kinds(t, 0).includes('assist') && P(t, 0).assists === 1 && kinds(t, 1).includes('goal'), `assist: passer ${kinds(t, 0)}, scorer ${kinds(t, 1)}`);
  const u = setup(2);
  place(u, [0, 0, 93], [0, 0, 0]);
  touch(u, 0, null, [0, 1500, 0]);
  secs(u, 0.5);
  touch(u, 2, null, [0, 1500, 0]); // an opponent in between
  secs(u, 0.3);
  touch(u, 1, null, [0, 2800, 0]);
  secs(u, 2);
  ok(u.goals === 1 && !kinds(u, 0).includes('assist'), `no assist past an opponent's touch: ${kinds(u, 0)}`);
  const v = setup(2);
  place(v, [-2000, -2000, 93], [0, 0, 0]);
  touch(v, 0, null, [0, 300, 0]);
  secs(v, STATS_RULES.ASSIST_S + 0.5);
  touch(v, 1, [0, 2500, 93], [0, 2800, 0]);
  secs(v, 2);
  ok(v.goals === 1 && !kinds(v, 0).includes('assist'), `no assist after ${STATS_RULES.ASSIST_S} s: ${kinds(v, 0)}`);
}
{ // 16. no bonuses (as the reference): aerial, long, overtime, three goals
  const t = setup();
  t.w.cars[0].place(3000, 2600, 600, Math.PI / 2); // in the air
  place(t, [0, 3000, 450], [0, 0, 0]);
  touch(t, 0, [0, 3200, 450], [0, 2500, 0]);
  secs(t, 1.5);
  ok(kinds(t, 0) === 'shot,goal', `an aerial goal has no extra (as the reference): ${kinds(t, 0)}`);
  const u = setup();
  place(u, [0, -800, 93], [0, 0, 0]);
  touch(u, 0, [0, -600, 93], [0, 3400, 150]);
  secs(u, 2.5);
  ok(kinds(u, 0) === 'goal' && P(u, 0).shots === 1, `a goal from deep: no shot pop-up (struck from its own half), no extra, still a shot in the stats: ${kinds(u, 0)}`);
  const v = setup();
  v.m.overtime = true;
  place(v, [0, 2800, 93], [0, 0, 0]);
  touch(v, 0, [0, 3000, 93], [0, 2500, 0]);
  secs(v, 1.5);
  ok(kinds(v, 0) === 'shot,goal', `an overtime goal has no extra: ${kinds(v, 0)}`);
  const w = setup();
  for (let g = 0; g < 3; g++) {
    for (let s = 0; s < 20 * K.TICK_RATE && w.m.phase !== 'playing'; s++) step(w);
    park(w.w);
    place(w, [0, 2800, 93], [0, 0, 0]);
    touch(w, 0, [0, 3000, 93], [0, 2500, 0]);
    secs(w, 1.5);
  }
  ok(w.goals === 3 && P(w, 0).goals === 3 && P(w, 0).score === 336 && !kinds(w, 0).includes('hatTrick'), `three goals, no hat trick extra: goals ${P(w, 0).goals}, score ${P(w, 0).score}`);
}
{ // 17. a kickoff starts afresh: a touch before it does not make the next own goal anyone's
  const t = setup();
  place(t, [0, 2800, 93], [0, 0, 0]);
  touch(t, 0, [0, 3000, 93], [0, 2500, 0]);
  secs(t, 1.5); // blue scores
  for (let s = 0; s < 20 * K.TICK_RATE && t.m.phase !== 'playing'; s++) step(t);
  park(t.w);
  place(t, [0, 3800, 93], [0, 0, 0]);
  touch(t, 1, null, [0, 2000, 0]); // orange own goal
  secs(t, 1.5);
  ok(t.goals === 2 && t.m.lastGoal?.scorer === -1, `after a kickoff an own goal is nobody's: scorer ${t.m.lastGoal?.scorer}`);
}

// ---- clears, centres, demolitions ----
{ // 18. clears: hard out of the own third; not a soft one; not twice within REPEAT_S
  const t = setup();
  place(t, [0, -4000, 93], [0, 0, 0]);
  touch(t, 0, null, [0, 2600, 400]);
  secs(t, 1);
  ok(kinds(t, 0) === 'clear', `clear: ${kinds(t, 0)}`);
  touch(t, 0, [0, -4000, 93], [0, 2600, 400]);
  secs(t, 1);
  ok(kinds(t, 0) === 'clear', `no second clear within ${STATS_RULES.REPEAT_S} s: ${kinds(t, 0)}`);
  const u = setup();
  place(u, [0, -4000, 93], [0, 0, 0]);
  touch(u, 0, null, [0, 700, 0]);
  secs(u, 1);
  ok(kinds(u, 0) === '', `a soft touch is no clear: ${kinds(u, 0)}`);
}
{ // 19. a centre: from wide in the attacking third into the middle in front of goal; a shot is not also a centre
  const t = setup();
  place(t, [3300, 3600, 93], [0, 0, 0]);
  touch(t, 0, null, [-2600, 300, 300]);
  secs(t, 1.5);
  ok(kinds(t, 0) === 'centre', `centre: ${kinds(t, 0)}`);
  const u = setup();
  place(u, [3000, 3800, 93], [0, 0, 0]);
  touch(u, 0, null, [-2300, 1000, 200]);
  secs(u, 2);
  ok(!(kinds(u, 0).includes('centre') && kinds(u, 0).includes('shot')), `a centre that is a shot counts once: ${kinds(u, 0)}`);
}
{ // 20. demolitions: an opponent's counts (no points), a teammate's does not
  const t = setup(2);
  t.demos = [{ car: 0, other: 2 }];
  step(t);
  t.demos = [{ car: 0, other: 1 }];
  step(t);
  ok(P(t, 0).demos === 1 && P(t, 0).score === 0 && kinds(t, 0) === '', `a demolition counts, with no points: ${P(t, 0).demos}, score ${P(t, 0).score}`);
}

{ // 20b. touches: 2 points each, a dribble is one, no award shown
  const t = setup(2);
  place(t, [-2000, -1500, 93], [0, 0, 0]);
  for (let k = 0; k < 30; k++) touch(t, 0, null, [0, 400, 0]); // one dribble
  secs(t, 0.5);
  const one = P(t, 0).score;
  touch(t, 0, null, [300, 300, 0]); secs(t, 0.5); // let go, then touched again
  touch(t, 2, null, [0, -300, 0]); secs(t, 0.5); // an opponent
  touch(t, 0, null, [0, 300, 0]); secs(t, 0.5); // and again
  ok(one === 2 && P(t, 0).score === 6 && P(t, 2).score === 2 && t.m.stats.awards.length === 0, `touches: a dribble ${one}, then ${P(t, 0).score} after two more; opponent ${P(t, 2).score}; awards ${t.m.stats.awards.length}`);
}

// ---- the end, and online ----
{ // 21. the most valuable player is on the winning side
  const t = setup(2);
  place(t, [0, 2800, 93], [0, 0, 0]);
  touch(t, 1, [0, 3000, 93], [0, 2500, 0]);
  secs(t, 1.5);
  t.m.stats.players[2].score = 500; // the losing side's best scored more
  t.m.clock = 0.01;
  for (let s = 0; s < 30 * K.TICK_RATE && t.m.phase !== 'ended'; s++) { step(t); if (t.m.phase === 'playing') park(t.w); }
  ok(t.m.phase === 'ended' && t.m.mvp === 1, `MVP is the winning side's best: phase ${t.m.phase}, mvp ${t.m.mvp}`);
}
{ // 22. the stats and awards travel with the host's state, exactly
  const t = setup(3);
  place(t, [0, 2800, 93], [0, 0, 0]);
  touch(t, 0, [0, 3000, 93], [0, 2500, 0]);
  secs(t, 1.5);
  t.m.stats.players[4].saves = 3;
  const w = new Writer(), r = new Reader(4096), h = newHead();
  packState(w, t.w, t.m, h);
  const other = new World();
  for (let i = 0; i < 3; i++) other.addCar(0, { ...K.CAR_HATCH });
  for (let i = 0; i < 3; i++) other.addCar(1, { ...K.CAR_HATCH });
  const om = new Match();
  r.fromText(w.text());
  readHead(r, h);
  readBody(r, h, other, om);
  ok(JSON.stringify(om.stats.players) === JSON.stringify(t.m.stats.players) && JSON.stringify(om.stats.awards) === JSON.stringify(t.m.stats.awards.slice(-6)) && om.stats.seq === t.m.stats.seq,
    `stats over the wire: ${JSON.stringify(om.stats.players[0])} / ${om.stats.awards.map((a) => a.kind).join(',')} (${w.n} bytes)`);
}

{ // 23. whole matches of computer players (3v3, three minutes each): the numbers stay believable
  const tot = { goals: 0, shots: 0, saves: 0, assists: 0, clears: 0, centres: 0, demos: 0, ownGoals: 0, scored: 0 };
  let minutes = 0;
  for (let game = 0; game < 3; game++) {
    const w = new World();
    for (let i = 0; i < 3; i++) w.addCar(0, { ...K.CAR_HATCH });
    for (let i = 0; i < 3; i++) w.addCar(1, { ...K.CAR_HATCH });
    const m = new Match();
    m.replaysEnabled = false;
    m.start(w, 'match');
    m.clock = 180;
    const t: T = { w, m, demos: [], goals: 0 };
    let scored = 0;
    for (let s = 0; s < 260 * K.TICK_RATE && m.phase !== 'ended'; s++) {
      for (const car of w.cars) Object.assign(car.controls, noControls(), botControls(w, car, 0.75 + (car.id % 3) * 0.1, { match: m } as never));
      m.pre(w);
      w.step();
      const goals = w.events.filter((e) => e.type === 'goal') as never[];
      for (const e of w.events) if (e.type === 'demo') t.demos.push({ car: e.car, other: e.other });
      m.post(w, goals, t.demos);
      t.demos = [];
      if (goals.length) { tot.goals++; if (m.lastGoal && m.lastGoal.scorer >= 0) scored++; else tot.ownGoals++; }
      w.events.length = 0;
      for (const c of w.cars) c.events.length = 0;
      m.events.length = 0;
    }
    minutes += (180 - m.clock) / 60;
    tot.scored += scored;
    for (const p of m.stats.players) { tot.shots += p.shots; tot.saves += p.saves; tot.assists += p.assists; tot.demos += p.demos; }
    tot.clears += m.stats.totals.clear ?? 0;
    tot.centres += m.stats.totals.centre ?? 0;
    const goalsByPlayers = m.stats.players.reduce((a, p) => a + p.goals, 0);
    ok(goalsByPlayers === scored && m.stats.players.every((p) => p.shots >= p.goals), `match ${game}: players' goals ${goalsByPlayers} = goals with a scorer ${scored}, shots >= goals for each`);
  }
  const perMin = (n: number) => (n / Math.max(1, minutes)).toFixed(1);
  console.log(`     ${minutes.toFixed(1)} min of 3v3: goals ${tot.goals} (${tot.ownGoals} own), shots ${tot.shots}, saves ${tot.saves}, assists ${tot.assists}, clears ${tot.clears}, centres ${tot.centres}, demolitions ${tot.demos}; shots/min ${perMin(tot.shots)}, saves/min ${perMin(tot.saves)}`);
  ok(tot.shots >= tot.goals + tot.saves * 0.6 && tot.shots / Math.max(1, minutes) < 12 && tot.saves / Math.max(1, minutes) < 8 && (tot.clears + tot.centres) / Math.max(1, minutes) < 10, 'believable rates in computer matches (most saves stop a counted shot)');
}

console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
