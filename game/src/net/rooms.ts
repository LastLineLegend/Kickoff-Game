// Playing with other people, on Patch. Patch's rooms bring players together (by an invite link, or a quick match of
// whoever else is looking for the same size of game) and pass their messages on; a direct link between two players,
// where there is one, carries what is said many times a second without waiting on anything. Patch's fast updates
// (room.stream: bytes, up to 1 KB (4 KB on our own server), the newest replacing the last, up to 120 a second) carry the match where Patch has
// them on (patch.has('fast_lane')): the host's states to everyone in one go, each player's inputs to the host.
//
// One page's simulation is the truth: the room's host (Patch says who; the first to come, and someone else if they
// go). What everyone in the room has to agree on is kept as the room's data, which the host sets and Patch gives to
// whoever comes:
//   { v, stage: 'lobby' | 'match', size: 1 | 2 | 3 | 4, teams: { player id: 0 | 1 },
//     seats: [who drives each car, by player id, or null for one the computer drives], n: which match this is, quick,
//     bots: the computer drives the empty places (the host's choice in a room for friends), fill: whether it does now
//     (always when someone is alone, and in a quick match), mut: the match's own rules (Exhibition),
//     seq: counts the host's changes, so that an older one arriving late is never taken over a newer }
// Cars are numbered blue first: seats 0 .. size-1 are team 0, size .. 2*size-1 team 1.
//
// `window.patch` is only there when the game is played on Patch (or on a test link, or under scripts/net/rig.mjs):
// anywhere else there is no online play, and nothing here does anything or complains.
// Nothing here knows the game: online.ts makes the matches and is told when (`onStage`).

import { fromBase64, toBase64 } from './bytes.ts';
import { type ModeId, checkMode } from '../sim/modes.ts';

type Player = { id: string; name?: string; look?: unknown; side?: 0 | 1 | null; rating?: number }; // only from our own server: look (game/look.ts), the side it gave them in a quick match, and in a ranked one their points as they were when they came
type Link = { id: string; send(m: unknown, o?: { reliable?: boolean }): void; on(e: string, f: (m: unknown) => void): void };
type Room = {
  code: string; me: Player; players: Player[]; host: string; isHost: boolean; data: unknown; max: number; mode?: unknown; ranked?: boolean; // (mode, ranked: what a quick match on our own server is)
  on(e: string, f: (...a: never[]) => void): void;
  send(m: unknown, o?: { to?: string }): void;
  setData(d: unknown): void;
  now(): number;
  link(id: string): Promise<Link>;
  stream?(bytes: Uint8Array): boolean;
  setListed?(listed: boolean): void;
  block?(id: string): void; // (our own server's)
  leave(): void;
  invite(): Promise<unknown>;
};
type Patch = {
  rooms: { create(o: { max: number }): Promise<Room>; join(code: string, ticket?: string, rating?: number): Promise<Room>; quickMatch(o: { max: number }): Promise<Room> };
  getLaunch?: () => Promise<{ room?: string | null }>;
  has?: (name: string) => boolean;
  mostBytes?: number; // the longest fast update (Patch's: 1024)
};

