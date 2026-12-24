// Offline: two people share one keyboard and one screen. Player one is the game's ordinary player (game.player, the
// blue car, the left half); this is player two (the orange car, the right half) and the keys for both.
//
// To change a key, change it in PAIR_KEYS. The names are the browser's names for keys: 'KeyF' is F, 'Semicolon' is ;

import type { Car } from '../sim/car.ts';
import { type BindAction, defaultBinds } from './binds.ts';
import { type CameraInput, ChaseCamera, type View } from './camera.ts';
import type { Input } from './input.ts';
import type { Settings } from './settings.ts';

type PairAction = 'forward' | 'reverse' | 'left' | 'right' | 'boost' | 'jump' | 'ballCam' | 'slide' | 'behind';
export const PAIR_KEYS: readonly [Record<PairAction, string>, Record<PairAction, string>] = [
  { forward: 'KeyW', reverse: 'KeyS', left: 'KeyA', right: 'KeyD', boost: 'KeyF', jump: 'KeyG', ballCam: 'KeyQ', slide: 'ShiftLeft', behind: 'KeyE' },
  { forward: 'KeyI', reverse: 'KeyK', left: 'KeyJ', right: 'KeyL', boost: 'Semicolon', jump: 'Quote', ballCam: 'KeyU', slide: 'ShiftRight', behind: 'KeyO' },
];
export const PAIR_NAMES = ['Player 1', 'Player 2'] as const;

// The player's settings as they are, with one side's keys in place of their own. (The groups inside are the same
// objects, so a camera or steering change made in the menu reaches both players at once.)
export function pairSettings(s: Settings, side: 0 | 1): Settings {
  const k = PAIR_KEYS[side];
  const keys = defaultBinds().keys;
  for (const a of Object.keys(keys) as BindAction[]) keys[a] = [];
  Object.assign(keys, {
    forward: [k.forward], reverse: [k.reverse], steerLeft: [k.left], steerRight: [k.right],
    pitchUp: [k.reverse], pitchDown: [k.forward], jump: [k.jump], boost: [k.boost],
    powerslide: [k.slide], airRoll: [k.slide], ballCam: [k.ballCam], rearView: [k.behind],
  });
  if (side === 0) keys.scoreboard = ['Tab']; // one board for both, in the middle
  return { ...s, binds: { keys, pad: s.binds.pad } };
}

// Everything about player two that the game keeps one of for its ordinary player.
export class SecondPlayer {
  car: Car;
  cam = new ChaseCamera();
  ballCam = true;
  camInput: CameraInput = { swivelX: 0, swivelY: 0, rearView: false, ballCam: true };
  view: View | null = null;
  demoFrom: View | null = null;
  demoTime = 0;
  input: Input;
  constructor(car: Car, input: Input) {
    this.car = car;
    this.input = input;
  }
}

// player two's car, remembered on this computer
const BODY_KEY = 'kickoff.car.two';
let body = '';
export function secondBody(): string {
  if (!body) {
    try { body = localStorage.getItem(BODY_KEY) ?? ''; } catch { /* storage unavailable */ }
  }
  return body || 'wedge';
}
export function saveSecondBody(slug: string): void {
  body = slug;
  try { localStorage.setItem(BODY_KEY, slug); } catch { /* storage unavailable */ }
}
