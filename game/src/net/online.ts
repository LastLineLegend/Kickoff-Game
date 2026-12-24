// Online play, joined to the game. Loaded only on Patch (window.patch.rooms) or with ?online; otherwise the game never
// touches this folder. This is what a lobby screen talks to (`game.net`): see the "for a lobby" block below.
//
// It owns the room (rooms.ts) and this page's side of the match: a HostSession when this page is the room's host,
// a ClientSession otherwise. The game's own loop steps them (game.ts: tick() for the host, clientFrame() for the
// rest) and calls pump() at the end of each frame to send what is due.

import type { Game } from '../game/game.ts';
import { needsName } from '../game/playername.ts';
import { ClientSession } from './client.ts';
import { HostSession, SEAT_BOT, SEAT_LOCAL, SEAT_REMOTE } from './host.ts';
import { type Rooms, type RoomsState, type Size, type StageInfo, createRooms } from './rooms.ts';
import { checkMutators, rulesFor } from '../sim/rules.ts';
import { block, unblock } from './blocks.ts';
import { Reader } from './bytes.ts';
import { type Search, Social } from './social.ts';
import type { ModeId } from '../sim/modes.ts';
import { myRating } from '../game/rank.ts';
import { REC, newHead, readBody, readHead, readInputHead } from './wire.ts';

const STATE_EVERY = 4; // steps between the host's states (30 a second)
// A new host waits this long at most for the others' resent controls before it plays the steps since the old host's
// last state again (they come at once over a fast line; the wait is only for a slow or lost one).
const TAKEOVER_WAIT_MS = 200;

export class Online {
  game: Game;
  rooms: Rooms;
  host: HostSession | null = null;
  client: ClientSession | null = null;
  active = false; // an online match is being played on this page
  size: Size = 1;
  seat = -1;
  social: Social | null = null; // friends and parties: only on our own server
  // ---- for a lobby ----
  // What to show: rooms.state (phase 'off' | 'idle' | 'joining' | 'lobby' | 'match', code, players with sides, host,
  // size, quick, why). Set onChange to be told whenever it changes.
  onChange: ((s: RoomsState) => void) | null = null;
  onChat: ((from: string, text: string, team: boolean) => void) | null = null; // someone else's chat message (their player id)
  chat(text: string, team = false): void { this.rooms.sendChat(text, team); }
  get state(): RoomsState { return this.rooms.state; }
  get available(): boolean { return this.rooms.available; } // false anywhere but on Patch: show no online play
  create(size: Size = 1): Promise<void> { return this.rooms.friend(size); } // a room for friends; then invite()
  join(code: string): Promise<void> { return this.rooms.join(code); }
  quick(size: Size): Promise<void> { return this.rooms.quick(size); } // 1v1 to 4v4 with whoever is looking
  // A quick match for this player and their party, all on one side. The server says where to go (go, below).
  // `what`: { mode } for one of the other kinds of match, { ranked: true } for one that counts. While it waits, `state`
  // has mode, ranked and everyone found so far, and leave() gives up the search.
  async queue(size: Size, what: Search = {}): Promise<void> {
    if (this.social?.connected) this.social.queue(size, what.ranked ? { rating: myRating(size, what.mode), ...what } : what);
    else if (what.ranked || (what.mode ?? 'soccer') !== 'soccer') this.social?.onNews?.('Looking for the game server');
    else await this.quick(size);
  }
  // A room to play each other in, for this player and their party (Exhibition).
  async exhibition(size: Size = 1): Promise<void> {
    if (this.social?.connected && this.social.party.length > 1) this.social.exhibition(size);
    else await this.create(size);
  }
  // The server has kept a place for this player: there, out of wherever they are.
  go(how: 'friend' | 'quick', size: Size, code: string, ticket: string, what: Search = {}): void {
    if (this.rooms.state.code === code) return;
    if (this.rooms.inRoom || this.rooms.state.phase === 'joining') this.rooms.leave();
    void this.rooms.go(how, size, code, ticket, what.ranked ? myRating(size, what.mode) : undefined);
  }
  setBots(on: boolean): void { this.rooms.setBots(on); } // host only: computer players in the empty places
  setMutators(m: unknown): void { this.rooms.setMutators(m); } // for the rooms this player hosts
  setMode(m: ModeId): void { this.rooms.setMode(m); } // the same, for the kind of match
  // "Don't match me with this player again" (blocks.ts). `met`: everyone who is or was in this room; tag: they are on the list.
  met: { id: string; name: string; tag: string }[] = [];
  private metIn = '';
  block(id: string): void { this.rooms.block(id); }
  unblock(tag: string): void {
    unblock(tag);
    for (const m of this.met) if (m.tag === tag) m.tag = '';
    this.blocksChanged();
  }
  private blocksChanged(): void { this.social?.tellMe(); this.social?.onChange?.(); }
  private meet(s: RoomsState): void {
    if (!s.code) return;
    if (s.code !== this.metIn) { this.metIn = s.code; this.met = []; }
    for (const p of s.players) if (!p.me && !this.met.some((m) => m.id === p.id)) this.met.push({ id: p.id, name: p.name, tag: '' });
  }
  invite(): Promise<unknown> { return this.rooms.invite(); }
  leave(): void { this.rooms.leave(); }
  setSize(n: Size): void { this.rooms.setSize(n); } // host only, in the lobby
  switchTeam(): void { this.rooms.switchTeam(); } // anyone, in the lobby
  start(): void { this.rooms.start(); } // host only: begin the match (also a rematch after full time)
  toLobby(): void { this.rooms.toLobby(); } // host only: back to choosing sides
  launch: string | null = null; // the room code an invite link opened the game with

