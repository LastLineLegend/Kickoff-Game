// Powerslide yaw-rate profile for comparison with the reference clip.
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
function run(gapThrottle: number): string {
  const w = new World(); const car = w.addCar(0); car.place(0, -3000, 17, Math.PI / 2); w.ballGone = true;
  for (let i = 0; i < 120; i++) w.step();
  const out: string[] = [];
  const T = (s: number): number => Math.round(s * 120);
  for (let i = 0; i < T(6.2); i++) {
    const t = i / 120; const c = car.controls;
    c.throttle = 0; c.steer = 0; c.handbrake = false;
    if (t < 1.5) c.throttle = 1;
    else if (t < 2.8) { c.throttle = 1; c.steer = 1; }
    else if (t < 3.5) { c.throttle = gapThrottle; }
    else if (t < 4.9) { c.throttle = 1; c.steer = 1; c.handbrake = true; }
    else if (t < 5.9) c.throttle = 1;
    w.step();
    if (i % 12 === 11 && t > 3.3 && t < 5.4) out.push((car.body.angVel.z * 57.2958).toFixed(0) + '@' + Math.round(car.forwardSpeed * 50));
  }
  return out.join(' ');
}
console.log('ref yaw rate from 3.5 s : 30 115 139 164 172 180 195 199 208 253 277 268 240 190 84 43 9');
console.log('ours (gap coasting)     :', run(0));
console.log('ours (gap on throttle)  :', run(1));
