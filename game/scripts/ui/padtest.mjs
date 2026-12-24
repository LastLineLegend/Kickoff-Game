// Proves the whole interface can be driven with the pad alone: every screen is reached, every setting is changed,
// a match, free play and the tutorial are started, paused and left, using only a mocked standard-mapping pad.
// node scripts/ui/padtest.mjs   (exit code 1 on any failure)
import { launch } from './harness.mjs';

const h = await launch({ query: '&ui=title', storage: {} });
let fails = 0;
let checks = 0;
const ok = (cond, what) => {
  checks++;
  if (!cond) {
    fails++;
    console.log('FAIL', what);
  }
};
const st = () => h.ui();
const game = (f, a) => h.eval(f, a);
const focusTo = async (id, dir = 'down') => {
  for (let i = 0; i < 30; i++) {
    if ((await st()).focus === id) return true;
    await h.press(dir);
  }
  return false;
};
const settings = () => game(() => JSON.parse(JSON.stringify(window.__game.settings)));
const items = () => game(() => Array.from(document.querySelectorAll('.menu .mi')).map((n) => ({ id: n.dataset.id, kind: n.classList.contains('tabs') ? 'tabs' : n.classList.contains('btn') ? 'button' : n.querySelector('.sl') ? 'slider' : 'choice' })));
const tabName = () => game(() => document.querySelector('.menu .tab.on')?.textContent ?? '');
const waitPlay = async () => { await h.frames(6); return st(); };

await h.padOn();
await h.press('down');
await h.press('up');
let s = await st();
ok(s.screen === 'title' && s.usingPad && s.menuOpen, 'title is open and the pad is the active device');
ok(await game(() => !!document.querySelector('.m-hints svg.g-face')), 'hints show pad symbols');

// ---- title: every item takes focus ----
for (const id of ['match', 'freeplay', 'settings', 'controls', 'howto', 'credits']) ok(await focusTo(id), `title item ${id} takes focus`);
ok(await game(() => document.querySelectorAll('.menu .mi.focus').length === 1), 'exactly one item shows focus');

// ---- settings: every control on every tab, then reset ----
await focusTo('settings', 'up');
await h.press('cross');
ok((await st()).screen === 'settings', 'settings opens');
const defaults = await game(async () => (await import('/src/game/settings.ts')).defaultSettings());
const GROUPS = ['camera', 'controls', 'audio', 'video'];
let changedCount = 0;
for (let t = 0; t < 4; t++) {
  if (t > 0) await h.press('r1');
  const tab = await tabName();
  ok(tab.toLowerCase() === ['camera', 'controls', 'audio', 'video'][t], `R1 reaches tab ${t} (${tab})`);
  const list = await items();
  for (const it of list) {
    if (it.kind === 'tabs' || it.kind === 'button') continue;
    if (it.id === 'fullscreen') {
      // a pad press is not a gesture the browser accepts for fullscreen: it must be refused quietly and the row stay true
      ok(await focusTo('fullscreen'), 'Video: fullscreen takes focus');
      await h.press('right');
      await h.press('cross');
      await h.page.waitForTimeout(150);
      await h.frames(2);
      const fs = await game(() => ({ real: !!document.fullscreenElement, row: document.querySelector('.mi[data-id="fullscreen"] .seg-o.on')?.textContent }));
      ok(fs.row === (fs.real ? 'On' : 'Off'), `Video: the fullscreen row shows the true state after a pad press (${fs.row}, really ${fs.real})`);
      if (fs.real) { await h.press('left'); await h.page.waitForTimeout(150); await h.frames(2); }
      continue;
    }
    ok(await focusTo(it.id), `${tab}: ${it.id} takes focus`);
    const before = (await settings())[GROUPS[t]][it.id];
    await h.press('left');
    let after = (await settings())[GROUPS[t]][it.id];
    if (after === before) {
      await h.press('right');
      after = (await settings())[GROUPS[t]][it.id];
    }
    ok(after !== before, `${tab}: ${it.id} changes with left/right (${before} -> ${after})`);
    if (after !== before) changedCount++;
    if (it.kind === 'slider') {
      // held: the value runs, faster the longer it is held
      const dir = after < before ? 'left' : 'right';
      const v0 = after;
      await h.hold(dir, true);
      await h.frames(45);
      const v1 = (await settings())[GROUPS[t]][it.id];
      await h.frames(60);
      const v2 = (await settings())[GROUPS[t]][it.id];
      await h.hold(dir, false);
      await h.frames(2);
      ok(Math.abs(v1 - v0) > 0, `${tab}: ${it.id} repeats while held`);
      const atEnd = await game(([g, k]) => { const n = document.querySelector(`.mi[data-id="${k}"] .sl-thumb`); const f = parseFloat(n.style.left); return f <= 0.001 || f >= 99.999; }, [GROUPS[t], it.id]);
      ok(atEnd || Math.abs(v2 - v1) > Math.abs(v1 - v0), `${tab}: ${it.id} accelerates while held (${v0} ${v1} ${v2})`);
    }
  }
  ok(await focusTo('reset'), `${tab}: reset takes focus`);
  await h.press('cross');
  const now = (await settings())[GROUPS[t]];
  ok(JSON.stringify(now) === JSON.stringify(defaults[GROUPS[t]]), `${tab}: reset restores the defaults`);
}
// the tab row itself: left/right on it, and L1 back to the first tab
ok(await focusTo('tabs', 'up'), 'tab row takes focus');
await h.press('left');
ok((await tabName()).toLowerCase() === 'audio', 'left on the tab row changes tab');
await h.press('l1');
await h.press('l1');
ok((await tabName()).toLowerCase() === 'camera', 'L1 goes back through the tabs');
const saved = await game(() => JSON.parse(localStorage.getItem('carball.settings.v1') ?? 'null'));
ok(saved && saved.camera.fov === defaults.camera.fov, 'settings were saved');
await h.press('circle');
ok((await st()).screen === 'title', 'Circle leaves settings');

