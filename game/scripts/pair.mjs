// node scripts/pair.mjs [--shots dir]: Offline, two players on one keyboard. Real key presses, both players at once, no
// clock (?manual): each key does its own player's job and nothing to the other, the screen is drawn as two halves, a
// goal, its replay and full time work, and a match against the computer afterwards has its usual keys and one picture.
import { arg, open } from './lib.mjs';
const { browser, page, errors } = await open({ query: `?manual=1&noaudio&ui=title&q=${arg('q', 'low')}`, width: +arg('w', 1280), height: +arg('h', 720) });
page.setDefaultTimeout(180000);
const dir = arg('shots', '');
let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const run = (frames, steps = 2) => page.evaluate(([f, s]) => { const g = window.__game; g.drawHeld = true; for (let i = 0; i < f; i++) { if (i === f - 1) g.drawHeld = false; g.stepFrames(s); } }, [frames, steps]);
const shot = async (name) => { if (dir) await page.screenshot({ path: `${dir}/${name}.jpg`, quality: 88, type: 'jpeg' }); };
const tap = (id) => page.evaluate((id) => { const n = document.querySelector(`.menu.on .mi[data-id="${id}"]`); if (!n) return false; for (const t of ['pointerdown', 'pointerup']) n.dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0 })); return true; }, id);
const both = () => page.evaluate(() => { const g = window.__game; const one = (c, cam) => ({ x: c.body.pos.x, y: c.body.pos.y, z: c.body.pos.z, vx: c.body.vel.x, vy: c.body.vel.y, boost: c.boost, air: !c.isOnGround, c: { ...c.controls }, cam }); return { a: one(g.player, g.ballCam), b: one(g.second.car, g.second.ballCam) }; });

await run(2);
await tap('play'); await run(2); await tap('offline'); await run(2);
await shot('offline-screen');
ok(await tap('start'), 'the Offline screen has Start');
await run(3);
ok(await page.evaluate(() => { const g = window.__game; return !!g.second && g.world.cars.length === 2 && g.bots.size === 0 && !g.menuOpen; }), 'two cars, no computer players');
await run(120); await shot('countdown');
await run(230);
ok(await page.evaluate(() => window.__game.match.phase === 'playing'), 'the countdown ends');

// every key, alone and then all together
const keys = [
  ['KeyW', 'a', 'throttle', 1], ['KeyS', 'a', 'throttle', -1], ['KeyA', 'a', 'steer', -1], ['KeyD', 'a', 'steer', 1], ['KeyF', 'a', 'boost', true], ['KeyG', 'a', 'jump', true], ['ShiftLeft', 'a', 'handbrake', true],
  ['KeyI', 'b', 'throttle', 1], ['KeyK', 'b', 'throttle', -1], ['KeyJ', 'b', 'steer', -1], ['KeyL', 'b', 'steer', 1], ['Semicolon', 'b', 'boost', true], ['Quote', 'b', 'jump', true], ['ShiftRight', 'b', 'handbrake', true],
];
const still = (c) => !c.throttle && !c.steer && !c.boost && !c.jump && !c.handbrake;
for (const [code, who, what, want] of keys) {
  await page.keyboard.down(code); await run(1); const s = await both(); await page.keyboard.up(code); await run(1);
  ok(s[who].c[what] === want && still(s[who === 'a' ? 'b' : 'a'].c), `${code}: player ${who === 'a' ? 1 : 2} ${what}`);
}
for (const [code, who] of [['KeyQ', 'a'], ['KeyU', 'b']]) {
  const s0 = await both(); await page.keyboard.press(code, { delay: 0 }); await page.keyboard.down(code); await run(1); await page.keyboard.up(code); await run(1); const s1 = await both();
  const other = who === 'a' ? 'b' : 'a';
  ok(s1[who].cam !== s0[who].cam && s1[other].cam === s0[other].cam, `${code}: ball camera of player ${who === 'a' ? 1 : 2} only`);
}
for (const [code, who] of [['KeyE', 0], ['KeyO', 1]]) {
  const dirs = () => page.evaluate(() => { const g = window.__game; return [g.view, g.second.view].map((v) => Math.sign(v.forward.y)); });
  const d0 = await dirs(); await page.keyboard.down(code); await run(3); const d1 = await dirs(); await page.keyboard.up(code); await run(3);
  ok(d1[who] === -d0[who] && d1[1 - who] === d0[1 - who], `${code}: player ${who + 1} looks behind (${d0} to ${d1})`);
}
ok(await page.evaluate(() => !document.fullscreenElement), 'F did not switch full screen');
await run(60);
const s0 = await both();
for (const c of ['KeyW', 'KeyF', 'KeyI', 'Semicolon']) await page.keyboard.down(c);
await run(25); await shot('driving');
const s1 = await both();
for (const c of ['KeyW', 'KeyF', 'KeyI', 'Semicolon']) await page.keyboard.up(c);
const went = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
ok(went(s0.a, s1.a) > 2 && went(s0.b, s1.b) > 2 && s1.a.boost < s0.a.boost && s1.b.boost < s0.b.boost, `both drive and boost at once (${went(s0.a, s1.a).toFixed(1)}, ${went(s0.b, s1.b).toFixed(1)})`);
ok(await page.evaluate(() => { const g = window.__game, c = g.bundle.camera; return g.split && Math.abs(c.aspect - innerWidth / 2 / innerHeight) < 0.01 && g.second.view && Math.hypot(g.view.pos.x - g.second.view.pos.x, g.view.pos.y - g.second.view.pos.y) > 100; }), 'two halves, each with a camera of its own');

