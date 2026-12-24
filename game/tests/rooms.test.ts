// Our online rooms (server/rooms.ts), over real connections: node tests/rooms.test.ts
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { RoomServer } from '../server/rooms.ts';
import { DEFAULT_LOOK } from '../src/game/look.ts';
import { FIRST, SECOND, readName } from '../src/game/playername.ts';

assert.ok([...FIRST, ...SECOND].every((w) => /^[A-Z][a-z]{2,6}$/.test(w)), 'words are 3 to 7 letters, the first a capital');
const http = createServer();
const server = new RoomServer();
server.attach(http);
await new Promise<void>((r) => http.listen(0, '127.0.0.1', () => r()));
const host = `127.0.0.1:${(http.address() as AddressInfo).port}`;
type M = Record<string, any>;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function player(ask: M, origin = `http://${host}`) {
  const ws = new WebSocket(`ws://${host}/rooms`, { origin });
  const got: M[] = [], bytes: Buffer[] = [];
  let closed = false;
  ws.on('message', (d: Buffer, bin: boolean) => { if (bin) bytes.push(d); else got.push(JSON.parse(d.toString())); });
  ws.on('close', () => { closed = true; });
  ws.on('error', () => {});
  await new Promise((r) => { ws.on('open', r); ws.on('close', r); });
  const say = (m: M) => ws.send(JSON.stringify(m));
  if (!closed) say(ask);
  await wait(40);
  return { ws, got, bytes, say, of: (t: string) => got.filter((m) => m.t === t), get closed() { return closed; } };
}

const a = await player({ t: 'create', max: 6 });
const room = a.of('room')[0];
assert.match(room.code, /^[A-Z2-9]{6}$/);
assert.equal(room.host, room.you);
const b = await player({ t: 'join', code: room.code.toLowerCase() });
const c = await player({ t: 'join', code: room.code });
const bIn = b.of('room')[0];
assert.equal(c.of('room')[0].players.length, 3);
assert.equal(a.of('join').length, 2);

// messages: to everyone, to one, and not the kinds the game never sends
a.say({ t: 'send', m: { k: 's', s: 'x' } });
a.say({ t: 'send', to: bIn.you, m: { k: 'i', i: 'y' } });
b.say({ t: 'send', m: { k: 'chat', t: 'Nice shot!' } });
b.say({ t: 'send', m: { k: 'chat', t: 'where do you live' } });
b.say({ t: 'send', m: { k: 'other' } });
await wait(40);
assert.deepEqual(b.of('message').map((m) => m.m.k), ['s', 'i']);
assert.deepEqual(c.of('message').map((m) => m.m.t ?? m.m.k), ['s', 'Nice shot!']);

// bytes carry the sender's number
b.ws.send(Buffer.from([1, 2, 3]));
await wait(40);
const slot = bIn.players.find((p: M) => p.id === bIn.you).slot;
assert.deepEqual([...a.bytes[0]], [slot, 1, 2, 3]);
assert.equal(b.bytes.length, 0);

// only the host sets the room's data
b.say({ t: 'data', d: 'no' });
a.say({ t: 'data', d: 'yes' });
await wait(40);
assert.deepEqual(c.of('data').map((m) => m.d), ['yes']);
assert.equal(a.of('data').length, 0);

// too many a second are dropped; nonsense is ignored
for (let i = 0; i < 500; i++) c.say({ t: 'send', m: { k: 's', s: '' } });
c.ws.send('{nonsense');
await wait(100);
assert.ok(a.of('message').length < 100);
assert.equal(c.closed, false);

// the host goes: the next player is told
a.ws.close();
await wait(40);
assert.equal(b.of('host')[0].id, bIn.you);
assert.equal(b.of('leave').length, 1);
// a host who hides the game hands it on, if someone else is looking
b.say({ t: 'hidden', on: true });
await wait(5200);
assert.equal(b.of('host')[1].id, c.of('room')[0].you);

