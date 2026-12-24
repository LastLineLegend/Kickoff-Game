// Who comes out of the kickoff better? Run: node tests/bot-kickoff.ts <skillA> <skillB> [n]
import { noControls } from '../src/sim/car.ts';
import { World } from '../src/sim/world.ts';
import { botControls, botSeed } from '../src/game/bot.ts';

const sa = Number(process.argv[2] ?? 0.9), sb = Number(process.argv[3] ?? 0.6), n = Number(process.argv[4] ?? 100);
let good = 0, bad = 0, sumY = 0, first = 0, tTouch = 0, goals0 = 0, goals1 = 0;
for (let k = 0; k < n; k++) {
  botSeed(k * 7919 + 13);
  const world = new World();
  // swap which skill is team 0 every other kickoff
  const flip = k % 2 === 1;
  world.addCar(0); world.addCar(1);
  world.kickoff([k % 5, (k + 1) % 5, 2, 3, 4]);
  let touched = -1;
  let firstCar = -1;
  let goal = 0;
  for (let tick = 0; tick < 120 * 9; tick++) {
    for (const car of world.cars) Object.assign(car.controls, noControls(), botControls(world, car, (car.team === 0) !== flip ? sa : sb));
    world.step();
    for (const e of world.events) if (e.type === 'goal' && !goal) goal = e.team === 0 ? 1 : -1;
    world.events.length = 0;
    if (touched < 0 && world.ballLastTouch.tick >= 0) { touched = tick; firstCar = world.ballLastTouch.car; }
    if (goal || (touched >= 0 && tick === touched + 360)) break;
  }
  // from the point of view of skill A: positive y is towards B's goal when A is team 0
  const sign = flip ? -1 : 1;
  const y = (goal ? goal * 100 : world.ball.pos.y) * sign;
  sumY += y;
  if (y > 10) good++; else if (y < -10) bad++;
  if (goal * sign > 0) goals0++; else if (goal * sign < 0) goals1++;
  if ((firstCar === 0) !== flip) first++;
  tTouch += touched / 120;
}
console.log(`${sa} v ${sb}: 3 s after the kickoff the ball is in the other half ${good}, in ours ${bad}, of ${n}; mean y ${(sumY / n).toFixed(1)}; A touched first ${first}; goals within 3 s ${goals0}-${goals1}; first touch at ${(tTouch / n).toFixed(2)} s`);
