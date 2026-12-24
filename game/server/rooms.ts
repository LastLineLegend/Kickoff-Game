// Our own online rooms: the part Patch's servers play when the game is on Patch. It brings players together (by a
// room code, or a quick match) and passes their messages on. It never runs the match: one player's browser, the
// room's host, does that (src/net/rooms.ts), and this only says who the host is.
//
// One connection (a WebSocket) is one player in one room. It opens, asks to create, join or quick match, and closing
// it is leaving. Words go as JSON text; the match itself goes as bytes, many times a second.
// Nothing about a player is kept: names are built from ready-made words (src/game/playername.ts), looks are
// picked from lists (src/game/look.ts), both are checked here, and a room is forgotten when it empties.
//
// The page's half is src/net/server-rooms.ts. This is used by vite.config.ts (npm run dev) and server/main.ts.

import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Http2SecureServer } from 'node:http2';
import type { Duplex } from 'node:stream';
import { type RawData, WebSocket, WebSocketServer } from 'ws';
import { DEFAULT_LOOK, type Look, checkLook } from '../src/game/look.ts';
import { nameText, readName, surprise } from '../src/game/playername.ts';
import { checkRating } from '../src/game/rank.ts';
import { MOST_BLOCKED, isTag } from '../src/net/blocks.ts';
import type { ModeId } from '../src/sim/modes.ts';
import { QUICK_CHAT } from '../src/ui/chat.ts';

// ---- numbers to change ----
const MOST_IN_ROOM = 8; // four a side
const MOST_ROOMS = 200;
const MOST_CONNECTIONS = 600;
const TEXT_A_SECOND = 40; // messages a player may send a second; more are dropped
const BYTES_A_SECOND = 150; // fast updates (states, inputs) a player may send a second
const SIZE_A_SECOND = 128 * 1024; // bytes of all kinds a player may send a second: three times what a full 4v4 needs
const MOST_TEXT = 16 * 1024; // letters in one message
const MOST_BYTES = 4096; // bytes in one fast update
const AWAY_MS = 5000; // a host who hides the game this long hands the match to someone else
const CHECK_MS = 10_000; // how often each connection is checked for being alive
const ASK_MS = 10_000; // a connection that asks for no room in this time is closed
const WRONG_A_MINUTE = 10; // wrong room codes one address may try in a minute
const MOST_FROM_ONE = 32; // connections from one address (a whole home or school shares one)
const HOLD_MS = 15_000; // how long a place is kept for a player who has been told to come
const BEHIND = 64 * 1024; // bytes waiting for a slow player before fast updates to them are skipped

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0 or 1: they look alike

// The kinds of message the game sends (src/net/rooms.ts); anything else is dropped. Chat is the quick chat lines only,
// so nobody can type at a stranger.
const KINDS = new Set(['s', 'i', 'team', 'body', 'chat']);
const LINES = new Set(QUICK_CHAT.flatMap((g) => g.lines));

type Side = 0 | 1;
// What a search is for: the kind of match (sim/modes.ts) and whether it is ranked, with the searcher's points if so.
export type Search = { mode: ModeId; ranked: boolean; rating: number };
const CASUAL: Search = { mode: 'soccer', ranked: false, rating: 0 };
// Who a player is, for "don't match me with this player again" (src/net/blocks.ts): their own tag, and the tags of those
// they keep away from. Both are forgotten when they leave.
export type Who = { tag: string; blocks: Set<string> };
export const tagOf = (key: unknown): string => createHash('sha256').update(`kickoff tag ${typeof key === 'string' && /^[0-9a-f]{32}$/.test(key) ? key : randomUUID()}`).digest('hex').slice(0, 12);
export const checkBlocks = (v: unknown): Set<string> => new Set(Array.isArray(v) ? v.filter(isTag).slice(0, MOST_BLOCKED) : []);
export const apart = (a: Who, b: Who): boolean => a.blocks.has(b.tag) || b.blocks.has(a.tag); // whichever of the two asked for it
type Player = { who: Who; id: string; name: string; look: Look; slot: number; side: Side | null; ws: WebSocket; room: Room | null; alive: boolean; away: ReturnType<typeof setTimeout> | null; hidden: boolean; second: number; texts: number; bytes: number; size: number; rating: number };
// `quick`: a room for quick match, where the server says who plays on which side, so that a party stays together.
// `held`: places kept for players who are on their way, each with a ticket only that player is told.
type Held = { ticket: string; side: Side | null; until: number; came: (() => void) | null; who: Who | null };
type Room = { code: string; max: number; players: Player[]; host: string; data: unknown; listed: boolean; quick: boolean; held: Held[]; gone: Pick<Player, 'id' | 'name' | 'who'>[]; mode: ModeId; ranked: boolean; started: boolean }; // gone: the last few who left, who can still be blocked; started: a ranked match has begun, so nobody else comes in
export type Places = { code: string; tickets: string[] };

