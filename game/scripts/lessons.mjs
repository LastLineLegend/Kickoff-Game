// node scripts/lessons.mjs [--shots dir]: the Aerial Lessons on screen, clicked and flown with real key presses, no clock (?manual).
import { arg, open } from './lib.mjs';
const { browser, page, errors } = await open({ query: `?manual=1&noaudio&ui=title&q=low`, width: 1280, height: 720 });
page.setDefaultTimeout(180000);
const dir = arg('shots', '');
let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const run = (frames, steps = 2) => page.evaluate(([f, s]) => { const g = window.__game; g.drawHeld = true; for (let i = 0; i < f; i++) { if (i === f - 1) g.drawHeld = false; g.stepFrames(s); } }, [frames, steps]);
const shot = async (name) => { if (dir) await page.screenshot({ path: `${dir}/${name}.jpg`, quality: 88, type: 'jpeg' }); };
const tap = async (id) => { const r = await page.evaluate((id) => { const n = document.querySelector(`.menu.on .mi[data-id="${id}"]`); if (!n) return false; for (const t of ['pointerdown', 'pointerup']) n.dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0 })); return true; }, id); await run(3); return r; };
const at = () => page.evaluate(() => { const g = window.__game, r = g.run; return { id: r?.id, state: r?.state, next: r?.next, slow: g.slowMo, y: g.player.body.pos.y / 2, coach: document.querySelector('.mr-coach.on')?.textContent ?? '' }; });
const down = (c) => page.keyboard.down(c), up = (c) => page.keyboard.up(c);

await run(2);
await tap('play'); await tap('training'); await tap('maps'); await shot('maps');
ok(await tap('lessons'), 'the Maps screen has Aerial Lessons'); await shot('lessons');
await tap('lesson-first-flight'); await run(5);
let s = await at();
ok(s.id === 'lesson-first-flight' && /Drive at the ring/.test(s.coach) && !/[{}]/.test(s.coach), `the coach speaks: "${s.coach}"`);
await shot('coach');
// under the ring: a miss, then the same lesson again
await down('KeyW'); for (let i = 0; i < 60 && (await at()).state !== 'missed'; i++) await run(5);
ok((await at()).state === 'missed', 'driving under the ring is a miss'); await run(4); await shot('missed'); await up('KeyW');
await run(150); s = await at(); ok(s.id === 'lesson-first-flight' && s.state === 'ready', 'and the lesson starts again');
// slow motion on, then fly it as the coach says
await down('KeyG'); await run(2); await up('KeyG'); await run(2);
await down('KeyW'); for (let i = 0; i < 80 && (await at()).y < -30; i++) await run(1);
await up('KeyW'); await down('KeyK'); await down('KeyS'); await run(12); await down('KeyJ'); await up('KeyK'); await run(6); await up('KeyS'); await run(8); await shot('flying');
for (let i = 0; i < 40 && (await at()).state === 'going'; i++) await run(3);
await up('KeyJ'); ok((await at()).state === 'done', `flown with the keys (${(await at()).state})`); await run(6); await shot('done');
await run(150); s = await at();
ok(s.id === 'lesson-higher' && s.slow, 'the next lesson follows, still in slow motion');
// the last ones, straight from the list
const go = (id) => page.evaluate((id) => { const g = window.__game; window.__ui.maps.host.goTo(['title', 'play', 'training', 'maps', 'lessons']); return id; }, id).then(() => run(2)).then(() => tap(id));
await go('lesson-roll'); await run(5);
await page.evaluate(() => { const r = window.__game.run; r.passed[0] = true; }); await down('KeyW'); await run(10); await shot('second-ring'); await up('KeyW');
ok(/rolled all the way round/.test((await at()).coach), 'the coach moves on with the rings');
await go('lesson-off-the-wall'); await run(5); await shot('wall');
await go('lesson-shot'); await run(5); await shot('shot');
await page.evaluate(() => window.__game.run.finish()); await run(150);
ok(await page.evaluate(() => window.__ui.screen === 'lessons' && window.__game.run === null), 'after the last lesson: back to the list'); await shot('list-after');
await tap('nothing'); await page.evaluate(() => window.__ui.maps.host.goTo(['title', 'play', 'training', 'maps', 'gamemaps'])); await run(2); await tap('sky-ladder'); await run(3);
s = await at(); ok(s.id === 'sky-ladder' && s.coach === '', 'an ordinary map has no coach');
ok(errors.length === 0, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
if (fails) { console.log(`${fails} failed`); process.exit(1); }