export type Size = 1 | 2 | 3 | 4;
export type RoomData = { v: 1; stage: 'lobby' | 'match'; size: Size; teams: Record<string, 0 | 1>; seats: (string | null)[]; n: number; quick: boolean; bots?: boolean; fill?: boolean; mut?: unknown; mode?: ModeId; ranked?: boolean; seq?: number };
export type RoomsState = {
  phase: 'off' | 'idle' | 'joining' | 'lobby' | 'match'; // off: not on Patch
  code: string | null;
  why: string | null; // why the last attempt failed or the room was lost, for the lobby to say
  host: boolean; // this page is the room's host
  quick: boolean;
  size: Size;
  players: { id: string; name: string; team: 0 | 1; host: boolean; me: boolean; look?: unknown; rating?: number }[]; // rating: ranked only
  seats: (string | null)[];
  you: number; // this page's car in the match, or -1
  n: number;
  direct: boolean; // a direct link to the host is open (always false on the host's own page)
  hostName: string;
  bots: boolean; // the host wants computer players in the empty places
  fill: boolean; // there are computer players in them
  mut: unknown; // the match's own rules, as the host set them
  mode: ModeId; // the kind of match (sim/modes.ts)
  ranked: boolean; // it counts: only real players, nobody comes in part-way, and no rematch
};
export type StageInfo = { size: Size; seats: (string | null)[]; you: number; host: boolean; fill: boolean; mut: unknown; mode: ModeId };
export type RoomsCallbacks = {
  onChange?: (s: RoomsState) => void;
  // 'match': a match has begun (or this page has come into one); 'seats': who drives which car has changed;
  // 'lobby': back to choosing; 'none': out of the room
  onStage?: (stage: 'match' | 'seats' | 'lobby' | 'none', info: StageInfo) => void;
  onHost?: (mine: boolean, was: string) => void; // the host has changed; `mine`: it is this page now; `was`: the old host's id
  onState?: (text: string) => void; // a state from the host
  onInput?: (text: string, seat: number) => void; // a player's inputs, to the host
  onChat?: (from: string, text: string, team: boolean) => void; // a chat message from another player (their id); team: their team only
  onBlocked?: (id: string, tag: string, name: string) => void; // the server has noted that this player is not to be matched with that one
  onBody?: (from: string, car: string, fantasy: boolean) => void; // another player's car, and whether their Fantasy mode is on (the host's decides the room's)
};

const MOST = 8; // players in a friends' room: four a side
const QUICK_MS = 8000; // a quick match waits this long for players, then begins with the computer in the empty places
const FULL_MS = 3000; // and this long once every place is taken
const ROOM_STATES = 2; // through the room, every so many of the host's states are told (15 a second: a room takes 30 messages a second from a player)

