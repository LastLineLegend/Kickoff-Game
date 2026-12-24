// node tests/lessons.test.ts: every Aerial Lesson can be finished, and the lessons keep their own rules (rings in order,
// a miss when the car has gone past, the roll before the last ring).
import assert from 'node:assert/strict';
import { botControls } from '../src/game/bot.ts';
import { LESSONS } from '../src/game/lessons.ts';
import { MapRun } from '../src/game/maprun.ts';
import { type GameMap, checkMap, mapSolids } from '../src/game/maps.ts';
import { type Car, type Controls, noControls } from '../src/sim/car.ts';
import { setArenaExtra } from '../src/sim/arena.ts';
import * as K from '../src/sim/consts.ts';
import { rulesFor } from '../src/sim/rules.ts';
import { type V3, dot } from '../src/sim/vec.ts';
import { World } from '../src/sim/world.ts';

type Play = { world: World; car: Car; run: MapRun };
function play(g: GameMap): Play {
  const world = new World(rulesFor({ boost: 'unlimited' }));
  const car = world.addCar(0, { ...K.CAR_HATCH });
  car.unlimitedBoost = true;
  setArenaExtra(mapSolids(g.map));
  const run = new MapRun(g.map, 'test', 'Test', g.lesson);
  run.place(world, car);
  return { world, car, run };
}
function step({ world, car, run }: Play, c: Partial<Controls>): void {
  Object.assign(car.controls, noControls(), c);
  world.step();
  run.step(world, car, world.events.filter((e) => e.type === 'goal') as { type: 'goal'; team: 0 | 1 }[]);
  world.events.length = car.events.length = 0;
}
const limit = (v: number): number => Math.max(-1, Math.min(1, v));
// A simple pilot: drive at the ring, jump, then point the nose where the car has to be pushed. On the wall it waits for `leave` metres.
function pilot({ car, run }: Play, roll: boolean, leave: number): Partial<Controls> {
  const ring = run.rings[run.next];
  if (!ring) return {};
  const p = car.body.pos, v = car.body.vel, spin = car.body.angVel;
  const d: V3 = { x: ring.x * 2 - p.x, y: ring.y * 2 - p.y, z: ring.z * 2 - p.z };
  const flat = Math.hypot(d.x, d.y), speed = Math.hypot(v.x, v.y, v.z);
  if (car.isOnGround) {
    if (leave) return { throttle: 1, boost: p.z < 4, jump: p.z / 2 > leave };
    const angle = Math.atan2(-d.x * car.forward.y + d.y * car.forward.x, d.x * car.forward.x + d.y * car.forward.y);
    return { throttle: 1, steer: limit(angle * 3), boost: Math.abs(angle) < 0.3, jump: flat < 50 };
  }
  const t = Math.max(0.3, Math.hypot(flat, d.z) / Math.max(20, speed));
  const push: V3 = { x: (2 * (d.x - v.x * t)) / t / t, y: (2 * (d.y - v.y * t)) / t / t, z: (2 * (d.z - v.z * t)) / t / t + 13 };
  const ahead = dot(push, car.forward);
  return {
    pitch: limit(Math.atan2(dot(push, car.up), ahead) * 4 + dot(spin, car.right) * 0.8), yaw: limit(Math.atan2(dot(push, car.right), ahead) * 4 - dot(spin, car.up) * 0.8),
    roll: roll && run.next === 1 && Math.abs(run.rolled) < 1 ? 1 : 0,
    boost: ahead > 0.6 * Math.hypot(push.x, push.y, push.z), jump: car.airTime < 0.2,
  };
}
const over = (p: Play): boolean => p.run.state !== 'ready' && p.run.state !== 'going';
function fly(g: GameMap, roll = !!g.lesson?.roll, leave = g.id === 'lesson-off-the-wall' ? 7 : 0): MapRun {
  const p = play(g);
  for (let i = 0; i < 1500 && !over(p); i++) step(p, pilot(p, roll, leave));
  return p.run;
}
// A beginner doing just what the coach says: drive, jump at some spot, hold the nose up for a moment, hold boost. How
// many different spots and moments get through the first ring? (More is kinder.)
function follow(g: GameMap): number {
  const first: GameMap = { ...g, map: { ...g.map, pieces: g.map.pieces.slice(0, 1) }, lesson: g.lesson && { ...g.lesson, roll: false } };
  let good = 0;
  for (const tilt of [0.15, 0.25, 0.35, 0.45]) for (let y = -38; y <= -24; y += 2) {
    const p = play(first);
    let t = -1; // seconds since the jump
    for (let i = 0; i < 900 && !over(p); i++) {
      if (t < 0 && p.car.body.pos.y / 2 > y) t = 0;
      if (t >= 0) t += K.DT;
      step(p, t < 0 ? { throttle: 1 } : { throttle: 1, jump: t < 0.2, pitch: t > 0.05 && t < 0.05 + tilt ? 1 : 0, boost: t > 0.15 });
    }
    if (p.run.state === 'done') good++;
  }
  return good;
}
let bad = 0;
for (const g of LESSONS) {
  assert.deepEqual(checkMap(g.map), g.map, `${g.id} has something in it that isn't allowed`);
  if (g.map.goal === 'rings') {
    assert.equal(g.lesson?.coach.length, g.map.pieces.length, `${g.id}: a line for each ring`);
    const r = fly(g), wall = g.id === 'lesson-off-the-wall', kind = wall ? 0 : follow(g);
    console.log(`${g.title}: the pilot is ${r.state} in ${r.time.toFixed(1)} s${wall ? '' : `, a beginner's first ring ${kind} of 32`}`);
    if (!wall && kind < 8) bad++;
    if (r.state !== 'done' && (g.map.pieces.length > 1 || wall)) bad++; // (with one ring the beginner is the test)
    // driving along the ground must not do it
    const p = play(g);
    for (let i = 0; i < 900 && !over(p); i++) step(p, { throttle: 1 });
    assert.notEqual(p.run.state, 'done', `${g.id} was done without flying`);
    if (g.id === 'lesson-first-flight') assert.equal(p.run.state, 'missed', 'driving under the ring is a miss');
  } else {
    let wins = 0;
    for (let n = 0; n < 8; n++) {
      const p = play(g);
      p.world.tick = n * 13;
      for (let i = 0; i < 1500 && !over(p); i++) step(p, botControls(p.world, p.car, 0.9, undefined as never));
      if (p.run.state === 'done') wins++;
    }
    console.log(`${g.title}: scored ${wins} of 8`);
    if (!wins) bad++;
  }
}
const roll = LESSONS.find((g) => g.lesson?.roll) as GameMap;
assert.equal(fly(roll, false).state, 'missed', 'the last ring does not count without the roll');
assert.equal(bad, 0, 'a lesson could not be finished');
console.log('lessons ok');
process.exit(0);
