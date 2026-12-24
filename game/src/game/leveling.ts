// The leveling assist (Settings, Controls): turns a falling car's wheels towards whatever it is about to land on.
//
// It only ever holds the stick for you. The car itself is not changed, so with the assist off everything drives exactly
// as it always did, and online nothing new has to be sent. It lets go at once when you steer, boost or dodge, so it
// never fights an aerial. Ranked leaves it out, so everybody there flies their own car (Game.assistAllowed).

import type { Car, Controls } from '../sim/car.ts';
import { arenaDistance, arenaNormal } from '../sim/arena.ts';
import { cross, dot, len, norm, scale, v3, type V3 } from '../sim/vec.ts';
import * as K from '../sim/consts.ts';

// ---- numbers to change ----
const AHEAD = 1.2; // how many seconds before landing it starts to help
const PULL = 36; // how hard it turns towards level
const CALM = 11; // how much it slows the turn, so the car settles and does not rock

const STEP = 0.05; // seconds between the points looked at along the fall
const NEAR = 60 * K.CM; // this close to a surface counts as landing on it

// Follow the fall ahead, a little at a time, until it meets the floor or a wall: which way does that surface face?
function landing(car: Car): V3 | null {
  const p = car.body.pos, v = car.body.vel, g = car.rules.gravity;
  for (let t = 0; t <= AHEAD; t += STEP) {
    const x = p.x + v.x * t, y = p.y + v.y * t, z = p.z + v.z * t + 0.5 * g * t * t;
    if (arenaDistance(x, y, z) < NEAR) {
      const n = arenaNormal(x, y, z);
      return n.z < -0.3 ? null : n; // (not the ceiling)
    }
  }
  return null;
}

export function levelOut(car: Car, c: Controls): void {
  if (car.isOnGround || car.isDemoed || car.fighter || car.body.vel.z >= 0) return; // only on the way down
  if (c.pitch || c.yaw || c.roll || c.boost || car.isFlipping) return; // the player is flying it
  const target = landing(car);
  if (!target) return;
  const up = car.up, f = car.forward;
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(up, target)))); // how far from level, in radians
  let axis = cross(up, target); // the line to turn around
  axis = len(axis) > 0.05 ? norm(axis) : angle > 1 ? f : v3(); // upside down any way round will do: roll
  const want = scale(axis, angle * PULL);
  const spin = car.body.angVel;
  const stick = (dir: V3, strength: number): number =>
    Math.max(-1, Math.min(1, (dot(want, dir) - CALM * dot(spin, dir)) / (strength * K.CAR_TORQUE_SCALE)));
  c.pitch = stick(scale(car.right, -1), K.AIR_CONTROL_TORQUE.pitch);
  c.roll = stick(scale(f, -1), K.AIR_CONTROL_TORQUE.roll);
}