// ---- controls ----
await focusTo('controls');
await h.press('cross');
ok((await st()).screen === 'controls', 'controls opens');
ok(await game(() => document.querySelector('.menu .tab.on')?.textContent === 'Controller' && !!document.querySelector('.menu .mi.bind[data-id="jump"]')), 'controls opens on the controller bindings');
await h.press('circle');
ok((await st()).screen === 'title', 'Circle leaves controls');

// ---- credits: loads the file and scrolls with the pad ----
await focusTo('credits');
await h.press('cross');
ok((await st()).screen === 'credits', 'credits opens');
await h.page.waitForFunction(() => !!document.querySelector('.cr-item'), null, { timeout: 10000 });
await h.frames(2);
const want = await game(async () => { const d = await (await fetch('./credits.json')).json(); return { sections: d.sections.length, items: d.sections.reduce((n, s) => n + s.items.length, 0), by: d.sections[0].items[0].by, lic: d.sections[0].items[0].licence }; });
const got = await game(() => ({ sections: document.querySelectorAll('.cr section').length, items: document.querySelectorAll('.cr-item').length, links: document.querySelectorAll('.cr-url[href^="http"]').length, text: document.querySelector('.cr').textContent }));
ok(got.sections === want.sections && got.items === want.items, `credits shows every section and item of credits.json (${got.sections} sections, ${got.items} items)`);
ok(got.text.includes(want.by) && got.text.includes(want.lic) && got.links > 0, 'credits shows author, licence and link');
const pos = () => game(() => window.__ui.menu.scrollPos);
const p0 = await pos();
ok(p0.max > 0 && p0.y === 0, 'credits is longer than the screen and starts at the top');
await h.hold('down', true);
await h.frames(30);
const p1 = await pos();
await h.frames(400);
const p2 = await pos();
await h.hold('down', false);
ok(p1.y > 0 && Math.abs(p2.y - p2.max) < 1, `holding Down scrolls to the end (${Math.round(p1.y)} then ${Math.round(p2.y)} of ${Math.round(p2.max)})`);
await h.axis(1, -1);
await h.frames(400);
await h.axis(1, 0);
ok((await pos()).y === 0, 'the stick scrolls back to the top');
await h.press('circle');
ok((await st()).screen === 'title', 'Circle leaves credits');

