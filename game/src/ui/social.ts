// The Social button's screens: your friend ID, requests, your party and your friends. What they show comes from
// net/social.ts; ui.ts opens them and draws them again when something changes. Their look is in social.css.

import type { Mate, Social } from '../net/social.ts';
import { blocked } from '../net/blocks.ts';
import { logoHtml } from './banner.ts';
import './social.css';
import type { Item, ScreenDef } from './menus.ts';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
export type SocialFlow = { back: () => void; blocked: () => void; addFriend: () => void; edit: () => void; copy: () => void; copied: boolean };

const button = (id: string, label: string, act: () => void, more: { note?: string; head?: string; foot?: boolean; primary?: boolean; soon?: boolean; sub?: string } = {}): Item => ({ kind: 'button', id, label, act, ...more });
// the first of a group carries its heading
const group = (head: string, items: Item[]): Item[] => { if (items[0]) items[0].head = head; return items; };

export function socialScreen(s: Social, f: SocialFlow): ScreenDef {
  const inParty = s.party.length > 1;
  const note = (id: string, here: boolean): string => (s.party.some((p) => p.id === id) ? 'In your party' : !here ? 'Not playing' : s.invited.has(id) ? 'Invited' : 'Invite to party');
  const ask = (m: Mate, what: string, yes: string, no: string, answer: (y: boolean) => void): Item[] => [
    button(`yes-${what}-${m.id}`, `${yes} ${m.name}`, () => answer(true), { primary: true }),
    button(`no-${what}-${m.id}`, no, () => answer(false)),
  ];
  const id = s.id ? [...s.id].map((c) => `<b>${c}</b>`).join('') : '<span>Connecting</span>';
  const state = s.elsewhere ? 'The game is open in another window, and your friends are there.' : !s.connected ? 'Looking for the game server.' : s.friends.length ? '' : 'Tell a friend your ID, or add theirs. They need to be playing too.';
  return {
    id: 'social', title: 'Social', layout: 'social', back: f.back,
    body: `<div class="so-id"><span class="so-l">Your friend ID</span><span class="so-code">${id}</span></div>${state ? `<div class="so-line">${state}</div>` : ''}`,
    items: [
      ...(s.elsewhere ? [button('here', 'Use this window', () => s.here())] : []),
      ...group('Party invite', s.invites.flatMap((m) => ask(m, 'party', 'Join', 'No thanks', (y) => s.come(m.id, y)))),
      ...group('Friend request', s.asks.flatMap((m) => ask(m, 'friend', 'Accept', 'Decline', (y) => s.answer(m.id, y)))),
      ...(inParty ? group('Your party', [
        ...s.party.map((p, i) => button(`party-${p.id}`, p.me ? 'You' : p.name, () => {}, { note: !p.here ? 'Coming back' : i ? '' : 'Leader' })),
        button('leaveParty', 'Leave party', () => s.leaveParty()),
      ]) : []),
      ...group('Friends', s.friends.map((m) => button(`f-${m.id}`, m.name, () => { if (m.here && !s.party.some((p) => p.id === m.id)) s.invite(m.id); }, { note: note(m.id, m.here), soon: !m.here }))),
      button('add', 'Add a friend', f.addFriend, { foot: true }),
      button('copy', f.copied ? 'Copied' : 'Copy my ID', f.copy, { foot: true }),
      button('open', `Requests: ${s.open ? 'On' : 'Off'}`, () => s.setOpen(!s.open), { foot: true }),
      ...(s.friends.length ? [button('edit', 'Remove a friend', f.edit, { foot: true })] : []),
      ...(blocked().length ? [button('blocked', 'Blocked', f.blocked, { foot: true })] : []),
    ],
    startOn: s.invites.length || s.asks.length || s.friends.length ? undefined : 'add',
  };
}

// Taking friends off the list: a second press on the same one, so that a slip does nothing.
export function removeScreen(s: Social, sure: string, pick: (id: string) => void, back: () => void): ScreenDef {
  return {
    id: 'unfriend', title: 'Remove a friend', layout: 'social', back,
    items: s.friends.map((m) => button(`f-${m.id}`, m.name, () => pick(m.id), { note: sure === m.id ? 'Sure? Press again' : 'Remove' })),
  };
}

// The other people in this match, those who have left too: "Don't match me with this player again". A second press, so
// that a slip does nothing; one more undoes it.
export function playersScreen(met: { id: string; name: string; tag: string }[], sure: string, pick: (id: string) => void, back: () => void): ScreenDef {
  return {
    id: 'players', title: 'Players', layout: 'social', back,
    body: `<div class="so-line">${met.length ? "Pick someone you don't want to be matched with again. They aren't told, and this match goes on until you leave." : 'No other people here yet.'}</div>`,
    items: met.map((m) => button(`p-${m.id}`, m.name, () => pick(m.id), { note: m.tag ? 'Blocked. Press to undo' : sure === m.id ? 'Sure? Press again' : "Don't match me again" })),
  };
}
export function blockedScreen(undo: (tag: string) => void, back: () => void): ScreenDef {
  const list = blocked();
  return {
    id: 'blocked', title: 'Blocked players', layout: 'social', back,
    body: `<div class="so-line">${list.length ? "You won't be matched with these players, and they can't send you friend requests." : 'Nobody is blocked.'}</div>`,
    items: list.map((b) => button(`b-${b.tag}`, b.name, () => undo(b.tag), { note: 'Undo' })),
  };
}

// On the home screen, over the Social button: who is in the party.
export function partyStrip(s: Social): string {
  if (s.party.length < 2) return '';
  return `<div class="so-party"><span class="so-l">Your party</span>${s.party.map((p) => `<span class="so-mate${p.here ? '' : ' away'}">${logoHtml(p.look.logo)}${p.me ? 'You' : esc(p.name)}</span>`).join('')}</div>`;
}
