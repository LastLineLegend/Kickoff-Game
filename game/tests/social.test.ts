// Friends, parties and quick match (server/social.ts), over real connections: node tests/social.test.ts
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { RoomServer } from '../server/rooms.ts';
import { SocialServer, friendId } from '../server/social.ts';
import { ID_LETTERS } from '../src/net/social.ts';

const http = createServer();
const rooms = new RoomServer(), social = new SocialServer(rooms);
rooms.attach(http);
social.attach(http);
await new Promise<void>((r) => http.listen(0, '127.0.0.1', () => r()));
const host = `127.0.0.1:${(http.address() as AddressInfo).port}`;
type M = Record<string, any>;
const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));
async function open(path: string, first: M) {
  const ws = new WebSocket(`ws://${host}${path}`, { origin: `http://${host}` });
  const got: M[] = [];
  ws.on('message', (d: Buffer, bin: boolean) => { if (!bin) got.push(JSON.parse(d.toString())); });
  await new Promise((r) => ws.on('open', r));
  const say = (m: M) => ws.send(JSON.stringify(m));
  say(first);
  await wait();
  return { ws, got, say, last: (t: string) => got.filter((m) => m.t === t).at(-1) };
}
const key = (n: number) => n.toString(16).padStart(32, '0');
const person = (n: number, name: string, friends: string[] = []) => open('/social', { t: 'hello', key: key(n), name, friends });
const names = (l: M[]) => l.map((x) => x.name);

const a = await person(1, 'Turbo Otter 1'), b = await person(2, 'Lucky Wolf 2'), c = await person(3, 'Neon Fox 3');
const [A, B, C] = [1, 2, 3].map((n) => friendId(key(n)));
assert.equal(a.last('you')!.id, A);
assert.ok([...A].every((x) => ID_LETTERS.includes(x)) && A.length === 6 && new Set([A, B, C]).size === 3);

// a request, in small letters too; the other is asked, and a yes makes both friends
a.say({ t: 'add', id: B.toLowerCase() });
await wait();
assert.equal(a.last('asked')!.id, B);
assert.deepEqual(names(b.last('asks')!.friends), ['Turbo Otter 1']);
assert.deepEqual(a.last('friends')!.here, []); // nothing is told before the yes
b.say({ t: 'answer', id: A, yes: true });
await wait();
assert.equal(a.last('added')!.name, 'Lucky Wolf 2');
assert.equal(b.last('added')!.id, A);
assert.deepEqual(names(a.last('friends')!.here), ['Lucky Wolf 2']);
assert.deepEqual(b.last('asks')!.friends, []);

// who can't be added; a no is kept quiet, and asking again reaches nobody
for (const [id, why] of [[A, 'self'], [B, 'already'], ['ZZZZZZ', 'not_here']]) { a.say({ t: 'add', id }); await wait(); assert.equal(a.last('no')!.why, why); }
c.say({ t: 'add', id: A });
await wait();
a.say({ t: 'answer', id: C, yes: false });
await wait();
c.say({ t: 'add', id: A });
await wait();
assert.deepEqual(a.last('asks')!.friends, []);
assert.equal(c.last('asked')!.id, A);
for (let i = 0; i < 6; i++) c.say({ t: 'add', id: 'ZZZZZZ' });
await wait();
assert.equal(c.last('no')!.why, 'slow');

// saying "they are my friend" is not enough: both must
c.say({ t: 'me', name: 'Neon Fox 3', friends: [A, B] });
await wait();
assert.deepEqual(c.last('friends')!.here, []);
c.say({ t: 'invite', id: A });
await wait();
assert.deepEqual(a.last('asks')!.party, []);

// a party
a.say({ t: 'invite', id: B });
await wait();
assert.deepEqual(names(b.last('asks')!.party), ['Turbo Otter 1']);
b.say({ t: 'come', id: A, yes: true });
await wait();
assert.deepEqual(names(a.last('party')!.members), ['Turbo Otter 1', 'Lucky Wolf 2']);
b.say({ t: 'queue', size: 2 });
await wait();
assert.equal(b.last('no')!.why, 'not_leader');
a.say({ t: 'queue', size: 1 });
await wait();
assert.equal(a.last('no')!.why, 'too_many');

// quick match: someone alone waits; the party of two gets the other side, together; then one more place is left
const s1 = await open('/rooms', { t: 'quick', max: 4 });
a.say({ t: 'queue', size: 2 });
await wait();
assert.equal(b.last('go'), undefined); // the leader goes first
const ga = a.last('go')!;
const ra = await open('/rooms', { t: 'join', code: ga.code, ticket: ga.ticket });
const gb = b.last('go')!;
assert.equal(gb.code, ga.code);
const s2 = await open('/rooms', { t: 'quick', max: 4 }); // (their place is kept meanwhile)
const s3 = await open('/rooms', { t: 'quick', max: 4 });
const rb = await open('/rooms', { t: 'join', code: gb.code, ticket: gb.ticket });
const all = rb.last('room')!.players as M[];
assert.equal(s1.last('room')!.code, ga.code);
assert.equal(s2.last('room')!.code, ga.code);
assert.notEqual(s3.last('room')!.code, ga.code);
assert.deepEqual(all.map((p) => p.side), [0, 1, 0, 1]);
// a party of two doesn't fit where one side has only one place each
const s4 = await open('/rooms', { t: 'quick', max: 4 });
assert.equal(s4.last('room')!.code, s3.last('room')!.code);
a.say({ t: 'queue', size: 2 });
await wait();
assert.notEqual(a.last('go')!.code, s3.last('room')!.code);
for (const p of [s1, s2, s3, s4, ra, rb]) p.ws.close();

