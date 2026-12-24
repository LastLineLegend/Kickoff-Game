// The online screens end to end on this PC, with no Patch: real pages with the whole interface, in rooms of the
// local stand-in (rig.mjs), driven only as players would: a mocked PS4 pad on one page, the keyboard on another.
//   node scripts/net/lobby.mjs [--shots] [--only rooms,quick,errors,nopatch]
// rooms:   a 2v2 room made on the pad; its invite link opened in a second page lands in the lobby; a third joins the
//          same way; switch team; the host goes to 3v3 and starts; kickoff everywhere; the connection bars; pause and
//          leave on one page; join by code part-way; full time (host: Rematch / Lobby, others: Waiting for host);
//          rematch; back to the lobby; the host leaves and the next one takes over (news on the others).
// quick:   quick match 1v1 pairs two pages and starts on its own; connection lost and Rejoin.
// errors:  room not found (and Edit code), room full, needs update, joining.
// nopatch: without window.patch there is no Online entry and nothing errors.
// --shots writes stills of every screen and state at 1600x900 and 1280x720, with pad and with keyboard prompts, to
// shots/lobby/. Headless and muted (scripts/lib.mjs). Exit code 1 on any failure.
import { mkdirSync } from 'node:fs';
import { open, arg } from '../lib.mjs';
import { Rig } from './rig.mjs';

const SHOTS = !!arg('shots', false);
const only = String(arg('only', 'rooms,quick,errors,nopatch')).split(',');
const FULL = '?ui=title'; // the game as it is played
const LIGHT = '?ui=title&q=low&nofx&noaudio&nopost&nocrowd&noscreens&norumble&nocars&noball';
const SIZES = [[1600, 900], [1280, 720]];
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'pass' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (SHOTS) for (const [w, h] of SIZES) mkdirSync(`shots/lobby/${w}x${h}`, { recursive: true });

const PAD_INIT = () => {
  const mk = () => ({ pressed: false, touched: false, value: 0 });
  window.__pad = { connected: true, buttons: Array.from({ length: 17 }, mk), axes: [0, 0, 0, 0] };
  navigator.getGamepads = () => [{ index: 0, id: 'Mock pad (STANDARD GAMEPAD)', connected: true, mapping: 'standard', timestamp: performance.now(), buttons: window.__pad.buttons, axes: window.__pad.axes, vibrationActuator: null }];
};
const BTN = { cross: 0, circle: 1, square: 2, triangle: 3, l1: 4, r1: 5, options: 9, up: 12, down: 13, left: 14, right: 15 };

