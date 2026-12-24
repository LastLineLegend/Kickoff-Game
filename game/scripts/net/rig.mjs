// A stand-in for Patch's rooms, so several headless pages on this PC can share a room with no Patch at all.
// Each page is given a `window.patch` that looks like the real one (rooms.create / join / quickMatch, a room with
// players, host, data, send, now, link, and the events a room fires); everything goes through this process, which
// plays the part of Patch's servers: who is in which room, who hosts (the next player when the host goes), the
// room's data, 30 room messages a second per player and 16 KB each, quick match by size, and direct links (which the
// real thing only has for signed-in players on Patch: here they are pretend, through this process too).
// Fast updates as Patch has them now (room.stream: bytes up to 1 KB, 120 a second, to everyone else; dropped like
// unreliable link messages under `loss`), on unless `fast: false`; patch.has('fast_lane') says so.
// It can hold messages back to imitate a real line: `rtt` (ms there and back), `jitter` (ms, extra, each way) and
// `loss` (share of link messages sent with reliable: false that never arrive).
//
//   const rig = new Rig({ rtt: 80, jitter: 10, loss: 0.02, links: true });
//   const id = await rig.attach(page, 'Ada', launch); // gives the page window.patch and loads it again; `launch` is an invite link's room code
//   await rig.detach(id);                          // the page has gone (closed): the room is told, the host moves on
//   rig.lose(id);                                  // the page's connection drops (its room closes with 'lost')
//   rig.refuse = 'room_needs_update';              // every join is refused with this code until it is set back to null

const STUB = (me, launch, FAST) => {
  const pending = new Map();
  let seq = 0;
  const rooms = new Map();
  const call = (op, args) => new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    window.__rigCall(JSON.stringify({ id, op, args }));
  });
  const say = (op, args) => { window.__rigCall(JSON.stringify({ op, args })); };
  const fire = (hs, e, ...a) => { for (const f of hs[e] ?? []) { try { f(...a); } catch (err) { console.error('room handler', e, err); } } };
  function makeLink(room, id) {
    const hs = {};
    const link = {
      id,
      send(m, o) {
        const text = JSON.stringify(m);
        if (text.length > 65536) throw Object.assign(new Error('too big'), { code: 'too_big' });
        say('linksend', { code: room.code, to: id, text, reliable: !(o && o.reliable === false) });
      },
      on(e, f) { (hs[e] ??= []).push(f); },
      _hs: hs,
    };
    room._links.set(id, link);
    return link;
  }
  function makeRoom(info) {
    const hs = {};
    const room = {
      code: info.code, me, players: info.players, host: info.host, data: info.data, max: info.max, keep: false,
      get isHost() { return this.host === me.id; },
      on(e, f) { (hs[e] ??= []).push(f); },
      send(m, o) {
        const text = JSON.stringify(m);
        if (text.length > 16384) throw Object.assign(new Error('too big'), { code: 'too_big' });
        say('send', { code: info.code, to: o?.to ?? null, text });
      },
      setData(d) {
        if (!this.isHost) throw Object.assign(new Error('not the host'), { code: 'not_host' });
        if (JSON.stringify(d).length > 16384) throw Object.assign(new Error('too big'), { code: 'too_big' });
        this.data = d;
        say('data', { code: info.code, data: d });
      },
      now() { return Date.now(); },
      link(id) { return call('link', { code: info.code, to: id }).then(() => room._links.get(id) ?? makeLink(room, id)); },
      stream(bytes) {
        const v = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        if (v.byteLength < 1 || v.byteLength > 1024) throw Object.assign(new Error('too big'), { code: 'too_big' });
        let s = ''; for (let i = 0; i < v.length; i++) s += String.fromCharCode(v[i]);
        say('stream', { code: info.code, b: btoa(s) });
        return true;
      },
      setListed(l) { say('listed', { code: info.code, listed: !!l }); },
      leave() { rooms.delete(info.code); say('leave', { code: info.code }); },
      invite() { return Promise.resolve({ link: `rig://${info.code}`, copied: false }); },
      _hs: hs, _links: new Map(),
    };
    rooms.set(info.code, room);
    return room;
  }
  window.__rigRecv = (m) => {
    if (m.t === 'reply') {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (!p) return;
      if (m.error) p.rej(Object.assign(new Error(m.error), { code: m.error }));
      else p.res(m.value);
      return;
    }
    const room = rooms.get(m.code);
    if (!room) return;
    const hs = room._hs;
    if (m.t === 'message') fire(hs, 'message', JSON.parse(m.text), m.from, m.at);
    else if (m.t === 'join') { room.players = m.players; fire(hs, 'join', m.player); }
    else if (m.t === 'leave') { room.players = m.players; const l = room._links.get(m.player.id); if (l) { room._links.delete(m.player.id); fire(l._hs, 'close'); } fire(hs, 'leave', m.player); }
    else if (m.t === 'host') { room.host = m.host; fire(hs, 'host', m.host); }
    else if (m.t === 'data') { room.data = m.data; fire(hs, 'data', m.data); }
    else if (m.t === 'link') { fire(hs, 'link', room._links.get(m.from) ?? makeLink(room, m.from)); }
    else if (m.t === 'stream') { const s = atob(m.b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); fire(hs, 'stream', u, m.from); }
    else if (m.t === 'linkmsg') { const l = room._links.get(m.from); if (l) fire(l._hs, 'message', JSON.parse(m.text)); }
    else if (m.t === 'close') { rooms.delete(m.code); fire(hs, 'close', { code: m.why }); }
  };
  window.patch = {
    rooms: {
      create: (o) => call('create', o ?? {}).then(makeRoom),
      join: (code) => call('join', { code }).then(makeRoom),
      quickMatch: (o) => call('quick', o ?? {}).then(makeRoom),
    },
    getLaunch: async () => ({ room: launch }),
    has: (name) => name === 'rooms' || (name === 'fast_lane' && FAST),
    getPlayer: async () => me,
  };
};