// four a side; Exhibition with the party
const q = await Promise.all(Array.from({ length: 8 }, () => open('/rooms', { t: 'quick', max: 8 })));
assert.equal(new Set(q.map((x) => x.last('room')!.code)).size, 1);
for (const x of q) x.ws.close();
a.say({ t: 'exhibition', size: 1 });
await wait();
const xa = await open('/rooms', { t: 'join', code: a.last('go')!.code, ticket: a.last('go')!.ticket });
assert.equal(b.last('go')!.how, 'friend');
const xb = await open('/rooms', { t: 'join', code: b.last('go')!.code, ticket: b.last('go')!.ticket });
assert.equal(xb.last('room')!.players.length, 2);
assert.equal(xb.last('room')!.host, xa.last('room')!.you);
xa.ws.close(); xb.ws.close();

// a page that reloads keeps its place in the party; leaving ends a party of two
b.ws.close();
await wait();
assert.equal(a.last('party')!.members[1].here, false);
const b2 = await person(2, 'Lucky Wolf 2', [A]);
assert.equal(b2.last('party')!.members.length, 2);
assert.equal(a.last('party')!.members[1].here, true);
b2.say({ t: 'leave' });
await wait();
assert.deepEqual(a.last('party')!.members, []);
// taken off the list: gone for both
a.say({ t: 'remove', id: B });
await wait();
assert.deepEqual(b2.last('friends')!.here, []);

// "Don't match me with this player again": D meets E in a quick match and blocks them
const d = await person(4, 'Turbo Lynx 4'), e = await person(5, 'Lucky Moth 5'), f = await person(6, 'Neon Bear 6');
const [D, E, F] = [4, 5, 6].map((n) => friendId(key(n)));
const seek = async (p: typeof d, what: M = {}) => { p.say({ t: 'queue', size: 2, ...what }); await wait(); const g = p.last('go')!; return open('/rooms', { t: 'join', code: g.code, ticket: g.ticket }); };
const code = (r: typeof d) => r.last('room')!.code as string;
let rd = await seek(d), re = await seek(e);
assert.equal(code(rd), code(re));
re.ws.close(); // (someone who has just left can still be blocked)
await wait();
rd.say({ t: 'block', id: re.last('room')!.you });
await wait();
const tag = rd.last('blocked')!.tag as string;
assert.match(tag, /^[0-9a-f]{12}$/);
assert.equal(rd.last('blocked')!.name, re.last('room')!.players.find((p: M) => p.id === re.last('room')!.you).name);
assert.ok(!JSON.stringify([rd.got, re.got]).includes(E) && re.last('blocked') === undefined); // no friend ID is given away, and E is not told
rd.ws.close();
await wait();
d.say({ t: 'me', name: 'Turbo Lynx 4', friends: [], blocks: [tag, 'nonsense', 5] });
await wait();
// apart from now on, whoever searches first, casual and ranked; and by the room's code
for (const what of [{}, { mode: 'hoops' }, { ranked: true, rating: 400 }]) {
  for (const [p, q] of [[d, e], [e, d]]) {
    const r1 = await seek(p, what), r2 = await seek(q, what), r3 = await seek(f, what);
    assert.notEqual(code(r1), code(r2));
    assert.ok([code(r1), code(r2)].includes(code(r3))); // anyone else still finds a match
    for (const r of [r1, r2, r3]) r.ws.close();
    await wait();
  }
}
rd = await seek(d);
assert.equal((await open('/rooms', { t: 'join', code: code(rd), key: key(5) })).last('refused')!.why, 'room_full');
assert.equal((await open('/rooms', { t: 'quick', max: 4, key: key(6) })).last('room')!.code, code(rd));
assert.notEqual((await open('/rooms', { t: 'quick', max: 4, key: key(5) })).last('room')!.code, code(rd));
// a request from E reaches nobody, and E can't tell
e.say({ t: 'add', id: D });
await wait();
assert.deepEqual(d.last('asks')!.friends, []);
assert.equal(e.last('asked')!.id, D);
d.say({ t: 'add', id: E });
await wait();
assert.equal(d.last('no')!.why, 'blocked');
// E in F's party: the whole party is kept apart from D
f.say({ t: 'me', name: 'Neon Bear 6', friends: [E] });
e.say({ t: 'me', name: 'Lucky Moth 5', friends: [F, D] });
await wait();
f.say({ t: 'invite', id: E });
await wait();
e.say({ t: 'come', id: F, yes: true });
await wait();
assert.equal(f.last('party')!.members.length, 2);
const rf = await seek(f, { mode: 'floor' }), rd2 = await seek(d, { mode: 'floor' });
assert.notEqual(code(rf), code(rd2));
// blocking a friend in the same party: out of it, and no longer friends until it is undone
const before = f.last('friends')!.here.length;
f.say({ t: 'me', name: 'Neon Bear 6', friends: [E], blocks: [tag] });
await wait();
assert.equal(before, 1);
assert.deepEqual([f.last('party')!.members, f.last('friends')!.here, e.last('friends')!.here], [[], [], []]);
f.say({ t: 'me', name: 'Neon Bear 6', friends: [E], blocks: [] });
await wait();
assert.equal(e.last('friends')!.here.length, 1);
// undone: matched again
for (const p of [rd, rf, rd2]) p.ws.close();
d.say({ t: 'me', name: 'Turbo Lynx 4', friends: [], blocks: [] });
await wait();
rd = await seek(d, { mode: 'volleyball' });
re = await seek(e, { mode: 'volleyball' });
assert.equal(code(rd), code(re));
rd.ws.close(); re.ws.close();

for (const p of [a, b2, c, d, e, f]) p.ws.close();
await wait(60);
assert.equal(social.people.size, 0);
social.close();
rooms.close();
http.close();
console.log('social: all good');
