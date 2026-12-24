// Boosted straight drive from a kickoff spot to the ball on the centre spot (reference g_full / s05: throttle and boost
// held, 33 boost to start, pads on): time to the first touch, speed then, and the ball's speed and direction after.
// node tests/mech/kickhit.ts <x cm> <y cm> [boost s]
import * as K from '../../src/sim/consts.ts';
import { World } from '../../src/sim/world.ts';
const x = Number(process.argv[2] ?? 0), y = Number(process.argv[3] ?? -4500), boostS = Number(process.argv[4] ?? 2.5);
const w = new World(); const car = w.addCar(0);
car.place(x, y, 17, Math.atan2(-y, -x));
car.boost = K.BOOST_SPAWN_AMOUNT;
let hit = -1, t = 0, boostOut = -1;
const speeds: string[] = [];
for (let i = 0; i < 120 * 6; i++) {
  t = i / 120;
  car.controls.throttle = 1; car.controls.boost = t < boostS;
  w.step();
  if (boostOut < 0 && car.boost <= 0) boostOut = t;
  if (i % 60 === 59) speeds.push((car.forwardSpeed * K.TO_CM).toFixed(0));
  if (hit < 0 && w.ballLastTouch.car === car.id) hit = t;
  if (hit >= 0 && t > hit + 0.2) break;
}
const b = w.ball.vel;
console.log(`from (${x}, ${y}): touch at ${hit.toFixed(3)} s, car speed ${(car.forwardSpeed * K.TO_CM).toFixed(0)}; boost ran out at ${boostOut.toFixed(2)} s; speed each 0.5 s ${speeds.join(' ')}`);
console.log(`ball 0.2 s after: speed ${(Math.hypot(b.x, b.y, b.z) * K.TO_CM).toFixed(0)} cm/s, climb ${(Math.atan2(b.z, Math.hypot(b.x, b.y)) * 180 / Math.PI).toFixed(1)} deg, height ${(w.ball.pos.z * K.TO_CM).toFixed(0)}`);
