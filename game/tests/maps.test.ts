// Training maps: node tests/maps.test.ts
import assert from 'node:assert/strict';
import { botControls } from '../src/game/bot.ts';
import { MapRun } from '../src/game/maprun.ts';
import { GAME_MAPS, LIMITS, MAP_FIRST, MAP_SECOND, MOST_PIECES, type TrainingMap, checkMap, mapSolids, readMapName } from '../src/game/maps.ts';
import { type Car, type Controls, noControls } from '../src/sim/car.ts';
import { arenaDistance, setArenaExtra } from '../src/sim/arena.ts';
import * as K from '../src/sim/consts.ts';
import { rulesFor } from '../src/sim/rules.ts';
import { type V3, dot } from '../src/sim/vec.ts';
import { World } from '../src/sim/world.ts';

const near = (a: number, b: number, d: number, what: string): void => assert.ok(Math.abs(a - b) < d, `${what}: ${a}, not ${b}`);

// ---- only good maps get through ----
for (const bad of [null, 7, 'x', [], {}, { name: 'Sky Ramps' }, { name: 'something typed', pieces: [] }, { name: '<b>Sky</b> Ramps', pieces: [] }]) assert.equal(checkMap(bad), null);
const wild = checkMap({
  name: 'Sky Ramps 7', goal: 'cheat', time: 9999, boost: '__proto__', extra: 'dropped', car: { x: 1e9, y: -1e9, turn: 721 }, ball: { x: NaN, y: '5', z: -3, turn: Infinity, speed: 1e6, lift: null },
  pieces: [{ kind: 'constructor' }, 5, { kind: 'ramp', x: 39, y: 49, z: 99, turn: -90, size: 9, script: 'no' }, ...Array(200).fill({ kind: 'wall', x: 0, y: 0, z: 0, turn: 0, size: 0 })],
}) as TrainingMap;
assert.deepEqual(Object.keys(wild).sort(), ['ball', 'boost', 'car', 'goal', 'name', 'pieces', 'time']);
assert.equal(wild.goal, 'score');
assert.equal(wild.boost, 'normal');
assert.equal(wild.time, 0);
assert.ok(wild.pieces.length <= MOST_PIECES && wild.pieces.length > 1);
assert.deepEqual(Object.keys(wild.pieces[0]).sort(), ['kind', 'size', 'turn', 'x', 'y', 'z']);
assert.equal(wild.pieces[0].turn, 270);
assert.equal(wild.pieces[0].z, LIMITS.z);
assert.ok(JSON.stringify(wild).length < 4000);
setArenaExtra(null);
for (const p of [wild.car, wild.ball, wild.pieces[0]]) assert.ok(arenaDistance(p.x * 2, p.y * 2, 8) > 0, `(${p.x}, ${p.y}) is outside the pitch`);
assert.deepEqual(checkMap(wild), wild, 'a checked map stays as it is');
assert.ok(MAP_FIRST.every((w) => /^[A-Z][a-z]+$/.test(w)) && MAP_SECOND.every((w) => /^[A-Z][a-z]+$/.test(w)));
assert.equal(readMapName('Sky Ramps 100'), null);

// ---- playing one ----
type Play = { world: World; car: Car; run: MapRun };
function play(map: TrainingMap): Play {
  const world = new World(rulesFor(map.boost === 'normal' ? {} : { boost: map.boost }));
  const car = world.addCar(0, { ...K.CAR_HATCH });
  car.unlimitedBoost = map.boost === 'unlimited';
  setArenaExtra(mapSolids(map));
  const run = new MapRun(map, 'test', 'Test');
  run.place(world, car);
  return { world, car, run };
}
function step({ world, car, run }: Play, c: Partial<Controls>): void {
  Object.assign(car.controls, noControls(), c);
  world.step();
  run.step(world, car, world.events.filter((e) => e.type === 'goal') as { type: 'goal'; team: 0 | 1 }[]);
  world.events.length = car.events.length = 0;
}
const on = (kind: 'ramp' | 'block' | 'wall', x: number, y: number, size: 0 | 1 | 2 = 1, z = 0): TrainingMap => ({
  name: 'Sky Ramps', goal: 'score', time: 0, boost: 'unlimited', car: { x: 0, y: -40, turn: 90 }, ball: { x: 0, y: 30, z: 0, turn: 0, speed: 0, lift: 0 }, pieces: [{ kind, x, y, z, turn: 90, size }],
});

