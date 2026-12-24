// Free play's "ball on the car" while driving on throttle (reference m02): ball path in the car's frame (cm).
// node tests/mech/roofball-drive.ts [forward cm] [up cm] [throttle seconds before]
import * as K from '../../src/sim/consts.ts';
import { World } from '../../src/sim/world.ts';
const fwd = Number(process.argv[2] ?? 31), up = Number(process.argv[3] ?? 152), pre = Number(process.argv[4] ?? 1.5);
const w = new World(); const car = w.addCar(0); car.place(0, -4000, 17, Math.PI / 2);
w.ball.pos.x = 3000 * K.CM;
for (let i = 0; i < 120; i++) w.step();
car.controls.throttle = 1;
for (let i = 0; i < pre * 120; i++) w.step();
const cp = car.body.pos, f = car.forward, u = car.up;
w.ball.pos = { x: cp.x + (f.x * fwd + u.x * up) * K.CM, y: cp.y + (f.y * fwd + u.y * up) * K.CM, z: cp.z + (f.z * fwd + u.z * up) * K.CM };
w.ball.vel = { ...car.body.vel }; w.ball.angVel = { x: 0, y: 0, z: 0 };
const r = (x: number): string => (x * K.TO_CM).toFixed(0).padStart(5);
for (let i = 0; i <= 200; i++) {
  if (i % 6 === 0) {
    const d = { x: w.ball.pos.x - car.body.pos.x, y: w.ball.pos.y - car.body.pos.y };
    console.log(`t ${(i / 120).toFixed(2)}  fwd ${r(d.x * f.x + d.y * f.y)}  z ${r(w.ball.pos.z)}  car speed ${r(car.forwardSpeed)}`);
  }
  w.step();
}
