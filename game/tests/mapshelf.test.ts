// The server's shelf of community maps: node tests/mapshelf.test.ts
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MapShelf } from '../server/maps.ts';
import { GAME_MAPS } from '../src/game/maps.ts';

const dir = mkdtempSync(join(tmpdir(), 'maps-')), file = join(dir, 'maps.json');
const shelf = new MapShelf(file);
const server = createServer((req, res) => { if (!shelf.handle(req, res)) res.writeHead(404).end(); });
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const home = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const json = { 'content-type': 'application/json', origin: home };
const post = async (path: string, body: unknown, headers: Record<string, string> = json): Promise<{ status: number; id?: string; why?: string }> => {
  const r = await fetch(home + path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: r.status, ...(await r.json() as object) };
};
const list = async (page = 0): Promise<{ page: number; pages: number; maps: { id: string; by: string }[] }> => (await fetch(`${home}/maps?page=${page}`)).json();
const A = 'a'.repeat(32), B = 'b'.repeat(32), map = GAME_MAPS[0].map, by = 'Turbo Otter 7';

assert.equal((await list()).maps.length, 0);
const one = await post('/maps', { key: A, by, map: { ...map, extra: '<script>' }, note: 'typed' });
assert.equal(one.status, 200);
assert.deepEqual((await list()).maps, [{ id: one.id, by, map }]); // no secret, nothing extra
assert.ok(!readFileSync(file, 'utf8').includes(A) && !readFileSync(file, 'utf8').includes('script'));
// again, by the same device: changed, not a second one. Someone else can neither change it nor take it down
assert.equal((await post('/maps', { key: A, by, id: one.id, map: { ...map, time: 60 } })).id, one.id);
const other = await post('/maps', { key: B, by, id: one.id, map });
assert.notEqual(other.id, one.id);
await post('/maps/remove', { key: B, id: one.id });
assert.equal((await list()).maps.length, 2);
await post('/maps/remove', { key: B, id: other.id });
assert.deepEqual((await list()).maps.map((m) => m.id), [one.id]);
// what is turned away
assert.equal((await post('/maps', { key: A, by: 'Typed Name', map })).status, 400);
assert.equal((await post('/maps', { key: 'short', by, map })).status, 400);
assert.equal((await post('/maps', { key: A, by, map: { ...map, pieces: [] } })).status, 400, 'a rings map with no ring');
assert.equal((await post('/maps', '{nonsense')).status, 400);
assert.equal((await post('/maps', { key: A, by, map }, { ...json, origin: 'http://elsewhere.example' })).status, 403);
assert.equal((await post('/maps', { key: A, by, map }, { ...json, 'content-type': 'text/plain' })).status, 403);
await assert.rejects(post('/maps', 'x'.repeat(50_000)));
// pages
for (let i = 0; i < 9; i++) shelf.publish({ key: B, by, map });
assert.deepEqual([(await list()).maps.length, (await list(1)).maps.length, (await list(99)).page], [8, 2, 1]);
for (let i = 0; i < 40; i++) shelf.publish({ key: B, by, map });
assert.equal(shelf.publish({ key: B, by, map }), 'too_many');
// too many changes in a minute
let last = 200;
for (let i = 0; i < 25; i++) last = (await post('/maps/remove', { key: A, id: 'none' })).status;
assert.equal(last, 429);
// a damaged file is put aside, not lost
writeFileSync(file, '{ broken');
assert.equal((await list()).maps.length, 0);
assert.ok(readdirSync(dir).some((f) => f.includes('.broken-')));
rmSync(dir, { recursive: true });
server.close();
console.log('map shelf ok');
process.exit(0);
