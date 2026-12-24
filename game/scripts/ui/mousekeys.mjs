// The menus with the mouse alone, then with the keyboard alone.
// node scripts/ui/mousekeys.mjs   (exit code 1 on any failure)
import { launch } from './harness.mjs';

let fails = 0, checks = 0;
const ok = (c, what) => { checks++; if (!c) { fails++; console.log('FAIL', what); } };

// ---------- mouse only ----------
{
  const h = await launch({ query: '&ui=title', storage: { 'carball.ui.v1': { onboarded: true } } });
  const { page } = h;
  const centre = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
  const click = async (sel) => { const c = await centre(sel); await page.mouse.move(c.x, c.y); await h.frames(2); await page.mouse.down(); await page.mouse.up(); await h.frames(3); };
  const st = () => h.ui();
  await h.frames(10);
  const c = await centre('.mi[data-id="settings"]');
  await page.mouse.move(c.x, c.y);
  await h.frames(2);
  ok((await st()).focus === 'settings', 'hover moves the focus');
  await click('.mi[data-id="settings"]');
  ok((await st()).screen === 'settings', 'click opens settings');
  // drag the field-of-view slider to the left end and to the middle
  const t = (await centre('.mi[data-id="fov"] .sl-track')).b;
  await page.mouse.move(t.x + t.width, t.y + t.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x - 30, t.y + t.height / 2, { steps: 6 });
  await h.frames(2);
  ok(await h.eval(() => window.__game.settings.camera.fov === 60), 'dragging the slider left reaches the minimum');
  await page.mouse.move(t.x + t.width / 2, t.y + 40, { steps: 4 });
  await page.mouse.up();
  await h.frames(2);
  ok(await h.eval(() => window.__game.settings.camera.fov === 85), 'dragging to the middle sets the middle value (' + await h.eval(() => window.__game.settings.camera.fov) + ')');
  await click('.mi[data-id="shake"] .seg-o[data-o="1"]');
  ok(await h.eval(() => window.__game.settings.camera.shake === true), 'clicking a choice sets it');
  await click('.mi[data-id="reset"]');
  ok(await h.eval(() => window.__game.settings.camera.fov === 110 && window.__game.settings.camera.shake === false), 'clicking Reset restores the defaults');
  await click('.tab[data-o="2"]');
  ok(await h.eval(() => document.querySelector('.tab.on').textContent === 'Audio'), 'clicking a tab opens it');
  const m = (await centre('.mi[data-id="music"] .sl-track')).b;
  await page.mouse.move(m.x + m.width * 0.2, m.y + 2);
  await page.mouse.down();
  await page.mouse.up();
  await h.frames(2);
  ok(await h.eval(() => Math.abs(window.__game.settings.audio.music - 0.2) < 1e-6), 'clicking on a slider track sets the value');
  await click('.mi[data-id="reset"]');
  await click('.m-back');
  ok((await st()).screen === 'title', 'clicking Back returns');
  await click('.mi[data-id="controls"]');
  ok((await st()).screen === 'controls', 'click opens controls');
  ok(await h.eval(() => document.querySelector('.menu .tab.on')?.textContent === 'Keyboard' && !!document.querySelector('.menu .mi.bind[data-id="jump"]')), 'controls opens on the keyboard bindings after a click');
  await click('.m-back');
  await click('.mi[data-id="credits"]');
  await page.waitForFunction(() => !!document.querySelector('.cr-item'), null, { timeout: 10000 });
  await h.frames(2);
  const cv = await centre('.cr h2');
  await page.mouse.move(cv.x, cv.y);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(200);
  await h.frames(2);
  const w1 = await h.eval(() => window.__ui.menu.scrollPos.y);
  ok(w1 > 250, `the mouse wheel scrolls the credits (${w1})`);
  await page.mouse.down();
  await page.mouse.move(cv.x, cv.y + 120, { steps: 4 });
  await page.mouse.up();
  await h.frames(2);
  const w2 = await h.eval(() => window.__ui.menu.scrollPos.y);
  ok(w2 < w1 - 80, `dragging the list scrolls it (${w1} -> ${w2})`);
  await click('.m-back');
  ok((await st()).screen === 'title', 'Back leaves credits');
  await click('.mi[data-id="freeplay"]');
  await click('.mi[data-id="unlimited"] .seg-o[data-o="1"]');
  await click('.mi[data-id="start"]');
  await h.frames(6);
  let s = await st();
  ok(s.screen === '' && !s.menuOpen && (await h.eval(() => window.__game.match.mode === 'freeplay' && !window.__game.player.unlimitedBoost)), 'free play starts from clicks');
  if (h.errors.length) { fails++; console.log('CONSOLE', h.errors.slice(0, 5)); }
  await h.close();
}

