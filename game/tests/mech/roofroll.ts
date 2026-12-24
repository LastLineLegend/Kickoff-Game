// A car landing on its roof with throttle held (the reference's r_d06 cancel ends this way): how soon it rolls back.
// node tests/mech/roofroll.ts
import * as K from '../../src/sim/consts.ts';
import { World } from '../../src/sim/world.ts';
import { quatFromYawPitchRoll } from '../../src/sim/vec.ts';
const w = new World(); const car = w.addCar(0); w.ball.pos.x = 60;
car.place(0, -2000, 60, Math.PI / 2);
car.body.setRotation(quatFromYawPitchRoll(Math.PI / 2, 0, Math.PI + Number(process.argv[2] ?? 0.02)));
car.body.vel = { x: 0, y: Number(process.argv[3] ?? -200) * K.CM, z: -150 * K.CM };
car.controls.throttle = 1;
let first = -1;
for (let i = 0; i < 240; i++) {
  const had = car.worldContact.hasContact;
  w.step();
  if (first < 0 && car.worldContact.hasContact) first = i;
  if (i % 6 === 0) console.log(`${(i / 120).toFixed(3)} up.z ${car.up.z.toFixed(2)} z ${(car.body.pos.z * 50).toFixed(0)} roll rate ${(car.body.angVel.y).toFixed(2)},${car.body.angVel.x.toFixed(2)} contact ${had} wheels ${car.wheels.filter((x) => x.inContact).length}`);
}
console.log('first contact tick', first);
