// Jump timelines like the reference's m04/m05/m06 captures: first press held `hold` ms, second press `delay` ms after release
// (held 100 ms). Prints car height (cm) every 1/60 s and the airtime. node tests/mech/jumps.ts <hold ms> [delay ms] [every n frames]
import * as K from '../../src/sim/consts.ts';
import { World } from '../../src/sim/world.ts';
const hold = Number(process.argv[2] ?? 100), delay = process.argv[3] !== undefined && process.argv[3] !== '-' ? Number(process.argv[3]) : -1;
const every = Number(process.argv[4] ?? 6);
const w = new World(); const car = w.addCar(0); car.place(0, -2000, 17, Math.PI / 2); w.ball.pos.x = 60;
for (let i = 0; i < 120; i++) w.step();
const z0 = car.body.pos.z;
const t2 = hold + delay;
let landed = -1, left = -1, peak = 0, events: string[] = [];
const rows: string[] = [];
for (let i = 0; i < 120 * 4; i++) {
  const ms = (i / 120) * 1000;
  car.controls.jump = ms < hold || (delay >= 0 && ms >= t2 && ms < t2 + 100);
  w.step();
  for (const e of car.events) events.push(`${e.type}@${(ms / 1000).toFixed(3)}`);
  car.events.length = 0;
  const h = (car.body.pos.z - z0) * K.TO_CM;
  peak = Math.max(peak, h);
  if (left < 0 && !car.isOnGround) left = ms;
  if (left >= 0 && landed < 0 && car.isOnGround && ms > left + 50) landed = ms;
  if (i % (every * 2) === 1) rows.push(`${((i + 1) / 120).toFixed(3)} ${h.toFixed(1)} vz ${(car.body.vel.z * K.TO_CM).toFixed(0)}${car.isOnGround ? ' G' : ''}`);
}
console.log(`hold ${hold} delay ${delay}: peak ${peak.toFixed(1)} cm, wheels off ${left.toFixed(0)} ms, landed ${landed.toFixed(0)} ms, airtime ${((landed - left) / 1000).toFixed(3)} s`);
console.log(events.join(' '));
if (every > 0) console.log(rows.join('\n'));
