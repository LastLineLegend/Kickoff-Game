// Aerial Lessons: seven short courses, each teaching one part of flying. They are training maps (maps.ts) with two things
// more: the rings have to be flown in order, and a coach says what to try before each one.
//
// To change a lesson, change its numbers: metres, with z up. To add one, copy a block. In `coach` there is one line for
// each ring; {jump} is drawn as whichever key or button jumps for this player (the names are in ui/glyphs.ts).
// tests/lessons.test.ts flies every lesson, so run it after a change: node tests/lessons.test.ts

import type { GameMap, Piece, TrainingMap } from './maps.ts';

export type Lesson = {
  about: string; // on its box in the list
  coach: string[]; // what to try: the first line before the first ring, and so on (the last one stays)
  roll?: boolean; // the last ring counts only after a full air roll
};

const ring = (x: number, y: number, z: number, turn = 90, size: 0 | 1 | 2 = 2): Piece => ({ kind: 'ring', x, y, z, turn, size });
const NO_BALL = { x: 0, y: 0, z: 0, turn: 90, speed: 0, lift: 0 };
const lesson = (id: string, title: string, lesson: Lesson, map: Partial<TrainingMap> & { pieces: Piece[] }): GameMap => ({
  id: `lesson-${id}`, title, lesson,
  map: { name: 'Sky Course', goal: 'rings', time: 0, boost: 'unlimited', car: { x: 0, y: -42, turn: 90 }, ball: NO_BALL, ...map },
});

export const LESSONS: GameMap[] = [
  lesson('first-flight', 'First Flight', {
    about: 'Jump, tip back, boost',
    coach: ['Drive at the ring. {jump} jump, hold {noseUp} to tip the nose up, then hold {boost} boost'],
  }, { pieces: [ring(0, -14, 5.5)] }),
  lesson('higher', 'Aim Higher', {
    about: 'Point where you want to go',
    coach: ['Boost pushes you where your nose points. Tip back further than last time, then hold {boost} boost'],
  }, { pieces: [ring(0, 0, 11)] }),
  lesson('stay-up', 'Stay Up', {
    about: 'Tap boost to hold height',
    coach: ['Fly up through the first ring', 'Now stay level: tap {boost} in short bursts and keep the nose a little up', 'Same again: tap, tap, tap'],
  }, { pieces: [ring(0, -18, 7), ring(0, 2, 9), ring(0, 22, 9)] }),
  lesson('steer', 'Steer in the Air', {
    about: 'Turn left and right',
    coach: ['Up through the first ring', 'Next ring is on the left. Turn the nose with {turnAir} and keep tapping boost', 'Now back to the right. Turn early, because the car keeps sliding the old way'],
  }, { pieces: [ring(0, -20, 6.5), ring(4, 6, 8.5, 75), ring(-2, 32, 9, 105)] }),
  lesson('roll', 'Barrel Roll', {
    about: 'Spin all the way round',
    coach: ['Up through the first ring', 'Hold {airRollLeft} or {airRollRight} until you have rolled all the way round, then fly through'],
    roll: true,
  }, { pieces: [ring(0, -20, 6.5), ring(0, 18, 11)] }),
  lesson('off-the-wall', 'Wall Takeoff', {
    about: 'Drive up and jump off',
    coach: ['Drive straight up the wall. Near the top, {jump} jump off, then point at the ring and hold {boost} boost'],
  }, { car: { x: 12, y: -10, turn: 0 }, pieces: [ring(20, -10, 11, 180)] }),
  lesson('shot', 'Aerial Shot', {
    about: 'Hit the ball out of the sky',
    coach: ['The ball pops up as soon as you move. Fly up to meet it and knock it into the orange goal'],
  }, { goal: 'score', car: { x: 0, y: 4, turn: 90 }, ball: { x: 0, y: 24, z: 0, turn: 90, speed: 2, lift: 14 }, pieces: [] }),
];
// the one after this one, or null after the last
export const nextLesson = (id: string): GameMap | null => LESSONS[LESSONS.findIndex((l) => l.id === id) + 1] ?? null;
