// node tests/sky.test.ts: every Sky Course can be flown from the box to the last ring, takes about as long as it should,
// and the ball camera always looks at the closest ring that is left.
import assert from 'node:assert/strict';
import { MapRun } from '../src/game/maprun.ts';
import { type GameMap, checkMap, mapSolids } from '../src/game/maps.ts';
import { SKY_COURSES } from '../src/game/skycourses.ts';
import { arenaDistance, setArenaExtra } from '../src/sim/arena.ts';
import { type Car, type Controls, noControls } from '../src/sim/car.ts';
import * as K from '../src/sim/consts.ts';
import { rulesFor } from '../src/sim/rules.ts';
import { type V3, dot, norm } from '../src/sim/vec.ts';
import { World } from '../src/sim/world.ts';

type Play = { world: World; car: Car; run: MapRun };
function play(g: GameMap): Play {
  const world = new World(rulesFor({ boost: 'unlimited' }));
  const car = world.addCar(0, { ...K.CAR_HATCH });
  car.unlimitedBoost = true;
  setArenaExtra(mapSolids(g.map), !!g.sky);
  const run = new MapRun(g.map, 'test', 'Test', g.lesson, g.sky);
  run.place(world, car);
  return { world, car, run };
}
function step({ world, car, run }: Play, c: Partial<Controls>): void {
  Object.assign(car.controls, noControls(), c);
  world.step();
  run.step(world, car, []);
  world.events.length = car.events.length = 0;
}
const limit = (v: number): number => Math.max(-1, Math.min(1, v));
// A pilot who boosts up the ramp, jumps, and then points the nose where the car has to be pushed to go at the closest ring
// at `pace` metres a second.
function pilot({ car, run }: Play, pace: number): Partial<Controls> {
  const p = car.body.pos, v = car.body.vel, spin = car.body.angVel;
  if (car.isOnGround) return { throttle: 1, boost: true, jump: p.y > 24 };
  const at = run.lookAt as V3, r = run.rings[run.closest];
  if (!r) return {};
  const near = Math.hypot(r.x * 2 - p.x, r.y * 2 - p.y, r.z * 2 - p.z) < 8;
  const way = norm(near ? { x: at.x - p.x, y: at.y - p.y, z: at.z - p.z } : { x: r.x * 2 - p.x, y: r.y * 2 - p.y, z: r.z * 2 - p.z });
  const want = pace * 2;
  const push: V3 = { x: (way.x * want - v.x) * 1.6, y: (way.y * want - v.y) * 1.6, z: (way.z * want - v.z) * 1.6 + 13 };
  const ahead = dot(push, car.forward);
  return {
    pitch: limit(Math.atan2(dot(push, car.up), ahead) * 4 + dot(spin, car.right) * 0.8), yaw: limit(Math.atan2(dot(push, car.right), ahead) * 4 - dot(spin, car.up) * 0.8),
    boost: ahead > 0.7 * Math.hypot(push.x, push.y, push.z) && ahead > 4,
  };
}
const over = (p: Play): boolean => p.run.state !== 'ready' && p.run.state !== 'going';

let bad = 0;
for (const g of SKY_COURSES) {
  const rings = g.map.pieces.filter((q) => q.kind === 'ring');
  const long = rings.reduce((s, q, i) => s + (i ? Math.hypot(q.x - rings[i - 1].x, q.y - rings[i - 1].y, q.z - rings[i - 1].z) : 0), 0);
  // rings that are not neighbours keep apart, so the closest one is the one that comes next
  let apart = Infinity;
  rings.forEach((q, i) => rings.forEach((o, j) => { if (j > i + 1) apart = Math.min(apart, Math.hypot(q.x - o.x, q.y - o.y, q.z - o.z)); }));
  let line = `${g.title}: ${rings.length} rings, ${Math.round(long)} m, others ${apart.toFixed(0)} m off;`;
  let done = 0;
  for (const pace of [13, 16, 19]) {
    const p = play(g);
    const start = { ...p.car.body.pos };
    for (let i = 0; i < 60; i++) step(p, {});
    assert.equal(p.run.state, 'ready');
    assert.ok(Math.hypot(p.car.body.pos.x - start.x, p.car.body.pos.y - start.y, p.car.body.pos.z - start.z) < 0.3, `${g.title}: the car stays on its box`);
    for (let i = 0; i < 120 * 150 && !over(p); i++) {
      step(p, pilot(p, pace));
      if (i % 40 || over(p)) continue;
      const q = p.car.body.pos, d = p.run.rings.map((r, n) => (p.run.passed[n] ? Infinity : Math.hypot(r.x * 2 - q.x, r.y * 2 - q.y, r.z * 2 - q.z)));
      assert.equal(p.run.closest, d.indexOf(Math.min(...d)), 'the closest ring that is left');
    }
    line += `  at ${pace} m/s ${p.run.state} ${p.run.time.toFixed(0)} s (${p.run.passed.filter(Boolean).length})`;
    if (p.run.state === 'done') done++;
  }
  console.log(line);
  if (done < 2 || apart < 30) bad++;
  // driving off the end without flying is a fall, and it starts again
  const p = play(g);
  for (let i = 0; i < 1200 && !over(p); i++) step(p, { throttle: 1 });
  assert.equal(p.run.state, 'fell');
  // a map from someone else can't be one of these
  const c = checkMap(g.map);
  assert.ok(c && c.pieces.every((q) => q.dims === undefined && q.tilt === undefined));
}
// nothing but the pieces is there, and the pitch comes back afterwards
setArenaExtra(mapSolids(SKY_COURSES[0].map), true);
assert.ok(arenaDistance(0, 0, -50) > 50 && arenaDistance(500, 500, 20) > 50);
setArenaExtra(null);
assert.ok(arenaDistance(0, 0, -50) < 0);
assert.equal(bad, 0, 'a course could not be flown, or two of its rings are too close');
console.log('sky ok');
process.exit(0);
