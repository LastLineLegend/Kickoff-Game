// This player's friends and party, on our own server (server/social.ts is the other half; on Patch there is none).
// The game connects when it opens, so friends can see each other and send invites from any screen.
//
// A player is known by a friend ID of six letters. The device makes itself a long random key once and keeps it; the
// server works the ID out from it. So the ID can be told to a friend without them being able to pretend to be you, and
// nobody has to sign in. The friends list is kept on this device only.
// What to show is in the public fields; `onChange` says when they change. ui/ui.ts draws it.

import { type Look, checkLook, myLook } from '../game/look.ts';
import { myName, nameText } from '../game/playername.ts';
import { blocked } from './blocks.ts';
import type { Size } from './rooms.ts';
import { type ModeId, checkMode } from '../sim/modes.ts';

// What to search for: the kind of match, and whether it counts for a rank (then with this player's points).
export type Search = { mode?: ModeId; ranked?: boolean; rating?: number };

// No vowels, so an ID never spells a word (the server makes IDs from these).
export const ID_LETTERS = 'BCDGHJLMNPRTVWXZ';

export type Mate = { id: string; name: string; look: Look };
export type Friend = Mate & { here: boolean }; // here: playing right now
export type Member = Mate & { me: boolean; here: boolean; car: string };
type Told = { t: string; [k: string]: unknown };
// the part of online play this needs (net/online.ts)
type Net = { state: { phase: string; code: string | null; quick: boolean }; go(how: 'friend' | 'quick', size: Size, code: string, ticket: string, what: Search): void };

const KEY = 'kickoff.friendkey.1', LIST = 'kickoff.friends.1', OPEN = 'kickoff.friendrequests.1';
const AGAIN_MS = [1000, 3000, 8000, 20_000, 60_000]; // how long to wait before each new try to connect
const WHY: Record<string, string> = {
  self: 'That is your own ID', already: 'You are friends already', not_here: 'Nobody with that ID is playing right now', slow: 'Too many at once. Wait a minute',
  blocked: 'You blocked that player. Undo it in Social first', full: 'Your friends list is full', party_full: 'That party is full', not_a_game: "That isn't ready yet", not_leader: 'Only the party leader can start', too_many: 'Your party is too big for that', failed: "Can't start a match right now",
};

let key = ''; // for a browser that stores nothing: at least until the page closes
export function myKey(): string {
  try { key = localStorage.getItem(KEY) ?? key; } catch { /* private window */ }
  if (!/^[0-9a-f]{32}$/.test(key)) {
    key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    try { localStorage.setItem(KEY, key); } catch { /* kept above */ }
  }
  return key;
}
const mate = (v: unknown): Mate => {
  const o = v as { id?: unknown; name?: unknown; look?: unknown };
  return { id: String(o?.id ?? ''), name: String(o?.name ?? 'Player').slice(0, 24), look: checkLook(o?.look) };
};
const mates = (v: unknown): Mate[] => (Array.isArray(v) ? v.map(mate) : []);

export class Social {
  connected = false;
  open = true; // others may send friend requests
  elsewhere = false; // the game is open in another window too, and that one has the friends
  id = '';
  friends: Friend[] = []; // the ones playing first
  asks: Mate[] = []; // who wants to be friends
  invites: Mate[] = []; // whose party this player is invited to
  party: Member[]; // this player included, the leader first; one entry: no party
  invited = new Set<string>(); // friends asked to the party who have not answered
  onChange: (() => void) | null = null;
  onNews: ((text: string) => void) | null = null; // a line to show
  private net: Net;
  private car: () => string;
  private ws: WebSocket | null = null;
  private tries = 0;
  private said = '';

  constructor(net: Net, car: () => string) {
    this.net = net;
    this.car = car;
    this.party = [this.alone()];
    try { this.open = localStorage.getItem(OPEN) !== 'off'; } catch { /* private window */ }
    try { this.friends = mates(JSON.parse(localStorage.getItem(LIST) ?? '[]')).map((m) => ({ ...m, here: false })); } catch { /* nothing readable saved */ }
    this.connect();
    setInterval(() => this.tellMe(), 1500); // (a new name, banner or car)
  }
  get leads(): boolean { return this.party[0].me; }

  // ---- what the menus call ----
  add(id: string): void { this.say({ t: 'add', id }); }
  setOpen(on: boolean): void {
    this.open = on;
    try { localStorage.setItem(OPEN, on ? 'on' : 'off'); } catch { /* private window */ }
    this.tellMe();
  }
  answer(id: string, yes: boolean): void { this.say({ t: 'answer', id, yes }); }
  remove(id: string): void {
    this.friends = this.friends.filter((f) => f.id !== id);
    this.save();
    this.say({ t: 'remove', id });
    this.onChange?.();
  }
  invite(id: string): void {
    this.invited.add(id);
    this.say({ t: 'invite', id });
    this.onChange?.();
  }
  come(id: string, yes: boolean): void { this.say({ t: 'come', id, yes }); }
  leaveParty(): void { this.say({ t: 'leave' }); }
  queue(size: Size, what: Search = {}): void { this.say({ t: 'queue', size, ...what }); }
  exhibition(size: Size): void { this.say({ t: 'exhibition', size }); }
  here(): void { if (this.elsewhere) { this.elsewhere = false; this.connect(); } } // take the friends to this window

