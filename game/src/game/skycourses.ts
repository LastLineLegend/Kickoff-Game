// Sky Courses: long flights through empty space. No pitch, no walls: a box the size of the car, a ramp to jump off, and
// rings to fly through for a minute or more.
//
// A course is written the way you would steer a turtle in Python: a list of steps, and a ring at the end of each one.
//   [metres, left, climb]
//   metres: how far to the next ring
//   left:   how many degrees to turn left on the way (below zero: right)
//   climb:  how steeply to go up, in degrees (below zero: down)
// To change a course, change its numbers. To add one, copy a block. tests/sky.test.ts flies every course and says how
// long it took, so run it after a change: node tests/sky.test.ts

import type { GameMap, Piece } from './maps.ts';

export type Sky = { about: string; high: number }; // high: how far up the start box's top is (metres)

type Step = [metres: number, left: number, climb: number];
const many = (n: number, ...steps: Step[]): Step[] => Array.from({ length: n }, () => steps).flat(); // the same steps, n times

// ---- the start ----
// [length, width, height] in metres. The car is 1.2 long and 0.9 wide.
const BOX: [number, number, number] = [1.7, 1.3, 0.5];
const RAMP: [number, number, number] = [13, 2.6, 4.2];
const LOWEST = 80; // how far up the lowest ring is: well clear of the pitch, which is still there, hidden, far below

const DEG = Math.PI / 180;
function course(id: string, title: string, about: string, radius: number, steps: Step[]): GameMap {
  // the start box is at 0, 0 and looks along +y; heights are moved up at the end
  let x = 0, y = BOX[0] / 2 + RAMP[0], z = RAMP[2], heading = 90;
  const start: Piece[] = [
    { kind: 'block', x: 0, y: 0, z: -BOX[2], turn: 90, size: 0, dims: BOX },
    { kind: 'ramp', x: 0, y: (BOX[0] + RAMP[0]) / 2, z: 0, turn: 90, size: 0, dims: RAMP },
  ];
  const rings = steps.map(([metres, left, climb], i): Piece => {
    const way = (heading - left / 2) * DEG, up = climb * DEG; // (+x is on the car's left when it looks along +y)
    x += Math.cos(way) * Math.cos(up) * metres;
    y += Math.sin(way) * Math.cos(up) * metres;
    z += Math.sin(up) * metres;
    heading -= left;
    // it faces the way you fly through it: halfway between this climb and the next one
    return { kind: 'ring', x, y, z, turn: heading, tilt: (climb + (steps[i + 1]?.[2] ?? climb)) / 2, size: 2, dims: [radius, radius, radius] };
  });
  const lift = LOWEST - Math.min(...rings.map((r) => r.z), 0);
  const pieces = [...start, ...rings].map((p) => ({ ...p, z: p.z + lift }));
  return {
    id: `sky-${id}`, title, sky: { about, high: lift },
    map: { name: 'Sky Course', goal: 'rings', time: 0, boost: 'unlimited', car: { x: 0, y: 0, turn: 90 }, ball: { x: 0, y: 0, z: 0, turn: 90, speed: 0, lift: 0 }, pieces },
  };
}

export const SKY_COURSES: GameMap[] = [
  // the kindest one: big rings and slow, wide bends
  course('stargazer', 'Stargazer', 'Wide and gentle', 6, [
    [30, 0, 15], [38, 0, 10], [40, 12, 5], [40, 15, 0], [40, 15, 0], [40, 0, 8], [40, -12, 8], [40, -18, 0], [40, -18, -6], [40, -12, -6],
    [40, 0, 0], [40, 15, 6], [40, 18, 6], [40, 18, 0], [40, 10, -8], [40, 0, -8], [40, -10, 0], [40, -18, 6], [40, -18, 6], [40, -10, 0],
    [40, 0, -5], [40, 12, 0], [40, 12, 8], [40, 0, 8], [40, 0, 0], [40, 0, 0],
  ]),
  // left, right, left, right
  course('snake', 'Space Snake', 'Left, right, left, right', 5.5, [
    [30, 0, 15], [38, 0, 8], [38, 18, 0], ...many(4, [38, 24, 4], [38, 24, 0], [38, -24, -4], [38, -24, 0], [38, -24, 4], [38, 24, 0]), [38, 0, 0],
  ]),
  // up round a tower that isn't there, then back down the other way
  course('corkscrew', 'Corkscrew', 'Climb round and round', 5.5, [
    [30, 0, 15], [38, 12, 12], ...many(14, [36, 26, 16]), [36, 0, 0], ...many(12, [38, -26, -12]), [38, 0, 0],
  ]),
  // climb high, drop, and swoop out at the bottom
  course('big-drop', 'Big Drop', 'Climb high, then dive', 5.5, [
    [30, 0, 18], [36, 0, 28], ...many(3, [36, 12, 35], [36, 12, 35], [36, 0, 30], [36, 0, 12], [36, 0, -10], [40, 0, -32], [42, -10, -36], [42, -10, -22], [40, 0, 0], [38, 0, 14]), [38, 0, 5],
  ]),
  // two circles that cross, one under the other
  course('figure-eight', 'Figure Eight', 'Two huge loops that cross', 5, [
    [30, 0, 15], [36, 0, 8], ...many(13, [36, 27, 6]), [36, 0, 0], [36, 0, 0], ...many(13, [36, -27, 6]), [36, 0, 0],
  ]),
  // everything at once, with smaller rings
  course('comet', 'Comet Run', 'Tight rings, no rest', 4.2, [
    [30, 0, 18], [36, 0, 20], [34, 25, 12], [34, 28, 0], [34, 28, -10], [36, 0, -20], [36, -22, -10], [34, -30, 6], [34, -30, 18], [34, -20, 25],
    [34, 0, 25], [34, 25, 10], [34, 30, 0], [34, 30, 0], [36, 10, -22], [38, 0, -32], [38, 0, -18], [34, -28, 0], [34, -28, 12], [34, 28, 12],
    [34, 28, 0], [34, -28, 0], [34, -28, -12], [36, 0, -20], [34, 26, 0], [34, 30, 14], [34, 30, 24], [34, 15, 24], [34, 0, 5], [34, -25, -8],
    [34, -30, -8], [34, -30, 0], [34, 0, 10], [34, 20, 10], [34, 20, 0], [34, 0, 0],
  ]),
];