export class RoomServer {
  rooms = new Map<string, Room>();
  players = new Set<Player>();
  // the address to put in invite links when the host's own page is on this computer (home play); null: the page's own
  share: string | null;
  private wss = new WebSocketServer({ noServer: true, maxPayload: MOST_TEXT + 1024, perMessageDeflate: false });
  private timer: ReturnType<typeof setInterval>;
  private forget: ReturnType<typeof setInterval>;
  private wrong = new Map<string, number>(); // wrong codes tried this minute, by address

  constructor(share: string | null = null) {
    this.share = share;
    this.wss.on('connection', (ws) => this.arrive(ws));
    this.timer = setInterval(() => this.check(), CHECK_MS);
    this.timer.unref();
    this.forget = setInterval(() => this.wrong.clear(), 60_000);
    this.forget.unref();
  }

  // Answer at /rooms on a web server that is already running.
  attach(server: Pick<Server, 'on'> | Http2SecureServer): void {
    (server as Pick<Server, 'on'>).on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      if ((req.url ?? '').split('?')[0] !== '/rooms') return; // (Vite's own live reload uses the same server)
      const from = addressOf(req);
      if (!sameSite(req) || this.players.size >= MOST_CONNECTIONS || crowded(this.wss.clients, from)) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
      this.wss.handleUpgrade(req, socket, head, (ws) => { FROM.set(ws, from); this.wss.emit('connection', ws, req); });
    });
  }
  close(): void {
    clearInterval(this.timer);
    clearInterval(this.forget);
    for (const p of this.players) p.ws.terminate();
    this.wss.close();
  }

  // ---- one player ----
  private arrive(ws: WebSocket): void {
    const p: Player = { who: { tag: tagOf(null), blocks: new Set() }, id: randomUUID().slice(0, 8), name: '', look: DEFAULT_LOOK, slot: 0, side: null, ws, room: null, alive: true, away: null, hidden: false, second: 0, texts: 0, bytes: 0, size: 0, rating: checkRating(null) };
    this.players.add(p);
    const ask = setTimeout(() => { if (!p.room) ws.close(4000, 'idle'); }, ASK_MS);
    ws.on('pong', () => { p.alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => { clearTimeout(ask); this.leave(p); this.players.delete(p); });
    ws.on('message', (raw: RawData, binary: boolean) => {
      const now = Math.floor(Date.now() / 1000);
      if (now !== p.second) { p.second = now; p.texts = 0; p.bytes = 0; p.size = 0; }
      const buf = raw as Buffer;
      if ((p.size += buf.length) > SIZE_A_SECOND) return;
      if (binary) {
        if (++p.bytes <= BYTES_A_SECOND && buf.length >= 1 && buf.length <= MOST_BYTES) this.stream(p, buf);
        return;
      }
      if (++p.texts > TEXT_A_SECOND || buf.length > MOST_TEXT) return;
      let m: unknown;
      try { m = JSON.parse(buf.toString('utf8')); } catch { return; }
      if (m && typeof m === 'object') this.hear(p, m as Record<string, unknown>);
    });
  }

  private hear(p: Player, m: Record<string, unknown>): void {
    const r = p.room;
    if (m.t === 'clock') { say(p, { t: 'clock', c: m.c, s: Date.now() }); return; }
    if (!r) {
      const name = readName(m.name);
      p.name = name ? nameText(name) : '';
      p.look = checkLook(m.look);
      p.rating = checkRating(m.rating);
      p.who = { tag: tagOf(m.key), blocks: checkBlocks(m.blocks) };
      const max = m.max === 2 || m.max === 4 || m.max === 6 ? m.max : MOST_IN_ROOM;
      if (m.t === 'create') this.enter(p, this.make(max, false));
      else if (m.t === 'quick') {
        const at = this.quick(max / 2, 1, null, CASUAL, [p.who]);
        this.enter(p, at ? this.rooms.get(at.code) as Room : 'failed', at?.tickets[0]);
      } else if (m.t === 'join') {
        const from = FROM.get(p.ws) ?? '', tries = this.wrong.get(from) ?? 0;
        const room = this.rooms.get(String(m.code ?? '').toUpperCase());
        if (from && tries >= WRONG_A_MINUTE) { this.enter(p, 'too_many'); return; } // (so nobody can find a room by trying codes)
        if (!room && from) this.wrong.set(from, tries + 1);
        this.enter(p, room ?? 'room_not_found', m.ticket);
      }
      return;
    }
    if (m.t === 'send') {
      const body = m.m as { k?: unknown; t?: unknown } | null;
      if (!body || typeof body !== 'object' || !KINDS.has(body.k as string)) return;
      if (body.k === 'chat' && !LINES.has(body.t as string)) return;
      const text = JSON.stringify({ t: 'message', from: p.id, at: Date.now(), m: body });
      for (const o of r.players) if (o !== p && (m.to == null || m.to === o.id)) send(o, text);
    } else if (m.t === 'data') {
      if (r.host !== p.id) return; // only the host says how the room stands
      r.data = m.d;
      if (r.ranked && (m.d as { stage?: unknown } | null)?.stage === 'match') r.started = true;
      const text = JSON.stringify({ t: 'data', d: r.data });
      for (const o of r.players) if (o !== p) send(o, text);
    } else if (m.t === 'block') {
      const o = [...r.players, ...r.gone].find((x) => x.id === m.id && x !== p);
      if (!o) return;
      p.who.blocks.add(o.who.tag);
      say(p, { t: 'blocked', id: o.id, tag: o.who.tag, name: o.name }); // (only the one who asked is told)
    } else if (m.t === 'listed') {
      if (r.host === p.id) r.listed = m.on === true;
    } else if (m.t === 'hidden') {
      p.hidden = m.on === true;
      if (p.away) clearTimeout(p.away);
      // a hidden page runs slowly, so everyone's match would: someone who is looking takes over
      p.away = p.hidden ? setTimeout(() => {
        const next = p.room?.players.find((o) => !o.hidden);
        if (p.room && p.room.host === p.id && next) this.setHost(p.room, next);
      }, AWAY_MS) : null;
    }
  }

  // The match's bytes, passed on with one byte in front that says who sent them.
  private stream(p: Player, bytes: Buffer): void {
    if (!p.room) return;
    const out = Buffer.allocUnsafe(bytes.length + 1);
    out[0] = p.slot;
    bytes.copy(out, 1);
    const host = p.room.host;
    for (const o of p.room.players) {
      if (p.id !== host && o.id !== host) continue; // a player's controls are for the host alone; the host's picture of the match is for everyone
      // (each update replaces the one before, so one that would only arrive late is better not sent)
      if (o !== p && o.ws.readyState === WebSocket.OPEN && o.ws.bufferedAmount < BEHIND) o.ws.send(out, { binary: true });
    }
  }

  // ---- rooms ----
  private make(max: number, quick: boolean, what = CASUAL): Room | 'failed' {
    if (this.rooms.size >= MOST_ROOMS) return 'failed';
    let code: string;
    do code = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.rooms.has(code));
    const room: Room = { code, max, players: [], host: '', data: null, listed: quick, quick, held: [], gone: [], mode: what.mode, ranked: what.ranked, started: false };
    this.rooms.set(code, room);
    return room;
  }
  // Places for `n` players who belong together (a party, or one player alone) in a quick match of `size` a side, all on
  // one side: in the fullest room that has them (ranked: the one whose players' points are closest), or else in a new
  // one. Only rooms for the same kind of match count, and ranked ones never mix with the others. Null: there is no room to be had.
  // `came` is called when the first of them is in the room. `whos`: who they are; nobody is put in a room with a player
  // they keep away from, or who keeps away from them.
  quick(size: number, n: number, came: (() => void) | null = null, what = CASUAL, whos: Who[] = []): Places | null {
    let room: Room | null = null, side: Side = 0, best = -Infinity;
    for (const r of this.rooms.values()) {
      if (!r.quick || !r.listed || r.started || r.max !== size * 2 || r.mode !== what.mode || r.ranked !== what.ranked) continue;
      if (whos.some((w) => keepsOut(r, w))) continue;
      const free = [0, 1].map((s) => size - taken(r, s as Side));
      const s: Side = free[1] > free[0] ? 1 : 0; // the emptier side
      const good = r.ranked ? -Math.abs(points(r) - what.rating) : r.players.length;
      if (free[s] >= n && good > best) { room = r; side = s; best = good; }
    }
    if (!room) {
      const made = this.make(size * 2, true, what);
      if (made === 'failed') return null;
      room = made;
    }
    return this.hold(room, n, side, came, whos);
  }
  // A room of a party's own (Exhibition): nobody else is brought to it, and its players pick their sides.
  own(n: number, came: (() => void) | null = null): Places | null {
    const room = this.make(MOST_IN_ROOM, false);
    return room === 'failed' ? null : this.hold(room, n, null, came);
  }
  // A place in a room that is already there, for someone who has just come to the party. Null: it is full or gone.
  place(code: string): Places | null {
    const r = this.rooms.get(code);
    return !r || r.quick || r.players.length + waiting(r).length >= r.max ? null : this.hold(r, 1, null, null);
  }
  private hold(r: Room, n: number, side: Side | null, came: (() => void) | null, whos: Who[] = []): Places {
    const tickets = Array.from({ length: n }, () => randomUUID());
    const until = Date.now() + HOLD_MS;
    tickets.forEach((ticket, i) => r.held.push({ ticket, side, until, came: i ? null : came, who: whos[i] ?? null }));
    // nobody came at all: the room goes
    setTimeout(() => { if (!r.players.length && !waiting(r).length && this.rooms.get(r.code) === r) this.rooms.delete(r.code); }, HOLD_MS + 100).unref();
    return { code: r.code, tickets };
  }
  private enter(p: Player, r: Room | string, ticket?: unknown): void {
    const held = typeof r === 'string' ? undefined : waiting(r).find((h) => h.ticket === ticket);
    if (typeof r !== 'string') {
      if (r.started || (r.ranked && !held)) r = 'room_full';
      else if (held) { r.held = r.held.filter((h) => h !== held); p.side = held.side; if (held.who) p.who = held.who; }
      else if (r.quick && keepsOut(r, p.who)) r = 'room_full';
      else if (r.quick) { // (by its code)
        const s: Side = taken(r, 1) < taken(r, 0) ? 1 : 0;
        if (taken(r, s) < r.max / 2) p.side = s; else r = 'room_full';
      } else if (r.players.length + waiting(r).length >= r.max) r = 'room_full';
    }
    if (typeof r === 'string') { say(p, { t: 'refused', why: r }); p.ws.close(4001, r); return; }
    // no name, or one that someone here has already: another is made up
    while (!p.name || r.players.some((o) => o.name === p.name)) p.name = nameText(surprise());
    while (r.players.some((o) => o.slot === p.slot)) p.slot++;
    p.room = r;
    r.players.push(p);
    if (!r.host) r.host = p.id;
    say(p, { t: 'room', you: p.id, code: r.code, max: r.max, mode: r.mode, ranked: r.ranked, host: r.host, data: r.data, players: who(r), share: this.share });
    for (const o of r.players) if (o !== p) say(o, { t: 'join', id: p.id, players: who(r) });
    held?.came?.();
  }
  private leave(p: Player): void {
    const r = p.room;
    p.room = null;
    if (p.away) clearTimeout(p.away);
    if (!r) return;
    r.players = r.players.filter((o) => o !== p);
    r.gone = [...r.gone, { id: p.id, name: p.name, who: p.who }].slice(-MOST_IN_ROOM);
    if (!r.players.length) { if (!waiting(r).length) this.rooms.delete(r.code); else r.host = ''; return; }
    for (const o of r.players) say(o, { t: 'leave', id: p.id, players: who(r) });
    if (r.host === p.id) this.setHost(r, r.players.find((o) => !o.hidden) ?? r.players[0]);
  }
  private setHost(r: Room, p: Player): void {
    r.host = p.id;
    for (const o of r.players) say(o, { t: 'host', id: p.id });
  }
  // a connection that did not answer since the last check is gone (a closed laptop, a lost network)
  private check(): void {
    for (const p of this.players) {
      if (!p.alive) { p.ws.terminate(); continue; }
      p.alive = false;
      p.ws.ping();
    }
  }
}