// ---- play match: options, first-run prompt, start ----
await focusTo('match', 'up');
await h.press('cross');
ok((await st()).screen === 'match', 'match setup opens');
const hasCar = (await items()).some((i) => i.id === 'car');
await focusTo('teamSize');
await h.press('right');
await h.press('right');
await focusTo('bot');
await h.press('right');
await h.press('right');
if (hasCar) {
  await focusTo('car');
  await h.press('right');
}
const prefs = await game(() => JSON.parse(localStorage.getItem('carball.ui.v1')));
ok(prefs.teamSize === 3 && prefs.bot === 2, 'team size and bot level change');
if (hasCar) ok(await game(() => window.__game.playerCar === window.__game.carChoices[1] && localStorage.getItem('carball.car.2') === window.__game.carChoices[1]), 'car changes');
await focusTo('start');
await h.press('cross');
ok((await st()).screen === 'firstrun', 'first start asks about the tutorial');
await focusTo('skip');
await h.press('cross');
s = await waitPlay();
ok(s.screen === '' && !s.menuOpen && !s.paused, 'match starts and the car has control');
ok(await game(() => { const g = window.__game; return g.match.mode === 'match' && g.world.cars.length === 6 && Math.abs(g.botSkill - 0.9) < 1e-6; }), 'match is 3v3 against All-Star bots');
ok(await game(() => document.querySelector('.sb').classList.contains('on') && document.querySelector('.boost').classList.contains('on')), 'score and boost show');

// ---- pause and everything in it ----
await h.frames(30);
await h.press('options');
s = await st();
ok(s.screen === 'pause' && s.paused && s.menuOpen, 'Options pauses');
ok(await game(() => !document.querySelector('.boost').classList.contains('on')), 'boost gauge hides in menus');
for (const id of ['resume', 'restart', 'settings', 'controls', 'credits', 'menu']) ok(await focusTo(id), `pause item ${id} takes focus`);
await focusTo('credits', 'up');
await h.press('cross');
ok((await st()).screen === 'credits', 'credits opens from pause');
await h.press('circle');
ok((await st()).screen === 'pause', 'Circle leaves credits to pause');
if ((await items()).some((i) => i.id === 'nextTrack')) {
  await focusTo('nextTrack', 'up');
  await h.press('cross');
  ok((await st()).screen === 'pause', 'Next track keeps the pause menu open');
}
await focusTo('settings', 'up');
await h.press('cross');
ok((await st()).screen === 'settings', 'settings opens from pause');
await h.press('circle');
ok((await st()).screen === 'pause', 'back to pause');
await focusTo('controls');
await h.press('cross');
ok((await st()).screen === 'controls', 'controls opens from pause');
await h.press('circle');
await focusTo('restart', 'up');
await h.press('cross');
s = await waitPlay();
ok(s.screen === '' && !s.paused && (await game(() => window.__game.world.tick < 40)), 'Restart starts the match again');
await h.press('options');
ok((await st()).screen === 'pause', 'pause again');
await h.press('options');
s = await waitPlay();
ok(s.screen === '' && !s.paused && !s.menuOpen, 'Options resumes');
await h.press('options');
await h.press('circle');
s = await waitPlay();
ok(s.screen === '' && !s.paused, 'Circle resumes');
// resuming with Cross held must not make the car jump
await h.press('options');
await focusTo('resume', 'up');
await h.hold('cross', true);
await h.frames(12);
ok(await game(() => window.__game.menuOpen && !window.__game.player.controls.jump), 'the car ignores the button that closed the menu while it is held');
await h.hold('cross', false);
s = await waitPlay();
ok(!s.menuOpen && !s.paused, 'control returns when the button is let go');

