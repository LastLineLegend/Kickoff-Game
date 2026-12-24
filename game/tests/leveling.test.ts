// node tests/leveling.test.ts: the leveling assist lands a tumbling car on its wheels, on the floor and on the walls,
// and keeps its hands off whenever the player is flying.
import { type Car, noControls } from '../src/sim/car.ts';
import { World } from '../src/sim/world.ts';
import { levelOut } from '../src/game/leveling.ts';
import { arenaDistance, arenaNormal } from '../src/sim/arena.ts';
import { dot, quatFromYawPitchRoll, v3 } from '../src/sim/vec.ts';
import * as K from '../src/sim/consts.ts';

let fails = 0;
const ok = (c: boolean, m: string): void => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
let seed = 7;
const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const span = (a: number, b: number): number => a + (b - a) * rnd();

// Drop a car turned any way at all, and say how level it was to the surface when it got there (1 = flat, -1 = on its roof).
function drop(assist: boolean, wall: boolean): number {
  const w = new World();
  const car: Car = w.addCar(0, { ...K.CAR_HATCH });
  w.ball.pos.x = -60;
  const b = car.body;
  b.pos = wall ? v3(K.ARENA.halfX - 24, 0, 24) : v3(0, 0, span(14, 22));
  b.vel = wall ? v3(30, span(-8, 8), 0) : v3(span(-12, 12), span(-12, 12), 0);
  b.setRotation(quatFromYawPitchRoll(span(-3, 3), span(-1.4, 1.4), span(-3, 3)));
  b.angVel = v3(span(-3, 3), span(-3, 3), span(-3, 3));
  car.isOnGround = false;
  for (let i = 0; i < 600; i++) {
    Object.assign(car.controls, noControls());
    if (assist) levelOut(car, car.controls);
    w.step();
    if (arenaDistance(b.pos.x, b.pos.y, b.pos.z) < 60 * K.CM) break;
  }
  return dot(car.up, arenaNormal(b.pos.x, b.pos.y, b.pos.z));
}
for (const wall of [false, true]) {
  const seen = [false, true].map((on) => { seed = 7; let good = 0; for (let i = 0; i < 100; i++) if (drop(on, wall) > 0.9) good++; return good; });
  ok(seen[1] >= 90 && seen[1] > seen[0] + 40, `${wall ? 'wall' : 'floor'}: ${seen[1]} of 100 land flat with it on, ${seen[0]} with it off`);
}
{
  const w = new World();
  const car = w.addCar(0, { ...K.CAR_HATCH });
  const b = car.body;
  const same = (set: Partial<ReturnType<typeof noControls>>, up = false): boolean => {
    b.pos = v3(0, 0, 8); b.vel = v3(0, 0, up ? 5 : -5); b.setRotation(quatFromYawPitchRoll(0, 0.5, 1)); car.isOnGround = false;
    const c = { ...noControls(), ...set }, was = JSON.stringify(c);
    levelOut(car, c);
    return JSON.stringify(c) === was;
  };
  ok(!same({}), 'falling with nothing held: it helps');
  ok(same({ pitch: 0.2 }) && same({ yaw: -1 }) && same({ roll: 1 }), 'steering in the air: left alone');
  ok(same({ boost: true }), 'boosting: left alone');
  ok(same({}, true), 'on the way up: left alone');
  car.isFlipping = true; ok(same({}), 'in a dodge: left alone'); car.isFlipping = false;
}
if (fails) { console.log(`${fails} failed`); process.exit(1); }
