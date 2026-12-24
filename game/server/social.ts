// Friends and parties on our own server. While a player has the game open, one connection here (a WebSocket at
// /social) says which of their friends are playing, carries friend requests and party invites, and takes a whole party
// into the same match. The matches themselves are rooms (server/rooms.ts).
//
// NOTHING HERE IS SAVED. A friend ID is worked out from a random key that each device makes for itself, so there is no
// list of players, and a player's friends are remembered on their own device (src/net/social.ts). A request or an
// invite only reaches someone who is playing right now, and is forgotten when either of the two leaves.
// A player is told things only about friends, and two players are friends only while each has the other on their list.

import { createHash } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Http2SecureServer } from 'node:http2';
import type { Duplex } from 'node:stream';
import { type RawData, WebSocket, WebSocketServer } from 'ws';
import { type Look, checkLook } from '../src/game/look.ts';
import { nameText, readName, surprise } from '../src/game/playername.ts';
import { ID_LETTERS } from '../src/net/social.ts';
import { checkRating, rankedGame } from '../src/game/rank.ts';
import { MODES, checkMode } from '../src/sim/modes.ts';
import { type Who, addressOf, apart, cameFrom, checkBlocks, crowded, type RoomServer, sameSite, tagOf } from './rooms.ts';

// ---- numbers to change ----
export const MOST_IN_PARTY = 4; // one whole side of a 4v4
const MOST_FRIENDS = 100;
const MOST_CONNECTIONS = 600;
const ASKS_A_MINUTE = 6; // friend requests a player may send
const INVITES_A_MINUTE = 20;
const MOST_WAITING = 10; // requests waiting for one player's answer
const QUIET_MS = 10 * 60_000; // after a "no", the same player can't ask again for this long
const BACK_MS = 20_000; // a party keeps the place of someone who lost the connection (or reloaded the page) this long
const TEXT_A_SECOND = 15;
const MOST_TEXT = 8 * 1024;
const CHECK_MS = 10_000;

export function friendId(key: string): string {
  const h = createHash('sha256').update(`kickoff friend ${key}`).digest();
  return Array.from({ length: 6 }, (_, i) => ID_LETTERS[h.readUInt32BE(i * 4) % ID_LETTERS.length]).join('');
}
const isId = (v: unknown): v is string => typeof v === 'string' && v.length === 6 && [...v].every((c) => ID_LETTERS.includes(c));

type Person = {
  who: Who; // their tag, and whom they are not to be matched with (rooms.ts)
  id: string; name: string; look: Look; ws: WebSocket | null; alive: boolean; friends: Set<string>;
  asks: Set<string>; // friend IDs whose request waits for this player's answer
  invites: Set<string>; // friend IDs who have invited this player to their party
  open: boolean; // takes friend requests
  party: Party | null; gone: ReturnType<typeof setTimeout> | null;
  second: number; texts: number; asked: number[]; invited: number[];
};
type Party = { members: Person[] }; // the first is the leader

export class SocialServer {
  people = new Map<string, Person>();
  private rooms: RoomServer;
  private refused = new Map<string, number>(); // 'asker>asked' and until when
  private wss = new WebSocketServer({ noServer: true, maxPayload: MOST_TEXT, perMessageDeflate: false });
  private timer: ReturnType<typeof setInterval>;