// ---- end of a match ----
await game(() => { const g = window.__game; g.match.phase = 'playing'; g.match.score[0] = 2; g.match.score[1] = 1; g.match.clock = 0.02; g.match.clockRunning = true; });
for (let i = 0; i < 200 && (await st()).screen !== 'end'; i++) await h.frames(8);
ok((await st()).screen === 'end', 'the end screen follows the final whistle');
ok(await game(() => document.querySelector('.m-screen h1').textContent === 'Victory'), 'end screen names the result');
await focusTo('again', 'up');
await h.press('cross');
s = await waitPlay();
ok(s.screen === '' && (await game(() => window.__game.match.mode === 'match' && window.__game.match.score[0] === 0)), 'Play again starts a new match');
await game(() => { const g = window.__game; g.match.phase = 'playing'; g.match.score[0] = 0; g.match.score[1] = 3; g.match.clock = 0.02; g.match.clockRunning = true; });
for (let i = 0; i < 200 && (await st()).screen !== 'end'; i++) await h.frames(8);
ok(await game(() => document.querySelector('.m-screen h1').textContent === 'Defeat'), 'a loss reads Defeat');
await focusTo('menu');
await h.press('cross');
ok((await st()).screen === 'title', 'Menu returns to the title');

// ---- free play ----
await focusTo('freeplay');
await h.press('cross');
ok((await st()).screen === 'freeplay', 'free play setup opens');
await focusTo('unlimited');
await h.press('right');
ok((await game(() => JSON.parse(localStorage.getItem('carball.ui.v1')).unlimited)) === false, 'boost option changes');
await h.press('left');
await focusTo('start');
await h.press('cross');
s = await waitPlay();
ok(s.screen === '' && (await game(() => window.__game.match.mode === 'freeplay' && window.__game.player.unlimitedBoost)), 'free play starts with unlimited boost');
ok(await game(() => document.querySelector('.strip').classList.contains('on') && !document.querySelector('.sb').classList.contains('on')), 'free play shows its strip and no score');
// the ball controls: listed with the d-pad's own symbols (no shot on the pad), and they work, but never through a menu
ok(await game(() => document.querySelectorAll('.strip .chip.fp').length === 5 && document.querySelectorAll('.strip .fp svg.g-dpad').length === 4 && getComputedStyle(document.querySelector('.strip .fp.keys-only')).display === 'none'), 'free play lists the ball controls with d-pad symbols');
await game(() => { const g = window.__game; window.__fp = []; const f = g.freeplayBall.bind(g); g.freeplayBall = (a) => { window.__fp.push(a); f(a); }; });
const fpCalls = () => game(() => window.__fp.join(','));
await h.press('down');
await h.press('up');
await h.press('right');
ok((await fpCalls()) === '1,2,4', `the d-pad moves the ball: down, up, right (${await fpCalls()})`);
// d-pad left resets (blendi, 2026-11-24): ball back on the centre spot
await game(() => { window.__game.world.ball.pos = { x: 20, y: 30, z: 5 }; });
await h.press('left');
await h.frames(4);
ok(await game(() => { const b = window.__game.world.ball.pos; return Math.abs(b.x) < 0.1 && Math.abs(b.y) < 0.1; }), 'd-pad left resets the ball to the centre');
await h.key('Digit5');
ok((await fpCalls()).endsWith(',5') && (await game(() => !!document.querySelector('.strip .fp .g-key') && getComputedStyle(document.querySelector('.strip .fp.keys-only')).display !== 'none')), 'key 5 shoots, and the strip shows keys and the shot once the keyboard is used');
await game(() => { window.__fp.length = 0; });
await h.press('options');
await h.press('down');
await h.key('Digit1');
await h.press('circle');
await h.frames(4);
ok((await fpCalls()) === '' && (await st()).screen === '', `a menu swallows the ball controls (${await fpCalls()})`);
await h.press('options');
await focusTo('menu');
await h.press('cross');
ok((await st()).screen === 'title', 'Main menu from free play');