  private seatIds: (string | null)[] = [];
  // Each player's car and Fantasy mode, by player id: each page tells the others its own. The host's Fantasy mode is
  // the room's: on, everyone is a character; off, everyone is their own car. The computer's cars are the room's default.
  private bodies = new Map<string, { car: string; fantasy: boolean }>();
  private told = '';
  private people = '';
  private peopleChanged(s: RoomsState): void {
    const ids = s.players.map((p) => p.id).sort().join(',');
    const host = s.players.find((p) => p.host)?.id ?? '';
    if (ids + host === this.people) return;
    this.people = ids + host;
    for (const id of [...this.bodies.keys()]) if (!s.players.some((p) => p.id === id)) this.bodies.delete(id);
    this.told = ''; // someone came, or the host changed: say it again for them
    this.tellBody();
    if (this.active) this.game.bodiesChanged(this.roomFantasy());
  }
  // tell the room this page's car and Fantasy mode (again whenever either changes or someone comes)
  tellBody(): void {
    const car = this.game.ownCar(), f = this.game.fantasy, k = car + (f ? '+' : '-');
    if (!this.rooms.inRoom || k === this.told) return;
    this.told = k;
    this.rooms.sendBody(car, f);
  }
  // whether the room plays as characters: the host's Fantasy mode
  roomFantasy(): boolean {
    const s = this.rooms.state, host = s.players.find((p) => p.host);
    if (!host) return false;
    return host.me ? this.game.fantasy : this.bodies.get(host.id)?.fantasy ?? false;
  }
  // what the car in a seat is drawn as: 'panda' (a character), a car's slug, or null for the page's own default car
  bodyOf(seat: number): string | null {
    if (this.roomFantasy()) return 'panda';
    const me = this.rooms.state.players.find((p) => p.me)?.id ?? null;
    const id = seat === this.seat ? me : this.seatIds[seat] ?? null;
    if (!id) return null; // the computer's
    return id === me ? this.game.ownCar() : this.bodies.get(id)?.car ?? null;
  }

  private lastStateTick = -1;
  private lastStateAt = 0;
  // this page has been made host and is gathering the others' controls before it takes the match over
  private promoting: { at: number; inputs: { text: string; seat: number }[]; heard: Set<number>; wasSeat: number } | null = null;

  constructor(game: Game) {
    this.game = game;
    this.rooms = createRooms({
      onBlocked: (id, tag, name) => {
        if (!block(tag, name)) { this.social?.onNews?.('Your blocked list is full'); return; }
        for (const m of this.met) if (m.id === id) m.tag = tag;
        this.blocksChanged();
      },
      onChange: (s) => { this.meet(s); this.peopleChanged(s); this.onChange?.(s); },
      onBody: (from, car, fantasy) => {
        const was = this.bodies.get(from);
        if (was && was.car === car && was.fantasy === fantasy) return;
        this.bodies.set(from, { car, fantasy });
        this.game.bodiesChanged(this.roomFantasy());
      },
      onStage: (stage, info) => this.stage(stage, info),
      onHost: (mine, was) => this.hostChanged(mine, was),
      onState: (text) => { this.client?.onState(text); },
      onChat: (from, text, team) => { if (!this.met.some((m) => m.id === from && m.tag)) this.onChat?.(from, text, team); }, // (nothing more from someone just blocked)
      onInput: (text, seat) => {
        if (this.promoting) {
          this.promoting.inputs.push({ text, seat });
          // heard once a message reaches back to the old host's last state (an older one still on its way does not)
          const r = new Reader(1024), h = { tick: 0, count: 0, skip: false, shown: 0 };
          if (this.client && r.fromText(text) && readInputHead(r, h) && h.tick - h.count + 1 <= this.client.appliedTick + 1) this.promoting.heard.add(seat);
        }
        else this.host?.receiveInput(seat, text);
      },
    });
    if ((globalThis as { patch?: { social?: boolean } }).patch?.social) this.social = new Social(this, () => game.ownCar());
    // a game opened from an invite link goes straight to its room
    void this.rooms.launched().then((code) => {
      this.launch = code;
      if (code && needsName()) this.onChange?.(this.state); // the menus ask for a name first, then join
      else if (code && !this.rooms.inRoom) void this.rooms.join(code);
    });
  }

