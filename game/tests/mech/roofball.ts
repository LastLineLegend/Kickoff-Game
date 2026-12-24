// Free play's "ball on the car" from a still car: the ball's path in the car's frame (cm), to set beside the reference (m01).
// node tests/mech/roofball.ts [forward cm] [height of ball centre above car origin cm] [car speed cm/s]
import * as K from '../../src/sim/consts.ts';
import { World } from '../../src/sim/world.ts';
const fwd = Number(process.argv[2] ?? 29), up = Number(process.argv[3] ?? 152), speed = Number(process.argv[4] ?? 0);
const w = new World(); const car = w.addCar(0); car.place(0, -3000, 17, Math.PI / 2);
for (let i = 0; i < 120; i++) w.step();
if (speed) { car.controls.throttle = 1; while (car.forwardSpeed * K.TO_CM < speed) w.step(); car.controls.throttle = speed / 1410; }
const cp = car.body.pos, f = car.forward, u = car.up;
w.ball.pos = { x: cp.x + (f.x * fwd + u.x * up) * K.CM, y: cp.y + (f.y * fwd + u.y * up) * K.CM, z: cp.z + (f.z * fwd + u.z * up) * K.CM };
w.ball.vel = { ...car.body.vel }; w.ball.angVel = { x: 0, y: 0, z: 0 };
const r = (x: number): string => (x * K.TO_CM).toFixed(0).padStart(5);
for (let i = 0; i <= 300; i++) {
  if (i % 6 === 0) {
    const d = { x: w.ball.pos.x - car.body.pos.x, y: w.ball.pos.y - car.body.pos.y };
    const fx = d.x * f.x + d.y * f.y;
    console.log(`t ${(i / 120).toFixed(2)}  fwd ${r(fx)}  z ${r(w.ball.pos.z)}  side ${r(d.x * -f.y + d.y * f.x)}  ball speed rel ${r(Math.hypot(w.ball.vel.x - car.body.vel.x, w.ball.vel.y - car.body.vel.y, w.ball.vel.z - car.body.vel.z))}  car z ${r(car.body.pos.z)}`);
  }
  w.step();
}