// ---- tutorial, played on the pad ----
await focusTo('howto');
await h.press('cross');
await h.frames(6);
const obStep = () => game(() => ({ on: document.querySelector('.ob').classList.contains('on'), label: document.querySelector('.ob-l').textContent, step: document.querySelector('.ob-step').textContent }));
ok((await obStep()).on && (await obStep()).label === 'Drive', 'tutorial starts with Drive');
ok(await game(() => !!document.querySelector('.ob-g svg.g-shoulder')), 'tutorial shows the pad symbol');
const until = async (label, max = 400) => { for (let i = 0; i < max && (await obStep()).label !== label; i++) await h.frames(2); return (await obStep()).label === label; };
await h.hold('r2', true);
ok(await until('Boost'), 'driving with R2 ticks Drive');
await h.hold('circle', true);
ok(await until('Jump'), 'Circle ticks Boost');
await h.hold('circle', false);
await h.hold('r2', false);
await h.press('cross', 6);
ok(await until('Double jump'), 'Cross ticks Jump');
await h.frames(150);
await h.press('cross', 4);
await h.frames(3);
await h.press('cross', 4);
ok(await until('Dodge'), 'Cross twice ticks Double jump');
await h.frames(170);
await h.press('cross', 4);
await h.frames(3);
await h.axis(1, -1);
await h.press('cross', 4);
await h.axis(1, 0);
ok(await until('Powerslide'), 'stick + Cross ticks Dodge');
await h.frames(120);
await h.hold('r2', true);
await h.frames(60);
await h.axis(0, 1);
await h.hold('square', true);
ok(await until('Ball camera'), 'Square ticks Powerslide');
await h.hold('square', false);
await h.axis(0, 0);
await h.hold('r2', false);
const camBefore = await game(() => window.__game.ballCam);
await h.press('triangle', 3);
const toggled = (await game(() => window.__game.ballCam)) !== camBefore;
ok(toggled, 'Triangle toggles the ball camera (a game.ts matter: one press must toggle once per drawn frame)');
if (!toggled) await game(() => { const g = window.__game; g.ballCam = !g.ballCam; }); // carry on with the rest of the tutorial
ok(await until('Hit the ball'), 'a changed ball camera ticks Ball camera');
// the last two need the ball and a pad: put the car next to each and drive with R2
await game(() => { const g = window.__game; const p = g.player; p.place(0, -600, 17, Math.PI / 2); g.resetBall(); });
await h.hold('r2', true);
ok(await until('Grab boost', 600), 'driving into the ball ticks Hit the ball');
await game(() => { const g = window.__game; const pad = g.world.pads.find((q) => q.active); const p = g.player; p.boost = 10; p.place(pad.x * 50, pad.y * 50 - 400, 17, Math.PI / 2); });
for (let i = 0; i < 300 && (await st()).screen !== 'title'; i++) await h.frames(4);
await h.hold('r2', false);
ok((await st()).screen === 'title', 'the tutorial finishes and returns to the title');
ok((await game(() => JSON.parse(localStorage.getItem('carball.ui.v1')).onboarded)) === true, 'the tutorial is remembered as done');
// and it can be skipped from pause
await focusTo('howto');
await h.press('cross');
await h.frames(6);
await h.press('options');
ok(await focusTo('skipTutorial'), 'pause offers Skip tutorial');
await h.press('cross');
ok((await st()).screen === 'title', 'Skip tutorial returns to the title');

// ---- device switch: a key press flips every prompt ----
await h.key('ArrowDown');
ok(await game(() => !!document.querySelector('.m-hints .g-key') && !document.querySelector('.m-hints svg.g-face')), 'prompts switch to keys when a key is pressed');
await h.press('down');
ok(await game(() => !!document.querySelector('.m-hints svg.g-face')), 'and back to the pad');

