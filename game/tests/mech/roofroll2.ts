// Times for a car landing on its roof with throttle held: first contact, on its side (up.z > 0), back on its wheels.
// The reference (r_d06 cancel): side about 0.3 s and wheels about 0.6 s after touching. node tests/mech/roofroll2.ts
import * as K from '../../src/sim/consts.ts';
import { World } from '../../src/sim/world.ts';
import { quatFromYawPitchRoll } from '../../src/sim/vec.ts';
export function roofRoll(tilt: number, vy: number, vz = -150): { contact: number; side: number; wheels: number; maxZ: number } {
  const w = new World(); const car = w.addCar(0); w.ball.pos.x = 60;
  car.place(0, -2000, 60, Math.PI / 2);
  car.body.setRotation(quatFromYawPitchRoll(Math.PI / 2, 0, Math.PI + tilt));
  car.body.vel = { x: 0, y: vy * K.CM, z: vz * K.CM };
  car.controls.throttle = 1;
  let contact = -1, side = -1, wheels = -1, maxZ = 0;
  for (let i = 0; i < 360; i++) {
    w.step();
    const t = (i + 1) / 120;
    if (contact < 0 && car.worldContact.hasContact) contact = t;
    if (contact >= 0 && side < 0 && car.up.z > 0) side = t;
    if (contact >= 0) maxZ = Math.max(maxZ, car.body.pos.z * K.TO_CM);
    if (side >= 0 && wheels < 0 && car.isOnGround) wheels = t;
  }
  return { contact, side: side - contact, wheels: wheels - contact, maxZ };
}
if (process.argv[1].includes('roofroll2')) {
  for (const [tilt, vy] of [[0.02, -200], [0.1, -200], [0.02, 0], [0.3, -100], [-0.05, -300]]) {
    const r = roofRoll(tilt, vy);
    console.log(`tilt ${tilt} vy ${vy}: side ${r.side.toFixed(3)} s, wheels ${r.wheels.toFixed(3)} s after touching, highest ${r.maxZ.toFixed(0)} cm`);
  }
}
