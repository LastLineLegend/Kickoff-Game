// What the car can do in a straight line and in a turn, as small tables built once from the tuning.
// Everything here is in simulation units (0.5 m) and seconds.

import * as K from '../../sim/consts.ts';
import { curve } from '../../sim/vec.ts';

const V_STEP = 2;
const V_N = Math.floor(K.CAR_MAX_SPEED / V_STEP) + 2;
const T_STEP = 0.1;
const T_N = 51;
const distNB = new Float32Array(V_N * T_N);
const velNB = new Float32Array(V_N * T_N);
const distB = new Float32Array(V_N * T_N);
const velB = new Float32Array(V_N * T_N);

function build(boost: boolean, dist: Float32Array, vel: Float32Array): void {
  const sub = 12;
  const dt = T_STEP / sub;
  const throttle = 4 * (K.THROTTLE_TORQUE / K.CAR_MASS);
  for (let vi = 0; vi < V_N; vi++) {
    let v = Math.min(vi * V_STEP, K.CAR_MAX_SPEED);
    let d = 0;
    for (let ti = 0; ti < T_N; ti++) {
      dist[vi * T_N + ti] = d;
      vel[vi * T_N + ti] = v;
      for (let s = 0; s < sub; s++) {
        const a = throttle * curve(K.DRIVE_SPEED_TORQUE_FACTOR, v * K.TO_CM) + (boost ? K.BOOST_ACCEL_GROUND : 0);
        v = Math.min(v + a * dt, K.CAR_MAX_SPEED);
        d += v * dt;
      }
    }
  }
}
build(false, distNB, velNB);
build(true, distB, velB);

function look(table: Float32Array, v: number, t: number): number {
  let fv = v / V_STEP;
  if (fv < 0) fv = 0; else if (fv > V_N - 1.001) fv = V_N - 1.001;
  let ft = t / T_STEP;
  if (ft < 0) ft = 0; else if (ft > T_N - 1.001) ft = T_N - 1.001;
  const vi = fv | 0, ti = ft | 0;
  const av = fv - vi, at = ft - ti;
  const i = vi * T_N + ti;
  const a = table[i] + (table[i + 1] - table[i]) * at;
  const b = table[i + T_N] + (table[i + T_N + 1] - table[i + T_N]) * at;
  return a + (b - a) * av;
}

// The furthest a car going v0 can drive in t seconds, flat out, with boost for the first boostTime seconds.
export function maxDist(v0: number, t: number, boostTime: number): number {
  if (t <= 0) return 0;
  if (boostTime < 0.05) return look(distNB, v0, t);
  if (boostTime >= t) return look(distB, v0, t);
  return look(distB, v0, boostTime) + look(distNB, look(velB, v0, boostTime), t - boostTime);
}

// Measured on this handling (tests/bot-calib.ts): the tightest steady turn at each speed.
const RADIUS: [number, number][] = [[0, 3.2], [5, 3.8], [10, 5.0], [15, 6.3], [20, 8.6], [25, 10.6], [28, 12.2], [35, 16], [46, 23]];
export function turnRadius(v: number): number {
  return curve(RADIUS, v < 0 ? -v : v);
}

// The fastest speed whose tightest turn still fits this radius.
const SPEED_FOR: [number, number][] = RADIUS.map(([v, r]) => [r, v]);
export function speedForRadius(r: number): number {
  return curve(SPEED_FOR, r);
}

// Seconds from pressing jump (held) until the car has risen this far, on the way up.
const RISE_1: [number, number][] = [
  [0, 0], [0.3, 0.05], [0.64, 0.1], [1.02, 0.15], [1.43, 0.2], [1.85, 0.25], [2.23, 0.3], [2.58, 0.35], [2.9, 0.4],
  [3.18, 0.45], [3.44, 0.5], [3.66, 0.55], [3.84, 0.6], [4.0, 0.65], [4.12, 0.7], [4.21, 0.75],
];
// The same with the second jump pressed as soon as the first ends.
const RISE_2: [number, number][] = [
  [0, 0], [0.64, 0.1], [1.43, 0.2], [2.67, 0.3], [3.92, 0.4], [5.04, 0.5], [6.03, 0.6], [6.89, 0.7], [7.62, 0.8],
  [8.22, 0.9], [8.7, 1.0], [9.04, 1.1],
];
// The same jumps under another gravity (sim/rules.ts): after t seconds the car is half the difference times t squared
// higher (or lower), so every row moves by that much. The table ends where the car stops rising.
export type Jumps = { gravity: number; jumpTime: (rise: number) => number; doubleJumpTime: (rise: number) => number; reach: number; doubleReach: number };
function under(gravity: number, table: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [rise, t] of table) {
    const z = rise + 0.5 * (gravity - K.GRAVITY_Z) * t * t;
    if (out.length && z <= out[out.length - 1][0]) break;
    out.push([z, t]);
  }
  return out;
}
const jumpsMade = new Map<number, Jumps>();
export function jumpsFor(gravity: number): Jumps {
  let j = jumpsMade.get(gravity);
  if (!j) {
    const one = under(gravity, RISE_1), two = under(gravity, RISE_2);
    // (a little short of the very top, where there is no time to spare)
    j = {
      gravity, jumpTime: (rise) => curve(one, rise), doubleJumpTime: (rise) => curve(two, rise),
      reach: gravity === K.GRAVITY_Z ? 4.1 : one[one.length - 1][0] - 0.11, doubleReach: gravity === K.GRAVITY_Z ? 8.9 : two[two.length - 1][0] - 0.14,
    };
    jumpsMade.set(gravity, j);
  }
  return j;
}
