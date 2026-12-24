// Shooting drill: a still or rolling ball up the pitch, the car somewhere behind it, nobody else about.
// How far off the wanted line the first touch sends it, and how often the move ends in a goal.
// Run: node tests/bot-shoot.ts [trials] [rolling 0|1]
import { noControls } from '../src/sim/car.ts';
import { World } from '../src/sim/world.ts';
import { botControls, botInfo, botSeed } from '../src/game/bot.ts';
import { makeRng } from './bot-harness.ts';

const trials = Number(process.argv[2] ?? 150);
const rolling = process.argv[3] === '1';
for (const sk of [0.3, 0.6, 0.9]) {
  const rnd = makeRng(77);
  const errs: number[] = [];
  let goals = 0, tGoal = 0, tTouch = 0, touched = 0, firstTouchGoals = 0;
  for (let k = 0; k < trials; k++) {
    botSeed(1000 + k);
    const world = new World();
    const car = world.addCar(0);
    const bx = (rnd() - 0.5) * 110, by = 10 + rnd() * 65;
    const a = Math.PI * (1.15 + rnd() * 0.7); // the car starts somewhere behind the ball
    const r = 30 + rnd() * 25;
    const cx = Math.max(-74, Math.min(74, bx + Math.cos(a) * r)), cy = by + Math.sin(a) * r;
    car.place(cx * 50, cy * 50, 17, rnd() * Math.PI * 2);
    car.boost = 50;
    world.ball.pos = { x: bx, y: by, z: 1.863 };
    world.ball.vel = rolling ? { x: (rnd() - 0.5) * 30, y: (rnd() - 0.5) * 30, z: 0 } : { x: 0, y: 0.001, z: 0 };
    let first = -1, want = { x: 0, y: 1 }, done = false, touches = 0, lastHit = -100;
    for (let tick = 0; tick < 12 * 120 && !done; tick++) {
      Object.assign(car.controls, noControls(), botControls(world, car, sk));
      const i = botInfo(car)!;
      const d = { x: Number(i.dx), y: Number(i.dy) };
      world.step();
      if (car.lastBallHitTick > lastHit + 20) touches++;
      lastHit = Math.max(lastHit, car.lastBallHitTick);
      if (first < 0 && car.lastBallHitTick >= 0 && car.lastBallHitTick <= tick) { first = tick; want = d; }
      if (first >= 0 && tick === first + 12) {
        const v = world.ball.vel;
        errs.push(Math.abs(Math.atan2(want.x * v.y - want.y * v.x, want.x * v.x + want.y * v.y)));
      }
      for (const e of world.events) if (e.type === 'goal') { done = true; if (e.team === 0) { goals++; tGoal += tick / 120; if (touches <= 1) firstTouchGoals++; } }
      world.events.length = 0; car.events.length = 0;
    }
    if (first >= 0) { touched++; tTouch += first / 120; }
  }
  errs.sort((p, q) => p - q);
  const q = (f: number): string => ((errs[Math.floor(errs.length * f)] ?? 0) * 57.3).toFixed(0);
  console.log(`skill ${sk}: first touch after ${(tTouch / Math.max(1, touched)).toFixed(1)} s, off the wanted line by ${q(0.5)} deg (median), ${q(0.75)} (75%), ${q(0.9)} (90%); goal within 12 s in ${((goals / trials) * 100).toFixed(0)}% (${((firstTouchGoals / trials) * 100).toFixed(0)}% with one touch), after ${(tGoal / Math.max(1, goals)).toFixed(1)} s`);
}