// names: only ones built from the lists, and no two the same in a room
const look = { banner: 'retro-sun', logo: 'owl', title: 'no-brakes', car: 'wedge' };
const n1 = await player({ t: 'create', name: 'Turbo Otter 7', look }), code = n1.of('room')[0].code;
const n2 = await player({ t: 'join', code, name: 'Turbo Otter 7' }), n3 = await player({ t: 'join', code, name: 'Something Rude', look: { banner: '<b>', logo: 5, extra: 'x' } });
const names = n3.of('room')[0].players.map((p: M) => p.name);
assert.equal(names[0], 'Turbo Otter 7');
// looks: passed on as picked; anything not in the lists becomes the default
assert.deepEqual(n3.of('room')[0].players.map((p: M) => p.look), [look, DEFAULT_LOOK, DEFAULT_LOOK]);
assert.equal(new Set(names).size, 3);
for (const n of names) assert.ok(readName(n), n);
for (const p of [n1, n2, n3]) p.ws.close();

// wrong code, full room, another site
assert.equal((await player({ t: 'join', code: 'NOPE22' })).of('refused')[0].why, 'room_not_found');
const q1 = await player({ t: 'quick', max: 2 }), q2 = await player({ t: 'quick', max: 2 }), q3 = await player({ t: 'quick', max: 2 });
assert.equal(q1.of('room')[0].code, q2.of('room')[0].code);
assert.notEqual(q1.of('room')[0].code, q3.of('room')[0].code);
assert.equal((await player({ t: 'join', code: q1.of('room')[0].code })).of('refused')[0].why, 'room_full');
assert.equal((await player({ t: 'create' }, 'http://elsewhere.example')).closed, true);

// searches: each kind of match has rooms of its own; ranked never mixes with the rest and takes the closest points
const seek = (rating: number, mode: 'soccer' | 'homing' = 'soccer', ranked = true) => server.quick(2, 1, null, { mode, ranked, rating })!;
const s1 = seek(0, 'soccer', false), s2 = seek(0, 'homing', false), s3 = seek(400);
assert.equal(new Set([s1.code, s2.code, s3.code]).size, 3);
assert.equal(seek(0, 'homing', false).code, s2.code);
const low = await player({ t: 'join', code: s3.code, ticket: s3.tickets[0], rating: 400 });
assert.equal(low.of('room')[0].ranked, true);
assert.equal(low.of('room')[0].players[0].rating, 400);
const far = server.quick(2, 2, null, { mode: 'soccer', ranked: true, rating: 2000 })!; // a party of two: the other side of the same room
assert.equal(far.code, s3.code);
assert.equal((await player({ t: 'join', code: s3.code })).of('refused')[0].why, 'room_full'); // never by its code
low.say({ t: 'data', d: { stage: 'match' } });
await wait(40);
assert.notEqual(seek(400).code, s3.code); // begun: nobody else comes in
low.ws.close();

// a game opened from a file has no site: let in on a hosting service, never at home; other sites never
for (const origin of ['null', 'file://', 'https://example.com']) {
  assert.ok((await player({ t: 'create', max: 2 }, origin)).closed, `${origin} at home`);
  process.env.PORT = '1';
  const p = await player({ t: 'create', max: 2 }, origin);
  delete process.env.PORT;
  assert.equal(p.closed, origin.startsWith('https'), `${origin} on a hosting service`);
  p.ws.close();
}
await wait(20);

// trying codes: after ten wrong ones even a right code waits until the next minute
for (let i = 0; i < 9; i++) assert.equal((await player({ t: 'join', code: `NOPE3${i}` })).of('refused')[0].why, 'room_not_found');
const pm = await player({ t: 'create' });
assert.equal((await player({ t: 'join', code: pm.of('room')[0].code })).of('refused')[0].why, 'too_many');
// connections from one address
const many = await Promise.all(Array.from({ length: 40 }, () => player({ t: 'clock', c: 1 })));
assert.ok(many.filter((p) => p.closed).length >= 8, 'one address can only have so many connections');
for (const p of many) p.ws.close();

for (const p of [b, c, q1, q2, q3, pm]) p.ws.close();
await wait(60);
assert.ok([...server.rooms.values()].every((r) => !r.players.length), 'only rooms still kept for someone are left');
assert.equal(server.players.size, 0);
server.close();
http.close();
console.log('rooms: all good');
