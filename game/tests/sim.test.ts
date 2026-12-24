// Headless checks of the handling numbers. Run: node tests/sim.test.ts
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
import { arenaDistance } from '../src/sim/arena.ts';
import { len } from '../src/sim/vec.ts';

const cm = (x: number): number => x * K.TO_CM;
let failed = 0;
function check(name: string, value: number, lo: number, hi: number): void {
  const ok = value >= lo && value <= hi && Number.isFinite(value);
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'} ${name}: ${value.toFixed(2)} (want ${lo}..${hi})`);
}
function fresh(): { w: World; car: ReturnType<World['addCar']> } {
  const w = new World();
  const car = w.addCar(0);
  car.place(0, -2000, 17, Math.PI / 2);
  w.ball.pos.x = 3000 * K.CM; // out of the way
  w.ball.pos.y = 3000 * K.CM;
  return { w, car };
}
const run = (w: World, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds * K.TICK_RATE); i++) w.step();
};

// arena sanity
check('arena centre is open', arenaDistance(0, 0, 10), 9.9, 10.1);
check('arena floor is solid', arenaDistance(0, 0, -1), -1.01, -0.99);
check('inside goal is open', arenaDistance(0, K.ARENA.halfY + 5, 3), 2.9, 3.1);
check('beside goal is solid', arenaDistance(K.ARENA.goalHalfW + 5, K.ARENA.halfY + 5, 20), -5.1, -4.9);

