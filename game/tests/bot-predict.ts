// Checks the ball predictor against the real simulation. Run: node tests/bot-predict.ts
import { World } from '../src/sim/world.ts';
import { makePath, predictBall, PATH_N, PATH_STEP } from '../src/game/bot/predict.ts';

let seed = 12345;
const rnd = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const path = makePath();
let worst = 0;
let sum = 0;
let n = 0;
let time = 0;
const at = [60, 120, 180, 240];
const errAt = [0, 0, 0, 0];
const maxAt = [0, 0, 0, 0];
for (let trial = 0; trial < 300; trial++) {
  const w = new World();
  w.goalsEnabled = false;
  w.ball.pos = { x: (rnd() - 0.5) * 140, y: (rnd() - 0.5) * 180, z: 2 + rnd() * 30 };
  const sp = 10 + rnd() * 80;
  const a = rnd() * Math.PI * 2;
  const e = (rnd() - 0.5) * 2;
  w.ball.vel = { x: Math.cos(a) * Math.cos(e) * sp, y: Math.sin(a) * Math.cos(e) * sp, z: Math.sin(e) * sp };
  w.ball.angVel = { x: (rnd() - 0.5) * 6, y: (rnd() - 0.5) * 6, z: (rnd() - 0.5) * 6 };
  const t0 = performance.now();
  predictBall(w, path);
  time += performance.now() - t0;
  for (let i = 1; i < PATH_N; i++) {
    for (let s = 0; s < PATH_STEP; s++) w.step();
    if (i >= path.n) break;
    const err = Math.hypot(w.ball.pos.x - path.x[i], w.ball.pos.y - path.y[i], w.ball.pos.z - path.z[i]);
    const k = at.indexOf(i);
    if (k >= 0) { errAt[k] += err; maxAt[k] = Math.max(maxAt[k], err); }
    if (i === PATH_N - 1) { worst = Math.max(worst, err); sum += err; n++; }
  }
}
console.log('mean error by second (sim units, 1 = 0.5 m):', errAt.map((x) => (x / 300).toFixed(3)).join(' '));
console.log('max error by second:', maxAt.map((x) => x.toFixed(2)).join(' '));
console.log(`at 4 s: mean ${(sum / n).toFixed(3)} worst ${worst.toFixed(2)}; ${(time / 300 * 1000).toFixed(1)} us per prediction`);
