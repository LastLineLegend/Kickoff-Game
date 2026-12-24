// Prints what one bot is doing, a few times a second. Run: node tests/bot-trace.ts <size> <skillA> <skillB> <from> <to> <seed> [idle] [car]
import { noControls } from '../src/sim/car.ts';
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
import { botSeedFor, makeRng } from './bot-harness.ts';
import { botControls, botInfo, botSeed } from '../src/game/bot.ts';

const a = process.argv.slice(2);
const size = Number(a[0] ?? 1), sa = Number(a[1] ?? 0.6), sb = Number(a[2] ?? 0.6), from = Number(a[3] ?? 0), to = Number(a[4] ?? 20), seedN = Number(a[5] ?? 1);
const idle = a[6] === undefined || a[6] === '-' ? -1 : Number(a[6]);
const watch = Number(a[7] ?? 0);
const every = Number(a[8] ?? 30);
botSeed(botSeedFor(seedN));
const rnd = makeRng(seedN);
const world = new World();
for (let i = 0; i < size; i++) world.addCar(0);
if (idle !== 9) for (let i = 0; i < size; i++) world.addCar(1); // idle 9 = nobody on the other side
const order = [0, 1, 2, 3, 4];
const shuffle = (): void => { for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } };
shuffle();
world.kickoff(order);
let wait = 0;
const f = (x: number): string => x.toFixed(1);
for (let tick = 0; tick < to * 120; tick++) {
  for (const car of world.cars) {
    if (car.team === idle) continue;
    Object.assign(car.controls, noControls(), botControls(world, car, car.team === 0 ? sa : sb));
  }
  if (tick >= from * 120 && tick % every === 0) {
    const car = world.cars[watch];
    const c = car.controls;
    const i = botInfo(car)!;
    const p = car.body.pos, b = world.ball.pos;
    console.log(`${(tick / 120).toFixed(2)} car ${f(p.x)},${f(p.y)},${f(p.z)} v ${f(car.forwardSpeed)} yaw ${f(Math.atan2(car.forward.y, car.forward.x))} bst ${f(car.boost)} | ball ${f(b.x)},${f(b.y)},${f(b.z)} v ${f(world.ball.vel.x)},${f(world.ball.vel.y)},${f(world.ball.vel.z)} | k${i.kind} c${i.cls} m${i.mech} T${f((Number(i.T) - tick) / 120)} b ${f(Number(i.bx))},${f(Number(i.by))},${f(Number(i.bz))} d ${f(Number(i.dx))},${f(Number(i.dy))} t ${f(Number(i.tx))},${f(Number(i.ty))} via ${i.via} go ${i.go} | thr ${f(c.throttle)} st ${c.steer.toFixed(2)} ${c.boost ? 'B' : '-'}${c.handbrake ? 'H' : '-'}${c.jump ? 'J' : '-'} p ${f(c.pitch)} ${car.isOnGround ? 'G' : 'A'}`);
  }
  world.step();
  for (const e of world.events) {
    if (e.type === 'goal' && wait === 0) { console.log(`--- goal team ${e.team} at ${(tick / 120).toFixed(2)}`); world.ballGone = true; world.ball.vel = { x: 0, y: 0, z: 0 }; world.ball.angVel = { x: 0, y: 0, z: 0 }; wait = 121; }
    if (e.type === 'ballHit' && tick >= from * 120) console.log(`   hit by car ${e.car} speed ${f(e.speed)} at ${(tick / 120).toFixed(2)}`);
  }
  world.events.length = 0;
  for (const car of world.cars) car.events.length = 0;
  if (wait > 0 && --wait === 0) { shuffle(); world.kickoff(order); }
}