// rest height
{
  const { w, car } = fresh();
  run(w, 2);
  check('car rest height (cm)', cm(car.body.pos.z), 16.5, 17.6);
  check('car at rest is still (cm/s)', cm(len(car.body.vel)), 0, 0.5);
  check('ball rest height (cm)', cm(w.ball.pos.z), 92.9, 93.3);
}
// throttle
{
  const { w, car } = fresh();
  car.controls.throttle = 1;
  run(w, 0.5);
  check('speed after 0.5 s throttle (cm/s)', cm(car.forwardSpeed), 600, 760);
  run(w, 4.5);
  check('top speed on throttle (cm/s)', cm(car.forwardSpeed), 1400, 1415);
}
// boost
{
  const { w, car } = fresh();
  car.unlimitedBoost = true;
  car.place(0, -4500, 17, Math.PI / 2);
  car.controls.throttle = 1;
  car.controls.boost = true;
  let t = 0;
  while (cm(car.forwardSpeed) < 2299 && t < 6) { w.step(); t += K.DT; }
  check('time to top speed with boost (s)', t, 1.5, 1.9);
  check('top speed with boost (cm/s)', cm(len(car.body.vel)), 2295, 2300.5);
  check('supersonic flag', car.isSupersonic ? 1 : 0, 1, 1);
}
// braking and coasting
{
  const { w, car } = fresh();
  car.controls.throttle = 1;
  run(w, 3);
  const v0 = cm(car.forwardSpeed);
  car.controls.throttle = -1;
  let t = 0;
  while (car.forwardSpeed > 0 && t < 3) { w.step(); t += K.DT; }
  check('brake deceleration (cm/s2)', v0 / t, 3300, 3700);
  const c2 = fresh();
  c2.car.controls.throttle = 1;
  run(c2.w, 3);
  const v1 = cm(c2.car.forwardSpeed);
  c2.car.controls.throttle = 0;
  run(c2.w, 1);
  check('coast deceleration (cm/s2)', v1 - cm(c2.car.forwardSpeed), 480, 570);
}
// turning
{
  const { w, car } = fresh();
  car.place(0, 0, 17, 0);
  car.controls.throttle = 1;
  run(w, 3);
  car.controls.steer = 1;
  run(w, 2);
  const sp = cm(car.forwardSpeed);
  const yawRate = Math.abs(car.body.angVel.z);
  check('full-lock turn radius at throttle speed (cm)', sp / yawRate, 500, 1100);
  check('turn keeps the car flat (up.z)', car.up.z, 0.99, 1.001);
}
// jumps
{
  const { w, car } = fresh();
  run(w, 0.5);
  car.controls.jump = true;
  let peak = 0;
  for (let i = 0; i < 240; i++) { w.step(); if (i > 30) car.controls.jump = false; peak = Math.max(peak, cm(car.body.pos.z)); }
  check('held single jump peak (cm)', peak, 215, 250);
  check('lands on wheels', car.isOnGround ? 1 : 0, 1, 1);

  const s = fresh();
  run(s.w, 0.5);
  s.car.controls.jump = true;
  s.w.step();
  s.car.controls.jump = false;
  let peak2 = 0;
  for (let i = 0; i < 240; i++) { s.w.step(); peak2 = Math.max(peak2, cm(s.car.body.pos.z)); }
  check('tapped jump peak (cm)', peak2, 70, 130);

  const d = fresh();
  run(d.w, 0.5);
  let peak3 = 0;
  for (let i = 0; i < 360; i++) {
    d.car.controls.jump = i < 24 || (i >= 26 && i < 30);
    d.w.step();
    peak3 = Math.max(peak3, cm(d.car.body.pos.z));
  }
  check('double jump peak (cm)', peak3, 440, 520);
}
// front dodge
{
  const { w, car } = fresh();
  car.controls.throttle = 1;
  run(w, 1);
  const v0 = cm(car.forwardSpeed);
  car.controls.jump = true; w.step(); w.step(); w.step();
  car.controls.jump = false; run(w, 0.1);
  car.controls.pitch = -1; car.controls.jump = true; w.step();
  const v1 = cm(car.forwardSpeed);
  car.controls.jump = false; car.controls.pitch = 0;
  check('front dodge speed gain (cm/s)', v1 - v0, 450, 560);
  run(w, 1.6);
  check('dodge lands upright (up.z)', car.up.z, 0.95, 1.001);
  check('dodge lands on wheels', car.isOnGround ? 1 : 0, 1, 1);
}
// ball drop and bounce
{
  const { w } = fresh();
  w.ball.pos = { x: 0, y: 0, z: 1000 * K.CM };
  w.ball.vel = { x: 0, y: 0, z: -0.0001 };
  let first = 0;
  let peak = 0;
  let bounced = false;
  for (let i = 0; i < 600; i++) {
    const vz = w.ball.vel.z;
    w.step();
    if (!bounced && vz < 0 && w.ball.vel.z > 0) { bounced = true; first = -vz; }
    if (bounced) peak = Math.max(peak, cm(w.ball.pos.z));
    if (bounced && w.ball.vel.z < 0) break;
  }
  check('ball bounce keeps 60% speed', bounced ? 1 : 0, 1, 1);
  check('ball rebound height from 10 m drop (cm)', peak, 400, 440);
  void first;
}
// ball rolls and spins up
{
  const { w } = fresh();
  w.ball.pos = { x: 0, y: 0, z: (K.BALL.radius + K.ARENA.margin) };
  w.ball.vel = { x: 1000 * K.CM, y: 0, z: 0 };
  run(w, 2);
  const v = cm(w.ball.vel.x);
  const surface = v - w.ball.angVel.y * K.BALL.radius * K.TO_CM;
  check('ball still rolling after 2 s (cm/s)', v, 500, 990);
  check('ball rolling without slipping (surface slip cm/s)', Math.abs(surface), 0, 30);
}
// car hits ball
{
  const { w, car } = fresh();
  car.unlimitedBoost = true;
  car.place(0, -3000, 17, Math.PI / 2);
  w.resetBall();
  car.controls.throttle = 1;
  car.controls.boost = true;
  let maxBall = 0;
  for (let i = 0; i < 360; i++) { w.step(); maxBall = Math.max(maxBall, cm(len(w.ball.vel))); }
  check('boosted straight hit sends the ball fast (cm/s)', maxBall, 2500, 4200);
  check('ball went forward', w.ball.pos.y, 0.1, 1e9);
}
// wall driving
{
  const { w, car } = fresh();
  car.unlimitedBoost = true;
  car.place(2000, 0, 17, 0);
  car.controls.throttle = 1;
  car.controls.boost = true;
  let maxZ = 0;
  for (let i = 0; i < 300; i++) { w.step(); maxZ = Math.max(maxZ, cm(car.body.pos.z)); }
  check('drives up the side wall (peak height cm)', maxZ, 800, 2100);
}
// boost pads: a full car leaves them alone, any other car takes them
for (const big of [false, true]) {
  const size = big ? 'big' : 'small';
  const onPad = (boost: number) => {
    const { w, car } = fresh();
    const i = w.pads.findIndex((p) => p.big === big);
    const pad = w.pads[i];
    car.place(cm(pad.x), cm(pad.y), 17, Math.PI / 2);
    car.boost = boost;
    let taken = 0;
    const go = (seconds: number): void => {
      for (let t = 0; t < Math.round(seconds * K.TICK_RATE); t++) {
        w.events.length = 0;
        w.step();
        taken += w.events.filter((e) => e.type === 'pad' && e.pad === i).length;
      }
    };
    return { w, car, pad, go, taken: () => taken };
  };
  const full = onPad(K.BOOST_MAX);
  full.go(1);
  check(`full car: ${size} pad not taken`, full.taken(), 0, 0);
  check(`full car: ${size} pad stays lit`, full.pad.active ? 1 : 0, 1, 1);
  // still on the pad, it uses some boost: now it can have it
  full.car.controls.boost = true;
  full.go(K.DT);
  full.car.controls.boost = false;
  full.go(0.2);
  check(`full car uses some: ${size} pad taken once`, full.taken(), 1, 1);

  const nearly = onPad(99);
  nearly.go(0.1);
  check(`car at 99: ${size} pad taken`, nearly.taken(), 1, 1);
  check(`car at 99: ${size} pad fills it to 100`, nearly.car.boost, 100, 100);

  const low = onPad(10);
  low.go(0.1);
  check(`car at 10: boost after a ${size} pad`, low.car.boost, big ? 100 : 22, big ? 100 : 22);

  const endless = onPad(50);
  endless.car.unlimitedBoost = true;
  endless.car.controls.boost = true;
  endless.go(0.1);
  check(`unlimited boost: ${size} pad not taken`, endless.taken(), 0, 0);

  // a full car on the pad doesn't keep it from a car that needs it, whichever of them comes first in the list
  for (const fullFirst of [true, false]) {
    const two = onPad(fullFirst ? K.BOOST_MAX : 10);
    const other = two.w.addCar(1);
    other.place(cm(two.pad.x) + 100, cm(two.pad.y), 17, Math.PI / 2);
    two.car.place(cm(two.pad.x) - 100, cm(two.pad.y), 17, Math.PI / 2);
    other.boost = fullFirst ? 10 : K.BOOST_MAX;
    two.go(0.1);
    check(`full car ${fullFirst ? 'first' : 'second'}: the other car gets the ${size} pad`, (fullFirst ? other : two.car).boost, big ? 100 : 22, big ? 100 : 22);
  }
}
// determinism
{
  const sig = (): string => {
    const { w, car } = fresh();
    w.resetBall();
    car.place(300, -2500, 17, Math.PI / 2);
    car.unlimitedBoost = true;
    for (let i = 0; i < 1200; i++) {
      car.controls.throttle = 1;
      car.controls.boost = i % 200 < 120;
      car.controls.steer = Math.sin(i * 0.013);
      car.controls.jump = i % 170 < 12;
      car.controls.pitch = Math.cos(i * 0.02);
      w.step();
    }
    return [car.body.pos.x, car.body.pos.y, car.body.pos.z, w.ball.pos.x, w.ball.pos.y, w.ball.pos.z].join(',');
  };
  check('same inputs give the same result', sig() === sig() ? 1 : 0, 1, 1);
}
console.log(failed === 0 ? '\nall passed' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