  private botIds(info: StageInfo): number[] {
    const seats = info.fill ? info.seats : [];
    const out: number[] = [];
    for (let i = 0; i < seats.length; i++) if (seats[i] === null) out.push(i);
    return out;
  }

  // An empty place that the computer doesn't drive either has no car on the pitch.
  private clearEmpty(info: StageInfo): void {
    const world = (this.host ?? this.client)?.world;
    for (let i = 0; world && i < info.seats.length; i++) world.setOut(i, info.seats[i] === null && !info.fill);
  }

  private stage(stage: 'match' | 'seats' | 'lobby' | 'none', info: StageInfo): void {
    if (stage === 'match') {
      this.end(false);
      this.size = info.size;
      this.seat = info.you;
      this.seatIds = [...info.seats];
      if (info.host) this.beginHost(info);
      else if (info.you >= 0) this.beginClient(info);
      // a page that has come into a match and has no car yet waits for the host to give it one ('seats')
    } else if (stage === 'seats') {
      if (this.host) this.applySeats(info);
      else if (!this.client && info.you >= 0 && !info.host) {
        this.size = info.size;
        this.seat = info.you;
        this.beginClient(info);
      }
      this.seatIds = [...info.seats];
      if (this.active) {
        this.game.bots.clear();
        for (const id of this.botIds(info)) this.game.bots.add(id);
        this.clearEmpty(info);
      }
    } else {
      this.end(true);
    }
  }

  private beginHost(info: StageInfo): void {
    const game = this.game;
    const host = new HostSession({ size: info.size, botSkill: game.options.botSkill, replays: true, rules: rulesFor(checkMutators(info.mut), info.mode) });
    host.botFn = (world, car, skill, g) => (game.botFn ? game.botFn(world, car, skill, g as never) : {});
    this.host = host;
    this.client = null;
    this.seatIds = [];
    this.applySeats(info);
    this.lastStateTick = -1;
    this.clearEmpty(info);
    this.active = true;
    game.startOnline(host.world, host.match, info.you >= 0 ? info.you : 0, info.size, this.botIds(info));
  }
  private beginClient(info: StageInfo): void {
    const game = this.game;
    const client = new ClientSession({ size: info.size, seat: info.you, time: () => this.rooms.now(), rules: rulesFor(checkMutators(info.mut), info.mode) });
    client.world.kickoff(); // something sensible to look at until the host's first word
    this.client = client;
    this.host = null;
    this.clearEmpty(info);
    this.active = true;
    game.startOnline(client.world, client.match, info.you, info.size, this.botIds(info));
  }
  // The host's: who drives each car now.
  private applySeats(info: StageInfo): void {
    const host = this.host;
    if (!host) return;
    const me = this.rooms.state.players.find((p) => p.me)?.id ?? null;
    for (let i = 0; i < info.seats.length; i++) {
      const id = info.seats[i];
      const kind = id === null ? SEAT_BOT : id === me ? SEAT_LOCAL : SEAT_REMOTE;
      if (host.seats[i] !== kind || this.seatIds[i] !== id) host.setSeat(i, kind);
    }
    this.seatIds = [...info.seats];
  }

  private hostChanged(mine: boolean, was = ''): void {
    if (!this.active) return;
    if (!mine) {
      this.promoting = null;
      if (this.host) {
        // this page was the host and no longer is (it was put away for a while): it follows the new one like anyone else
        this.host = null;
        this.beginClient({ size: this.size, seats: this.seatIds, you: this.seat, host: false, fill: this.rooms.state.fill, mut: this.rooms.state.mut, mode: this.rooms.state.mode });
      } else this.client?.hostChanged();
      return;
    }
    // this page takes the match over: first the others' controls for the steps since the old host's last state
    const c = this.client;
    if (c && c.started && c.appliedText) {
      // (the old host sent no controls of its own: the state already holds them)
      this.promoting = { at: performance.now(), inputs: [], heard: new Set(), wasSeat: this.seatIds.indexOf(was) };
      return;
    }
    // (no state to go back to: carry on from this page's own picture of the match)
    if (c && c.started) {
      const host = new HostSession({ size: this.size, botSkill: this.game.options.botSkill }, { world: c.world, match: c.match, seq: c.book.heardSeq });
      const game = this.game;
      host.botFn = (world, car, skill, g) => (game.botFn ? game.botFn(world, car, skill, g as never) : {});
      this.host = host;
      this.client = null;
      this.lastStateTick = -1;
      this.seatIds = [];
      game.acc = 0;
      // seats follow at once: rooms.ts sets the room's data again as the new host, which comes back as 'seats'
      for (let i = 0; i < this.size * 2; i++) host.setSeat(i, i === this.seat ? SEAT_LOCAL : SEAT_BOT);
    }
    // (a page that had not yet heard a single state has nothing to carry on: the next 'match' or 'seats' starts it)
  }

