// The game modes (src/sim/modes.ts, play.ts): each scores the way it should, the computer players' forecast follows
// the ball exactly, saves and online messages carry everything, and soccer is untouched. Run: node tests/modes.test.ts
import * as K from '../src/sim/consts.ts';
import { MODE_IDS, type ModeId, checkMode } from '../src/sim/modes.ts';
import { pullBall, touchPlay, HOOP, NET, OPEN, TILES, TILE_COUNT, isTile, tileAt, tileCentre } from '../src/sim/play.ts';
import { rulesFor } from '../src/sim/rules.ts';
import { World } from '../src/sim/world.ts';
import { Match } from '../src/game/match.ts';
import { Reader } from '../src/net/bytes.ts';
import { HostSession } from '../src/net/host.ts';
import { newHead, readBody, readHead } from '../src/net/wire.ts';
import { botControls } from '../src/game/bot.ts';
import { PATH_STEP, makePath, predictBall } from '../src/game/bot/predict.ts';

let failed = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
}
const { CM } = K;
const make = (mode: ModeId, cars = 0): World => {
  const w = new World(rulesFor({}, mode));
  for (let i = 0; i < cars * 2; i++) w.addCar(i < cars ? 0 : 1);
  w.kickoff();
  return w;
};
// step until a goal; which team, and after how many seconds
const until = (w: World, seconds: number): { team: number; t: number } => {
  for (let i = 0; i < seconds * K.TICK_RATE; i++) {
    w.step();
    const g = w.events.find((e) => e.type === 'goal');
    w.events.length = 0;
    if (g && g.type === 'goal') return { team: g.team, t: i * K.DT };
  }
  return { team: -1, t: seconds };
};
let seed = 7;
const rnd = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) / 16777216; };
const between = (a: number, b: number): number => a + (b - a) * rnd();

check('unknown modes are soccer', checkMode('nope') === 'soccer' && checkMode(undefined) === 'soccer' && checkMode('toString') === 'soccer' && checkMode('hoops') === 'hoops');

// ---- the forecast is the ball ----
for (const mode of MODE_IDS) {
  let worst = 0, goals = 0, wrong = 0;
  for (let n = 0; n < 60; n++) {
    const w = make(mode);
    w.ball.pos = { x: between(-60, 60), y: between(-85, 85), z: between(4, 30) };
    w.ball.vel = { x: between(-50, 50), y: between(-60, 60), z: between(-20, 30) };
    if (mode === 'homing') { w.play.chaser = n % 2 as 0 | 1; w.play.rally = n % 9; }
    if (mode === 'floor') for (let t = 0; t < TILE_COUNT; t++) if (isTile[t] && rnd() < 0.3) w.play.tiles[t] = OPEN;
    const p = makePath();
    predictBall(w, p);
    let team = -1;
    for (let i = 1; i < p.n; i++) {
      for (let s = 0; s < PATH_STEP; s++) { w.step(); for (const e of w.events) if (e.type === 'goal' && team < 0) team = e.team; w.events.length = 0; }
      if (team >= 0) break;
      worst = Math.max(worst, Math.hypot(w.ball.pos.x - p.x[i], w.ball.pos.y - p.y[i], w.ball.pos.z - p.z[i]));
    }
    if (p.goalIndex >= 0) goals++;
    if (p.goalIndex >= 0 && team >= 0 && p.goalTeam !== team) wrong++;
  }
  check(`${mode}: the forecast follows the ball`, worst < 0.05 && wrong === 0, `${worst.toExponential(1)} off, ${goals} of 60 ended in a goal`);
}

