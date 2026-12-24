// Flip reset check: a car that has used its flip touches the ball with all four wheels in the air, and gets the flip
// back (three are not enough, as in the reference).
// node --experimental-strip-types tests/flipreset.ts
import { noControls } from '../src/sim/car.ts';
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
import type { V3 } from '../src/sim/vec.ts';

const U = K.TO_CM;
type Q = { x: number; y: number; z: number; w: number };
const qAbout = (a: V3, ang: number): Q => ({ x: a.x * Math.sin(ang / 2), y: a.y * Math.sin(ang / 2), z: a.z * Math.sin(ang / 2), w: Math.cos(ang / 2) });
const qMul = (a: Q, b: Q): Q => ({
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
});

type Case = { name: string; roll: number; pitch?: number; nose?: boolean; offset: (up: V3) => V3; carVel: V3; expect: boolean };
const cases: Case[] = [
  { name: 'upright on top of the ball, falling with it', roll: 0, offset: (u) => u, carVel: { x: 0, y: 0, z: -1 }, expect: true },
  { name: 'upside down under the ball, rising into it', roll: Math.PI, offset: (u) => u, carVel: { x: 0, y: 0, z: 6 }, expect: true },
  { name: 'on its side beside the ball, moving into it', roll: Math.PI / 2, offset: (u) => u, carVel: { x: 6, y: 0, z: 0 }, expect: true },
  { name: 'upright on top, tipped so one wheel hangs off', roll: 0.9, offset: (u) => ({ x: u.x, y: u.y + 0.55, z: u.z }), carVel: { x: 0, y: 0, z: -1 }, expect: false },
  { name: 'nose first into the ball (no wheels)', roll: 0, nose: true, offset: (u) => u, carVel: { x: 0, y: 0, z: 0 }, expect: false },
];
let fails = 0;
for (const cs of cases) {
  const w = new World();
  const car = w.addCar(0);
  w.ball.pos = { x: 0, y: 0, z: 1000 / U };
  w.ball.vel = { x: 0, y: 0, z: 0 };
  w.ball.angVel = { x: 0, y: 0, z: 0 };
  car.place(0, 0, 0, 0);
  let q = qMul(qAbout(car.forward, cs.roll), car.body.quat);
  if (cs.pitch) q = qMul(qAbout(car.right, cs.pitch), q);
  car.body.setRotation(q);
  const up = car.up;
  // wheels about 40 cm off the ball's surface along the car's up axis
  const d = (K.BALL.radius * U + 60) / U;
  const f = car.forward;
  const o = cs.nose ? { x: -f.x, y: -f.y, z: -f.z } : cs.offset(up);
  car.body.pos = { x: w.ball.pos.x + o.x * d, y: w.ball.pos.y + o.y * d, z: w.ball.pos.z + o.z * d };
  car.body.vel = { x: -o.x * 10, y: -o.y * 10, z: cs.carVel.z === -1 ? -1 : -o.z * 10 }; // 500 cm/s into the ball (it floats until touched, as at kickoff)
  car.body.angVel = { x: 0, y: 0, z: 0 };
  car.isOnGround = false; car.hasJumped = true; car.hasDoubleJumped = false; car.hasFlipped = true;
  let reset = false, maxWheels = 0, touchedBall = false, wheelsAtReset = 0;
  for (let i = 0; i < 90; i++) {
    car.controls = { ...noControls() };
    w.step();
    const n = car.wheelsWithContact.filter(Boolean).length;
    maxWheels = Math.max(maxWheels, n);
    if (!car.hasFlipped && !reset) { reset = true; wheelsAtReset = n; }
    if (Math.hypot(car.body.pos.x - w.ball.pos.x, car.body.pos.y - w.ball.pos.y, car.body.pos.z - w.ball.pos.z) * U < 200) touchedBall = true;
  }
  // then away from the ball: can it dodge?
  let dodged = false;
  if (reset) {
    for (let i = 0; i < 48; i++) { car.controls = { ...noControls() }; w.step(); } // 0.4 s later, still in the air
    const airborne = !car.isOnGround;
    car.controls = { ...noControls(), jump: true, pitch: -1 }; w.step();
    dodged = car.isFlipping && airborne;
  }
  const ok = reset === cs.expect && (!reset || wheelsAtReset === 4);
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${cs.name}: flip back ${reset}${reset ? ` with ${wheelsAtReset} wheels on the ball` : ''} (most wheels touching ${maxWheels})${reset ? `, dodge 0.4 s later ${dodged}` : ''}`);
}
process.exit(fails ? 1 : 0);
