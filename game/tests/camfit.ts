// Fit the air-camera rule to the reference pitch curve of a held jump.
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
const w = new World(); const car = w.addCar(0); car.place(0, -2000, 17, Math.PI / 2);
w.ball.pos.x = 60; for (let i = 0; i < 120; i++) w.step();
const z: number[] = []; const vz: number[] = []; const gr: boolean[] = [];
for (let i = 0; i < 240; i++) { car.controls.jump = i < 42; w.step(); if (i % 2 === 1) { z.push(car.body.pos.z * 50); vz.push(car.body.vel.z * 50); gr.push(car.isOnGround && !car.isJumping); } }
const ref: [number, number][] = [[0.1, 0.5], [0.2, 2.5], [0.3, 5.5], [0.4, 9.3], [0.5, 12.7], [0.6, 15.0], [0.7, 17.1], [0.8, 18.1], [0.9, 18.6], [1.0, 18.2], [1.1, 17.2], [1.2, 15.3], [1.3, 12.7], [1.4, 9.9], [1.5, 5.9], [1.6, 2.1]];
const D = 270, H = 100, A = -3 * Math.PI / 180;
function run(alphaRest: number, alphaFast: number, fall: number, mode: string): number[] {
  let pitch = A; let Py = -D * Math.cos(A); let Pz = 17 + H - D * Math.sin(A); let g = 1; const out: number[] = [];
  let airPitch = A;
  for (let i = 0; i < z.length; i++) {
    const F = z[i] + H; g = Math.max(0, Math.min(1, g + (gr[i] ? 2 : -fall) / 60));
    const sp = Math.abs(vz[i]);
    const a = Math.min(1, (alphaRest + (alphaFast - alphaRest) * Math.min(1, sp / 2300)));
    const tgt = Math.atan2(F - Pz, -Py);
    if (mode === 'reset' && g >= 1) airPitch = A;
    airPitch += (tgt - airPitch) * a;
    pitch = airPitch * (1 - g) + A * g;
    Py = -D * Math.cos(pitch); Pz = F - D * Math.sin(pitch);
    out.push((pitch - A) * 180 / Math.PI);
  }
  return out;
}
function err(o: number[]): number { let e = 0; for (const [t, p] of ref) e += (o[Math.round(t * 60) - 1] - p) ** 2; return Math.sqrt(e / ref.length); }
let best = { e: 1e9, a: 0, f: 0 };
for (let a = 0.01; a <= 0.6; a += 0.005) for (const f of [1, 2, 3, 4, 6, 8]) { const e = err(run(a, a, f, 'reset')); if (e < best.e) best = { e, a, f }; }
console.log('best constant share per 1/60 s:', best);
const o = run(best.a, best.a, best.f, 'reset');
console.log(ref.map(([t, p]) => `${t}: ref ${p} fit ${o[Math.round(t * 60) - 1].toFixed(1)}`).join('\n'));
const r = run(35 / 60, 10 / 60, 4, 'reset');
console.log('research rule:', ref.map(([t]) => r[Math.round(t * 60) - 1].toFixed(0)).join(' '));
