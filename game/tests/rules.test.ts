// The mutators (src/sim/rules.ts): each one does what it says, bad picks are thrown away, a match told over the wire
// stays the same match, and bots still play. Run: node tests/rules.test.ts
import * as K from '../src/sim/consts.ts';
import { MUTATORS, MUTATOR_IDS, type Mutators, NORMAL, checkMutators, mutatorWords, rulesFor } from '../src/sim/rules.ts';
import { World } from '../src/sim/world.ts';
import { Match } from '../src/game/match.ts';
import { makePath, predictBall, PATH_N, PATH_STEP } from '../src/game/bot/predict.ts';
import { ClientSession } from '../src/net/client.ts';
import { HostSession } from '../src/net/host.ts';
import { runMatch } from './bot-harness.ts';

let failed = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
}
const world = (m: Mutators): World => new World(rulesFor(m));
const every: Mutators[] = MUTATOR_IDS.flatMap((id) => Object.keys(MUTATORS[id].choices).map((c) => ({ [id]: c })));

// ---- the picks ----
check('no picks is the normal game', JSON.stringify(rulesFor({})) === JSON.stringify(NORMAL) && NORMAL.gravity === K.GRAVITY_Z
  && NORMAL.ballRadius === K.BALL.radius && NORMAL.ballMaxSpeed === K.BALL.maxSpeed && NORMAL.ballBounce === K.BALL.restitution && NORMAL.seconds === 300);
check('bad picks are thrown away', [null, 7, 'low', [], { gravity: 'toString' }, { gravity: 9 }, { nonsense: 'low' }, { gravity: 'normal' }].every((x) => Object.keys(checkMutators(x)).length === 0));
check('good picks are kept', JSON.stringify(checkMutators({ gravity: 'low', x: 1, time: '10' })) === '{"gravity":"low","time":"10"}');
check('picks in words', mutatorWords({ gravity: 'low' }).join() === 'Gravity: Low');

// ---- the ball ----
const fall = (m: Mutators): number => {
  const w = world(m);
  w.ball.pos.z = 30; w.ball.vel.z = -0.001;
  let n = 0;
  while (w.ball.pos.z > 15 && n < 1000) { w.step(); n++; }
  return n;
};
check('gravity: the ball falls slower when low, faster when high', fall({ gravity: 'low' }) > fall({}) && fall({}) > fall({ gravity: 'high' }), `${fall({ gravity: 'low' })}, ${fall({})}, ${fall({ gravity: 'high' })} steps`);
const rebound = (m: Mutators): number => {
  const w = world(m);
  w.ball.pos.z = 20; w.ball.vel.z = -0.001;
  let hit = false, top = 0;
  for (let i = 0; i < 600; i++) { w.step(); if (w.ball.vel.z > 0) hit = true; if (hit) top = Math.max(top, w.ball.pos.z - w.rules.ballRadius); if (hit && w.ball.vel.z < 0) break; }
  return top;
};
check('bounce: lower when low, higher when high', rebound({ bounce: 'low' }) < rebound({}) && rebound({}) < rebound({ bounce: 'high' }));
const knock = (m: Mutators): number => {
  const w = world(m);
  const car = w.addCar(0);
  car.place(0, -1500, 17, Math.PI / 2);
  car.controls.throttle = 1;
  let top = 0;
  for (let i = 0; i < 400; i++) { w.step(); top = Math.max(top, w.ball.vel.y); }
  return top * K.TO_CM;
};
check('ball speed: a hit sends it slower when slow, faster when fast', knock({ ballSpeed: 'slow' }) < knock({}) && knock({}) < knock({ ballSpeed: 'fast' }), `${knock({ ballSpeed: 'slow' }).toFixed(0)}, ${knock({}).toFixed(0)}, ${knock({ ballSpeed: 'fast' }).toFixed(0)} cm/s`);
for (const m of every) {
  const w = world(m);
  w.ball.pos.z = 12;
  w.ball.vel = { x: 31, y: 22, z: 9 };
  const p = makePath();
  predictBall(w, p);
  let worst = 0;
  for (let i = 1; i < PATH_N && i < p.n; i++) {
    for (let s = 0; s < PATH_STEP; s++) w.step();
    worst = Math.max(worst, Math.hypot(w.ball.pos.x - p.x[i], w.ball.pos.y - p.y[i], w.ball.pos.z - p.z[i]));
  }
  if (worst > 0.05) check(`bots read the ball right with ${JSON.stringify(m)}`, false, `${worst} off`);
}
check('bots read where the ball will go, with every mutator', failed === 0);

