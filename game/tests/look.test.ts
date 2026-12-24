// The looks: node tests/look.test.ts
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { BANNERS, DEFAULT_LOOK, LOGOS, LOOK_CARS, STYLES, TITLES, botLook, checkLook, myLook, saveLook, styleOf } from '../src/game/look.ts';

for (const list of [BANNERS, LOGOS, TITLES, STYLES]) {
  assert.equal(new Set(list.map((e) => e.id)).size, list.length, 'an id is used twice');
  for (const e of list) assert.match(e.id, /^[a-z0-9-]{1,24}$/);
}
for (const s of STYLES) assert.ok(BANNERS.some((b) => b.style === s.id), `${s.id} has no background`);
// nonsense, from anywhere, becomes the default
for (const bad of [null, undefined, 7, 'x', [], {}, { banner: '<img src=x>', logo: 1, title: 'typed by hand', car: '../../etc' }, { banner: '__proto__', car: 'toString' }]) assert.deepEqual(checkLook(bad), DEFAULT_LOOK);
const good = { banner: 'retro-flag', logo: 'owl', title: 'no-brakes', car: 'wedge' };
assert.deepEqual(checkLook({ ...good, extra: 'dropped' }), good);
saveLook(good); // (Node keeps nothing: this is the "private window" path)
assert.deepEqual(myLook('offroad'), { ...good, car: 'offroad' });
for (let i = 0; i < 6; i++) assert.deepEqual(checkLook(botLook(i)), botLook(i));
assert.equal(new Set([0, 1, 2, 3, 4, 5].map((i) => styleOf(botLook(i)))).size, 3, 'the computer cars show all three styles');
// every playable car has its pictures
const src = readFileSync(new URL('../src/render/cars.ts', import.meta.url), 'utf8');
const cars = [.../PLAYABLE_CARS[^=]*= \[([^\]]*)\]/.exec(src)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
assert.deepEqual([...LOOK_CARS].sort(), cars.sort());
for (const c of LOOK_CARS) for (const t of ['blue', 'orange']) assert.ok(existsSync(new URL(`../public/banners/${c}-${t}.webp`, import.meta.url)), `${c}-${t}`);
console.log('looks ok');