// ---- online, on the pad alone: with a stand-in for Patch whose rooms answer every code with "not found" ----
// (rooms, lobbies and matches between pages are checked by scripts/net/lobby.mjs with the full stand-in)
{
  const NOPE = () => {
    const nope = () => Promise.reject(Object.assign(new Error('room_not_found'), { code: 'room_not_found' }));
    window.patch = { rooms: { create: nope, join: nope, quickMatch: nope }, getLaunch: async () => ({ room: null }) };
  };
  const o = await launch({ query: '&ui=title', storage: { 'carball.ui.v1': { onboarded: true, teamSize: 1, bot: 1, unlimited: true } }, init: NOPE });
  const ost = () => o.ui();
  const ofocus = async (id, dir = 'down') => { for (let i = 0; i < 30; i++) { if ((await ost()).focus === id) return true; await o.press(dir); } return false; };
  await o.page.waitForFunction(() => !!window.__game.net, null, { timeout: 10000 });
  await o.padOn();
  await o.press('down');
  ok(await ofocus('online'), 'online: the title offers Online and it takes focus');
  await o.press('cross');
  ok((await ost()).screen === 'online', 'online: Online opens');
  for (const id of ['friends', 'quick', 'code']) ok(await ofocus(id), `online: ${id} takes focus`);
  await ofocus('friends', 'up');
  await o.press('cross');
  ok((await ost()).screen === 'friends', 'online: Play friends opens');
  for (const id of ['s1', 's2', 's3']) ok(await ofocus(id), `online: Play friends ${id} takes focus`);
  await o.press('circle');
  await ofocus('quick');
  await o.press('cross');
  ok((await ost()).screen === 'quickpick', 'online: Quick match opens');
  await o.press('circle');
  await ofocus('code');
  await o.press('cross');
  ok((await ost()).screen === 'join', 'online: Join code opens');
  ok(await o.eval(() => document.querySelectorAll('.cp-key.focus').length === 1 && !!document.querySelector('.m-hints svg.g-face')), 'online: one key shows focus, pad symbols in the hints');
  const typed = () => o.eval(() => Array.from(document.querySelectorAll('.cp-slot b')).map((x) => x.textContent).join(''));
  const keyAt = () => o.eval(() => document.querySelector('.cp-key.focus').dataset.key);
  // start on A: Cross types it; right, down move through the grid; up from the top row wraps to the bottom
  ok((await keyAt()) === 'A', 'online: focus starts on A');
  await o.press('cross');
  await o.press('right');
  await o.press('cross');
  await o.press('down');
  await o.press('cross');
  ok((await typed()) === 'ABL', `online: the d-pad and Cross type (${await typed()})`);
  await o.press('square');
  ok((await typed()) === 'AB', 'online: Square deletes');
  await o.axis(0, 1);
  await o.frames(2);
  await o.axis(0, 0);
  await o.frames(2);
  ok((await keyAt()) === 'M', `online: the stick moves too (${await keyAt()})`);
  await o.press('up');
  await o.press('up');
  await o.press('up');
  ok((await keyAt()) === 'W', `online: up from the top row wraps to the bottom (${await keyAt()})`);
  await o.press('triangle');
  ok((await ost()).screen === 'join', 'online: Triangle does nothing while the code is short');
  for (let i = 0; i < 4; i++) await o.press('cross');
  ok((await typed()) === 'ABWWWW' && (await keyAt()) === 'join', 'online: a full code moves focus to Join');
  await o.press('cross');
  for (let i = 0; i < 30 && (await ost()).screen !== 'neterr'; i++) await o.frames(2);
  ok((await ost()).screen === 'neterr' && (await o.eval(() => document.querySelector('.m-screen h1').textContent)) === 'Room not found', 'online: a code with no room says Room not found');
  await o.press('cross');
  ok((await ost()).screen === 'join' && (await typed()) === 'ABWWWW', 'online: Edit code returns with the code kept');
  await o.press('circle');
  ok((await ost()).screen === 'online', 'online: Circle leaves the code entry');
  await o.press('circle');
  ok((await ost()).screen === 'title', 'online: Circle returns to the title');
  if (o.errors.length) {
    fails++;
    console.log('CONSOLE (online)', [...new Set(o.errors)].slice(0, 8));
  }
  await o.close();
}

console.log(`${checks - fails}/${checks} checks passed, ${changedCount} settings changed with the pad`);
if (h.errors.length) {
  fails++;
  console.log('CONSOLE', [...new Set(h.errors)].slice(0, 8));
}
await h.close();
process.exit(fails ? 1 : 0);
