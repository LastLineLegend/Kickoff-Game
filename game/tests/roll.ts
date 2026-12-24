import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
const w = new World();
w.ball.pos = { x: 0, y: 0, z: K.BALL.radius + K.ARENA.margin };
w.ball.vel = { x: 1000 * K.CM, y: 0, z: 0 };
for (let i = 0; i <= 480; i++) {
  if (i % 40 === 0 || i < 4) console.log(i, 'vx', (w.ball.vel.x * 50).toFixed(2), 'vz', (w.ball.vel.z * 50).toFixed(3), 'wy', w.ball.angVel.y.toFixed(3), 'surf', ((w.ball.vel.x - w.ball.angVel.y * K.BALL.radius) * 50).toFixed(2), 'z', (w.ball.pos.z * 50).toFixed(3));
  w.step();
}