const who = (r: Room): object[] => r.players.map((p) => ({ id: p.id, name: p.name, look: p.look, slot: p.slot, side: p.side, ...(r.ranked ? { rating: p.rating } : {}) }));
const points = (r: Room): number => r.players.reduce((a, p) => a + p.rating, 0) / Math.max(1, r.players.length);
const waiting = (r: Room): Held[] => r.held.filter((h) => h.until > Date.now());
// whether someone in a room, or on the way to it, and `w` are to be kept apart
const keepsOut = (r: Room, w: Who): boolean => r.players.some((p) => apart(p.who, w)) || waiting(r).some((h) => h.who && apart(h.who, w));
// places on a side that are taken or kept
const taken = (r: Room, s: Side): number => r.players.filter((p) => p.side === s).length + waiting(r).filter((h) => h.side === s).length;
const send = (p: Player, text: string): void => { if (p.ws.readyState === WebSocket.OPEN) p.ws.send(text); };
const say = (p: Player, m: object): void => send(p, JSON.stringify(m));
// Where a connection comes from: kept only while it is open, for the limits, and never written down.
const FROM = new WeakMap<WebSocket, string>();
export function addressOf(req: IncomingMessage): string {
  if (process.env.PORT === undefined) return req.socket.remoteAddress ?? '';
  // on a hosting service every connection comes through its own front door, which says who is behind it
  const said = req.headers['cf-connecting-ip'] ?? String(req.headers['x-forwarded-for'] ?? '').split(',')[0];
  return String(said).trim();
}
export function crowded(all: Set<WebSocket>, from: string): boolean {
  let n = 0;
  if (from) for (const ws of all) if (FROM.get(ws) === from) n++;
  return n >= MOST_FROM_ONE;
}
export const cameFrom = (ws: WebSocket, from: string): void => { FROM.set(ws, from); };
// Only the game's own page may connect: a browser says which site a page is from. A game opened from a file (the
// one-file version, on a friend's computer) comes from no site, which browsers say in one of these ways; a hosting
// service lets it in too. That gives nothing away: nobody is signed in here, and all the limits above still count.
// Not at home, where the server is for the people in the house.
const FROM_A_FILE = ['null', 'file://'];
export function sameSite(req: IncomingMessage): boolean {
  if (process.env.PORT !== undefined && FROM_A_FILE.includes(req.headers.origin ?? '')) return true;
  try { return new URL(req.headers.origin ?? '').host === req.headers.host; } catch { return false; }
}
