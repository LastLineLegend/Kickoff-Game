// Rooms on our own server (server/rooms.ts), in the same shape as Patch's own `window.patch.rooms`, so rooms.ts and
// everything above it work the same on either. One WebSocket is one room: opening it asks for the room, closing it
// leaves. Loaded by game/game.ts when the game is not on Patch.

import { type Look, myLook } from '../game/look.ts';
import { myName, nameText } from '../game/playername.ts';
import { blocked } from './blocks.ts';
import { myKey } from './social.ts';

type Player = { id: string; name: string; look: Look; slot: number; rating?: number };
type Told = { t: string; [k: string]: unknown };
type Handler = (...a: unknown[]) => void;

const WAIT_MS = 75_000; // a free host that has gone to sleep can take a minute to wake
const BEHIND = 32 * 1024; // bytes still waiting to go before a fast update is skipped
const fail = (code: string): Error => Object.assign(new Error(code), { code });

class ServerRoom {
  code: string; me: Player; players: Player[]; host: string; data: unknown; max: number; mode: unknown; ranked: boolean;
  private ws: WebSocket;
  private share: string | null;
  private hs = new Map<string, Handler[]>();
  private left = false;
  private clock: ReturnType<typeof setInterval>;
  private offset = Date.now() - performance.now(); // the server's clock less this page's
  private samples: { trip: number; offset: number }[] = [];
  private seen = (): void => this.say({ t: 'hidden', on: document.hidden });

  constructor(ws: WebSocket, m: Told) {
    this.ws = ws;
    this.code = m.code as string; this.max = m.max as number; this.host = m.host as string; this.data = m.data;
    this.mode = m.mode; this.ranked = m.ranked === true;
    this.players = m.players as Player[];
    this.me = this.players.find((p) => p.id === m.you) as Player;
    this.share = m.share as string | null;
    ws.onmessage = (e) => this.hear(e.data);
    ws.onclose = () => this.end('lost');
    document.addEventListener('visibilitychange', this.seen);
    if (document.hidden) this.seen();
    for (let i = 0; i < 5; i++) setTimeout(() => this.askClock(), i * 150);
    this.clock = setInterval(() => this.askClock(), 5000);
  }
  get isHost(): boolean { return this.host === this.me.id; }
  on(e: string, f: Handler): void { this.hs.set(e, [...(this.hs.get(e) ?? []), f]); }
  private fire(e: string, ...a: unknown[]): void {
    for (const f of this.hs.get(e) ?? []) { try { f(...a); } catch (err) { console.error('room handler', e, err); } }
  }
  private say(m: object): void { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }

  private hear(raw: unknown): void {
    if (raw instanceof ArrayBuffer) {
      const b = new Uint8Array(raw), from = this.players.find((p) => p.slot === b[0]);
      if (from) this.fire('stream', b.subarray(1), from.id);
      return;
    }
    const m = JSON.parse(raw as string) as Told;
    if (m.t === 'message') this.fire('message', m.m, m.from, m.at);
    else if (m.t === 'blocked') this.fire('blocked', m.id, m.tag, m.name);
    else if (m.t === 'data') { this.data = m.d; this.fire('data', m.d); }
    else if (m.t === 'join') { this.players = m.players as Player[]; this.fire('join', this.players.find((p) => p.id === m.id)); }
    else if (m.t === 'leave') {
      const gone = this.players.find((p) => p.id === m.id);
      this.players = m.players as Player[];
      this.fire('leave', gone);
    } else if (m.t === 'host') { this.host = m.id as string; this.fire('host', this.host); }
    else if (m.t === 'clock') {
      // the server's time when it answered was about half the trip ago; the quickest of the last few trips says it best
      const now = performance.now(), trip = now - (m.c as number);
      this.samples.push({ trip, offset: (m.s as number) + trip / 2 - now });
      if (this.samples.length > 12) this.samples.shift();
      this.offset = this.samples.reduce((a, b) => (b.trip < a.trip ? b : a)).offset;
    }
  }
  private askClock(): void { this.say({ t: 'clock', c: performance.now() }); }
  now(): number { return performance.now() + this.offset; }

  send(m: unknown, o?: { to?: string }): void { this.say({ t: 'send', to: o?.to ?? null, m }); }
  setData(d: unknown): void {
    if (!this.isHost) throw fail('not_host');
    this.data = d;
    this.say({ t: 'data', d });
  }
  block(id: string): void { this.say({ t: 'block', id }); } // answered with 'blocked'
  setListed(on: boolean): void { this.say({ t: 'listed', on }); }
  stream(bytes: Uint8Array): boolean {
    if (this.ws.readyState === WebSocket.OPEN && this.ws.bufferedAmount < BEHIND) this.ws.send(bytes.slice());
    return true;
  }
  // No direct links between players: they would show each player's internet address to the others.
  link(): Promise<never> { return Promise.reject(fail('no_direct_links')); }
  async invite(): Promise<{ link: string; copied: boolean }> {
    // a page on the computer that runs the game knows it by an address that only works there
    const here = ['127.0.0.1', 'localhost'].includes(location.hostname);
    // Play Kickoff lets no other computer in, so there is no link to give (the lobby shows these words in its place)
    if (here && !this.share) return { link: 'To invite, start Play Online at Home', copied: false };
    const link = `${here && this.share ? this.share : location.origin}/?room=${this.code}`;
    try { await navigator.clipboard.writeText(link); return { link, copied: true }; } catch { return { link, copied: false }; }
  }
  leave(): void { this.end('left'); }
  private end(why: string): void {
    if (this.left) return;
    this.left = true;
    clearInterval(this.clock);
    document.removeEventListener('visibilitychange', this.seen);
    this.ws.close();
    this.fire('close', { code: why });
  }
}

let car = (): string => ''; // the car this player drives, for their banner
function ask(what: object): Promise<ServerRoom> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/rooms`);
    ws.binaryType = 'arraybuffer';
    const late = setTimeout(() => { ws.close(); reject(fail('failed')); }, WAIT_MS);
    ws.onopen = () => { const n = myName(); ws.send(JSON.stringify({ ...what, name: n ? nameText(n) : null, look: myLook(car()), key: myKey(), blocks: blocked().map((b) => b.tag) })); };
    ws.onclose = () => { clearTimeout(late); reject(fail('failed')); };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data as string) as Told;
      if (m.t === 'refused') { clearTimeout(late); reject(fail(m.why as string)); }
      else if (m.t === 'room') { clearTimeout(late); resolve(new ServerRoom(ws, m)); }
    };
  });
}

export function installServerRooms(playerCar: () => string): void {
  car = playerCar;
  (globalThis as { patch?: unknown }).patch = {
    rooms: {
      create: (o: { max: number }) => ask({ t: 'create', max: o.max }),
      join: (code: string, ticket?: string, rating?: number) => ask({ t: 'join', code, ticket, rating }),
      quickMatch: (o: { max: number }) => ask({ t: 'quick', max: o.max }),
    },
    getLaunch: async () => ({ room: new URLSearchParams(location.search).get('room')?.toUpperCase().slice(0, 6) || null }),
    has: (name: string) => name === 'rooms' || name === 'fast_lane',
    mostBytes: 4096, // (server/rooms.ts MOST_BYTES)
    social: true, // (net/social.ts) friends and parties
    ownNames: true, // (game/playername.ts) players pick a name here before their first room
    quickChatOnly: true, // (ui/chat.ts) no typing to other players; the server drops it too
  };
}