  constructor(rooms: RoomServer) {
    this.rooms = rooms;
    this.wss.on('connection', (ws) => this.arrive(ws));
    this.timer = setInterval(() => this.check(), CHECK_MS);
    this.timer.unref();
  }
  attach(server: Pick<Server, 'on'> | Http2SecureServer): void {
    (server as Pick<Server, 'on'>).on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      if ((req.url ?? '').split('?')[0] !== '/social') return;
      const from = addressOf(req);
      if (!sameSite(req) || this.wss.clients.size >= MOST_CONNECTIONS || crowded(this.wss.clients, from)) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
      this.wss.handleUpgrade(req, socket, head, (ws) => { cameFrom(ws, from); this.wss.emit('connection', ws, req); });
    });
  }
  close(): void {
    clearInterval(this.timer);
    for (const p of this.people.values()) if (p.gone) clearTimeout(p.gone);
    for (const ws of this.wss.clients) ws.terminate();
    this.wss.close();
  }

  // ---- one connection ----
  private arrive(ws: WebSocket): void {
    let me: Person | null = null;
    const late = setTimeout(() => { if (!me) ws.close(); }, 10_000);
    ws.on('error', () => ws.terminate());
    ws.on('pong', () => { if (me) me.alive = true; });
    ws.on('close', () => { clearTimeout(late); if (me && me.ws === ws) this.lost(me); });
    ws.on('message', (raw: RawData, binary: boolean) => {
      if (binary) return;
      let m: Record<string, unknown>;
      try { m = JSON.parse((raw as Buffer).toString('utf8')); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (!me) { if (m.t === 'hello') me = this.hello(ws, m); return; }
      if (me.ws !== ws) return;
      const now = Math.floor(Date.now() / 1000);
      if (now !== me.second) { me.second = now; me.texts = 0; }
      if (++me.texts <= TEXT_A_SECOND) this.hear(me, m);
    });
  }
  private hello(ws: WebSocket, m: Record<string, unknown>): Person | null {
    if (typeof m.key !== 'string' || !/^[0-9a-f]{32}$/.test(m.key)) { ws.close(); return null; }
    const id = friendId(m.key);
    let p = this.people.get(id);
    if (!p) {
      p = { who: { tag: tagOf(m.key), blocks: new Set() }, id, name: '', look: checkLook(null), ws, alive: true, friends: new Set(), asks: new Set(), invites: new Set(), open: true, party: null, gone: null, second: 0, texts: 0, asked: [], invited: [] };
      this.people.set(id, p);
    }
    // the same player in another window: only the newest is them
    if (p.ws && p.ws !== ws) { say(p, { t: 'elsewhere' }); p.ws.close(); }
    if (p.gone) clearTimeout(p.gone);
    p.gone = null;
    p.ws = ws;
    p.alive = true;
    say(p, { t: 'you', id });
    this.about(p, m);
    this.tellAsks(p);
    this.tellParty(p.party, p);
    return p;
  }
  // what a player's page says about them: their name, how they look and who their friends are
  private about(p: Person, m: Record<string, unknown>): void {
    const before = p.friends;
    const name = readName(m.name);
    p.name = name ? nameText(name) : p.name || nameText(surprise());
    p.look = checkLook(m.look);
    p.open = m.open !== false;
    if (Array.isArray(m.friends)) p.friends = new Set(m.friends.filter((f) => isId(f) && f !== p.id).slice(0, MOST_FRIENDS) as string[]);
    this.keepAway(p, checkBlocks(m.blocks));
    this.tellFriends(p);
    for (const id of new Set([...before, ...p.friends])) this.tellFriends(this.people.get(id));
    if (p.party) this.tellParty(p.party);
  }
  // The players `p` is not to be matched with. Those are no friends while it lasts: no requests, invites or party.
  private keepAway(p: Person, blocks: Set<string>): void {
    const fresh = [...blocks].some((t) => !p.who.blocks.has(t));
    p.who.blocks = blocks;
    if (!fresh) return;
    for (const o of this.people.values()) {
      if (!blocks.has(o.who.tag) || o === p) continue;
      if ([p.asks.delete(o.id), p.invites.delete(o.id)].includes(true)) this.tellAsks(p);
      if ([o.asks.delete(p.id), o.invites.delete(p.id)].includes(true)) this.tellAsks(o);
      if (p.party && p.party === o.party) this.quit(p);
    }
  }
  private lost(p: Person): void {
    p.ws = null;
    for (const o of this.people.values()) {
      if (o.asks.delete(p.id)) this.tellAsks(o);
      if (o.invites.delete(p.id)) this.tellAsks(o);
    }
    for (const f of p.friends) this.tellFriends(this.people.get(f));
    if (!p.party) { this.people.delete(p.id); return; }
    this.tellParty(p.party);
    p.gone = setTimeout(() => { this.quit(p); this.people.delete(p.id); }, BACK_MS);
    p.gone.unref();
  }

  private hear(p: Person, m: Record<string, unknown>): void {
    const id = typeof m.id === 'string' ? m.id.toUpperCase() : '';
    const other = this.people.get(id);
    if (m.t === 'me') this.about(p, m);
    else if (m.t === 'add') this.add(p, id);
    else if (m.t === 'answer') {
      if (!p.asks.delete(id)) return;
      if (m.yes === true && other?.ws) this.befriend(p, other);
      else this.refused.set(`${id}>${p.id}`, Date.now() + QUIET_MS);
      this.tellAsks(p);
    } else if (m.t === 'remove') {
      p.friends.delete(id);
      this.tellFriends(p);
      this.tellFriends(other);
    } else if (m.t === 'invite') {
      if (!other || !this.friends(p, other) || other.party === p.party && p.party) return;
      if (!allow(p.invited, INVITES_A_MINUTE)) { say(p, { t: 'no', why: 'slow' }); return; }
      if ((p.party?.members.length ?? 1) >= MOST_IN_PARTY) { say(p, { t: 'no', why: 'party_full' }); return; }
      // each has invited the other: that is a yes
      if (p.invites.has(id)) { this.enter(p, other); return; }
      other.invites.add(p.id);
      this.tellAsks(other);
    } else if (m.t === 'come') { // the answer to an invite
      if (!p.invites.delete(id)) return;
      if (m.yes === true && other?.ws && this.friends(p, other)) this.enter(p, other);
      this.tellAsks(p);
    } else if (m.t === 'leave') this.quit(p);
    else if (m.t === 'queue') this.queue(p, Number(m.size), m);
    else if (m.t === 'exhibition') this.exhibition(p, Number(m.size));
    else if (m.t === 'call') this.call(p, String(m.code));
  }

  // ---- friends ----
  private friends(a: Person, b: Person | undefined): boolean { return !!b?.ws && a.friends.has(b.id) && b.friends.has(a.id) && !apart(a.who, b.who); }
  private add(p: Person, id: string): void {
    const other = this.people.get(id);
    if (id === p.id) { say(p, { t: 'no', why: 'self', id }); return; }
    if (!allow(p.asked, ASKS_A_MINUTE)) { say(p, { t: 'no', why: 'slow', id }); return; }
    if (other && this.friends(p, other)) { say(p, { t: 'no', why: 'already', id }); return; }
    // (a wrong ID and someone who isn't playing look the same, so IDs can't be found by guessing who exists)
    if (!isId(id) || !other?.ws) { say(p, { t: 'no', why: 'not_here', id }); return; }
    if (p.who.blocks.has(other.who.tag)) { say(p, { t: 'no', why: 'blocked', id }); return; }
    if (p.friends.size >= MOST_FRIENDS) { say(p, { t: 'no', why: 'full', id }); return; }
    if (p.asks.delete(id)) { this.befriend(p, other); this.tellAsks(p); return; } // they had asked already
    say(p, { t: 'asked', id });
    // asked again too soon after a "no", or too many waiting, or requests turned off, or the asker blocked: the asker is told the same, the other isn't bothered
    if (!other.open || other.who.blocks.has(p.who.tag) || (this.refused.get(`${p.id}>${id}`) ?? 0) > Date.now() || other.asks.size >= MOST_WAITING || other.asks.has(p.id)) return;
    other.asks.add(p.id);
    this.tellAsks(other);
  }
  private befriend(a: Person, b: Person): void {
    a.friends.add(b.id);
    b.friends.add(a.id);
    say(a, { t: 'added', id: b.id, name: b.name, look: b.look });
    say(b, { t: 'added', id: a.id, name: a.name, look: a.look });
    this.tellFriends(a);
    this.tellFriends(b);
  }

  // ---- parties ----
  private enter(p: Person, host: Person): void {
    if (host.party && host.party === p.party) return;
    if ((host.party?.members.length ?? 1) >= MOST_IN_PARTY) { say(p, { t: 'no', why: 'party_full' }); return; }
    this.quit(p);
    host.party ??= { members: [host] };
    host.party.members.push(p);
    p.party = host.party;
    p.invites.clear();
    this.tellParty(p.party);
  }
  private quit(p: Person): void {
    const party = p.party;
    if (!party) return;
    p.party = null;
    party.members = party.members.filter((o) => o !== p);
    this.tellParty(null, p);
    if (party.members.length > 1) { this.tellParty(party); return; }
    for (const o of party.members) { // one player is not a party
      o.party = null;
      this.tellParty(null, o);
      if (!o.ws) { if (o.gone) clearTimeout(o.gone); this.people.delete(o.id); }
    }
  }
  // The players who go where `p` goes: the whole party if they lead it, themselves if they have none.
  private led(p: Person): Person[] | null {
    if (!p.party) return [p];
    if (p.party.members[0] !== p) { say(p, { t: 'no', why: 'not_leader' }); return null; }
    return p.party.members.filter((o) => o.ws);
  }
  // Into a quick match, all on one side. The leader goes first; the rest are told once they are in.
  private queue(p: Person, size: number, m: Record<string, unknown>): void {
    const all = this.led(p);
    if (!all || ![1, 2, 3, 4].includes(size)) return;
    const mode = checkMode(m.mode), ranked = m.ranked === true;
    const game = ranked ? rankedGame(mode, size) : null;
    if (ranked ? !game || game.soon : MODES[mode].size && MODES[mode].size !== size) { say(p, { t: 'no', why: 'not_a_game' }); return; }
    if (all.length > size) { say(p, { t: 'no', why: 'too_many' }); return; }
    this.send(all, 'quick', size, (came) => this.rooms.quick(size, all.length, came, { mode, ranked, rating: checkRating(m.rating) }, all.map((o) => o.who)), { mode, ranked });
  }
  // Into a room of their own.
  private exhibition(p: Person, size: number): void {
    const all = this.led(p);
    if (all && [1, 2, 3, 4].includes(size)) this.send(all, 'friend', size, (came) => this.rooms.own(all.length, came));
  }
  private send(all: Person[], how: 'quick' | 'friend', size: number, places: (came: () => void) => ReturnType<RoomServer['quick']>, what: object = {}): void {
    const at = places(() => { for (let i = 1; i < all.length; i++) go(i); });
    const go = (i: number): void => say(all[i], { t: 'go', how, size, ...what, code: at?.code, ticket: at?.tickets[i] });
    if (at) go(0); else say(all[0], { t: 'no', why: 'failed' });
  }
  // The leader is in a room of their own already: the rest of the party come to it too.
  private call(p: Person, code: string): void {
    if (p.party?.members[0] !== p) return;
    for (const o of p.party.members) {
      if (o === p || !o.ws) continue;
      const at = this.rooms.place(code);
      if (at) say(o, { t: 'go', how: 'friend', size: 1, code, ticket: at.tickets[0] });
    }
  }

  // ---- telling ----
  private tellFriends(p: Person | undefined): void {
    if (!p?.ws) return;
    const here = [...p.friends].map((id) => this.people.get(id)).filter((o): o is Person => !!o && this.friends(p, o));
    say(p, { t: 'friends', here: here.map((o) => ({ id: o.id, name: o.name, look: o.look })) });
  }
  private tellAsks(p: Person): void {
    const list = (ids: Set<string>): object[] => [...ids].map((id) => this.people.get(id)).filter((o) => o?.ws).map((o) => ({ id: o!.id, name: o!.name, look: o!.look }));
    say(p, { t: 'asks', friends: list(p.asks), party: list(p.invites) });
  }
  private tellParty(party: Party | null, only?: Person): void {
    const m = { t: 'party', members: party ? party.members.map((o) => ({ id: o.id, name: o.name, look: o.look, here: o.ws !== null })) : [] };
    for (const o of only ? [only] : party?.members ?? []) say(o, m);
  }
  private check(): void {
    const now = Date.now();
    for (const [k, until] of this.refused) if (until < now) this.refused.delete(k);
    for (const p of this.people.values()) {
      if (!p.ws) continue;
      if (!p.alive) { p.ws.terminate(); continue; }
      p.alive = false;
      p.ws.ping();
    }
  }
}

const say = (p: Person, m: object): void => { if (p.ws?.readyState === WebSocket.OPEN) p.ws.send(JSON.stringify(m)); };
// at most `most` in the last minute
function allow(times: number[], most: number): boolean {
  const now = Date.now();
  while (times.length && times[0] < now - 60_000) times.shift();
  if (times.length >= most) return false;
  times.push(now);
  return true;
}
