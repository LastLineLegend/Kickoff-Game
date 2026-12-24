// Measurements of the handling the computer player's tables are built from. Run: node tests/bot-calib.ts
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';

function fresh() {
  const w = new World();
  const car = w.addCar(0);
  car.place(0, -2000, 17, Math.PI / 2);
  w.ball.pos.x = 70; w.ball.pos.y = 90;
  return { w, car };
}
// steady turn radius and yaw rate by speed
for (const hb of [false, true]) {
  for (const target of [5, 10, 15, 20, 25, 28, 35, 40, 46]) {
    const { w, car } = fresh();
    car.unlimitedBoost = true;
    car.place(0, 0, 17, 0);
    for (let i = 0; i < 720; i++) {
      const v = car.forwardSpeed;
      car.controls.throttle = v < target ? 1 : target < 27 ? 0.02 : 1;
      car.controls.boost = target > 28 && v < target;
      if (target < 27 && v > target + 0.5) car.controls.throttle = 0;
      car.controls.steer = i > 360 ? 1 : 0;
      car.controls.handbrake = hb && i > 360;
      if (i === 600) {
        const sp = Math.hypot(car.body.vel.x, car.body.vel.y);
        console.log(`hb=${hb} target ${target} speed ${sp.toFixed(1)} fwd ${car.forwardSpeed.toFixed(1)} yawRate ${car.body.angVel.z.toFixed(2)} radius ${(sp / Math.abs(car.body.angVel.z)).toFixed(1)}`);
      }
      w.step();
    }
  }
}
// which way does steer +1 turn
{
  const { w, car } = fresh();
  car.place(0, 0, 17, 0);
  car.controls.throttle = 1; car.controls.steer = 1;
  for (let i = 0; i < 120; i++) w.step();
  console.log('steer+1 from facing +x: forward', car.forward, 'right', car.right);
}
// jump height over time, held
{
  const { w, car } = fresh();
  for (let i = 0; i < 60; i++) w.step();
  const z0 = car.body.pos.z;
  const out: string[] = [];
  for (let i = 0; i < 150; i++) {
    car.controls.jump = i < 24;
    w.step();
    if (i % 6 === 5) out.push(`${((i + 1) / 120).toFixed(2)}:${(car.body.pos.z - z0).toFixed(2)}`);
  }
  console.log('single jump rise', out.join(' '));
  const d = fresh();
  for (let i = 0; i < 60; i++) d.w.step();
  const out2: string[] = [];
  for (let i = 0; i < 300; i++) {
    d.car.controls.jump = i < 24 || (i >= 27 && i < 31);
    d.car.controls.dodgeMag = 0;
    d.w.step();
    if (i % 12 === 11) out2.push(`${((i + 1) / 120).toFixed(2)}:${(d.car.body.pos.z - z0).toFixed(2)}`);
  }
  console.log('double jump rise', out2.join(' '));
}
// straight line distance by time, with and without boost
for (const boost of [false, true]) {
  const { w, car } = fresh();
  car.unlimitedBoost = true;
  car.place(0, -4500, 17, Math.PI / 2);
  car.controls.throttle = 1; car.controls.boost = boost;
  const out: string[] = [];
  for (let i = 0; i < 360; i++) {
    w.step();
    if (i % 30 === 29) out.push(`${((i + 1) / 120).toFixed(2)}:${(car.body.pos.y + 90).toFixed(1)}@${car.forwardSpeed.toFixed(1)}`);
  }
  console.log(boost ? 'boost' : 'throttle', out.join(' '));
}
console.log('ball rest z', K.BALL.radius + K.ARENA.margin);