// ---- Homing Ball ----
{
  const times: number[] = [];
  let bad = 0, turned = 0;
  for (let n = 0; n < 200; n++) {
    const w = make('homing');
    const team = (n % 2) as 0 | 1;
    w.play.chaser = team; w.play.rally = Math.floor(rnd() * 15);
    w.ball.pos = { x: between(-70, 70), y: between(-90, 90), z: between(2, 35) };
    w.ball.vel = { x: between(-40, 40), y: between(-40, 40), z: between(-10, 20) };
    const r = until(w, 30);
    if (r.team !== w.play.chaser) bad++;
    if (w.play.chaser !== team) turned++;
    times.push(r.t);
  }
  times.sort((a, b) => a - b);
  check('homing: left alone, it always goes in for the team it is flying for', bad === 0, `${turned} of 200 met the end wall and turned round, half within ${times[100].toFixed(1)} s, all within ${times[199].toFixed(1)} s${bad ? `, ${bad} missed` : ''}`);
  // straight at the end wall beside the goal: it comes back for the other one
  for (const team of [0, 1] as const) {
    const w = make('homing'), end = team === 0 ? 1 : -1;
    w.play.chaser = team; w.play.rally = 8;
    w.ball.pos = { x: 50, y: end * 85, z: 8 };
    w.ball.vel = { x: 0, y: end * 80, z: 0 };
    const r = until(w, 10);
    check(`homing: off the end wall, team ${team}'s ball turns round`, r.team === 1 - team, `in after ${r.t.toFixed(1)} s`);
  }
  // it starts on the side of the team that serves, and every hit makes it faster
  const w = make('homing', 1);
  w.serve = 1; w.kickoff();
  check('homing: it starts on the side of the team that serves', w.ball.pos.y > 30 && w.ball.pos.x === 0);
  const speeds: number[] = [];
  for (let k = 0; k < 4; k++) { touchPlay(w.play, (k % 2) as 0 | 1, true); w.ball.pos = { x: 0, y: 0, z: 20 }; w.ball.vel = { x: 0, y: k % 2 ? -9 : 9, z: 0 }; for (let i = 0; i < 90; i++) w.step(); speeds.push(Math.hypot(w.ball.vel.x, w.ball.vel.y, w.ball.vel.z)); }
  check('homing: faster after every hit', speeds.every((v, i) => i === 0 || v > speeds[i - 1] + 3), speeds.map((v) => Math.round(v / CM)).join(', ') + ' cm/s');
  // hit hard and nearly straight at the goal: it keeps the way and the speed it was hit with, and bends off from there
  const g = make('homing'), rules = g.rules, pos = { x: 0, y: -34, z: 4 }, vel = { x: 1, y: 56, z: 8 };
  g.play.chaser = -1;
  touchPlay(g.play, 0, true);
  let jolt = 0;
  for (let i = 0; i < 60; i++) {
    const was = { ...vel };
    pullBall(g.play, rules, pos, vel);
    jolt = Math.max(jolt, Math.hypot(vel.x - was.x, vel.y - was.y));
    pos.x += vel.x / 120; pos.y += vel.y / 120;
  }
  check('homing: a hit eases into its curve, with no jolt', jolt < 1.5 && Math.abs(Math.atan2(vel.x, vel.y)) > 0.4, `at most ${(jolt / CM).toFixed(0)} cm/s from one step to the next`);
}
// ---- Hoops ----
{
  const drop = (x: number, y: number, z: number, vz = -1): number => { const w = make('hoops'); w.ball.pos = { x, y, z }; w.ball.vel = { x: 0, y: 0, z: vz }; return until(w, 1.5).team; };
  const y = K.ARENA.halfY - HOOP.FROM_WALL;
  check('hoops: dropped through each hoop, the right team scores', drop(0, y, 20) === 0 && drop(0, -y, 20) === 1);
  check('hoops: beside the hoop is no goal', drop(HOOP.RADIUS + 3, y, 20) === -1 && drop(0, 0, 20) === -1);
  let up = 0, runs = 0;
  for (let v = 20; v <= 80; v += 2) { const w = make('hoops'); w.ball.pos = { x: 0.5, y: 40, z: 1.9 }; w.ball.vel = { x: 0, y: v, z: 0 }; runs++; if (until(w, 8).team === 0) up++; }
  console.log(`     a ball rolled at the wall under the hoop: ${up} of ${runs} speeds go in`);
}
// ---- Volleyball ----
{
  const w = make('volleyball', 1);
  const z = w.ball.pos.z;
  for (let i = 0; i < 300; i++) w.step();
  check('volleyball: the serve hangs until play begins', w.ball.pos.z === z);
  w.release();
  const r = until(w, 6);
  check('volleyball: landing on a side is a point for the other', r.team === 1, `after ${r.t.toFixed(2)} s`);
  const n = make('volleyball', 1);
  const car = n.cars[0];
  car.place(0, -1500, 17, Math.PI / 2);
  n.ball.pos = { x: 60, y: 60, z: 30 };
  let far = -99;
  for (let i = 0; i < 900; i++) { car.controls.throttle = 1; car.controls.boost = true; car.boost = 100; car.controls.jump = i % 100 < 30; car.controls.pitch = i % 100 > 40 ? 0.4 : 0; n.step(); far = Math.max(far, car.body.pos.y); }
  check('volleyball: a car cannot cross the net, even flying', far < 0.5, `got to ${(far / CM).toFixed(0)} cm`);
  const o = make('volleyball');
  o.ball.pos = { x: 0, y: -20, z: 4 }; o.ball.vel = { x: 0, y: 100, z: 2 };
  let over = -99;
  for (let i = 0; i < 60; i++) { o.step(); over = Math.max(over, o.ball.pos.y); }
  check('volleyball: a low ball hits the net', over < 0, `${NET.HEIGHT / CM} cm high`);
}
// ---- Floor Break ----
{
  const t = tileAt(3, 40), c = tileCentre(t);
  const land = (w: World, team: number): void => { w.ball.pos = { x: c.x, y: c.y, z: 12 }; w.ball.vel = { x: 0, y: 0, z: -4 }; w.ballLastTouch = { car: team, tick: w.tick }; w.play.armed = true; };
  const w = make('floor', 1);
  land(w, 1);
  check('floor: your own side does not break under your own ball', until(w, 1.3).team === -1 && w.play.tiles[t] === 0);
  land(w, 0);
  until(w, 1.3);
  const first = w.play.tiles[t];
  land(w, 0);
  until(w, 1.3);
  const second = w.play.tiles[t];
  land(w, 0);
  const r = until(w, 3);
  check('floor: cracks, opens, then swallows the ball', first === 1 && second === OPEN && r.team === 0);
  const car = w.cars[0];
  w.play.tiles.fill(OPEN);
  w.ball.pos.z = 30;
  car.place(c.x / CM, c.y / CM, 17, 0);
  for (let i = 0; i < 120; i++) w.step();
  check('floor: cars drive over the holes', car.isOnGround && car.body.pos.z > 0.2);
  console.log(`     ${isTile.filter(Boolean).length} of ${TILE_COUNT} places are tiles, ${TILES.W / CM} by ${TILES.L / CM} cm`);
}
// ---- saves ----
for (const mode of MODE_IDS) {
  const a = make(mode, 2), b = make(mode, 2);
  a.play.chaser = 1; a.play.rally = 4; a.play.eased = 0.4; a.play.armed = true; a.serve = 1; a.play.tiles.fill(1, 3, 9);
  a.ball.vel = { x: 9, y: 20, z: 12 };
  for (let i = 0; i < 100; i++) a.step();
  b.load(a.save());
  for (let i = 0; i < 200; i++) { a.step(); b.step(); }
  if (a.hash() !== b.hash()) check(`${mode}: a saved match carries on the same`, false);
}
check('a saved match carries on the same, in every mode', failed === 0);

