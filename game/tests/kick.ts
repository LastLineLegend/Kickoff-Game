import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
import { len } from '../src/sim/vec.ts';
const w = new World(); const car = w.addCar(0); car.place(0, -4608, 17, Math.PI / 2); car.unlimitedBoost = true;
for (let i = 0; i < 120; i++) w.step();
let hit = -1;
for (let i = 0; i < 600; i++) {
  car.controls.boost = i < 384; car.controls.throttle = 0;
  w.step();
  if (hit < 0 && len(w.ball.vel) > 0.1) { hit = i; console.log('contact at', (i / 120).toFixed(3), 's, car speed', Math.round(len(car.body.vel) * 50)); }
  if (hit >= 0 && [1, 12, 30, 60, 120, 180, 240].includes(i - hit)) console.log(' +' + ((i - hit) / 120).toFixed(2) + 's ball speed', Math.round(len(w.ball.vel) * 50), 'pos', [w.ball.pos.x, w.ball.pos.y, w.ball.pos.z].map((v) => Math.round(v * 50)).join(','), 'car speed', Math.round(len(car.body.vel) * 50), 'car y', Math.round(car.body.pos.y * 50));
}
