// Stress test: six cars on random inputs for simulated minutes. Nothing may leave the pitch, go NaN or get stuck inside a wall.
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
import { arenaDistance } from '../src/sim/arena.ts';
import { len } from '../src/sim/vec.ts';
let seed = Number(process.argv[2] ?? 1);
const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const minutes = Number(process.argv[3] ?? 10);
const w = new World();
for (let i = 0; i < 6; i++) w.addCar((i % 2) as 0 | 1);
w.kickoff();
let worstCar = 0, worstBall = 0, nan = 0, goals = 0, maxBallSp = 0, demos = 0, deepTicks = 0, upsideDown = 0, t0 = Date.now();
const hold: { c: Record<string, number | boolean>; until: number }[] = w.cars.map(() => ({ c: {}, until: 0 }));
const steps = minutes * 60 * K.TICK_RATE;
for (let i = 0; i < steps; i++) {
  for (const car of w.cars) {
    const h = hold[car.id];
    if (i >= h.until) {
      // chase the ball most of the time so there is real contact
      const b = w.ball.pos, p = car.body.pos, f = car.forward;
      const ang = Math.atan2(f.x * (b.y - p.y) - f.y * (b.x - p.x), f.x * (b.x - p.x) + f.y * (b.y - p.y));
      const chase = rnd() < 0.6;
      h.c = {
        throttle: rnd() < 0.85 ? 1 : rnd() < 0.5 ? -1 : 0, steer: chase ? Math.max(-1, Math.min(1, ang * 3)) : rnd() * 2 - 1,
        pitch: rnd() * 2 - 1, yaw: rnd() * 2 - 1, roll: rnd() < 0.3 ? rnd() * 2 - 1 : 0,
        jump: rnd() < 0.25, boost: rnd() < 0.5, handbrake: rnd() < 0.15,
      };
      h.until = i + 6 + Math.floor(rnd() * 90);
    }
    Object.assign(car.controls, h.c);
    car.unlimitedBoost = true;
  }
  w.step();
  for (const e of w.events) {
    if (e.type === 'goal') { goals++; w.kickoff(); }
    if (e.type === 'demo') demos++;
  }
  w.events.length = 0;
  for (const car of w.cars) {
    car.events.length = 0;
    if (car.isDemoed) continue;
    const p = car.hitboxCenter;
    const d = arenaDistance(p.x, p.y, p.z);
    if (!Number.isFinite(d + p.x + car.body.vel.x + car.body.angVel.x + car.body.quat.w)) nan++;
    if (-d > worstCar) worstCar = -d;
    if (d < -0.3) deepTicks++;
    if (car.up.z < -0.5 && car.body.pos.z < 1.5) upsideDown++;
  }
  const b = w.ball.pos;
  const db = arenaDistance(b.x, b.y, b.z);
  if (!Number.isFinite(db + w.ball.vel.x)) nan++;
  if (K.BALL.radius - db > worstBall) worstBall = K.BALL.radius - db;
  maxBallSp = Math.max(maxBallSp, len(w.ball.vel) * 50);
}
const ms = Date.now() - t0;
console.log(JSON.stringify({ minutes, goals, demos, nan, deepestCarCentreInWallCm: +(worstCar * 50).toFixed(1), ticksCarCentreDeepInWall: deepTicks, ballDeepestCm: +(worstBall * 50).toFixed(1), maxBallSpeed: Math.round(maxBallSp), upsideDownOnGroundShare: +(upsideDown / (steps * 6)).toFixed(3), msPerSimSecond: +(ms / (minutes * 60)).toFixed(2) }));
