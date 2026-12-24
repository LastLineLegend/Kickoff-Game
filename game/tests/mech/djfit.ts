// What double-jump impulse makes our car land when the reference's did? Tap jump (100 ms), second press at `at` s after
// the first press, the double jump's added speed replaced by `dv` cm/s. Prints the landing time (3 wheels touch).
import * as K from '../../src/sim/consts.ts';
import { World } from '../../src/sim/world.ts';
const at = Number(process.argv[2] ?? 0.8);
for (const dv of [292, 260, 230, 200, 170, 140, 110]) {
  const w = new World(); const car = w.addCar(0); car.place(0, -2000, 17, Math.PI / 2); w.ball.pos.x = 60;
  for (let i = 0; i < 120; i++) w.step();
  let land = -1, zAt = 0, vzAt = 0, was = false;
  for (let i = 0; i < 480 && land < 0; i++) {
    const t = i / 120;
    car.controls.jump = t < 0.1 || (t >= at && t < at + 0.1);
    w.step();
    if (car.hasDoubleJumped && !was) {
      car.body.vel.z += (dv - 875 / 3) * K.CM;
      zAt = car.body.pos.z * K.TO_CM - 17; vzAt = car.body.vel.z * K.TO_CM - dv;
    }
    was = car.hasDoubleJumped;
    if (t > 0.2 && car.isOnGround) land = t;
  }
  console.log(`at ${at}s (car ${zAt.toFixed(0)} cm up, falling ${vzAt.toFixed(0)} cm/s): dv ${dv} -> lands ${land.toFixed(3)} s`);
}
