// node scripts/practice.mjs [--shots dir]: free play's slow motion and the leveling assist, with real key presses and no clock (?manual).
import { arg, open } from './lib.mjs';
const { browser, page, errors } = await open({ query: `?manual=1&noaudio&ui=title&q=low`, width: 1280, height: 720 });
page.setDefaultTimeout(180000);
const dir = arg('shots', '');
let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const run = (frames, steps = 2) => page.evaluate(([f, s]) => { const g = window.__game; g.drawHeld = true; for (let i = 0; i < f; i++) { if (i === f - 1) g.drawHeld = false; g.stepFrames(s); } }, [frames, steps]);
const shot = async (name) => { if (dir) await page.screenshot({ path: `${dir}/${name}.jpg`, quality: 88, type: 'jpeg' }); };
const tap = async (id) => { const r = await page.evaluate((id) => { const n = document.querySelector(`.menu.on .mi[data-id="${id}"]`); if (!n) return false; for (const t of ['pointerdown', 'pointerup']) n.dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0 })); return true; }, id); await run(3); return r; };
const press = async (code) => { await page.keyboard.down(code); await run(2); await page.keyboard.up(code); await run(2); };
const slow = () => page.evaluate(() => window.__game.slowMo);
// how many steps a second of real time plays
const steps = () => page.evaluate(() => { const g = window.__game; g.drawHeld = true; g.lastTime = 0; g.frame(0); g.acc = 0; const t0 = g.world.tick; for (let i = 1; i <= 60; i++) g.frame(i * 1000 / 60); g.drawHeld = false; return g.world.tick - t0; });

await run(2);
await press('KeyG'); ok(!(await slow()), 'G does nothing on the home screen');
await tap('play'); await tap('training'); await tap('freeplay'); await run(5);
const n1 = await steps();
await shot('free-play');
await press('KeyG'); ok(await slow(), 'G switches slow motion on');
const n2 = await steps();
await run(5); await shot('slow-on');
ok(Math.abs(n1 - 120) <= 3 && Math.abs(n2 - 60) <= 3, `steps a second: ${n1} normal, ${n2} slow`);
await page.keyboard.press('Escape', { delay: 0 }); await page.keyboard.down('Escape'); await run(2); await page.keyboard.up('Escape'); await run(3);
ok(await page.evaluate(() => !!document.querySelector('.menu.on .mi[data-id="slowmo"]')), 'the pause menu has Slow motion');
await shot('pause');
await tap('settings'); await shot('settings');
const cut = await page.evaluate(() => { const b = document.querySelector('.m-screen.box').getBoundingClientRect(); const all = [...document.querySelectorAll('.menu.on .mi')].map((n) => n.getBoundingClientRect()); return { top: b.top, bottom: b.bottom, out: all.filter((r) => r.bottom > b.bottom || r.bottom > innerHeight || r.top < 0).length }; });
ok(cut.top >= 0 && cut.bottom <= 720 && cut.out === 0, `Settings fits at 1280x720 (${JSON.stringify(cut)})`);
const pick = (id, k) => page.evaluate(([id, k]) => { const o = document.querySelector(`.menu.on .mi[data-id="${id}"] [data-o="${k}"]`); o.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); return true; }, [id, k]);
ok(await page.evaluate(() => window.__game.settings.controls.levelAssist === false), 'the assist starts off');
await pick('levelAssist', 1);
ok(await page.evaluate(() => window.__game.settings.controls.levelAssist === true), 'and can be switched on');
await page.keyboard.down('Escape'); await run(2); await page.keyboard.up('Escape'); await run(2);
await tap('controls'); await shot('controls');
await page.keyboard.down('Escape'); await run(2); await page.keyboard.up('Escape'); await run(2);
await tap('resume'); await run(3);
// the same fall, with and without
const fall = (on) => page.evaluate((on) => { const g = window.__game; g.settings.controls.levelAssist = on; g.drawHeld = true; const c = g.player, b = c.body; c.place(0, -2000, 900, 0); b.setRotation({ x: 0.55, y: 0.2, z: 0, w: 0.81 }); c.isOnGround = false; for (let i = 0; i < 240 && b.pos.z > 1; i++) g.stepFrames(1); g.drawHeld = false; g.stepFrames(1); return c.up.z; }, on);
const off = await fall(false); await shot('land-off'); const on = await fall(true); await shot('land-on');
ok(on > 0.9 && off < 0.6, `upright at landing: ${on.toFixed(2)} on, ${off.toFixed(2)} off`);
await page.evaluate(() => { window.__game.assistAllowed = false; });
ok(Math.abs(await fall(true) - off) < 0.02, 'not allowed (ranked): the same as off');
await page.evaluate(() => window.__game.start({ mode: 'match', teamSize: 1 })); await run(3);
ok(!(await slow()), 'a match starts at normal speed');
await press('KeyG'); ok(!(await slow()), 'and G does nothing in it');
ok(errors.length === 0, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
if (fails) { console.log(`${fails} failed`); process.exit(1); }