// ---- online: another page told how things stand sees the same match, and plays it on the same ----
for (const mode of MODE_IDS) {
  const rules = rulesFor({}, mode);
  const host = new HostSession({ size: 2, rules });
  host.botFn = botControls as never;
  let bad = '';
  for (let k = 0; k < 40 && !bad; k++) {
    for (let i = 0; i < 90; i++) { host.step(); host.world.events.length = 0; host.match.events.length = 0; for (const c of host.world.cars) c.events.length = 0; }
    if (mode === 'floor' && k === 20) host.world.play.tiles.set([1, 2, 2, 1, 0, 2], 60);
    const text = host.state(1000);
    const w = make(mode, 2), m = new Match(), r = new Reader(4096), h = newHead();
    if (!r.fromText(text) || !readHead(r, h) || !readBody(r, h, w, m)) { bad = 'not read'; break; }
    const a = host.world;
    const same = (): boolean => a.play.chaser === w.play.chaser && a.play.rally === w.play.rally && Math.abs(a.play.eased - w.play.eased) < 1e-6 && ((mode !== 'volleyball' && mode !== 'homing') || a.serve === w.serve) && a.play.armed === w.play.armed && a.play.tiles.every((t, i) => t === w.play.tiles[i]);
    if (!same()) bad = `memory differs at ${k}`;
    if (a.ball.pos.x !== w.ball.pos.x || a.ball.vel.z !== w.ball.vel.z) bad = `ball differs at ${k}`;
  }
  check(`${mode}: told online exactly`, !bad, bad || `${host.stateBytes} bytes a message`);
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
