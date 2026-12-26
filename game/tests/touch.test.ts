// node tests/touch.test.ts: the phone controls' rules (src/game/touch.ts): the joystick's zones, the drift sides, the
// smooth joystick in the air, and one thumb on two buttons.
import { NEUTRAL_CIRCLE, type Spot, drive, pressedAt, tilt, zoneAt } from '../src/game/touch.ts';

let fails = 0;
const same = (got: unknown, want: unknown, m: string): void => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  console.log(`${a === b ? 'ok  ' : 'FAIL'} ${m}${a === b ? '' : `: got ${a}, want ${b}`}`);
  if (a !== b) fails++;
};

// where each zone is
for (const [x, y, z] of [
  [0, -80, 'drive'], [-60, -80, 'drive'], [60, -80, 'drive'], [0, 70, 'reverse'], [-55, 70, 'reverse'], [55, 70, 'reverse'],
  [-80, 0, 'driftLeft'], [80, 0, 'driftRight'], [0, 0, 'neutral'], [NEUTRAL_CIRCLE - 1, 0, 'neutral'], [NEUTRAL_CIRCLE + 1, 0, 'driftRight'],
  [0, -300, 'drive'], [300, 0, 'driftRight'], [300, -300, 'drive'], [-300, 300, 'reverse'], // a thumb that ran past the edge
] as const) same(zoneAt(x, y), z, `${x}, ${y} is ${z}`);

// drive and reverse are a joystick
const go = (x: number, y: number, gas = 0) => drive(zoneAt(x, y), x, y, gas);
same(go(0, -80), { gas: 1, steer: 0, drift: false }, 'straight up: full gas, no turn');
same(go(5, -80).steer, 0, 'a little crooked still drives straight');
same([go(15, -80).steer, go(30, -80).steer, go(60, -80).steer].map((v, i, a) => v > (a[i - 1] ?? 0)), [true, true, true], 'further sideways turns harder');
same([go(60, -50).gas, go(60, -50).steer, go(-60, -50).steer], [1, 1, -1], 'the hardest turn has full gas');
same([go(60, 60).gas, go(60, 60).steer, go(-60, 60).steer], [-1, 1, -1], '... and full reverse');
same(go(0, -30).gas > 0.3 && go(0, -30).gas < go(0, -45).gas && go(0, -45).gas < 1, true, 'close to the middle is less gas');
for (let a = 0; a < 360; a++) {
  const x = 60 * Math.cos(a * Math.PI / 180), y = 60 * Math.sin(a * Math.PI / 180);
  if (Math.abs(go(x, y).gas) !== 1) same(go(x, y).gas, 'full', `gas at ${a} degrees`);
}
// drifting keeps the gas or the reverse it came from; both sides alike
const slide = (...path: [number, number][]) => path.reduce((d, [x, y]) => go(x, y, d.gas), { gas: 0, steer: 0, drift: false });
const R: [number, number] = [75, 0], L: [number, number] = [-75, 0];
same(slide([60, -60], R), { gas: 1, steer: 1, drift: true }, 'driving right, then the far right: drifts right with gas');
same(slide([60, 60], R), { gas: -1, steer: 1, drift: true }, 'from reverse: drifts right in reverse');
same(slide([-60, -60], L), { gas: 1, steer: -1, drift: true }, 'the left side with gas');
same(slide([-60, 60], L), { gas: -1, steer: -1, drift: true }, 'the left side in reverse');
same(slide([0, 30], L), { gas: -1, steer: -1, drift: true }, 'from a gentle reverse: drifts with all of it');
same(slide([0, 60], [0, 0], L), { gas: 1, steer: -1, drift: true }, 'by way of the circle: uses gas');
same(slide(R), { gas: 1, steer: 1, drift: true }, 'touched first: uses gas');
same(slide([0, -60], [0, 0]), { gas: 0, steer: 0, drift: false }, 'the circle presses nothing');

// in the air
same(tilt(0, 0), { x: 0, y: 0 }, 'a thumb in the middle does not tilt');
same([tilt(200, 0).x, tilt(0, -200).y].map((v) => Math.round(v * 1e6) / 1e6), [1, -1], 'full tilt at the edge');
const half = tilt(40, 0).x, more = tilt(60, 0).x;
same(half > 0.2 && half < more && more < 1, true, 'and smoothly in between');

// the buttons, where they are on the screen
const B: Spot[] = [{ id: 'boost', x: 600, y: 300, r: 40 }, { id: 'jump', x: 690, y: 279, r: 43 }, { id: 'rollLeft', x: 628, y: 222, r: 23 }, { id: 'rollRight', x: 688, y: 205, r: 23 }, { id: 'pause', x: 806, y: 36, r: 22 }];
const at = (x: number, y: number, one: boolean) => pressedAt(B, x, y, one).sort();
for (const b of B) same([at(b.x, b.y, true), at(b.x, b.y, false)], [[b.id], [b.id]], `the middle of ${b.id} is only ${b.id}`);
same(at(643, 290, true), ['boost', 'jump'], 'between Boost and Jump: both');
same(at(643, 290, false).length, 1, '... or one, with the setting off');
same(at(688, 232, true), ['jump', 'rollRight'], 'between Jump and Air Roll Right: both');
same(at(400, 200, true), [], 'the middle of the screen: nothing');

console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
