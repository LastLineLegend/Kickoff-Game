// The name other players see. It is built from ready-made words, never typed, so it can't be anything rude, and it is
// kept on this device only (in the browser's own storage). The server checks names with the same lists
// (server/rooms.ts), so a changed page can't send anything else. To add a word, add it here: up to 7 letters, and
// think of how it sounds with every word in the other list.

import { hasLook } from './look.ts';

export const FIRST = ['Turbo', 'Rocket', 'Sky', 'Lucky', 'Flying', 'Speedy', 'Mighty', 'Cosmic', 'Bouncy', 'Blazing', 'Stormy', 'Golden', 'Sneaky', 'Epic', 'Frosty', 'Neon', 'Super', 'Wild', 'Brave', 'Shadow'];
export const SECOND = ['Otter', 'Falcon', 'Tiger', 'Panda', 'Fox', 'Gecko', 'Shark', 'Moose', 'Badger', 'Eagle', 'Rhino', 'Lynx', 'Wolf', 'Koala', 'Raven', 'Penguin', 'Comet', 'Pilot', 'Wizard', 'Goalie'];
export const MOST = 99; // the highest number

export type PlayerName = { first: number; second: number; number: number }; // places in the lists; number 0: none
const KEY = 'kickoff.name.1';

export const nameText = (n: PlayerName): string => `${FIRST[n.first]} ${SECOND[n.second]}${n.number ? ` ${n.number}` : ''}`;
export const surprise = (): PlayerName => ({ first: Math.floor(Math.random() * FIRST.length), second: Math.floor(Math.random() * SECOND.length), number: 1 + Math.floor(Math.random() * MOST) });

// The name in a piece of text, or null if it is not one that can be made here.
export function readName(text: unknown): PlayerName | null {
  const m = typeof text === 'string' ? /^([A-Za-z]+) ([A-Za-z]+)(?: ([1-9]\d?))?$/.exec(text) : null;
  if (!m) return null;
  const n = { first: FIRST.indexOf(m[1]), second: SECOND.indexOf(m[2]), number: Number(m[3] ?? 0) };
  return n.first >= 0 && n.second >= 0 ? n : null;
}
export function savedName(): PlayerName | null {
  try { return readName(localStorage.getItem(KEY)); } catch { return null; }
}
let kept: PlayerName | null = null; // for a browser that stores nothing: at least until the page closes
export function saveName(n: PlayerName): void {
  kept = n;
  try { localStorage.setItem(KEY, nameText(n)); } catch { /* private window: kept above */ }
}
export const myName = (): PlayerName | null => savedName() ?? kept;
// True until a name and a banner have been picked on this device: the first visit starts with the welcome screen.
export const firstVisit = (): boolean => !myName() || !hasLook();
// On our own server a player picks both before going online; on Patch the name is their Patch one.
export const needsName = (): boolean => (globalThis as { patch?: { ownNames?: boolean } }).patch?.ownNames === true && firstVisit();
