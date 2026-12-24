// Mutators: the rules a match is played by. Gravity, the ball, boost, how long it lasts, how many goals win it.
//
// Every setting is one line in MUTATORS below: its name on screen, and its choices with the number each one stands for.
// The game uses the number after `value:`, so change that number and the choice changes. To add a choice, add a line:
// the settings screen draws itself from this list.
// The choice named in `normal` is the game as it always was. Its number must stay as it is (1 = "no change").
//
// A World is given its rules when it is made (new World(rules)) and never changes them. Online, every player's page has
// to use the same ones, so the picks (Mutators) are sent and each page works the numbers out from this same list.

import * as K from './consts.ts';
import { type ModeId, checkMode } from './modes.ts';
import { BALL_IN } from './play.ts';

type Mutator = { label: string; normal: string; choices: Record<string, { name: string; value: number }> };

export const MUTATORS = {
  // times normal gravity
  gravity: { label: 'Gravity', normal: 'normal', choices: {
    low: { name: 'Low', value: 0.5 },
    normal: { name: 'Normal', value: 1 },
    high: { name: 'High', value: 1.5 },
  } },
  // minutes
  time: { label: 'Time limit', normal: '5', choices: {
    2: { name: '2 min', value: 2 },
    5: { name: '5 min', value: 5 },
    10: { name: '10 min', value: 10 },
  } },
  // the first team to this many goals wins at once; 0 = no such thing, play until time is up
  goals: { label: 'Goals to win', normal: 'off', choices: {
    off: { name: 'Off', value: 0 },
    to1: { name: '1', value: 1 },
    to3: { name: '3', value: 3 },
    to5: { name: '5', value: 5 },
  } },
  // times normal size
  ballSize: { label: 'Ball size', normal: 'normal', choices: {
    small: { name: 'Small', value: 0.7 },
    normal: { name: 'Normal', value: 1 },
    big: { name: 'Big', value: 1.5 },
  } },
  // times how hard a hit sends the ball, and times its top speed
  ballSpeed: { label: 'Ball speed', normal: 'normal', choices: {
    slow: { name: 'Slow', value: 0.6 },
    normal: { name: 'Normal', value: 1 },
    fast: { name: 'Fast', value: 1.4 },
  } },
  // how much of its speed the ball keeps when it bounces: 0 = none (a beanbag), 1 = all of it
  bounce: { label: 'Bounce', normal: 'normal', choices: {
    low: { name: 'Low', value: 0.3 },
    normal: { name: 'Normal', value: K.BALL.restitution },
    high: { name: 'High', value: 0.85 },
  } },
  // 0 = none at all, 1 = from the pads, 2 = never runs out
  boost: { label: 'Boost', normal: 'normal', choices: {
    none: { name: 'None', value: 0 },
    normal: { name: 'Normal', value: 1 },
    unlimited: { name: 'Unlimited', value: 2 },
  } },
} satisfies Record<string, Mutator>;

export type MutatorId = keyof typeof MUTATORS;
export const MUTATOR_IDS = Object.keys(MUTATORS) as MutatorId[];
// What a player has picked: { gravity: 'low' }. A setting that is left out is normal, so {} is the plain game.
export type Mutators = Partial<Record<MutatorId, string>>;

// Any value at all, made safe: only settings and choices from the list above are kept (it may have come from another
// player's page, or from an older save).
export function checkMutators(x: unknown): Mutators {
  const out: Mutators = {};
  if (!x || typeof x !== 'object') return out;
  for (const id of MUTATOR_IDS) {
    const pick = (x as Record<string, unknown>)[id];
    const m: Mutator = MUTATORS[id];
    if (typeof pick === 'string' && pick !== m.normal && Object.hasOwn(m.choices, pick)) out[id] = pick;
  }
  return out;
}

// The picks as numbers the simulation can use, in its own units.
export type Rules = {
  mode: ModeId; // soccer, or one of the others (modes.ts)
  gravity: number;
  ballRadius: number;
  ballMaxSpeed: number;
  ballHit: number;
  ballBounce: number;
  ballWeight: number; // times the usual ball's
  ballAir: number; // how much the air slows it, on top of the usual (its share of speed lost a second)
  ballFloat: number; // the ball's share of gravity: 1 falls like everything else
  boost: 'none' | 'normal' | 'unlimited';
  seconds: number;
  goalsToWin: number;
};
export function rulesFor(m: Mutators = {}, kind: ModeId = 'soccer'): Rules {
  const safe = checkMutators(m);
  const mode = checkMode(kind);
  const own = BALL_IN[mode];
  const value = (id: MutatorId): number => {
    const set: Mutator = MUTATORS[id];
    return set.choices[safe[id] ?? set.normal].value;
  };
  const boost = value('boost');
  return {
    mode,
    gravity: K.GRAVITY_Z * value('gravity'),
    ballRadius: K.BALL.radius * value('ballSize') * (own.size ?? 1),
    ballMaxSpeed: K.BALL.maxSpeed * value('ballSpeed'),
    ballHit: value('ballSpeed') / (own.weight ?? 1), // the same kick sends a lighter ball off faster
    ballWeight: own.weight ?? 1,
    ballBounce: Math.min(0.95, value('bounce') * own.bounce),
    ballFloat: own.float,
    ballAir: own.air ?? 0,
    boost: boost === 0 ? 'none' : boost === 1 ? 'normal' : 'unlimited',
    seconds: value('time') * 60,
    goalsToWin: value('goals'),
  };
}
export const NORMAL: Rules = rulesFor();

// The picks in words, for the screen: "Low gravity" is said as "Gravity: Low". Empty when everything is normal.
export function mutatorWords(m: Mutators): string[] {
  const safe = checkMutators(m);
  return MUTATOR_IDS.filter((id) => safe[id]).map((id) => {
    const set: Mutator = MUTATORS[id];
    return `${set.label}: ${set.choices[safe[id] as string].name}`;
  });
}
