// Edge cases: recovery from the roof and the side, goal interior, ceiling drop, posts and crossbar.
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
import { quatFromAxisAngle, quatMul, quatFromYawPitchRoll, len } from '../src/sim/vec.ts';
const cm = (x: number): number => Math.round(x * 50);
function mk(): { w: World; car: ReturnType<World['addCar']> } { const w = new World(); const car = w.addCar(0); w.ballGone = true; return { w, car }; }
{ // on the roof, press jump
  const { w, car } = mk(); car.place(0, 0, 60, 0);
  car.body.setRotation(quatMul(quatFromAxisAngle({ x: 1, y: 0, z: 0 }, Math.PI), car.body.quat));
  for (let i = 0; i < 120; i++) w.step();
  console.log('on roof: up.z', car.up.z.toFixed(2), 'z', cm(car.body.pos.z), 'still', cm(len(car.body.vel)));
  for (let i = 0; i < 300; i++) { car.controls.jump = i > 10 && i < 20; w.step(); }
  console.log('  after jump: up.z', car.up.z.toFixed(2), 'onGround', car.isOnGround, 'z', cm(car.body.pos.z));
}
{ // on its side, throttle
  const { w, car } = mk(); car.place(0, 0, 80, 0);
  car.body.setRotation(quatMul(quatFromAxisAngle({ x: 1, y: 0, z: 0 }, Math.PI / 2), car.body.quat));
  for (let i = 0; i < 120; i++) w.step();
  console.log('on side: up.z', car.up.z.toFixed(2));
  for (let i = 0; i < 240; i++) { car.controls.throttle = 1; w.step(); }
  console.log('  after throttle: up.z', car.up.z.toFixed(2), 'onGround', car.isOnGround);
}
{ // drive into the goal and up its back wall
  const { w, car } = mk(); car.place(0, 4000, 17, Math.PI / 2); car.unlimitedBoost = true;
  let maxZ = 0, maxY = 0;
  for (let i = 0; i < 360; i++) { car.controls.throttle = 1; car.controls.boost = i < 120; w.step(); maxZ = Math.max(maxZ, car.body.pos.z); maxY = Math.max(maxY, car.body.pos.y); }
  console.log('into goal: reached y', cm(maxY), '(back wall at', cm(K.ARENA.halfY + K.ARENA.goalDepth), ') peak z', cm(maxZ), 'final up.z', car.up.z.toFixed(2), 'pos', cm(car.body.pos.x), cm(car.body.pos.y), cm(car.body.pos.z));
}
{ // drop from the ceiling upside down, no input, then recover with air roll
  const { w, car } = mk(); car.place(0, 0, 1900, 0);
  car.body.setRotation(quatMul(quatFromAxisAngle({ x: 1, y: 0, z: 0 }, Math.PI), car.body.quat));
  let t = 0;
  for (let i = 0; i < 600; i++) { car.controls.roll = car.up.z < 0.9 ? 1 : 0; w.step(); if (car.isOnGround && !t) t = i / 120; }
  console.log('ceiling drop with air roll: landed on wheels at', t.toFixed(2), 's, up.z', car.up.z.toFixed(2));
}
{ // ball against post and crossbar
  const w = new World();
  for (const [name, x, z] of [['post', 900, 300], ['crossbar', 0, 640], ['top corner', 900, 640]] as const) {
    w.resetBall(); w.ball.pos = { x: x * K.CM, y: 4000 * K.CM, z: z * K.CM }; w.ball.vel = { x: 0, y: 3000 * K.CM, z: 0 };
    let goal = false, minVy = 1e9;
    for (let i = 0; i < 240; i++) { w.step(); for (const e of w.events) if (e.type === 'goal') goal = true; w.events.length = 0; minVy = Math.min(minVy, w.ball.vel.y); }
    console.log('ball at', name, '-> goal', goal, 'rebound vy', cm(minVy), 'end pos', cm(w.ball.pos.x), cm(w.ball.pos.y), cm(w.ball.pos.z));
  }
}
void quatFromYawPitchRoll;