export function createRooms(cb: RoomsCallbacks = {}) {
  const patch = (): Patch | null => {
    const p = (globalThis as { patch?: Patch }).patch;
    return p && p.rooms ? p : null;
  };
  const state: RoomsState = { phase: patch() ? 'idle' : 'off', code: null, why: null, host: false, quick: false, size: 1, players: [], seats: [], you: -1, n: 0, direct: false, hostName: '', bots: false, fill: true, mut: null, mode: 'soccer', ranked: false };
  let room: Room | null = null;
  let data: RoomData | null = null;
  let mode: 'friend' | 'quick' = 'friend';
  let wantSize: Size = 1;
  let auto: ReturnType<typeof setTimeout> | null = null;
  let key: string | null | undefined;
  let wasHost = '';
  let states = 0;
  let since = 0; // when this page came to wait for a quick match, ms
  let open = true; // the quick match can still be joined
  let tries = 0; // counts attempts and leaves: an attempt that was let go while it waited does not enter its room
  const links = new Map<string, Link>();
  // fast updates: on where Patch says so and the room can stream
  const fast = (): boolean => {
    try { return !!room && typeof room.stream === 'function' && (patch()?.has?.('fast_lane') ?? false); } catch { return false; }
  };
  const fastBuf = new Uint8Array(8192);
  // the first byte says what it is (1 the host's state, 2 a player's inputs): when the host moves, an input sent just
  // before by the page that now hosts must not be read as a state
  const streamText = (kind: 1 | 2, text: string): boolean => {
    const n = fromBase64(text, fastBuf.subarray(1));
    if (n < 1 || n >= (patch()?.mostBytes ?? 1024)) return false; // too big for a fast update: the caller sends it through the room
    fastBuf[0] = kind;
    try { return room!.stream!(fastBuf.subarray(0, n + 1)) !== undefined; } catch { return false; }
  };

  const others = (): Player[] => (room ? room.players.filter((p) => p.id !== room!.me.id) : []);
  let mineMode: ModeId = 'soccer'; // and the kind of match
  let mine: unknown = null; // the rules this player has picked, for a room they host
  const first = (): RoomData => ({ v: 1, stage: 'lobby', size: wantSize, teams: {}, seats: [], n: 0, quick: mode === 'quick', bots: false, mut: mode === 'quick' ? null : mine, mode: mode === 'quick' ? checkMode(room?.mode) : mineMode, ranked: room?.ranked === true });
  const fewer = (teams: Record<string, 0 | 1>): 0 | 1 => {
    let a = 0, b = 0;
    for (const id of Object.keys(teams)) if (teams[id] === 0) a++; else b++;
    return b < a ? 1 : 0;
  };

  function tell(): void {
    if (!room) {
      Object.assign(state, { phase: patch() ? 'idle' : 'off', code: null, host: false, players: [], seats: [], you: -1, direct: false, hostName: '', bots: false, fill: true, mut: null, mode: 'soccer', ranked: false });
      cb.onChange?.(state);
      return;
    }
    const d = data ?? first();
    const r = room;
    Object.assign(state, {
      phase: d.stage === 'match' ? 'match' : 'lobby', code: r.code, host: r.isHost, quick: Boolean(d.quick), size: d.size, n: d.n ?? 0, seats: d.seats ?? [],
      players: r.players.map((p, i) => ({ id: p.id, name: p.name || `Player ${i + 1}`, team: d.teams?.[p.id] ?? 0, host: p.id === r.host, me: p.id === r.me.id, look: p.look, rating: p.rating })),
      you: (d.seats ?? []).indexOf(r.me.id), direct: links.has(r.host), hostName: r.players.find((p) => p.id === r.host)?.name ?? '',
      bots: d.bots === true, fill: d.fill !== false, mut: d.mut ?? null, mode: checkMode(d.mode), ranked: d.ranked === true,
    });
    cb.onChange?.(state);
  }

  // ---- the host's: the room's data ----
  function set(next: RoomData): void {
    data = { ...next, v: 1, seq: (data?.seq ?? 0) + 1 };
    try { room?.setData(data); } catch { /* not the host's to say any more: whoever is will */ }
    took(data);
  }
  // The room's data with everyone who is here given a side and nobody who is not; in a match, a newcomer takes a
  // car the computer was driving (on their side if it has one) and a leaver's car goes to the computer.
  function tidy(d: RoomData): RoomData {
    const r = room as Room;
    const ids = r.players.map((p) => p.id);
    const teams: Record<string, 0 | 1> = {};
    for (const p of r.players) teams[p.id] = (d.quick ? p.side : null) ?? d.teams?.[p.id] ?? fewer(teams);
    const cap = Math.max(1, Math.floor(r.max / 2)) as Size;
    let size = d.size;
    let seats = d.seats ?? [];
    if (d.stage === 'match') {
      seats = seats.map((id) => (id !== null && ids.includes(id) ? id : null));
      for (const id of ids) {
        if (seats.includes(id)) continue;
        let at = -1;
        for (const t of [teams[id], 1 - teams[id]] as (0 | 1)[]) {
          for (let s = 0; s < size && at < 0; s++) if (seats[t * size + s] === null) at = t * size + s;
          if (at >= 0) { teams[id] = t; break; }
        }
        if (at >= 0) seats[at] = id;
      }
    } else {
      // big enough for the fuller side, never more than the room holds
      const count = [0, 1].map((t) => ids.filter((id) => teams[id] === t).length);
      size = Math.min(cap, Math.max(size, count[0], count[1], 1)) as Size;
      // a side that is over-full sends its latest comers across
      for (const t of [0, 1] as const) {
        const mine = ids.filter((id) => teams[id] === t);
        while (mine.length > size) teams[mine.pop() as string] = (1 - t) as 0 | 1;
      }
    }
    return { ...d, teams, size, seats, fill: !d.ranked && (d.quick || d.bots === true || ids.length < 2) };
  }
  function seated(d: RoomData): (string | null)[] {
    const seats: (string | null)[] = Array(d.size * 2).fill(null);
    const at = [0, 0];
    for (const p of (room as Room).players) {
      const t = d.teams[p.id] ?? 0;
      if (at[t] < d.size) seats[t * d.size + at[t]++] = p.id;
    }
    return seats;
  }
  function took(d: RoomData | null): void {
    if (!room) return;
    data = d;
    const stage = d?.stage === 'match' ? 'match' : 'lobby';
    const k = stage === 'match' ? `${d?.n}` : null;
    tell();
    const info: StageInfo = { size: d?.size ?? 1, seats: d?.seats ?? [], you: state.you, host: room.isHost, fill: d?.fill !== false, mut: d?.mut ?? null, mode: checkMode(d?.mode) };
    if (k !== key) {
      key = k;
      cb.onStage?.(stage, info);
    } else if (stage === 'match') {
      cb.onStage?.('seats', info);
    }
    if (auto) clearTimeout(auto);
    auto = null;
    // a quick match needs nobody to say go: it begins soon after it is full, or when it has waited long enough
    if (stage === 'match') since = 0;
    else if (d?.quick) {
      since ||= Date.now();
      const full = room.players.length >= room.max;
      const wait = Math.max(FULL_MS, full ? 0 : since + QUICK_MS - Date.now());
      // (a ranked one waits for as long as it takes)
      if (room.isHost && (full || !d.ranked)) auto = setTimeout(() => { if (room?.isHost && data?.stage !== 'match') api.start(); }, wait);
    }
  }

  // ---- everyone: what is heard ----
  function hear(m: unknown, from: string): void {
    if (!room || !m || typeof m !== 'object') return;
    const msg = m as { k?: string; s?: unknown; i?: unknown; t?: unknown };
    if (msg.k === 's') {
      if (from === room.host && !room.isHost && typeof msg.s === 'string') cb.onState?.(msg.s);
    } else if (msg.k === 'i') {
      if (room.isHost && typeof msg.i === 'string' && data?.stage === 'match') {
        const seat = data.seats.indexOf(from);
        if (seat >= 0) cb.onInput?.(msg.i, seat);
      }
    } else if (msg.k === 'chat') {
      if (typeof msg.t === 'string' && msg.t.length <= 120) {
        const team = (msg as { team?: unknown }).team === true;
        // team chat: only for the sender's side (every page knows the sides from the room's data)
        if (!team || (data && data.teams?.[from] !== undefined && data.teams?.[from] === data.teams?.[room.me.id])) cb.onChat?.(from, msg.t, team);
      }
    } else if (msg.k === 'body') {
      const { b, f } = msg as { b?: unknown; f?: unknown };
      if (typeof b === 'string' && b.length <= 40) cb.onBody?.(from, b, f === true);
    } else if (msg.k === 'team') {
      if (room.isHost && data && data.stage !== 'match' && data.teams?.[from] !== undefined) set(tidy({ ...data, teams: { ...data.teams, [from]: (1 - data.teams[from]) as 0 | 1 } }));
    }
  }
  function use(l: Link): void {
    links.set(l.id, l);
    tell();
    l.on('message', (m) => hear(m, l.id));
    l.on('close', () => {
      if (links.get(l.id) === l) {
        links.delete(l.id);
        tell();
      }
    });
  }
  const linkTo = (id: string): void => {
    if (!room || links.has(id)) return;
    try { room.link(id).then(use, () => {}); } catch { /* no links here: the room carries everything */ }
  };

  function end(why: string | null): void {
    const r = room;
    room = null;
    data = null;
    key = undefined;
    links.clear();
    if (auto) clearTimeout(auto);
    try { r?.leave(); } catch { /* gone already */ }
    state.why = why;
    tell();
    cb.onStage?.('none', { size: 1, seats: [], you: -1, host: false, fill: true, mut: null, mode: 'soccer' });
  }
  function enter(joined: Room, how: 'friend' | 'quick'): void {
    room = joined;
    mode = how;
    key = undefined;
    since = 0;
    open = true;
    state.why = null;
    wasHost = joined.host;
    const on = joined.on.bind(joined) as (e: string, f: (...a: never[]) => void) => void;
    on('message', ((m: unknown, from: string) => hear(m, from)) as never);
    // fast updates: the host hears inputs, everyone else hears the host's states
    on('stream', ((bytes: Uint8Array, from: string | null) => {
      if (!from || !bytes || bytes.length < 2) return;
      const text = toBase64(bytes.subarray(1), bytes.length - 1);
      if (bytes[0] === 2) hear({ k: 'i', i: text }, from); // (hear keeps inputs for the host, states from the host)
      else if (bytes[0] === 1) hear({ k: 's', s: text }, from);
    }) as never);
    on('data', ((d: RoomData) => {
      // (Patch keeps a room's data in order; this only guards against an older one coming after a newer)
      if (!joined.isHost && data && d && typeof d.seq === 'number' && typeof data.seq === 'number' && d.seq < data.seq) return;
      took(d);
    }) as never);
    on('join', ((p: Player) => {
      if (joined.isHost) {
        set(tidy(data ?? first()));
        linkTo(p.id);
      } else tell();
    }) as never);
    on('leave', ((p: Player) => {
      links.delete(p.id);
      if (joined.isHost) set(tidy(data ?? first()));
      else tell();
    }) as never);
    on('blocked', ((id: string, tag: string, name: string) => cb.onBlocked?.(id, tag, name)) as never);
    on('link', ((l: Link) => use(l)) as never);
    on('host', (() => {
      // the page that was playing it has gone, or been put away: whoever Patch names now carries on
      if (joined.host === wasHost) return;
      const was = wasHost;
      wasHost = joined.host;
      if (data && !joined.isHost) data = { ...data, seq: -1 }; // whatever the new host says next is taken (it counts on from what it last heard)
      cb.onHost?.(joined.isHost, was);
      open = true;
      if (joined.isHost) {
        const was = data ?? first();
        for (const p of others()) linkTo(p.id);
        set(tidy(was));
      } else tell();
    }) as never);
    on('close', ((why: { code?: string } | undefined) => { if (room === joined) end(why?.code === 'left' ? null : 'lost'); }) as never);
    if (joined.isHost) {
      set(tidy((joined.data as RoomData | null) ?? first()));
      for (const p of others()) linkTo(p.id);
    } else if (joined.data) took(joined.data as RoomData);
    else tell();
  }
  const attempt = async (how: 'friend' | 'quick', make: (p: Patch) => Promise<Room>): Promise<void> => {
    const p = patch();
    if (!p || room || state.phase === 'joining') return;
    const mine = ++tries;
    state.phase = 'joining';
    state.why = null;
    cb.onChange?.(state);
    try {
      const joined = await make(p);
      if (mine !== tries) { try { joined.leave(); } catch { /* gone already */ } return; } // let go while it waited
      enter(joined, how);
    } catch (e) {
      if (mine !== tries) return;
      state.phase = 'idle';
      state.why = (e as { code?: string } | null)?.code ?? 'failed';
      cb.onChange?.(state);
    }
  };

  const api = {
    state,
    get available(): boolean { return patch() !== null; },
    get inRoom(): boolean { return room !== null; },
    get isHost(): boolean { return room !== null && room.isHost; },
    // the room's shared clock, ms
    now: (): number => (room ? room.now() : performance.now()),
    // The room an invite link opened the game with, if any.
    async launched(): Promise<string | null> {
      try {
        const p = patch();
        return p?.getLaunch ? ((await p.getLaunch()).room ?? null) : null;
      } catch {
        return null;
      }
    },
    // A room of your own, for friends to be sent the link to (up to four a side).
    friend: (size: Size = 1): Promise<void> => { wantSize = size; return attempt('friend', (p) => p.rooms.create({ max: MOST })); },
    // Whoever else is looking for a game of this size, or a room to wait in until someone is.
    quick: (size: Size): Promise<void> => { wantSize = size; return attempt('quick', (p) => p.rooms.quickMatch({ max: size * 2 })); },
    join: (code: string): Promise<void> => attempt('friend', (p) => p.rooms.join(code)),
    // To a place the server has kept for this player (with their party: social.ts).
    // (rating: this player's points, for a ranked match)
    go: (how: 'friend' | 'quick', size: Size, code: string, ticket: string, rating?: number): Promise<void> => { wantSize = size; return attempt(how, (p) => p.rooms.join(code, ticket, rating)); },
    // The link to send a friend (Patch copies it, where it can).
    invite: async (): Promise<unknown> => {
      try { return room ? await room.invite() : null; } catch { return null; }
    },
    leave: (): void => {
      tries++;
      if (!room && state.phase === 'joining') {
        state.phase = 'idle';
        state.why = null;
        cb.onChange?.(state);
        return;
      }
      end(null);
    },

    // ---- before a match ----
    // To the other side (anyone, of themselves, while no match is being played).
    switchTeam(): void {
      if (!room || data?.stage === 'match') return;
      if (room.isHost) hear({ k: 'team' }, room.me.id);
      else try { room.send({ k: 'team' }, { to: room.host }); } catch { /* said too fast: let go */ }
    },
    // How many a side (the host's to say).
    setSize(n: number): void {
      if (!room?.isHost || !data || data.stage === 'match') return;
      const cap = Math.max(1, Math.floor(room.max / 2));
      set(tidy({ ...data, size: Math.min(cap, Math.max(1, Math.round(n))) as Size }));
    },
    // Computer players in the empty places (the host's to say; someone alone always has them).
    setBots(on: boolean): void {
      if (room?.isHost && data && !data.quick) set(tidy({ ...data, bots: on }));
    },
    // The match's own rules (sim/rules.ts), for everyone in the room: the host's to say, before the match.
    setMutators(m: unknown): void {
      mine = m;
      if (room?.isHost && data && !data.quick && data.stage !== 'match') set({ ...data, mut: m });
    },
    // The kind of match, the same way.
    setMode(m: ModeId): void {
      mineMode = m;
      if (room?.isHost && data && !data.quick && data.stage !== 'match') set({ ...data, mode: m });
    },
    // Whether newcomers may still be brought to this quick match (the host's to say).
    setOpen(on: boolean): void {
      if (!room?.isHost || !data?.quick || on === open) return;
      open = on;
      try { room.setListed?.(on); } catch { /* not on here */ }
    },
    // The match begins (the host's to say): everyone here is given a car, and the computer drives the rest.
    start(): void {
      if (!room?.isHost || (data?.ranked && data.n > 0)) return; // (a ranked match is played once)
      const d = tidy({ ...(data ?? first()), stage: 'lobby' });
      set({ ...d, stage: 'match', seats: seated(d), n: (d.n ?? 0) + 1 });
      // (a quick match stays open while it is played: whoever comes takes over one of the computer's cars)
      if (!d.quick) try { room.setListed?.(false); } catch { /* not on here */ }
    },
    // Back to choosing sides (the host's to say).
    toLobby(): void {
      if (room?.isHost && data && !data.ranked) {
        set(tidy({ ...data, stage: 'lobby', seats: [] }));
        api.setOpen(true);
      }
    },

    // ---- while a match is played ----
    // The host's: how things stand, to everyone else. Over each direct link every time; through the room, less often,
    // only while someone has no link.
    sendState(text: string): void {
      if (!room?.isHost) return;
      const them = others();
      if (!them.length) return;
      const m = { k: 's', s: text };
      if (fast()) {
        if (streamText(1, text)) return;
        // too big for one fast update (rare: a burst of events): through the room this once
        try { room.send(m); } catch { /* too fast: the next */ }
        return;
      }
      let unlinked = false;
      for (const p of them) {
        const l = links.get(p.id);
        if (!l) { unlinked = true; continue; }
        try { l.send(m, { reliable: false }); } catch { /* let go: the next one replaces it */ }
      }
      if (unlinked && states++ % ROOM_STATES === 0) {
        try { room.send(m); } catch { /* too big or too fast: the next */ }
      }
    },
    // Everyone else's: this page's inputs, to the host.
    sendInput(text: string): void {
      if (!room || room.isHost) return;
      const m = { k: 'i', i: text };
      if (fast() && streamText(2, text)) return;
      const l = links.get(room.host);
      try {
        if (l) l.send(m, { reliable: false });
        else room.send(m, { to: room.host });
      } catch { /* let go */ }
    },
    // This page's player's car and Fantasy mode, to everyone else in the room.
    sendBody(car: string, fantasy: boolean): void {
      if (!room) return;
      try { room.send({ k: 'body', b: car.slice(0, 40), f: fantasy }); } catch { /* too fast: the next change or arrival says it again */ }
    },
    // Not to be matched with this player again, whether they are still here or have just left (blocks.ts).
    block(id: string): void { room?.block?.(id); },
    // A chat message to everyone else in the room.
    sendChat(text: string, team = false): void {
      if (!room) return;
      try { room.send({ k: 'chat', t: text.slice(0, 120), ...(team ? { team: true } : {}) }); } catch { /* too fast: dropped */ }
    },
    // whether this page's messages to the host go over a direct link
    get direct(): boolean { return room !== null && (fast() || links.has(room.host)); },
  };
  return api;
}
export type Rooms = ReturnType<typeof createRooms>;
