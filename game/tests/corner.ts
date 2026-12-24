// Corners: the wall outline is side wall, arc, 45 degree wall, arc, end wall. Checks the shape, then that a car can
// ride the wall right round a corner without leaving it and a ball rolled along the wall follows the curve.
import * as K from '../src/sim/consts.ts';
import { CORNER_ARCS, arenaDistance, arenaNormal } from '../src/sim/arena.ts';
import { World } from '../src/sim/world.ts';
import { quatFromAxisAngle, quatMul, len } from '../src/sim/vec.ts';

const cm = (x: number): number => Math.round(x * 50);
let failed = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  console.log(ok ? 'pass' : 'FAIL', name, detail);
  if (!ok) failed++;
};

{ // the outline at mid height: walk along it and look at how the wall's facing turns
  const A = K.ARENA, z = 1000 * K.CM;
  let worst = 0, prev = -1, maxTurn = 0;
  // sample the zero surface by marching outwards from points inside
  const pts: { x: number; y: number; ang: number }[] = [];
  for (let i = 0; i <= 600; i++) {
    const t = (i / 600) * (Math.PI / 2);
    const ox = 2400 * K.CM, oy = 3400 * K.CM; // a point well inside the corner
    const dx = Math.cos(t), dy = Math.sin(t);
    let s = 0;
    for (let k = 0; k < 80; k++) s += arenaDistance(ox + dx * s, oy + dy * s, z);
    const x = ox + dx * s, y = oy + dy * s;
    const n = arenaNormal(x - dx * 0.01, y - dy * 0.01, z);
    const ang = (Math.atan2(-n.y, -n.x) * 180) / Math.PI; // which way the wall faces outwards: 0 side wall .. 90 end wall
    if (prev >= 0) maxTurn = Math.max(maxTurn, Math.abs(ang - prev));
    prev = ang;
    worst = Math.max(worst, Math.abs(arenaDistance(x, y, z)));
    pts.push({ x, y, ang });
  }
  check('outline found everywhere', worst < 1e-3, `(worst miss ${worst.toExponential(1)})`);
  check('wall facing turns smoothly, no crease', maxTurn < 1.5, `(largest step ${maxTurn.toFixed(2)} deg between samples)`);
  const flat = pts.filter((p) => Math.abs(p.ang - 45) < 0.01);
  const flatLen = flat.length ? Math.hypot(flat[flat.length - 1].x - flat[0].x, flat[flat.length - 1].y - flat[0].y) * 50 : 0;
  check('45 degree wall between the arcs is about 9 m', flatLen > 820 && flatLen < 960, `(${flatLen.toFixed(0)} cm)`);
  check('side wall ends where the arc starts', Math.abs(cm(CORNER_ARCS.sideY) - (cm(A.halfY - A.cornerCut) - 358)) <= 2, `(|y| ${cm(CORNER_ARCS.sideY)})`);
}

{ // ride the side wall, on the wall, round the corner onto the end wall
  const w = new World();
  const car = w.addCar(0);
  w.ballGone = true;
  car.unlimitedBoost = true;
  const A = K.ARENA;
  // on the +x wall at mid height, nose towards +y
  car.place(cm(A.halfX) - 17, 0, 1000, Math.PI / 2);
  car.body.setRotation(quatMul(quatFromAxisAngle({ x: 0, y: 1, z: 0 }, -Math.PI / 2), car.body.quat));
  car.body.vel = { x: 0, y: 1400 * K.CM, z: 0 };
  let off = 0, maxGap = 0, minSpeed = 1e9, reached = false, maxAng = 0;
  for (let i = 0; i < 120 * 6; i++) {
    car.controls.throttle = 1;
    // hold height: steer gently to keep the nose level
    // on this wall the car's right points down: steer right when the nose climbs or the car is above its line
    car.controls.steer = Math.max(-1, Math.min(1, car.forward.z * 3 + (car.body.pos.z - 1000 * K.CM) * 0.15));
    w.step();
    if (i > 20) {
      if (!car.isOnGround) off++;
      maxGap = Math.max(maxGap, arenaDistance(car.body.pos.x, car.body.pos.y, car.body.pos.z));
      minSpeed = Math.min(minSpeed, len(car.body.vel));
      maxAng = Math.max(maxAng, len(car.body.angVel));
    }
    if (car.body.pos.y > A.halfY - 60 * K.CM && Math.abs(car.body.pos.x) < A.halfX - A.cornerCut - 500 * K.CM) { reached = true; break; }
  }
  check('car rides the wall round the corner onto the end wall', reached, `(pos ${cm(car.body.pos.x)} ${cm(car.body.pos.y)} ${cm(car.body.pos.z)})`);
  check('wheels never leave the wall on the way', off === 0, `(${off} steps off)`);
  check('keeps its speed', minSpeed * 50 > 1200, `(slowest ${(minSpeed * 50).toFixed(0)} cm/s)`);
  check('turns at a steady rate, no jolt', maxAng < 3.2, `(peak spin ${maxAng.toFixed(2)} rad/s)`);
}

{ // a ball rolled along the floor at the foot of the side wall follows the corner round
  const w = new World();
  w.goalsEnabled = false;
  const A = K.ARENA;
  w.resetBall();
  w.ball.pos = { x: A.halfX - 200 * K.CM, y: 1500 * K.CM, z: 140 * K.CM };
  w.ball.vel = { x: 600 * K.CM, y: 2600 * K.CM, z: 0 };
  let maxJolt = 0, prevV = { ...w.ball.vel }, turned = false;
  for (let i = 0; i < 120 * 4; i++) {
    w.step();
    const v = w.ball.vel;
    if (i > 60) maxJolt = Math.max(maxJolt, Math.hypot(v.x - prevV.x, v.y - prevV.y, v.z - prevV.z) * 50);
    prevV = { ...v };
    if (v.x < -800 * K.CM && w.ball.pos.y > A.halfY - 900 * K.CM) turned = true;
  }
  check('ball rolled into the corner comes out along the end wall', turned, `(pos ${cm(w.ball.pos.x)} ${cm(w.ball.pos.y)} vel ${cm(w.ball.vel.x)} ${cm(w.ball.vel.y)})`);
  check('no single hard bounce in the corner', maxJolt < 400, `(largest change in one step ${maxJolt.toFixed(0)} cm/s)`);
}

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
