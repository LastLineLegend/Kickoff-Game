// The Offline screen: two people on one keyboard. Shows each player's keys, then starts the match (game/second.ts).

import './offline.css';
import type { Game } from '../game/game.ts';
import { PAIR_KEYS, PAIR_NAMES, saveSecondBody, secondBody } from '../game/second.ts';
import { keyCap } from './glyphs.ts';
import type { ScreenDef } from './menus.ts';

function keysCard(side: 0 | 1): string {
  const k = PAIR_KEYS[side];
  const row = (label: string, ...codes: string[]): string => `<div class="of-row"><span>${label}</span><span class="of-keys">${codes.map(keyCap).join('')}</span></div>`;
  return `<div class="of-card ${side ? 'orange' : 'blue'}"><h2>${PAIR_NAMES[side]}</h2>
    ${row('Drive', k.forward, k.left, k.reverse, k.right)}${row('Boost', k.boost)}${row('Jump', k.jump)}
    ${row('Slide, air roll', k.slide)}${row('Ball cam', k.ballCam)}${row('Look behind', k.behind)}</div>`;
}

export function offlineScreen(game: Game, carName: (slug: string) => string, start: () => void, back: () => void): ScreenDef {
  const cars = game.carChoices;
  return {
    id: 'offline', title: 'Offline', kicker: 'Two players, one keyboard', layout: 'center', back, startOn: 'start', hints: ['move', 'adjust', 'select', 'back'],
    body: `<div class="of-cards">${keysCard(0)}${keysCard(1)}</div>`,
    items: [
      // (player one drives the Garage's car)
      ...(cars.length ? [{
        kind: 'slider' as const, id: 'car2', label: `${PAIR_NAMES[1]}'s car`, min: 0, max: cars.length - 1, step: 1,
        get: () => Math.max(0, cars.indexOf(secondBody())), set: (v: number) => saveSecondBody(cars[Math.round(v)]), fmt: (v: number) => carName(cars[Math.round(v)]),
      }] : []),
      { kind: 'button', id: 'start', label: 'Start', primary: true, act: start },
      { kind: 'button', id: 'back', label: 'Back', act: back },
    ],
  };
}
