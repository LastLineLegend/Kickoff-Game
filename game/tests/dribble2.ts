import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
import { len, sub } from '../src/sim/vec.ts';
const w = new World(); const car = w.addCar(0); car.place(0, -2000, 17, Math.PI / 2);
for (let i = 0; i < 120; i++) w.step();
const top = car.body.pos.z + (20.755 + 38.6591 / 2) * K.CM + K.BALL.radius + 0.002;
w.ball.pos = { x: car.body.pos.x, y: car.body.pos.y + 13.9 * K.CM, z: top }; w.ball.vel = { x: 0, y: 0, z: -0.001 };
for (let i = 0; i < 40; i++) {
  const rel = sub(w.ball.vel, car.body.vel);
  const before = { ...w.ball.vel };
  w.step();
  if (i < 14 || i % 6 === 0) console.log(i, 'relSpeed before step (cm/s)', (len(rel) * 50).toFixed(2), 'ball vel after', [w.ball.vel.x, w.ball.vel.y, w.ball.vel.z].map((v) => (v * 50).toFixed(2)).join(','), 'car vz', (car.body.vel.z * 50).toFixed(2), 'car up.y', car.up.y.toFixed(4));
  void before;
}