  private end(toFreePlay: boolean): void {
    const was = this.active;
    this.active = false;
    this.host = null;
    this.client = null;
    this.seat = -1;
    if (was && toFreePlay) this.game.start({ mode: 'freeplay' });
  }
  // The game was started afresh by something else (a menu) while online: leave the room.
  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.host = null;
    this.client = null;
    this.rooms.leave();
  }

  // Whether the goal replay may be skipped now: on the host, when everyone on another page has asked too.
  skipAgreed(): boolean {
    const h = this.host;
    if (!h) return false;
    for (let i = 0; i < this.size * 2; i++) if (h.seats[i] === SEAT_REMOTE && !h.skipVote[i]) return false;
    return true;
  }

  // The players on other pages, by seat.
  private remoteSeats(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.seatIds.length; i++) if (this.seatIds[i] !== null && i !== this.seat) out.push(i);
    return out;
  }

  // Take the match over from the old host's last state: play the steps since then again, this page's with its own
  // remembered controls and everyone else's with the controls they have just sent again, up to where this page had
  // got. Everyone's own car then stays where they put it, instead of where this page guessed it.
  private takeOver(): void {
    const c = this.client;
    const p = this.promoting;
    this.promoting = null;
    if (!c || !p || !c.appliedText) return;
    const front = c.world.tick;
    const r = new Reader(4096);
    const h = newHead();
    if (!r.fromText(c.appliedText) || !readHead(r, h) || !readBody(r, h, c.world, c.match)) return;
    const game = this.game;
    const host = new HostSession({ size: this.size, botSkill: game.options.botSkill }, { world: c.world, match: c.match, seq: c.book.heardSeq });
    host.botFn = (world, car, skill, g) => (game.botFn ? game.botFn(world, car, skill, g as never) : {});
    for (let i = 0; i < this.size * 2; i++) host.setSeat(i, i === this.seat ? SEAT_LOCAL : this.seatIds[i] ? SEAT_REMOTE : SEAT_BOT);
    for (const m of p.inputs) host.receiveInput(m.seat, m.text);
    const rec = new Int8Array(REC);
    const world = c.world;
    for (let n = 0; world.tick < front && n < 180; n++) {
      if (c.ownRec(world.tick, rec)) host.setLocalRec(rec);
      host.step();
      // (what these steps sounded like was heard already, as this page predicted them)
      world.events.length = 0;
      for (const car of world.cars) car.events.length = 0;
    }
    this.host = host;
    this.client = null;
    this.lastStateTick = -1;
    game.acc = 0;
  }

  // End of every frame: send what is due.
  pump(): void {
    const pr = this.promoting;
    if (pr) {
      const all = this.remoteSeats().every((s) => s === pr.wasSeat || pr.heard.has(s));
      if (all || performance.now() - pr.at > TAKEOVER_WAIT_MS) this.takeOver();
    }
    const host = this.host;
    if (host) {
      // a quick match takes newcomers until its last minute
      const m = host.match;
      this.rooms.setOpen(!this.rooms.state.ranked && m.phase !== 'ended' && !m.overtime && m.clock > 60);
      const tick = host.world.tick;
      const now = performance.now();
      // in a replay, and at full time (when the steps stop, so a state sent by step count would never go and the
      // others would keep the stats and MVP from before the last steps), states go by the clock
      const phase = host.match.phase as string;
      const due = phase === 'replay' ? now - this.lastStateAt >= 100 : phase === 'ended' ? now - this.lastStateAt >= 250 : tick - this.lastStateTick >= STATE_EVERY;
      if (!due) return;
      this.lastStateTick = tick;
      this.lastStateAt = now;
      if (this.rooms.state.players.length > 1) this.rooms.sendState(host.state(this.rooms.now()));
      return;
    }
    const client = this.client;
    if (client) {
      // over a direct link every frame; through the room a third as often, each message carrying more steps
      const direct = this.rooms.direct;
      client.inputEvery = direct ? 2 : 6;
      client.inputRepeat = direct ? 6 : 12;
      const text = client.outgoing();
      if (text !== null) this.rooms.sendInput(text);
    }
  }
}
