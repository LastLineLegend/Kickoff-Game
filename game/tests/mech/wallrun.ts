// The reference's s12_goal_try4 / g_full drives in our simulation: from a kickoff spot, throttle held, boost for the first
// 2.2 s (33 boost and the pads on the way). Logs ball touches and the car's path onto the far wall and ceiling, and off.
// node tests/mech/wallrun.ts <x cm> <y cm> [seconds]
import * as K from '../../src/sim/consts.ts';
import { World } from '../../src/sim/world.ts';
const x = Number(process.argv[2] ?? 0), y = Number(process.argv[3] ?? -4500), secs = Number(process.argv[4] ?? 9);
const w = new World(); const car = w.addCar(0);
car.place(x, y, 17, Math.atan2(-y, -x) + Number(process.env.YAW ?? 0));
car.boost = K.BOOST_SPAWN_AMOUNT;
let last = '', lastTouch = -1;
for (let i = 0; i < 120 * secs; i++) {
  const t = (i + 1) / 120;
  car.controls.throttle = 1; car.controls.boost = t <= 2.2;
  w.step();
  for (const e of w.events) if (e.type === 'ballHit') console.log(`${t.toFixed(3)} ball hit, car speed ${(car.forwardSpeed * 50).toFixed(0)}, ball ${(Math.hypot(w.ball.vel.x, w.ball.vel.y, w.ball.vel.z) * 50).toFixed(0)}`);
  w.events.length = 0;
  for (const e of car.events) if (e.type === 'land') console.log(`${t.toFixed(3)} lands (up.z ${car.up.z.toFixed(2)})`);
  car.events.length = 0;
  const z = car.body.pos.z * 50, up = car.up;
  const where = car.isOnGround ? (up.z > 0.9 ? 'floor' : up.z < -0.9 ? 'ceiling' : 'wall') : (car.worldContact.hasContact ? 'body contact' : 'air');
  if (where !== last) { console.log(`${t.toFixed(3)} ${where}  z ${z.toFixed(0)} y ${(car.body.pos.y * 50).toFixed(0)} x ${(car.body.pos.x * 50).toFixed(0)} up.z ${up.z.toFixed(2)} speed ${(Math.hypot(car.body.vel.x, car.body.vel.y, car.body.vel.z) * 50).toFixed(0)}`); last = where; }
  if (process.env.TRACE && t > Number(process.env.TRACE) && i % Number(process.env.EVERY ?? 6) === 0) console.log(`  ${t.toFixed(2)} z ${z.toFixed(0)} y ${(car.body.pos.y * 50).toFixed(0)} up ${up.x.toFixed(2)},${up.y.toFixed(2)},${up.z.toFixed(2)} wheels ${car.wheels.filter((q) => q.inContact).length} w ${(car.body.angVel.x).toFixed(2)},${(car.body.angVel.y).toFixed(2)},${(car.body.angVel.z).toFixed(2)} c ${car.worldContact.hasContact ? 1 : 0} v ${(car.body.vel.y * 50).toFixed(0)},${(car.body.vel.z * 50).toFixed(0)}`);
  void lastTouch;
}