export class Rig {
  constructor({ rtt = 0, jitter = 0, loss = 0, links = true, linkDelay = 1000, fast = true } = {}) {
    Object.assign(this, { rtt, jitter, loss, links, linkDelay, fast });
    this.refuse = null;
    this.players = new Map(); // id -> { id, name, page, sent: [times of room messages], queues: per ordered stream }
    this.rooms = new Map(); // code -> { code, max, quick, players: [ids], host, data }
    this.n = 0;
    this.stats = { room: 0, roomDropped: 0, link: 0, linkLost: 0, bytes: 0, stream: 0, streamLost: 0, streamBytes: 0 };
  }
  delay() { return this.rtt / 2 + Math.random() * this.jitter; }
  // Deliver `m` to a page after `wait` ms. Messages with the same `ordered` key reach that page in the order they
  // were sent (Patch keeps a room's messages and data in order; links sent with reliable: false need not be).
  to(id, m, wait = 0, ordered = null) {
    const p = this.players.get(id);
    if (!p) return;
    const go = (x) => { if (this.players.get(id) === p) p.page.evaluate((y) => window.__rigRecv?.(y), x).catch(() => {}); };
    const at = Date.now() + wait;
    if (!ordered) {
      if (wait <= 0.5) go(m); else setTimeout(() => go(m), wait);
      return;
    }
    let q = p.queues.get(ordered);
    if (!q) p.queues.set(ordered, (q = { items: [], timer: null }));
    const last = q.items.length ? q.items[q.items.length - 1].at : 0;
    q.items.push({ at: Math.max(at, last), m });
    const pump = () => {
      q.timer = null;
      const now = Date.now();
      while (q.items.length && q.items[0].at <= now + 0.5) go(q.items.shift().m);
      if (q.items.length) q.timer = setTimeout(pump, Math.max(0, q.items[0].at - Date.now()));
    };
    if (!q.timer) {
      if (q.items[0].at <= Date.now() + 0.5) pump();
      else q.timer = setTimeout(pump, q.items[0].at - Date.now());
    }
  }
  view(room) { return { code: room.code, max: room.max, host: room.host, data: room.data, players: room.players.map((id) => ({ id, name: this.players.get(id)?.name ?? '' })) }; }