// nothing moves until the player does
{
  const p = play({ ...on('wall', 20, 0), ball: { x: 0, y: 20, z: 5, turn: 90, speed: 10, lift: 5 } });
  for (let i = 0; i < 240; i++) step(p, {});
  assert.equal(p.run.state, 'ready');
  near(p.world.ball.pos.z / 2, 5 + 0.93, 0.05, 'the ball waits in the air');
  step(p, { throttle: 1 });
  step(p, { throttle: 1 });
  assert.equal(p.run.state, 'going');
  assert.ok(p.world.ball.vel.y > 15 && p.world.ball.vel.z > 5);
}
// a block stops the car, every ramp throws it into the air, and one that floats can be driven under
for (const [map, low, high] of [[on('block', 0, -10), 0, 0.5], [on('wall', 0, -10), 0, 0.5], [on('ramp', 0, -10, 0), 2.5, 9], [on('ramp', 0, -10, 1), 5, 12], [on('ramp', 0, -10, 2), 8, 18], [on('ramp', 0, -10, 2, 2), 0, 0.5]] as const) {
  const p = play(map);
  let top = 0;
  for (let i = 0; i < 420 && p.car.body.pos.y < 60; i++) { step(p, { throttle: 1, boost: true }); top = Math.max(top, p.car.body.pos.z / 2); }
  assert.ok(top >= low && top < high, `${map.pieces[0].kind} ${map.pieces[0].size}: the car got ${top.toFixed(1)} m up`);
  if (map.pieces[0].kind === 'block') assert.ok(p.car.body.pos.y / 2 < -14, 'the car went through the block');
}
// the ball bounces back off a wall and its middle never gets inside (at full speed it moves a third of a metre a step)
{
  const map = { ...on('wall', 0, 0), ball: { x: 0, y: -12, z: 0, turn: 90, speed: 40, lift: 0 }, car: { x: 25, y: -30, turn: 270 } };
  const p = play(map);
  let furthest = -99;
  for (let i = 0; i < 600; i++) { step(p, { steer: i === 0 ? 1 : 0 }); furthest = Math.max(furthest, p.world.ball.pos.y / 2); }
  assert.ok(furthest < -1, `the ball reached y ${furthest}`);
  assert.ok(p.world.ball.pos.y / 2 < -5, 'the ball came back');
}
// a car set down where a block is starts on top of it
{
  const p = play({ ...on('block', 0, 0, 2), car: { x: 0, y: 0, turn: 90 } });
  for (let i = 0; i < 240; i++) step(p, {});
  near(p.car.body.pos.z / 2, 5.5 + 0.17, 0.1, 'the car stands on the block');
}

// ---- every map that comes with the game can be beaten ----
// Rings: this pilot drives at the next one, and in the air points the nose where the car has to be pushed.
const limit = (v: number): number => Math.max(-1, Math.min(1, v));
function pilot({ car, run }: Play): Partial<Controls> {
  const ring = run.rings[run.passed.indexOf(false)];
  if (!ring) return {};
  const p = car.body.pos, v = car.body.vel, spin = car.body.angVel;
  const d: V3 = { x: ring.x * 2 - p.x, y: ring.y * 2 - p.y, z: ring.z * 2 - p.z };
  const flat = Math.hypot(d.x, d.y), speed = Math.hypot(v.x, v.y, v.z);
  const ground = run.map.boost === 'normal';
  if (car.isOnGround) {
    const angle = Math.atan2(-d.x * car.forward.y + d.y * car.forward.x, d.x * car.forward.x + d.y * car.forward.y);
    const jump = run.rings.length === run.map.pieces.length && flat < 40;
    return { throttle: ground && speed > 20 ? 0 : 1, steer: limit(angle * 3), boost: !ground && Math.abs(angle) < 0.3, jump };
  }
  const t = Math.max(0.3, Math.hypot(flat, d.z) / Math.max(20, speed));
  const push: V3 = { x: (2 * (d.x - v.x * t)) / t / t, y: (2 * (d.y - v.y * t)) / t / t, z: (2 * (d.z - v.z * t)) / t / t + 13 };
  const ahead = dot(push, car.forward);
  return {
    pitch: limit(Math.atan2(dot(push, car.up), ahead) * 4 + dot(spin, car.right) * PITCH), yaw: limit(Math.atan2(dot(push, car.right), ahead) * 4 - dot(spin, car.up) * YAW),
    boost: ahead > 0.6 * Math.hypot(push.x, push.y, push.z), jump: car.airTime < 0.2,
  };
}
let PITCH = 0.8, YAW = 0.8;
for (const g of GAME_MAPS) {
  assert.deepEqual(checkMap(g.map), g.map, `${g.id} has something in it that isn't allowed`);
  let wins = 0, tries = 0;
  if (g.map.goal === 'rings') {
    for (const a of [0.8, -0.8]) for (const b of [0.8, -0.8]) {
      PITCH = a; YAW = b; tries++;
      const p = play(g.map);
      for (let i = 0; i < g.map.time * 120 + 9 && p.run.state !== 'done' && p.run.state !== 'timeUp'; i++) step(p, pilot(p));
      if (p.run.state === 'done') wins++;
    }
  } else {
    for (; tries < 6; tries++) {
      const p = play(g.map);
      p.world.tick = tries * 13;
      for (let i = 0; i < g.map.time * 120 + 9 && !['done', 'timeUp', 'ownGoal'].includes(p.run.state); i++) step(p, botControls(p.world, p.car, 0.9, undefined as never));
      if (p.run.state === 'done') wins++;
    }
  }
  console.log(`${g.title}: beaten ${wins} of ${tries} times`);
  assert.ok(wins > 0, `${g.title} was never beaten`);
}
console.log('maps ok');
process.exit(0);
