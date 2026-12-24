// Rooms between browser tabs on this PC, for trying online play by hand with no Patch: open the game with ?localrooms
// in two (or more) tabs or windows of the same browser; they find each other over a BroadcastChannel. Each room is
// kept by its host (the first player still in it), who answers joins and tells everyone who is in it; when the host's
// tab goes, the next player takes over, as on Patch. It gives window.patch the same shape as Patch's own (create,
// join, quickMatch, a room with players, host, data, send, stream and the events), so nothing else changes.
// Only ever loaded with ?localrooms (game/game.ts).

type Player = { id: string; name: string };
type Snap = { code: string; players: Player[]; host: string; data: unknown; max: number; listed: boolean };
type Wire =
  | { t: 'state'; s: Snap }
  | { t: 'join'; code: string; p: Player; nonce: string }
  | { t: 'refuse'; code: string; nonce: string; why: string }
  | { t: 'leave'; code: string; id: string }
  | { t: 'data'; code: string; from: string; d: unknown }
  | { t: 'listed'; code: string; from: string; listed: boolean }
  | { t: 'msg'; code: string; from: string; to: string | null; m: unknown; at: number }
  | { t: 'stream'; code: string; from: string; b: Uint8Array }
  | { t: 'beat'; code: string; id: string }
  | { t: 'who' };

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = (): string => Array.from({ length: 6 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
const fail = (code: string, message: string): Error => Object.assign(new Error(message), { code });

export function installLocalRooms(): void {
  const q = new URLSearchParams(location.search);
  const ch = new BroadcastChannel('kickoff-local-rooms');
  const me: Player = { id: 'local-' + Math.random().toString(36).slice(2, 10), name: q.get('name') || `Player ${Math.floor(100 + Math.random() * 900)}` };
  const known = new Map<string, Snap & { seen: number }>(); // rooms other tabs have told about (for quick match)
  let mine: LocalRoom | null = null;
  const post = (w: Wire): void => ch.postMessage(w);

  class LocalRoom {
    code: string; me = me; players: Player[] = []; host = ''; data: unknown = null; max: number; listed: boolean;
    private hs = new Map<string, Set<(...a: unknown[]) => void>>();
    private beats = new Map<string, number>(); // when each player was last heard
    private timer: ReturnType<typeof setInterval>;
    closed = false;
    constructor(s: Snap) {
      this.code = s.code; this.max = s.max; this.listed = s.listed;
      this.take(s, true);
      this.timer = setInterval(() => this.tick(), 500);
    }
    get isHost(): boolean { return this.host === me.id; }
    on(e: string, f: (...a: unknown[]) => void): LocalRoom { if (!this.hs.has(e)) this.hs.set(e, new Set()); this.hs.get(e)?.add(f); return this; }
    off(e: string, f: (...a: unknown[]) => void): LocalRoom { this.hs.get(e)?.delete(f); return this; }
    emit(e: string, ...a: unknown[]): void { for (const f of this.hs.get(e) ?? []) { try { f(...a); } catch (err) { console.error('room handler', e, err); } } }
    now(): number { return Date.now(); }
    send(m: unknown, o?: { to?: string }): void { post({ t: 'msg', code: this.code, from: me.id, to: o?.to ?? null, m, at: Date.now() }); }
    stream(bytes: Uint8Array): boolean {
      if (bytes.byteLength < 1 || bytes.byteLength > 1024) throw fail('too_big', 'A fast update is 1 to 1024 bytes');
      post({ t: 'stream', code: this.code, from: me.id, b: bytes.slice() });
      return true;
    }
    setData(d: unknown): void {
      if (!this.isHost) throw fail('not_host', 'Only the host sets the room data');
      this.data = d;
      this.emit('data', d);
      this.tell();
    }
    setListed(l: boolean): void { if (this.isHost) { this.listed = l; this.tell(); } }
    link(): Promise<never> { return Promise.reject(fail('no_direct_links', 'No direct links between local tabs')); }
    async invite(): Promise<{ link: string; copied: boolean }> {
      const link = `${location.origin}${location.pathname}?localrooms&room=${this.code}`;
      let copied = false;
      try { await navigator.clipboard.writeText(link); copied = true; } catch { /* no clipboard: the link is still answered */ }
      return { link, copied };
    }
    leave(): void {
      if (this.closed) return;
      post({ t: 'leave', code: this.code, id: me.id });
      this.close('left');
    }
    close(why: string): void {
      this.closed = true;
      clearInterval(this.timer);
      if (mine === this) mine = null;
      this.emit('close', { code: why });
    }
    // the host's: tell everyone who is in the room
    tell(): void { if (this.isHost) post({ t: 'state', s: { code: this.code, players: this.players, host: this.host, data: this.data, max: this.max, listed: this.listed } }); }
    // a new list of who is in it (from the host, or worked out here when someone has gone)
    take(s: Snap, first = false): void {
      const before = new Map(this.players.map((p) => [p.id, p]));
      const wasHost = this.host;
      this.players = s.players.map((p) => ({ ...p }));
      this.host = s.host;
      this.max = s.max;
      this.listed = s.listed;
      const now = Date.now();
      for (const p of this.players) if (!this.beats.has(p.id)) this.beats.set(p.id, now);
      if (s.data !== undefined && JSON.stringify(s.data) !== JSON.stringify(this.data)) { this.data = s.data; if (!first) this.emit('data', s.data); }
      if (first) return;
      for (const p of this.players) if (!before.has(p.id)) this.emit('join', p);
      for (const [id, p] of before) if (!this.players.some((x) => x.id === id)) this.emit('leave', p);
      if (this.host !== wasHost) this.emit('host', this.host);
    }
    heard(id: string): void { this.beats.set(id, Date.now()); }
    private tick(): void {
      post({ t: 'beat', code: this.code, id: me.id });
      // a player not heard for 3 s has gone (a closed tab); the first left in the list hosts
      const now = Date.now();
      const gone = this.players.filter((p) => p.id !== me.id && now - (this.beats.get(p.id) ?? now) > 3000);
      if (gone.length) this.drop(gone.map((p) => p.id));
      if (this.isHost) this.tell();
    }
    drop(ids: string[]): void {
      const players = this.players.filter((p) => !ids.includes(p.id));
      const host = players.some((p) => p.id === this.host) ? this.host : (players[0]?.id ?? '');
      this.take({ code: this.code, players, host, data: this.data, max: this.max, listed: this.listed });
    }
  }

  ch.onmessage = (ev: MessageEvent<Wire>) => {
    const w = ev.data;
    if (w.t === 'state') {
      known.set(w.s.code, { ...w.s, seen: Date.now() });
      if (mine && mine.code === w.s.code && w.s.host !== me.id) {
        if (!w.s.players.some((p) => p.id === me.id)) return; // a roster from before this page joined
        mine.heard(w.s.host);
        mine.take(w.s);
      }
      return;
    }
    if (w.t === 'who') { mine?.tell(); return; }
    const r = mine;
    if (!r || r.closed || !('code' in w) || w.code !== r.code) return;
    switch (w.t) {
      case 'join':
        if (!r.isHost) return;
        if (r.players.length >= r.max) { post({ t: 'refuse', code: r.code, nonce: w.nonce, why: 'room_full' }); return; }
        if (!r.players.some((p) => p.id === w.p.id)) r.take({ code: r.code, players: [...r.players, w.p], host: r.host, data: r.data, max: r.max, listed: r.listed });
        r.heard(w.p.id);
        r.tell();
        return;
      case 'leave': r.drop([w.id]); if (r.isHost) r.tell(); return;
      case 'data': if (w.from === r.host) { r.data = w.d; r.emit('data', w.d); } return;
      case 'msg': r.heard(w.from); if (w.from !== me.id && (w.to === null || w.to === me.id)) r.emit('message', w.m, w.from, w.at); return;
      case 'stream': r.heard(w.from); if (w.from !== me.id) r.emit('stream', new Uint8Array(w.b), w.from); return;
      case 'beat': r.heard(w.id); return;
      default: return;
    }
  };
  post({ t: 'who' }); // hear about rooms that are open already
  window.addEventListener('pagehide', () => mine?.leave());

  const create = async (o: { max?: number; listed?: boolean } = {}): Promise<LocalRoom> => {
    mine?.leave();
    const r = new LocalRoom({ code: newCode(), players: [me], host: me.id, data: null, max: o.max ?? 8, listed: !!o.listed });
    mine = r;
    r.tell();
    return r;
  };
  const join = (code: string): Promise<LocalRoom> => new Promise((resolve, reject) => {
    mine?.leave();
    const nonce = Math.random().toString(36).slice(2);
    const r = new LocalRoom({ code: code.toUpperCase(), players: [], host: '', data: null, max: 8, listed: false });
    mine = r;
    let done = false;
    const watch = (ev: MessageEvent<Wire>): void => {
      const w = ev.data;
      if (w.t === 'state' && w.s.code === r.code && w.s.players.some((p) => p.id === me.id) && !done) {
        done = true; ch.removeEventListener('message', watch); clearTimeout(t);
        r.take(w.s, true);
        resolve(r);
      } else if (w.t === 'refuse' && w.nonce === nonce && !done) {
        done = true; ch.removeEventListener('message', watch); clearTimeout(t);
        r.close('refused'); reject(fail(w.why, 'The room is full'));
      }
    };
    ch.addEventListener('message', watch);
    const ask = (): void => post({ t: 'join', code: r.code, p: me, nonce });
    ask();
    const again = setInterval(() => { if (done) clearInterval(again); else ask(); }, 400);
    const t = setTimeout(() => { if (done) return; done = true; clearInterval(again); ch.removeEventListener('message', watch); r.close('lost'); reject(fail('room_not_found', 'No room with that code')); }, 3000);
  });
  const quickMatch = async (o: { max?: number } = {}): Promise<LocalRoom> => {
    const max = o.max ?? 2;
    const now = Date.now();
    const open = [...known.values()].filter((s) => s.listed && s.max === max && s.players.length < s.max && now - s.seen < 3000).sort((a, b) => b.players.length - a.players.length);
    for (const s of open) { try { return await join(s.code); } catch { /* full or gone: the next */ } }
    return create({ max, listed: true });
  };

  (window as unknown as { patch: unknown }).patch = {
    version: 'local',
    has: (n: string) => n === 'rooms' || n === 'fast_lane',
    rooms: { create, join, quickMatch },
    getLaunch: async () => ({ room: q.get('room') }),
    getPlayer: async () => me,
  };
}