// the ball into the orange goal: player one's
await page.evaluate(() => { const w = window.__game.world; w.ballLastTouch = { ...w.ballLastTouch, car: 0, tick: w.tick }; w.ball.pos = { x: 0, y: 98, z: 3 }; w.ball.vel = { x: 0, y: 60, z: 0 }; });
await run(40); await shot('goal');
ok(await page.evaluate(() => window.__game.match.score[0] === 1), 'a goal counts');
for (let i = 0; i < 60 && !(await page.evaluate(() => window.__game.replaying)); i++) await run(10);
await run(20); await shot('replay');
ok(await page.evaluate(() => window.__game.replaying && !window.__game.split), 'the replay fills the screen');
await page.keyboard.down('Quote'); await run(1); await page.keyboard.up('Quote'); await run(3);
ok(await page.evaluate(() => !window.__game.replaying), "player two's jump skips the replay");
await run(280);
await page.keyboard.down('Escape'); await run(2); await page.keyboard.up('Escape'); await run(2); await shot('pause');
ok(await page.evaluate(() => !!document.querySelector('.menu.on [data-screen="pause"]')), 'Esc pauses');
await tap('resume'); await run(4);
await page.evaluate(() => { const g = window.__game; g.match.clock = 0.05; g.match.clockRunning = true; g.world.resetBall(); });
for (let i = 0; i < 40 && !(await page.evaluate(() => !!document.querySelector('.menu.on [data-screen="end"]'))); i++) await run(20);
await shot('full-time');
ok(await page.evaluate(() => /player 1 wins/i.test(document.querySelector('.menu.on [data-screen="end"]')?.textContent ?? '')), 'full time names the winner');
await tap('again'); await run(4);
ok(await page.evaluate(() => !!window.__game.second && window.__game.match.score[0] === 0), 'Play again is another match for two');

// back to one player
await page.evaluate(() => { const g = window.__game; g.start({ mode: 'match', teamSize: 1, unlimitedBoost: false }); });
await run(330);
await page.keyboard.down('KeyF'); await run(1);
const one = await page.evaluate(() => ({ two: !!window.__game.second, split: window.__game.split, boost: window.__game.player.controls.boost, bots: window.__game.bots.size }));
await page.keyboard.up('KeyF'); await page.keyboard.down('KeyJ'); await run(1);
one.usual = await page.evaluate(() => window.__game.player.controls.boost); await page.keyboard.up('KeyJ'); await shot('one-player');
ok(!one.two && !one.split && !one.boost && one.usual && one.bots === 1, 'one player: usual keys, one picture');
ok(errors.length === 0, `no console errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
