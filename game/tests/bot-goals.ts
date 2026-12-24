// How goals are conceded: where the defender and the ball were in the seconds before each goal.
// Run: node tests/bot-goals.ts <skillA> <skillB> <seconds> <seed>
import { noControls } from '../src/sim/car.ts';
import { World } from '../src/sim/world.ts';
import { botSeedFor, makeRng } from './bot-harness.ts';
import { botControls, botInfo, botSeed } from '../src/game/bot.ts';

const [sa, sb, seconds, seedN] = process.argv.slice(2).map(Number);
botSeed(botSeedFor(seedN));
const rnd = makeRng(seedN);
const world = new World();
world.addCar(0); world.addCar(1);
const order = [0, 1, 2, 3, 4];
const shuffle = (): void => { for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } };
shuffle();
world.kickoff(order);
let wait = 0;
const hist: string[] = [];
const f = (x: number): string => x.toFixed(0);
const names = ['idle', 'kickoff', 'ball', 'cover'];
for (let tick = 0; tick < seconds * 120; tick++) {
  for (const car of world.cars) Object.assign(car.controls, noControls(), botControls(world, car, car.team === 0 ? sa : sb));
  if (tick % 60 === 0) {
    const b = world.ball.pos;
    const row = world.cars.map((c) => {
      const i = botInfo(c)!;
      return `car${c.id} ${f(c.body.pos.x)},${f(c.body.pos.y)} v${f(c.forwardSpeed)} b${f(c.boost)} ${names[Number(i.kind)]}${Number(i.mech) ? '+m' + i.mech : ''}${c.isOnGround ? '' : ' air'}`;
    }).join(' | ');
    hist.push(`${(tick / 120).toFixed(1)} ball ${f(b.x)},${f(b.y)},${f(b.z)} v ${f(world.ball.vel.x)},${f(world.ball.vel.y)} | ${row}`);
    if (hist.length > 9) hist.shift();
  }
  world.step();
  let goal = -1;
  for (const e of world.events) if (e.type === 'goal' && wait === 0) goal = e.team;
  world.events.length = 0;
  for (const car of world.cars) car.events.length = 0;
  if (wait > 0) { if (--wait === 0) { shuffle(); world.kickoff(order); hist.length = 0; } continue; }
  if (goal >= 0) {
    console.log(`--- goal for team ${goal} at ${(tick / 120).toFixed(1)} (last touch car ${world.ballLastTouch.car})`);
    for (const h of hist) console.log('   ' + h);
    world.ballGone = true;
    world.ball.vel = { x: 0, y: 0, z: 0 };
    world.ball.angVel = { x: 0, y: 0, z: 0 };
    wait = 120;
  }
}
