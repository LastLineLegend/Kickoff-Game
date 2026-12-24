// How fast can the car get to a point behind it? Compares plain steering with handbrake turns.
// Run: node tests/bot-uturn.ts
import { World } from '../src/sim/world.ts';

function run(v0: number, back: number, side: number, mode: string): string {
  const w = new World();
  const car = w.addCar(0);
  car.place(0, -2000, 17, Math.PI / 2);
  w.ball.pos.x = 70; w.ball.pos.y = 90;
  car.unlimitedBoost = true;
  // get to speed
  for (let i = 0; i < 600 && car.forwardSpeed < v0; i++) { car.controls.throttle = 1; car.controls.boost = v0 > 27; w.step(); }
  car.controls.boost = false;
  const p0 = { ...car.body.pos };
  const tx = p0.x + side, ty = p0.y - back;
  let t = 0;
  let relHb = -1;
  for (let i = 0; i < 600; i++) {
    const p = car.body.pos;
    const f = car.forward, r = car.right;
    const ex = tx - p.x, ey = ty - p.y;
    const d = Math.hypot(ex, ey);
    if (d < 2.5) break;
    const ang = Math.atan2(ex * r.x + ey * r.y, ex * f.x + ey * f.y);
    const c = car.controls;
    const v = car.forwardSpeed;
    c.steer = Math.max(-1, Math.min(1, ang * 3.2));
    c.throttle = 1;
    c.handbrake = false;
    if (mode === 'plain') {
      // nothing more
    } else if (mode === 'slow') {
      if (Math.abs(ang) > 1.2 && v > 14) c.throttle = 0;
    } else if (mode === 'brake') {
      if (Math.abs(ang) > 1.2 && v > 10) c.throttle = -1;
    } else if (mode.startsWith('hb0') || mode.startsWith('hb1')) {
      const until = Number(mode.slice(2)) || 0.6;
      if (Math.abs(ang) > until && (v > 8 || relHb < 0) && Math.hypot(car.body.vel.x, car.body.vel.y) > 6) c.handbrake = true;
      else relHb = i;
    } else if (mode === 'hbA') {
      // brake first, then slide the last of the turn at low speed
      if (Math.abs(ang) > 1.2 && v > 16) c.throttle = -1;
      else if (Math.abs(ang) > 1.0 && v > 6) c.handbrake = true;
    } else if (mode === 'hbB') {
      // slide only at the start of a turn right round, at speed
      if (Math.abs(ang) > 2.2 && v > 18) c.handbrake = true;
      else if (Math.abs(ang) > 1.2 && v > 10) c.throttle = -1;
    } else if (mode === 'hbC') {
      if (Math.abs(ang) > 1.2 && v > 10) { c.throttle = -1; c.handbrake = v < 22; }
    } else if (mode === 'coastbrake') {
      if (Math.abs(ang) > 1.2 && v > 16) c.throttle = -1;
      else if (Math.abs(ang) > 0.9 && v > 10) c.throttle = 0;
    } else if (mode === 'rev') {
      // brake to a stop and reverse while turning (a J-turn without the dodge)
      if (Math.abs(ang) > 1.6) { c.throttle = -1; c.steer = -Math.sign(ang); }
    }
    w.step();
    t += 1 / 120;
  }
  return t.toFixed(2);
}
for (const [back, side] of [[15, 0], [10, 6], [25, 0], [6, 8], [0, 12]]) {
  console.log(`target ${back} behind, ${side} to the side`);
  for (const v0 of [10, 20, 27, 40]) {
    const row = ['slow', 'brake', 'hbA', 'hbB', 'hbC', 'coastbrake', 'rev'].map((m) => `${m} ${run(v0, back, side, m)}`).join('  ');
    console.log(`  v0 ${v0}: ${row}`);
  }
}
