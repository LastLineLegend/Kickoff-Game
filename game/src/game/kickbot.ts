// The computer's air kicks (Fantasy mode): in the air with the ball about to be in reach of a leg, it picks the kick that
// sends the ball nearest to the other goal, strikes the pose and lets go.
import type { Car } from '../sim/car.ts';
import * as K from '../sim/consts.ts';
import { BLOCK, POSE_MIN, kickDir } from '../sim/fighter.ts';
import type { World } from '../sim/world.ts';
import { add, dot, m3TMulV, norm, scale, sub, v3 } from '../sim/vec.ts';

export function botKick(world: World, car: Car, kicks = true): number {
  const f = car.fighter;
  if (!f || car.isOnGround || world.ballGone) return 0;
  if (f.phase === 1) return f.time < (f.kick === BLOCK ? 0.45 : POSE_MIN) ? f.kick : 0; // posed: let go
  if (f.phase !== 0) return 0;
  // where the ball will be against him as the leg comes round
  const ahead = POSE_MIN + 0.07;
  const rel = add(sub(world.ball.pos, car.body.pos), scale(sub(world.ball.vel, car.body.vel), ahead));
  const at = scale(m3TMulV(car.body.rot, rel), K.TO_CM); // cm: forward, right, up
  const up = car.team === 0 ? 1 : -1;
  // a ball on its way to his own goal, and no kick for it: he gets in its way
  const save = world.ball.vel.y * up < -700 * K.CM && Math.hypot(at.x - 8, at.y, at.z - 52) < 190 ? BLOCK : 0;
  if (at.x < 45 || Math.hypot(at.x - 70, at.y, at.z - 35) > 135) return save;
  const goal = norm(sub(v3(0, up * K.ARENA.halfY, 3), world.ball.pos));
  if (!kicks) return save;
  let best = save, score = 0.3;
  for (const k of [1, 2, 3, 4]) {
    const s = dot(kickDir(car, k), goal);
    if (s > score) { score = s; best = k; }
  }
  return best;
}
