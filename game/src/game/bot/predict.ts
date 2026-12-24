// Where the ball will be: a copy of the ball stepped forward on its own (gravity, drag, bounces off the pitch),
// with the same contact rule the simulation uses for a single sphere contact. Cars are not predicted.

import { arenaDistance as pitchDistance } from '../../sim/arena.ts';
import * as K from '../../sim/consts.ts';
import { pullBall, scoredBy } from '../../sim/play.ts';
import type { World } from '../../sim/world.ts';

export const PATH_STEP = 2; // simulation steps per stored sample
export const PATH_DT = PATH_STEP * K.DT;
export const PATH_SECONDS = 4;
export const PATH_N = Math.round(PATH_SECONDS / PATH_DT) + 1;
const PATH_FLOATY = Math.round(8 / PATH_DT) + 1; // Volleyball's ball hangs in the air for longer than that

export type BallPath = {
  tick: number; // world tick of sample 0
  touchTick: number; // the last touch known when this was made
  n: number; // valid samples (the path ends at a goal)
  x: Float64Array; y: Float64Array; z: Float64Array;
  vx: Float64Array; vy: Float64Array; vz: Float64Array;
  goalIndex: number; // sample at which the ball is in a goal, or -1
  goalTeam: 0 | 1; // the team that scores
};

export function makePath(): BallPath {
  const f = (): Float64Array => new Float64Array(PATH_FLOATY);
  return { tick: -1, touchTick: -2, n: 0, x: f(), y: f(), z: f(), vx: f(), vy: f(), vz: f(), goalIndex: -1, goalTeam: 0 };
}

const RANGE = 0.02;
const MU = Math.min(K.BALL.friction, K.ARENA_FRICTION);
const DAMP = Math.pow(1 - K.BALL.drag, K.DT);
const H = 1e-3;

export function predictBall(world: World, out: BallPath): void {
  // this match's own ball and gravity (sim/rules.ts)
  const rules = world.rules;
  const R = rules.ballRadius, MAX = rules.ballMaxSpeed;
  const SKIN = R + K.ARENA.margin;
  const REST = Math.max(rules.ballBounce, K.ARENA_RESTITUTION);
  const G = rules.gravity * K.DT;
  const play = world.rules.mode === 'homing' ? { ...world.play } : world.play; // (a copy: Homing Ball's changes on the way)
  const soccer = rules.mode === 'soccer';
  const arenaDistance = soccer ? pitchDistance : play.ball; // the pitch as this match's mode shapes it
  const at = { x: 0, y: 0, z: 0 }, going = { x: 0, y: 0, z: 0 }; // for the mode's own rules (sim/play.ts)
  const INV_I = 1 / (0.4 * R * R); // per unit mass
  const b = world.ball;
  let px = b.pos.x, py = b.pos.y, pz = b.pos.z;
  let vx = b.vel.x, vy = b.vel.y, vz = b.vel.z;
  let wx = b.angVel.x, wy = b.angVel.y, wz = b.angVel.z;
  out.tick = world.tick;
  out.touchTick = world.ballLastTouch.tick;
  out.goalIndex = -1;
  const dt = K.DT;
  const still = vx === 0 && vy === 0 && vz === 0 && wx === 0 && wy === 0 && wz === 0;
  let i = 0;
  const last = rules.mode === 'volleyball' ? PATH_FLOATY : PATH_N;
  for (; i < last; i++) {
    out.x[i] = px; out.y[i] = py; out.z[i] = pz;
    out.vx[i] = vx; out.vy[i] = vy; out.vz[i] = vz;
    if (still || world.ballGone) continue;
    at.x = px; at.y = py; at.z = pz;
    const team = scoredBy(play, rules, i > 0 ? out.z[i - 1] : pz, at);
    if (team >= 0) {
      out.goalIndex = i;
      out.goalTeam = team as 0 | 1;
      i++;
      break;
    }
    for (let s = 0; s < PATH_STEP; s++) {
      const raw = arenaDistance(px, py, pz);
      const d = raw - SKIN;
      if (d < RANGE) {
        let nx = 0, ny = 0, nz = 1;
        if (raw !== pz) {
          nx = arenaDistance(px + H, py, pz) - arenaDistance(px - H, py, pz);
          ny = arenaDistance(px, py + H, pz) - arenaDistance(px, py - H, pz);
          nz = arenaDistance(px, py, pz + H) - arenaDistance(px, py, pz - H);
          const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
          if (l < 1e-12) { nx = 0; ny = 0; nz = 1; } else { nx /= l; ny /= l; nz /= l; }
        }
        // velocity of the contact point, before this step's forces
        let cx = vx - R * (wy * nz - wz * ny);
        let cy = vy - R * (wz * nx - wx * nz);
        let cz = vz - R * (wx * ny - wy * nx);
        const vn0 = cx * nx + cy * ny + cz * nz;
        const rest = Math.abs(vn0) >= 0.2 ? Math.max(0, -REST * vn0) : 0;
        let tx = cx - nx * vn0, ty = cy - ny * vn0, tz = cz - nz * vn0;
        const tl2 = tx * tx + ty * ty + tz * tz;
        const hasT = tl2 > 1.1920929e-7;
        if (hasT) { const k = 1 / Math.sqrt(tl2); tx *= k; ty *= k; tz *= k; }
        vx *= DAMP; vy *= DAMP; vz = vz * DAMP + G;
        const vn = vx * nx + vy * ny + vz * nz;
        let err = rest - vn;
        if (d > 0) err -= d / dt;
        if (err > 0) {
          vx += nx * err; vy += ny * err; vz += nz * err;
          if (hasT) {
            cx = vx - R * (wy * nz - wz * ny);
            cy = vy - R * (wz * nx - wx * nz);
            cz = vz - R * (wx * ny - wy * nx);
            let jt = -(cx * tx + cy * ty + cz * tz) / 3.5;
            const lim = MU * err;
            if (jt > lim) jt = lim; else if (jt < -lim) jt = -lim;
            vx += tx * jt; vy += ty * jt; vz += tz * jt;
            // spin from the friction impulse at r = -n R
            const k = -R * jt * INV_I;
            wx += (ny * tz - nz * ty) * k;
            wy += (nz * tx - nx * tz) * k;
            wz += (nx * ty - ny * tx) * k;
          }
        }
        if (d < 0) { const push = -d * 0.8; px += nx * push; py += ny * push; pz += nz * push; }
      } else {
        vx *= DAMP; vy *= DAMP; vz = vz * DAMP + G;
      }
      px += vx * dt; py += vy * dt; pz += vz * dt;
      if (!soccer) {
        at.x = px; at.y = py; at.z = pz;
        going.x = vx; going.y = vy; going.z = vz;
        pullBall(play, rules, at, going);
        vx = going.x; vy = going.y; vz = going.z;
      }
      const sp2 = vx * vx + vy * vy + vz * vz;
      if (sp2 > MAX * MAX) { const k = MAX / Math.sqrt(sp2); vx *= k; vy *= k; vz *= k; }
      const w2 = wx * wx + wy * wy + wz * wz;
      if (w2 > K.BALL.maxAngSpeed * K.BALL.maxAngSpeed) { const k = K.BALL.maxAngSpeed / Math.sqrt(w2); wx *= k; wy *= k; wz *= k; }
    }
  }
  out.n = i;
  // after a goal the rest of the path stays at the last sample
  for (let j = i; j < PATH_N; j++) {
    out.x[j] = out.x[i - 1]; out.y[j] = out.y[i - 1]; out.z[j] = out.z[i - 1];
    out.vx[j] = 0; out.vy[j] = 0; out.vz[j] = 0;
  }
}
