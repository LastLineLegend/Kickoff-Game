// A car driving up the goal's back wall into the goal roof at an angle from straight up (degrees): does it stay pressed in
// the corner or turn and fall off? (Reference s12_goal_try4: it spins about 70 degrees within 2 frames and falls.)
import * as K from '../../src/sim/consts.ts';
import { World } from '../../src/sim/world.ts';
if (process.env.GOALFILLET) (K.ARENA as { goalFillet: number }).goalFillet = Number(process.env.GOALFILLET) * K.CM;
import { type M3, v3 } from '../../src/sim/vec.ts';
for (const deg of [0, 5, 10, 15, 25]) {
  const w = new World(); const car = w.addCar(0); w.ball.pos.x = 60;
  const a = (deg * Math.PI) / 180;
  car.place(0, 5000, 300, 0);
  // up = -y (towards the field), forward = up the wall tilted by a towards +x
  const f = v3(Math.sin(a), 0, Math.cos(a)), u = v3(0, -1, 0);
  const r = v3(u.y * f.z - u.z * f.y, u.z * f.x - u.x * f.z, u.x * f.y - u.y * f.x);
  const m: M3 = [f.x, r.x, u.x, f.y, r.y, u.y, f.z, r.z, u.z];
  // rotation matrix -> quaternion
  const tr = m[0] + m[4] + m[8];
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = { w: s / 4, x: (m[7] - m[5]) / s, y: (m[2] - m[6]) / s, z: (m[3] - m[1]) / s }; }
  else if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; q = { w: (m[7] - m[5]) / s, x: s / 4, y: (m[1] + m[3]) / s, z: (m[2] + m[6]) / s }; }
  else if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; q = { w: (m[2] - m[6]) / s, x: (m[1] + m[3]) / s, y: s / 4, z: (m[5] + m[7]) / s }; }
  else { const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; q = { w: (m[3] - m[1]) / s, x: (m[2] + m[6]) / s, y: (m[5] + m[7]) / s, z: s / 4 }; }
  car.body.setRotation(q);
  car.body.pos = v3(0, (5000 + 880 - 17) * K.CM, 300 * K.CM);
  car.body.vel = v3(f.x * 1600 * K.CM, 0, f.z * 1600 * K.CM);
  car.isOnGround = false;
  car.controls.throttle = 1;
  let off = -1, bonk = -1;
  for (let i = 0; i < 360; i++) {
    w.step();
    if (bonk < 0 && car.body.vel.z < 0) bonk = i / 120;
    if (bonk >= 0 && off < 0 && car.wheels.filter((x) => x.inContact).length === 0) off = i / 120;
  }
  console.log(`${deg} deg: bonk ${bonk.toFixed(2)} s, wheels off the wall ${off < 0 ? 'never (stuck)' : off.toFixed(2) + ' s'}, end z ${(car.body.pos.z * 50).toFixed(0)} up.y ${car.up.y.toFixed(2)}`);
}