// ---------- keyboard only ----------
{
  const h = await launch({ query: '&ui=title', storage: { 'carball.ui.v1': { onboarded: true } } });
  const st = () => h.ui();
  await h.frames(10);
  await h.key('KeyS');
  ok((await st()).focus === 'freeplay', 'S moves down');
  await h.key('ArrowUp');
  await h.key('ArrowUp');
  ok((await st()).focus === 'credits', 'Up wraps to the last item');
  await h.key('Enter');
  await h.page.waitForFunction(() => !!document.querySelector('.cr-item'), null, { timeout: 10000 });
  await h.frames(2);
  await h.page.keyboard.down('ArrowDown');
  await h.frames(40);
  await h.page.keyboard.up('ArrowDown');
  await h.frames(2);
  ok(await h.eval(() => window.__ui.menu.scrollPos.y > 20), 'the Down key scrolls the credits');
  await h.key('Escape');
  ok((await st()).screen === 'title' && (await st()).focus === 'credits', 'Esc leaves credits');
  await h.key('ArrowDown');
  await h.key('Enter');
  ok((await st()).screen === 'match', 'Enter opens Play match');
  await h.key('ArrowRight');
  await h.key('ArrowDown');
  await h.key('Space');
  ok(await h.eval(() => { const p = JSON.parse(localStorage.getItem('carball.ui.v1')); return p.teamSize === 2 && p.bot === 2; }), 'arrows and Space change the options');
  await h.key('Backspace');
  ok((await st()).screen === 'title', 'Backspace goes back');
  await h.key('Enter');
  for (let i = 0; i < 5 && (await st()).focus !== 'start'; i++) await h.key('ArrowDown');
  await h.key('Enter');
  await h.frames(6);
  let s = await st();
  ok(s.screen === '' && !s.menuOpen, 'Enter starts the match');
  await h.frames(30);
  await h.key('Escape');
  s = await st();
  ok(s.screen === 'pause' && s.paused, 'Esc pauses');
  await h.key('ArrowDown');
  await h.key('ArrowDown');
  await h.key('Enter');
  ok((await st()).screen === 'settings', 'settings from pause');
  // fullscreen from the keyboard: the row follows what the browser reports, and F does the same
  await h.key('KeyE'); await h.key('KeyE'); await h.key('KeyE');
  for (let i = 0; i < 5 && (await st()).focus !== 'fullscreen'; i++) await h.key('ArrowDown');
  ok((await st()).focus === 'fullscreen', 'the Fullscreen row is on the Video tab');
  const fsState = () => h.eval(() => ({ real: !!document.fullscreenElement, row: document.querySelector('.mi[data-id="fullscreen"] .seg-o.on')?.textContent }));
  await h.key('ArrowRight');
  await h.page.waitForTimeout(400);
  await h.frames(2);
  let fs = await fsState();
  ok(fs.row === (fs.real ? 'On' : 'Off'), `the row matches the browser after Right (${fs.row}, really ${fs.real})`);
  const entered = fs.real;
  await h.key('KeyF');
  await h.page.waitForTimeout(400);
  await h.frames(2);
  fs = await fsState();
  ok(fs.row === (fs.real ? 'On' : 'Off') && fs.real !== entered, `F toggles fullscreen and the row follows (${fs.row}, really ${fs.real})`);
  if (fs.real) { await h.key('ArrowLeft'); await h.page.waitForTimeout(400); await h.frames(2); }
  ok(!(await fsState()).real, 'fullscreen is off again');
  await h.key('KeyQ'); await h.key('KeyQ'); await h.key('KeyQ');
  await h.key('KeyE');
  await h.key('KeyE');
  await h.key('KeyQ');
  ok(await h.eval(() => document.querySelector('.tab.on').textContent === 'Controls'), 'Q and E change tab');
  // hold Right on a fine slider: it must speed up
  ok((await st()).focus === 'steeringSensitivity', 'a new tab puts the focus on its first control');
  const v0 = await h.eval(() => window.__game.settings.controls.steeringSensitivity);
  await h.page.keyboard.down('ArrowRight');
  await h.frames(40);
  const v1 = await h.eval(() => window.__game.settings.controls.steeringSensitivity);
  await h.frames(40);
  const v2 = await h.eval(() => window.__game.settings.controls.steeringSensitivity);
  await h.page.keyboard.up('ArrowRight');
  await h.frames(2);
  ok(v1 > v0 && v2 - v1 > (v1 - v0) * 1.5, `a held key accelerates the slider (${v0} ${v1} ${v2})`);
  await h.key('ArrowLeft');
  const v3 = await h.eval(() => window.__game.settings.controls.steeringSensitivity);
  ok(Math.abs(v2 - v3 - 0.01) < 1e-6, 'a tap moves one step');
  for (let i = 0; i < 8 && (await st()).focus !== 'reset'; i++) await h.key('ArrowDown');
  await h.key('Enter');
  ok(await h.eval(() => window.__game.settings.controls.steeringSensitivity === 1.6), 'Reset restores blendi\'s value');
  await h.key('Escape');
  await h.key('Escape');
  await h.frames(6);
  s = await st();
  ok(s.screen === '' && !s.paused && !s.menuOpen, 'Esc twice returns to play');
  if (h.errors.length) { fails++; console.log('CONSOLE', h.errors.slice(0, 5)); }
  await h.close();
}
console.log(`${checks - fails}/${checks} mouse and keyboard checks passed`);
process.exit(fails ? 1 : 0);