  async attach(page, name, launch = null) {
    const id = `p${++this.n}`;
    const me = { id, name };
    this.players.set(id, { id, name, page, sent: [], queues: new Map() });
    await page.exposeFunction('__rigCall', (json) => { try { this.handle(id, JSON.parse(json)); } catch (e) { console.log('rig error', e); } });
    // window.patch is there before the game's own code runs, as on Patch's play page: the page is loaded again with it
    await page.addInitScript(`(${STUB.toString()})(${JSON.stringify(me)}, ${JSON.stringify(launch)}, ${JSON.stringify(this.fast)})`);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__game && !!window.__ready, null, { timeout: 30000 });
    await page.evaluate(() => window.__ready);
    if (await page.evaluate(() => new URLSearchParams(location.search).has('online'))) await page.waitForFunction(() => !!window.__game.net, null, { timeout: 15000 });
    return id;
  }
  async detach(id) {
    for (const room of this.rooms.values()) if (room.players.includes(id)) this.leave(room, id);
    this.players.delete(id);
  }

  leave(room, id) {
    const player = { id, name: this.players.get(id)?.name ?? '' };
    room.players = room.players.filter((x) => x !== id);
    if (!room.players.length) { this.rooms.delete(room.code); return; }
    const players = this.view(room).players;
    for (const other of room.players) this.to(other, { t: 'leave', code: room.code, player, players }, this.delay(), 'room');
    if (room.host === id) {
      room.host = room.players[0];
      for (const other of room.players) this.to(other, { t: 'host', code: room.code, host: room.host }, this.delay(), 'room');
    }
  }
  enter(room, id) {
    room.players.push(id);
    const player = { id, name: this.players.get(id)?.name ?? '' };
    const players = this.view(room).players;
    for (const other of room.players) if (other !== id) this.to(other, { t: 'join', code: room.code, player, players }, this.delay(), 'room');
    return this.view(room);
  }
  make(id, max, quick) {
    // like Patch's: 6 capital letters and digits
    const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code;
    do { code = Array.from({ length: 6 }, () => ABC[Math.floor(Math.random() * ABC.length)]).join(''); } while (this.rooms.has(code));
    const room = { code, max: max ?? 6, quick, players: [], host: id, data: null };
    this.rooms.set(code, room);
    return room;
  }

  // The page's connection drops: it is out of its room (told 'lost'), and the others see it leave.
  lose(id) {
    for (const room of [...this.rooms.values()]) {
      if (!room.players.includes(id)) continue;
      this.leave(room, id);
      this.to(id, { t: 'close', code: room.code, why: 'lost' }, 0, 'room');
    }
  }

  // Thirty room messages a second from each player (room data included); more are dropped.
  allow(id) {
    const p = this.players.get(id);
    const now = Date.now();
    while (p.sent.length && p.sent[0] < now - 1000) p.sent.shift();
    if (p.sent.length >= 30) { this.stats.roomDropped++; return false; }
    p.sent.push(now);
    return true;
  }
  // The page is put away: Patch gives the room to someone else after five seconds (the page itself goes on).
  hide(id, after = 5000) {
    setTimeout(() => {
      for (const room of this.rooms.values()) {
        if (room.host !== id || room.players.length < 2) continue;
        room.host = room.players.find((x) => x !== id);
        for (const other of room.players) this.to(other, { t: 'host', code: room.code, host: room.host }, this.delay(), 'room');
      }
    }, after);
  }

  handle(id, m) {
    const reply = (value, error) => { if (m.id) this.to(id, { t: 'reply', id: m.id, value, error }, this.delay(), 'room'); };
    const a = m.args ?? {};
    const room = a.code ? this.rooms.get(a.code) : null;
    switch (m.op) {
      case 'create': reply(this.enter(this.make(id, a.max, false), id)); break;
      case 'join':
        if (this.refuse) reply(null, this.refuse);
        else if (!room) reply(null, 'room_not_found');
        else if (room.players.length >= room.max) reply(null, 'room_full');
        else reply(this.enter(room, id));
        break;
      case 'quick': {
        // the fullest listed room of the same size that still has a place
        let best = null;
        for (const r of this.rooms.values()) if (r.quick && r.max === (a.max ?? 6) && r.players.length < r.max && (!best || r.players.length > best.players.length)) best = r;
        reply(this.enter(best ?? this.make(id, a.max, true), id));
        break;
      }
      case 'leave': if (room) this.leave(room, id); break;
      case 'data':
        if (room && room.host === id) {
          if (!this.allow(id)) break; // room data counts toward the thirty a second
          room.data = a.data;
          for (const other of room.players) if (other !== id) this.to(other, { t: 'data', code: room.code, data: a.data }, this.delay(), 'room');
        }
        break;
      case 'send': {
        if (!room || !room.players.includes(id)) break;
        if (!this.allow(id)) break;
        const now = Date.now();
        this.stats.room++;
        this.stats.bytes += a.text.length;
        for (const other of room.players) {
          if (other === id || (a.to && other !== a.to)) continue;
          this.to(other, { t: 'message', code: room.code, from: id, at: now, text: a.text }, this.delay(), 'room');
        }
        break;
      }
      case 'link':
        if (!this.links || !room || !room.players.includes(a.to)) { reply(null, 'no_direct_links'); break; }
        setTimeout(() => {
          if (!this.players.has(a.to) || !this.players.has(id)) return;
          this.to(a.to, { t: 'link', code: room.code, from: id }, 0, 'room');
          reply(true);
        }, this.linkDelay);
        break;
      case 'stream': {
        if (!room || !room.players.includes(id)) break;
        this.stats.stream++;
        this.stats.streamBytes += Math.floor(a.b.length * 3 / 4);
        for (const other of room.players) {
          if (other === id) continue;
          if (Math.random() < this.loss) { this.stats.streamLost++; continue; }
          this.to(other, { t: 'stream', code: room.code, from: id, b: a.b }, this.delay(), null);
        }
        break;
      }
      case 'listed': if (room && room.host === id) room.listed = a.listed; break;
      case 'linksend':
        if (!room || !room.players.includes(a.to)) break;
        this.stats.link++;
        this.stats.bytes += a.text.length;
        if (!a.reliable && Math.random() < this.loss) { this.stats.linkLost++; break; }
        this.to(a.to, { t: 'linkmsg', code: room.code, from: id, text: a.text }, this.delay(), a.reliable ? `l${id}` : null);
        break;
      default: break;
    }
  }
}