  // ---- the connection ----
  private alone(): Member { return { ...mate({ id: this.id, name: this.name() ?? 'You', look: myLook(this.car()) }), me: true, here: true, car: this.car() }; }
  private name(): string | null { const n = myName(); return n ? nameText(n) : null; }
  private about(): object { return { name: this.name(), look: myLook(this.car()), open: this.open, friends: this.friends.map((f) => f.id), blocks: blocked().map((b) => b.tag) }; }
  tellMe(): void {
    const text = JSON.stringify(this.about());
    if (text === this.said) return;
    this.said = text;
    if (this.party.length < 2) this.party = [this.alone()];
    this.say({ t: 'me', ...JSON.parse(text) });
    this.onChange?.();
  }
  private say(m: object): void { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  private connect(): void {
    const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/social`);
    ws.onopen = () => { this.said = JSON.stringify(this.about()); this.say({ t: 'hello', key: myKey(), ...this.about() }); };
    ws.onmessage = (e) => { if (this.ws === ws) this.hear(JSON.parse(e.data as string) as Told); };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.connected = false;
      this.friends.forEach((f) => { f.here = false; });
      this.asks = [];
      this.invites = [];
      this.party = [this.alone()];
      this.onChange?.();
      if (!this.elsewhere) setTimeout(() => this.connect(), AGAIN_MS[Math.min(this.tries++, AGAIN_MS.length - 1)]);
    };
  }
  private save(): void {
    try { localStorage.setItem(LIST, JSON.stringify(this.friends.map(({ id, name, look }) => ({ id, name, look })))); } catch { /* private window */ }
  }

  private hear(m: Told): void {
    const news = (text: string): void => this.onNews?.(text);
    switch (m.t) {
      case 'you':
        this.id = String(m.id);
        this.connected = true;
        this.tries = 0;
        if (this.party.length < 2) this.party = [this.alone()];
        break;
      case 'elsewhere': this.elsewhere = true; break;
      case 'friends': {
        const here = new Map(mates(m.here).map((f) => [f.id, f]));
        for (const f of this.friends) if (!f.here && here.has(f.id) && this.said) news(`${here.get(f.id)?.name} is playing`);
        this.friends = this.friends.map((f) => ({ ...f, ...here.get(f.id), here: here.has(f.id) })).sort((a, b) => Number(b.here) - Number(a.here) || a.name.localeCompare(b.name));
        this.save();
        break;
      }
      case 'asked': news('Friend request sent'); break;
      case 'added': {
        const f = mate(m);
        this.friends = [...this.friends.filter((x) => x.id !== f.id), { ...f, here: true }];
        this.save();
        news(`${f.name} is your friend now`);
        break;
      }
      case 'asks': {
        const asks = mates(m.friends), invites = mates(m.party);
        for (const a of asks) if (!this.asks.some((x) => x.id === a.id)) news(`${a.name} wants to be friends`);
        for (const a of invites) if (!this.invites.some((x) => x.id === a.id)) news(`${a.name} invites you to a party`);
        this.asks = asks;
        this.invites = invites;
        break;
      }
      case 'party': {
        const was = this.party;
        const now = (Array.isArray(m.members) ? m.members : []).map((v) => { const p = mate(v); return { ...p, me: p.id === this.id, here: (v as { here?: unknown }).here === true, car: p.look.car }; });
        this.party = now.length ? now : [this.alone()];
        const came = this.party.filter((p) => !p.me && !was.some((x) => x.id === p.id));
        for (const p of came) { this.invited.delete(p.id); news(`${p.name} is in your party`); }
        for (const p of was) if (!p.me && !this.party.some((x) => x.id === p.id)) news(`${p.name} left the party`);
        // someone new, while this player waits in a room of the party's own: they come along
        const s = this.net.state;
        if (came.length && this.leads && s.code && !s.quick) this.say({ t: 'call', code: s.code });
        break;
      }
      case 'go': this.net.go(m.how === 'quick' ? 'quick' : 'friend', Number(m.size) as Size, String(m.code), String(m.ticket), { mode: checkMode(m.mode), ranked: m.ranked === true }); break;
      case 'no':
        this.invited.clear();
        news(WHY[String(m.why)] ?? 'That did not work');
        break;
    }
    this.onChange?.();
  }
}