// ---- the car ----
for (const m of every) {
  const w = world(m);
  const car = w.addCar(0);
  w.ball.pos.x = 60;
  car.place(0, -3000, 17, Math.PI / 2);
  for (let i = 0; i < 240; i++) w.step();
  const still = car.isOnGround && Math.abs(car.body.vel.z) < 0.05;
  car.controls.throttle = 1;
  for (let i = 0; i < 240; i++) w.step();
  if (!still || car.forwardSpeed * K.TO_CM < 1200 || !car.isOnGround) check(`a car stands and drives with ${JSON.stringify(m)}`, false, `${(car.forwardSpeed * K.TO_CM).toFixed(0)} cm/s`);
}
{
  const drive = (m: Mutators): { boost: number; pads: number } => {
    const w = world(m);
    const car = w.addCar(0);
    w.kickoff([4]);
    w.ball.pos.x = 60;
    let pads = 0;
    for (let i = 0; i < 480; i++) {
      car.controls.boost = i < 360; car.controls.throttle = 1;
      w.step();
      pads += w.events.filter((e) => e.type === 'pad').length;
      w.events.length = 0;
    }
    return { boost: car.boost, pads };
  };
  const none = drive({ boost: 'none' }), lots = drive({ boost: 'unlimited' });
  check('no boost: none in the tank and none on the ground', none.boost === 0 && none.pads === 0);
  check('unlimited boost: always full', lots.boost === 100);
}

// ---- the match ----
const played = (m: Mutators, scorer: (n: number) => 0 | 1 | null, most = 700): { seconds: number; score: number[]; overtime: boolean } => {
  const w = world(m);
  w.addCar(0); w.addCar(1);
  const match = new Match();
  match.replaysEnabled = false;
  match.start(w, 'match');
  let steps = 0;
  for (let i = 0; i < most * K.TICK_RATE && match.phase !== 'ended'; i++) {
    const goals = match.phase === 'playing' && match.clockRunning && steps % 1200 === 1199 ? scorer(Math.floor(steps / 1200)) : null;
    if (match.phase === 'playing' && match.clockRunning && !match.overtime) steps++;
    w.step();
    w.events.length = 0;
    match.post(w, goals === null ? [] : [{ team: goals, pos: { x: 0, y: goals ? -103 : 103, z: 3 }, speed: 30 }]);
  }
  return { seconds: steps / K.TICK_RATE, score: match.score, overtime: match.overtime };
};
for (const t of Object.keys(MUTATORS.time.choices)) {
  const r = played({ time: t }, (n) => (n === 0 ? 0 : null));
  check(`time limit ${t}: ends on time`, Math.abs(r.seconds - Number(t) * 60) < 0.1, `${r.seconds.toFixed(1)} s, ${r.score.join('-')}`);
}
{
  const r = played({ goals: 'to3' }, (n) => (n % 2 ? 1 : 0));
  check('goals to win 3: the third goal ends it', Math.max(...r.score) === 3 && r.seconds < 60, `${r.score.join('-')} after ${r.seconds.toFixed(0)} s`);
  const off = played({}, () => 0);
  check('goals to win off: goals do not end it', off.score[0] > 20, off.score.join('-'));
}

// ---- online: the host tells its match, another page made with the same rules takes it in ----
for (const m of [{}, { time: '10', gravity: 'low', ballSize: 'big' }, { time: '2', boost: 'none' }] as Mutators[]) {
  const rules = rulesFor(m);
  const host = new HostSession({ size: 1, rules, replays: false });
  let now = 0;
  const client = new ClientSession({ size: 1, seat: 1, rules, time: () => now });
  host.setSeat(1, 2);
  let bad = '';
  for (let i = 0; i < 1500 && !bad; i++) {
    host.step();
    now += 1000 / K.TICK_RATE;
    if (i % 4) continue;
    const text = host.state(now);
    client.onState(text);
    client.frame(4 / K.TICK_RATE, () => {}, () => {});
    if (i > 200 && Math.abs(host.match.clock - client.match.clock) > 0.5) bad = `clock ${host.match.clock} and ${client.match.clock}`;
  }
  check(`online, both pages agree with ${JSON.stringify(m)}`, !bad && client.started, bad || `clock ${client.match.clock.toFixed(1)}, ${host.stateBytes} bytes a state`);
}

// ---- bots ----
for (const m of [{ gravity: 'low' }, { gravity: 'high' }, { ballSize: 'big' }, { ballSize: 'small' }, { boost: 'none' }, { ballSpeed: 'fast', bounce: 'high' }] as Mutators[]) {
  let goals = 0, touches = 0, stuck = 0;
  for (let i = 0; i < 2; i++) {
    const s = runMatch({ size: 1, skill: [0.6, 0.6], seconds: 240, seed: 50 + i, rules: rulesFor(m) });
    goals += s.teams[0].goals + s.teams[1].goals; touches += s.teams[0].touches + s.teams[1].touches; stuck += s.stuck;
  }
  check(`bots still play with ${JSON.stringify(m)}`, goals > 0 && touches > 60 && stuck === 0, `${goals} goals, ${touches} touches in 8 minutes`);
}
console.log(failed === 0 ? '\nall passed' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