// other helpers edit files while this runs, and the dev server reloads a page that is still loading: try again
async function player(rig, name, opts = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await playerOnce(rig, name, opts);
    } catch (e) {
      if (attempt >= 3) throw e;
      console.log(`     (${name}: page reloaded while loading, again)`);
    }
  }
}
async function playerOnce(rig, name, { full = false, launch = null, w = 1600, h = 900 } = {}) {
  const { browser, page, errors } = await open({ query: full ? FULL : LIGHT, width: full ? w : 640, height: full ? h : 360 });
  // other helpers edit files while this runs: the page keeps the code it loads (the dev server's reload channel is cut)
  try {
    await page.routeWebSocket(/.*/, () => {});
    await page.addInitScript(PAD_INIT);
    const id = await rig.attach(page, name, launch);
    await page.waitForFunction(() => !!window.__ui && !!window.__game.net, null, { timeout: 20000 });
    await page.evaluate(() => {
      window.__ev = [];
      window.__game.systems.push({ onMatchEvent: (e) => window.__ev.push(e.type === 'countdown' ? `c${e.n}` : e.type === 'goal' ? `goal${e.team}` : e.type) });
    });
    return { browser, page, errors, id, name, full };
  } catch (e) {
    await browser.close().catch(() => {});
    throw e;
  }
}
const st = (p) => p.page.evaluate(() => {
  const u = window.__ui, g = window.__game, n = g.net, s = n.state;
  const items = Array.from(document.querySelectorAll('.menu .mi')).map((x) => x.dataset.id);
  return {
    screen: u.screen, focus: u.focusId, items, title: document.querySelector('.menu.on .m-screen h1')?.textContent ?? '', kicker: document.querySelector('.menu.on .m-kicker')?.textContent ?? '',
    phase: s.phase, code: s.code, host: s.host, size: s.size, quick: s.quick, why: s.why, you: s.you, players: s.players.map((x) => `${x.name}:${x.team}${x.host ? 'H' : ''}${x.me ? '*' : ''}`).join(' '),
    active: n.active, match: g.match.phase, tick: g.world.tick, score: g.match.score.join('-'), ev: window.__ev.slice(), menuOpen: g.menuOpen,
    toast: u.netToastText, sig: document.querySelector('.net-sig')?.className ?? '', sigText: document.querySelector('.ns-t')?.textContent ?? '',
    seats: Array.from(document.querySelectorAll('.lob-seat:not(.off)')).map((x) => `${x.closest('.lob-team').classList.contains('blue') ? 'B' : 'O'}:${x.classList.contains('bot') ? 'bot' : x.querySelector('.lob-name').textContent}${x.classList.contains('you') ? '*' : ''}${x.querySelector('.lob-tag') && !x.classList.contains('bot') ? 'H' : ''}`).join(' '),
    note: document.querySelector('.lob-note')?.textContent ?? '', online: items.includes('online'), dev: document.querySelector('.kui').classList.contains('dev-pad') ? 'pad' : 'keys',
    plates: Array.from(document.querySelectorAll('.plate')).map((x) => x.textContent).join(','),
  };
});
// presses are held across real drawn frames (a busy PC draws slowly, and the menus read input once a frame)
const frames = (p, n = 3) => p.page.evaluate((k) => new Promise((r) => { let i = 0; const f = () => (++i >= k ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
// the pad: a press held for a few frames
const pad = async (p, b, hold = 70) => {
  await p.page.evaluate((i) => { const x = window.__pad.buttons[i]; x.pressed = true; x.value = 1; }, BTN[b]);
  await Promise.all([sleep(hold), frames(p)]);
  await p.page.evaluate((i) => { const x = window.__pad.buttons[i]; x.pressed = false; x.value = 0; }, BTN[b]);
  await Promise.all([sleep(70), frames(p)]);
};
const key = async (p, code) => { await p.page.keyboard.down(code); await Promise.all([sleep(60), frames(p)]); await p.page.keyboard.up(code); await Promise.all([sleep(60), frames(p)]); };
const focusTo = async (p, id, dir = 'down', viaKeys = false) => {
  for (let i = 0; i < 14; i++) {
    if ((await st(p)).focus === id) return true;
    if (viaKeys) await key(p, `Arrow${dir[0].toUpperCase()}${dir.slice(1)}`); else await pad(p, dir);
  }
  return (await st(p)).focus === id;
};
async function until(ps, ok, ms) {
  const end = Date.now() + ms;
  let is = await Promise.all(ps.map(st));
  while (!is.every(ok) && Date.now() < end) {
    await sleep(150);
    is = await Promise.all(ps.map(st));
  }
  return is;
}
const closeAll = async (rig, ps) => { for (const p of ps) { await rig.detach(p.id).catch(() => {}); await p.browser.close().catch(() => {}); } };

// Stills of what a page shows now: both sizes, and both kinds of prompt unless `devs` says otherwise.
async function shot(p, name, devs = ['pad', 'keys']) {
  if (!SHOTS) return;
  const was = await p.page.evaluate(() => window.__game.input.usingPad);
  for (const [w, h] of SIZES) {
    await p.page.setViewportSize({ width: w, height: h });
    await sleep(350);
    for (const d of devs) {
      await p.page.evaluate((v) => { window.__game.input.usingPad = v; }, d === 'pad');
      await sleep(120);
      await p.page.screenshot({ path: `shots/lobby/${w}x${h}/${name}-${d}.png` });
    }
  }
  await p.page.evaluate((v) => { window.__game.input.usingPad = v; }, was);
  await p.page.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
  await sleep(200);
}
const ballInto = (p, y) => p.page.evaluate((yy) => { const w = window.__game.world; w.ball.pos = { x: 0, y: yy, z: 3 }; w.ball.vel = { x: 0, y: Math.sign(yy) * 40, z: 0 }; w.ball.angVel = { x: 0, y: 0, z: 0 }; }, y);
const clearEv = (ps) => Promise.all(ps.map((p) => p.page.evaluate(() => { window.__ev.length = 0; })));
async function toFullTime(host, ps) {
  await until(ps, (x) => x.match === 'playing', 15000);
  await clearEv(ps);
  // whoever leads scores again (a level score would go to overtime)
  const sc = (await st(host)).score.split('-').map(Number);
  await ballInto(host, sc[0] >= sc[1] ? 92 : -92);
  // the goal, its replay and the next kickoff, then the clock run down
  await until(ps, (x) => x.ev.some((e) => e.startsWith('goal')) && x.ev.includes('c0'), 40000);
  await host.page.evaluate(() => { window.__game.net.host.match.clock = 1.2; });
  return until(ps, (x) => x.screen === 'end', 20000);
}

// ---- rooms with friends ----
if (only.includes('rooms')) {
  console.log('\n-- friends: invite link, lobby, match, pause and leave, join by code, full time, rematch, host leaves --');
  const rig = new Rig({ rtt: 60, jitter: 6 });
  const A = await player(rig, 'Ada', { full: true });
  let s = await st(A);
  if (SHOTS) await shot(A, 'title-online', ['pad']);
  check('the home screen opens on Play', s.focus === 'play' && s.screen === 'title', s.items.join(','));
  // the pad: Online, Play friends, 2v2
  await pad(A, 'down');
  await pad(A, 'cross');
  s = await st(A);
  check('Play shows the modes, Online among them', s.online && s.screen === 'play', s.items.join(','));
  check('Online takes focus on the pad', await focusTo(A, 'online', 'right'));
  await pad(A, 'cross');
  s = await st(A);
  check('Online opens its menu', s.screen === 'online' && s.items.join(',') === 'friends,quick,code', s.items.join(','));
  await shot(A, 'online-menu');
  await focusTo(A, 'friends');
  await pad(A, 'cross');
  await shot(A, 'play-friends');
  await focusTo(A, 's2');
  await pad(A, 'cross');
  [s] = await until([A], (x) => x.screen === 'lobby', 6000);
  check('Play friends 2v2 makes a room and shows its lobby', s.screen === 'lobby' && s.host && s.size === 2 && /^[A-Z0-9]{6}$/.test(s.code) && s.title === s.code, `${s.screen} ${s.code} size ${s.size}`);
  check('the lobby shows you as host in blue and bots in the empty seats', s.seats === 'B:Ada*H B:bot O:bot O:bot', s.seats);
  check('the host has Invite, Switch team, Team size, Start and Leave', s.items.join(',') === 'invite,team,size,start,leave', s.items.join(','));
  await shot(A, 'lobby-host');
  await focusTo(A, 'invite', 'up');
  await pad(A, 'cross');
  await sleep(300);
  s = await st(A);
  check('Invite shows the link (the stand-in cannot copy)', s.note.includes(`rig://${s.code}`), s.note);
  const code = s.code;

  // a second page opened from the invite link lands in the lobby by itself
  const B = await player(rig, 'Bruno', { full: true, launch: code });
  let [sa, sb] = await until([A, B], (x) => x.players.split(' ').length === 2 && x.screen === 'lobby', 10000);
  check('a page opened from the invite link goes straight to the lobby', sb.screen === 'lobby' && sb.code === code && !sb.host, `${sb.screen} ${sb.code}`);
  check('a guest has Invite, Switch team and Leave, and is told it waits for the host', sb.items.join(',') === 'invite,team,leave' && sb.note.includes('Waiting for host'), `${sb.items} / ${sb.note}`);
  check('the newcomer goes to the emptier side; the host is told who came', sa.seats === 'B:Ada*H B:bot O:Bruno O:bot' && sa.toast.toUpperCase().includes('BRUNO JOINED'), `${sa.seats} / ${sa.toast}`);
  await shot(B, 'lobby-guest');
  // the keyboard on the guest: Switch team
  await key(B, 'ArrowDown');
  await focusTo(B, 'team', 'down', true);
  await key(B, 'Enter');
  [sa, sb] = await until([A, B], (x) => x.seats.startsWith('B:Ada') && x.seats.includes('B:Bruno'), 5000);
  check('Switch team moves the guest to blue on every page', sa.seats === 'B:Ada*H B:Bruno O:bot O:bot' && sb.seats === 'B:AdaH B:Bruno* O:bot O:bot', `${sa.seats} | ${sb.seats}`);
  // a third, from the link too
  const C = await player(rig, 'Chen', { launch: code });
  await until([A, B, C], (x) => x.players.split(' ').length === 3 && x.screen === 'lobby', 10000);
  // the host goes to 3v3 on the pad
  await focusTo(A, 'size');
  await pad(A, 'right');
  [sa, sb] = await until([A, B], (x) => x.size === 3, 5000);
  check('the host changes the size to 3v3 and every page shows it', sa.size === 3 && sb.size === 3 && sa.seats === 'B:Ada*H B:Bruno B:bot O:Chen O:bot O:bot', sa.seats);
  await shot(A, 'lobby-3v3-host');
  await shot(B, 'lobby-3v3-guest', ['keys']);
  await focusTo(A, 'start');
  await clearEv([A, B, C]);
  await pad(A, 'cross');
  let is = await until([A, B, C], (x) => x.active && x.screen === '' && !x.menuOpen && x.ev.includes('c0'), 15000);
  check('Start: every page leaves the lobby for the match and counts down to kickoff', is.every((x) => x.active && x.screen === '' && !x.menuOpen && x.ev.join(' ').includes('c3 c2 c1 c0')), is.map((x) => `${x.screen}|${x.active}|${x.ev.join(' ')}`).join(' / '));
  await sleep(1500);
  [sa, sb] = await Promise.all([st(A), st(B)]);
  check('the connection bars show in play: the host says it hosts, a guest how its link runs', sa.sig.includes('on') && sa.sigText === 'Host' && sb.sig.includes('on') && /lv[1-4]/.test(sb.sig) && ['Direct', 'Relay'].includes(sb.sigText), `${sa.sig} ${sa.sigText} | ${sb.sig} ${sb.sigText}`);
  check('the plates name the other people, the rest are bots', sb.plates.includes('Ada') && sb.plates.includes('Chen') && !sb.plates.includes('BotAda'), sb.plates);
  await shot(B, 'match-guest', ['keys']);
  await shot(A, 'match-host', ['pad']);

  // pause on the guest: the match goes on, and Leave match is the only way out (measured outside any goal replay)
  await until([A, B], (x) => x.match === 'playing', 20000);
  await key(B, 'Escape');
  sb = await st(B);
  const t0 = (await st(A)).tick, tb0 = sb.tick;
  check('pause online says the match goes on and offers Leave match, no restart or free play', sb.screen === 'pause' && sb.title.toUpperCase() === 'MATCH LIVE' && sb.items.join(',') === 'resume,settings,controls,leave', `${sb.title} ${sb.items}`);
  await shot(B, 'pause-online');
  await sleep(1200);
  [sa, sb] = await Promise.all([st(A), st(B)]);
  check('the match keeps running behind the pause menu', sa.tick - t0 > 60 && sb.tick - tb0 > 60 && sb.active, `${sa.tick - t0} / ${sb.tick - tb0} steps`);
  await focusTo(B, 'leave', 'down', true);
  await key(B, 'Enter');
  [sb] = await until([B], (x) => x.screen === 'online', 6000);
  [sa] = await until([A], (x) => x.players.split(' ').length === 2, 6000);
  check('Leave match returns to the online menu; the room carries on without them', sb.screen === 'online' && !sb.active && sb.phase === 'idle' && sa.active, `${sb.screen} ${sb.phase}`);
  check('the others are told who left', sa.toast.toUpperCase().includes('BRUNO LEFT'), sa.toast);

  // back in by code, part-way through the match
  await focusTo(B, 'code', 'down', true);
  await key(B, 'Enter');
  sb = await st(B);
  check('Join code opens the code entry', sb.screen === 'join', sb.screen);
  await B.page.keyboard.type(code.slice(0, 3), { delay: 40 });
  await sleep(200);
  await shot(B, 'join-code-typing');
  await B.page.keyboard.type(code.slice(3), { delay: 40 });
  await sleep(150);
  check('typed letters fill the code', (await B.page.evaluate(() => Array.from(document.querySelectorAll('.cp-slot b')).map((x) => x.textContent).join(''))) === code);
  await key(B, 'Enter');
  [sb] = await until([B], (x) => x.active && x.screen === '', 12000);
  check('joining by code part-way puts the page in the match with a car', sb.active && sb.screen === '' && sb.you >= 0, `${sb.screen} you ${sb.you}`);

  // full time
  is = await toFullTime(A, [A, B, C]);
  [sa, sb] = is;
  check('full time: the host is offered Rematch and Lobby', sa.screen === 'end' && sa.items.join(',') === 'rematch,lobby', `${sa.screen} ${sa.items}`);
  check('full time: the others wait for the host and may leave', sb.screen === 'end' && sb.items.join(',') === 'leave' && (await B.page.evaluate(() => document.querySelector('.net-line')?.textContent ?? '')).includes('Waiting for host'), `${sb.screen} ${sb.items}`);
  await shot(A, 'end-host');
  await shot(B, 'end-guest');
  await focusTo(A, 'rematch', 'up');
  await pad(A, 'cross');
  is = await until([A, B, C], (x) => x.screen === '' && x.active && x.match !== 'ended', 12000);
  check('Rematch starts a new match on every page', is.every((x) => x.screen === '' && x.active && x.score === '0-0'), is.map((x) => `${x.screen}|${x.score}|${x.match}`).join(' / '));
  // full time again, then back to the lobby
  is = await toFullTime(A, [A, B, C]);
  await focusTo(A, 'lobby');
  await pad(A, 'cross');
  is = await until([A, B, C], (x) => x.screen === 'lobby', 8000);
  check('Lobby takes every page back to the lobby', is.every((x) => x.screen === 'lobby' && !x.active), is.map((x) => x.screen).join(' '));

  // the host leaves: the next takes over, and the others are told
  await pad(A, 'circle');
  sa = await st(A);
  check('Circle in the lobby first goes to Leave (a stray press keeps the room)', sa.screen === 'lobby' && sa.focus === 'leave', `${sa.screen} ${sa.focus}`);
  await pad(A, 'circle');
  [sa] = await until([A], (x) => x.screen === 'online', 5000);
  [sb] = await until([B], (x) => x.toast !== '' && x.host !== undefined, 6000);
  const sc = await st(C);
  const newHost = sb.host ? 'Bruno' : 'Chen';
  check('a second Circle leaves the room for the online menu', sa.screen === 'online' && sa.phase === 'idle', sa.screen);
  check('the host left: someone else hosts, and the others are told who', (sb.host !== sc.host) && (sb.host ? sb.toast.toUpperCase() === 'YOU HOST NOW' && sc.toast.toUpperCase() === `${newHost.toUpperCase()} HOSTS` : sc.toast.toUpperCase() === 'YOU HOST NOW' && sb.toast.toUpperCase() === `${newHost.toUpperCase()} HOSTS`), `${sb.toast} / ${sc.toast}`);
  check('the new host is offered the host\'s choices', (sb.host ? sb : sc).items.join(',') === 'invite,team,size,start,leave', (sb.host ? sb : sc).items.join(','));
  await shot(B, 'lobby-new-host-toast', ['keys']);
  const errs = [A, B, C].flatMap((p) => p.errors);
  check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await closeAll(rig, [A, B, C]);
}

// ---- quick match, connection lost ----
if (only.includes('quick')) {
  console.log('\n-- quick match 1v1, connection lost, rejoin --');
  const rig = new Rig({ rtt: 60, jitter: 6 });
  const A = await player(rig, 'Ada', { full: true });
  const D = await player(rig, 'Dana');
  const quick1 = async (p, viaKeys) => {
    if (viaKeys) {
      await key(p, 'ArrowDown');
      await key(p, 'Enter');
      await focusTo(p, 'online', 'right', true);
      await key(p, 'Enter');
      await focusTo(p, 'quick', 'down', true);
      await key(p, 'Enter');
      await focusTo(p, 's1', 'down', true);
      await key(p, 'Enter');
    } else {
      await pad(p, 'down');
      await pad(p, 'cross');
      await focusTo(p, 'online', 'right');
      await pad(p, 'cross');
      await focusTo(p, 'quick');
      await pad(p, 'cross');
      await shot(p, 'quick-pick', ['pad']);
      await focusTo(p, 's1');
      await pad(p, 'cross');
    }
  };
  await quick1(A, false);
  let [sa] = await until([A], (x) => x.screen === 'quick', 6000);
  check('Quick match 1v1 alone: finding players, with a way to leave', sa.screen === 'quick' && sa.title.toUpperCase() === 'FINDING PLAYERS' && sa.items.join(',') === 'leave' && sa.seats === 'B:Ada*H O:bot', `${sa.title} ${sa.items} ${sa.seats}`);
  await sleep(500);
  await shot(A, 'quick-finding');
  await pad(A, 'circle');
  [sa] = await until([A], (x) => x.screen === 'online', 4000);
  check('Circle leaves the search for the online menu', sa.screen === 'online' && sa.phase === 'idle', `${sa.screen} ${sa.phase}`);
  // Dana looks first (and so hosts), then Ada on the pad
  await quick1(D, true);
  await until([D], (x) => x.screen === 'quick', 6000);
  await focusTo(A, 'quick');
  await pad(A, 'cross');
  await focusTo(A, 's1');
  await pad(A, 'cross');
  let [, sd] = await until([A, D], (x) => x.screen === 'quick' && x.players.split(' ').length === 2, 8000);
  sa = await st(A);
  check('a second 1v1 seeker shares the room: Starting, both shown', sa.code === sd.code && sa.title.toUpperCase() === 'STARTING' && sa.seats === 'B:DanaH O:Ada*', `${sa.title} ${sa.seats}`);
  await shot(A, 'quick-starting', ['pad']);
  let is = await until([A, D], (x) => x.active && x.screen === '', 12000);
  check('the quick match starts by itself on both pages', is.every((x) => x.active && x.screen === ''), is.map((x) => `${x.screen}|${x.active}`).join(' / '));
  const code = is[0].code;
  // the guest's connection drops (A hosts here: drop the guest page that is not host)
  const guest = is[0].host ? D : A;
  const other = guest === A ? D : A;
  rig.lose(guest.id);
  let [sg] = await until([guest], (x) => x.screen === 'neterr', 6000);
  check('connection lost: told so, with Rejoin and Back', sg.screen === 'neterr' && sg.title.toUpperCase() === 'CONNECTION LOST' && sg.items.join(',') === 'rejoin,back' && sg.kicker === code, `${sg.title} ${sg.items} ${sg.kicker}`);
  if (guest === A) await shot(A, 'lost');
  const [so] = await until([other], (x) => x.players.split(' ').length === 1, 6000);
  check('the other page carries on alone, the dropped car now the computer\'s', so.active && so.screen === '', `${so.screen} ${so.active}`);
  if (guest === A) { await focusTo(A, 'rejoin', 'up'); await pad(A, 'cross'); } else { await focusTo(D, 'rejoin', 'up', true); await key(D, 'Enter'); }
  [sg] = await until([guest], (x) => x.active && x.screen === '', 12000);
  check('Rejoin puts the page back in the match', sg.active && sg.screen === '' && sg.code === code, `${sg.screen} ${sg.code}`);
  const errs = [A, D].flatMap((p) => p.errors);
  check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await closeAll(rig, [A, D]);
}

// ---- refusals and joining ----
if (only.includes('errors')) {
  console.log('\n-- room not found, room full, needs update, joining --');
  const rig = new Rig({ rtt: 40 });
  const E = await player(rig, 'Eve', { full: true });
  const F = await player(rig, 'Finn');
  const G = await player(rig, 'Gus');
  const toJoin = async () => {
    await pad(E, 'down');
    await pad(E, 'cross');
    await focusTo(E, 'online', 'right');
    await pad(E, 'cross');
    await focusTo(E, 'code');
    await pad(E, 'cross');
  };
  // the code entry on the pad: the stick and Cross through the grid
  await toJoin();
  let s = await st(E);
  check('Join code opens on the pad', s.screen === 'join');
  await shot(E, 'join-code-empty');
  const typePad = async (text) => {
    for (const ch of text) {
      // walk to the key: find its row and column, then move there with the d-pad
      const want = await E.page.evaluate((c) => { const k = document.querySelector(`.cp-key[data-key="${c}"]`); return [Number(k.dataset.r), Number(k.dataset.c)]; }, ch);
      for (let n = 0; n < 20; n++) {
        const at = await E.page.evaluate(() => { const k = document.querySelector('.cp-key.focus'); return [Number(k.dataset.r), Number(k.dataset.c)]; });
        if (at[0] === want[0] && at[1] === want[1]) break;
        await pad(E, at[0] < want[0] ? 'down' : at[0] > want[0] ? 'up' : at[1] < want[1] ? 'right' : 'left', 40);
      }
      await pad(E, 'cross', 40);
    }
  };
  await typePad('ZZ9');
  await pad(E, 'square');
  await typePad('9QQ7');
  s = await st(E);
  const typed = await E.page.evaluate(() => Array.from(document.querySelectorAll('.cp-slot b')).map((x) => x.textContent).join(''));
  check('the pad types with Cross and deletes with Square; the full code moves focus to Join', typed === 'ZZ9QQ7' && (await E.page.evaluate(() => document.querySelector('.cp-key.focus').dataset.key)) === 'join', typed);
  await shot(E, 'join-code-full');
  await pad(E, 'triangle');
  [s] = await until([E], (x) => x.screen === 'neterr', 6000);
  check('a code with no room: Room not found, with Edit code', s.title.toUpperCase() === 'ROOM NOT FOUND' && s.items.join(',') === 'edit,back' && s.kicker === 'ZZ9QQ7', `${s.title} ${s.items} ${s.kicker}`);
  await shot(E, 'room-not-found');
  await pad(E, 'cross');
  s = await st(E);
  const kept = await E.page.evaluate(() => Array.from(document.querySelectorAll('.cp-slot b')).map((x) => x.textContent).join(''));
  check('Edit code goes back to the entry with the code kept', s.screen === 'join' && kept === 'ZZ9QQ7', `${s.screen} ${kept}`);
  // room full: a quick 1v1 with two in it
  await F.page.evaluate(() => window.__game.net.quick(1));
  await G.page.evaluate(() => window.__game.net.quick(1));
  const full = (await st(F)).code;
  await until([F, G], (x) => x.players.split(' ').length === 2, 6000);
  // paste the code as a person would (an invite link pasted works too)
  await E.page.evaluate((c) => { const ev = new ClipboardEvent('paste', { clipboardData: new DataTransfer() }); ev.clipboardData.setData('text', `https://patch.gg/play/x?room=${c}`); window.dispatchEvent(ev); }, full);
  await sleep(100);
  const pasted = await E.page.evaluate(() => Array.from(document.querySelectorAll('.cp-slot b')).map((x) => x.textContent).join(''));
  check('pasting an invite link fills its code', pasted === full, `${pasted} vs ${full}`);
  await pad(E, 'triangle');
  [s] = await until([E], (x) => x.screen === 'neterr', 6000);
  check('a full room: Room full', s.title.toUpperCase() === 'ROOM FULL' && s.items.join(',') === 'back', `${s.title} ${s.items}`);
  await shot(E, 'room-full', ['pad']);
  await pad(E, 'cross');
  check('Back returns to the online menu', (await st(E)).screen === 'online');
  // needs update
  rig.refuse = 'room_needs_update';
  await E.page.evaluate((c) => window.__game.net.join(c), full);
  [s] = await until([E], (x) => x.screen === 'neterr', 6000);
  check('a room on a newer version: Update needed, with Reload', s.title.toUpperCase() === 'UPDATE NEEDED' && s.items.join(',') === 'reload,back', `${s.title} ${s.items}`);
  await shot(E, 'needs-update', ['pad']);
  rig.refuse = null;
  await pad(E, 'down');
  await focusTo(E, 'back');
  await pad(E, 'cross');
  // joining: a slow answer shows Joining, and Cancel lets it go (into a room that would take the page)
  await F.page.evaluate(async () => { const n = window.__game.net; n.leave(); await n.create(1); });
  const open1 = (await st(F)).code;
  rig.rtt = 20000; // the answer comes 10 s after the ask
  await focusTo(E, 'code');
  await pad(E, 'cross');
  await E.page.evaluate((c) => { const ev = new ClipboardEvent('paste', { clipboardData: new DataTransfer() }); ev.clipboardData.setData('text', c); window.dispatchEvent(ev); }, open1);
  await sleep(100);
  await pad(E, 'triangle');
  const asked = Date.now();
  [s] = await until([E], (x) => x.screen === 'joining', 3000);
  check('a slow join shows Joining with its code and Cancel', s.screen === 'joining' && s.kicker === open1 && s.items.join(',') === 'cancel', `${s.screen} ${s.kicker} ${s.items}`);
  await shot(E, 'joining');
  await pad(E, 'cross');
  [s] = await until([E], (x) => x.screen === 'online', 3000);
  const cancelledIn = Date.now() - asked;
  await sleep(Math.max(0, asked + 11000 - Date.now()));
  s = await st(E);
  // (the stand-in admitted the page when it asked; the page leaves as soon as the late answer comes, which the room
  // hears one delay later)
  const [sf] = await until([F], (x) => x.players.split(' ').length === 1, 14000);
  if (cancelledIn > 9000) console.log(`     (cancelled only after ${cancelledIn} ms: the check below means little)`);
  check('Cancel returns to the online menu and the late answer does not pull the page into the room', s.screen === 'online' && s.phase === 'idle' && sf.players.split(' ').length === 1, `${s.screen} ${s.phase}; room has ${sf.players}`);
  rig.rtt = 40;
  const errs = [E, F, G].flatMap((p) => p.errors);
  check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await closeAll(rig, [E, F, G]);
}

// ---- no Patch ----
if (only.includes('nopatch')) {
  console.log('\n-- no window.patch --');
  const { browser, page, errors } = await open({ query: LIGHT, width: 640, height: 360 });
  // (headless Chromium sees this PC's own pads: a still mock one stands in for them)
  await page.routeWebSocket(/.*/, () => {});
  await page.addInitScript(PAD_INIT);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__ui && !!window.__ready, null, { timeout: 20000 });
  await page.evaluate(() => window.__ready);
  await sleep(1500);
  const r = await page.evaluate(() => ({ net: window.__game.net, items: Array.from(document.querySelectorAll('.menu .mi')).map((x) => x.dataset.id), sig: document.querySelector('.net-sig')?.className }));
  check('without window.patch: no online play loaded, no Online entry, no bars', r.net === null && r.items.join(',') === 'match,freeplay,settings,controls,howto,credits' && !r.sig.includes(' on'), JSON.stringify(r));
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
