// The kinds of match there are. Soccer is the game as it always was; the others are played on the same pitch with
// one big idea changed each. What each one does to the ball and the pitch is in play.ts, with its numbers at the top.
// (This file is only the list, with nothing heavy in it: the server reads it too.)

export const MODES = {
  soccer: { name: 'Soccer', about: 'The normal game', size: 0 },
  homing: { name: 'Homing Ball', about: 'Hit it and it hunts their goal', size: 2 },
  hoops: { name: 'Hoops', about: 'Drop it through their hoop', size: 2 },
  volleyball: { name: 'Volleyball', about: 'Land it on their side', size: 2 },
  floor: { name: 'Floor Break', about: 'Break their floor, sink the ball', size: 2 },
} as const; // size: players a side when searching for a match online (0: the player picks)

export type ModeId = keyof typeof MODES;
export const MODE_IDS = Object.keys(MODES) as ModeId[];
// Any value at all, made safe: whatever is not in the list is the normal game.
export const checkMode = (x: unknown): ModeId => (typeof x === 'string' && Object.hasOwn(MODES, x) ? (x as ModeId) : 'soccer');
