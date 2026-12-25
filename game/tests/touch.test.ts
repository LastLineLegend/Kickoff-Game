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
  [0, -80, 'drive'], [-60, -80, 'driveLeft'], [60, -80, 'driveRight'], [0, 70, 'reverse'], [-55, 70, 'reverseLeft'], [55, 70, 'reverseRight'],
  [-80, 0, 'driftLeft'], [80, 0, 'driftRight'], [0, 0, 'neutral'], [NEUTRAL_CIRCLE - 1, 0, 'neutral'], [NEUTRAL_CIRCLE + 1, 0, 'driftRight'],
  [0, -300, 'drive'], [300, 0, 'driftRight'], [300, -300, 'driveRight'], [-300, 300, 'reverseLeft'], // a thumb that ran past the edge
] as const) same(zoneAt(x, y), z, `${x}, ${y} is ${z}`);

// turning always has gas or reverse
for (const z of ['driveLeft', 'driveRight', 'reverseLeft', 'reverseRight', 'driftLeft', 'driftRight'] as const) {
  const d = drive(z, 0);
  same(d.gas !== 0 && d.steer === (z.endsWith('Left') ? -1 : 1), true, `${z} turns its way and moves`);
}
// drifting keeps the gas or the reverse it came from; both sides alike
const slide = (...path: Parameters<typeof drive>[0][]) => path.reduce((d, z) => drive(z, d.gas), { gas: 0, steer: 0, drift: false });
same(slide('driveRight', 'driftRight'), { gas: 1, steer: 1, drift: true }, 'drive right, then the far right: drifts right with gas');
same(slide('reverseRight', 'driftRight'), { gas: -1, steer: 1, drift: true }, 'from reverse: drifts right in reverse');
same(slide('driveLeft', 'driftLeft'), { gas: 1, steer: -1, drift: true }, 'the left side with gas');
same(slide('reverseLeft', 'driftLeft'), { gas: -1, steer: -1, drift: true }, 'the left side in reverse');
same(slide('reverse', 'neutral', 'driftLeft'), { gas: 1, steer: -1, drift: true }, 'by way of the circle: uses gas');
same(slide('driftRight'), { gas: 1, steer: 1, drift: true }, 'touched first: uses gas');
same(slide('drive', 'neutral'), { gas: 0, steer: 0, drift: false }, 'the circle presses nothing');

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
