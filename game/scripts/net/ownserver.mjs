// node scripts/net/ownserver.mjs: online play through our own server (npm run build && npm run serve first), each
// player in a browser of their own: a room, an invite link, a match, quick chat, the host leaving.
// GAME_URL (default http://127.0.0.1:5590/); PEER_URL, the address the others use, if it is a different one.
import { chromium } from 'playwright';
import { ARGS, CHROME } from '../lib.mjs';
const URL_A = process.env.GAME_URL ?? 'http://127.0.0.1:5590/', URL_B = process.env.PEER_URL ?? URL_A;
const args = process.env.SOFTWARE ? ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] : ARGS;
const Q = 'q=low&nofx&noaudio&nopost&nocrowd&noscreens';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: CHROME, headless: true, args: [...args, '--no-proxy-server'] });
const errs = [];
let bad = 0;
const ok = (name, yes, more = '') => { if (!yes) bad++; console.log(yes ? 'ok  ' : 'BAD ', name, more); };
const open = async (url, name = 'Turbo Otter 7') => {
  const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
  await ctx.addInitScript((n) => { if (n) { localStorage.setItem('kickoff.name.1', n); localStorage.setItem('kickoff.look.1', JSON.stringify({ banner: 'retro-sun', logo: 'owl', title: 'no-brakes', car: 'wedge' })); } }, name); // null: someone new
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(url);
  await p.waitForFunction(() => window.__ready && window.__game?.net, null, { timeout: 90000 });
  await p.evaluate(() => window.__ready);
  return p;
};
const st = (p) => p.evaluate(() => { const g = window.__game, n = g.net; return { active: n.active, phase: n.state.phase, host: n.state.host, names: n.state.players.map((x) => x.name), tick: g.world.tick, seat: n.seat, cars: g.world.cars.map((c) => ({ x: c.body.pos.x, y: c.body.pos.y })), fast: n.rooms.direct }; });

const A = await open(`${URL_A}?${Q}`);
await A.evaluate(() => window.__game.net.create(1));
await A.waitForFunction(() => window.__game.net.state.phase === 'lobby');
const { code, link } = await A.evaluate(async () => ({ code: window.__game.net.state.code, link: (await window.__game.net.invite()).link }));
console.log('invite', link);
const B = await open(`${URL_B}?room=${code}&${Q}`, null);
await B.waitForFunction(() => document.querySelector('.pn-banner .pb-name'), null, { timeout: 15000 });
await B.waitForFunction(() => { const c = document.getElementById('boot'); return !c || c.classList.contains('off'); }, null, { timeout: 60000 }); // the loading cover
await sleep(600);
ok('someone new is asked for a name first', (await st(B)).phase === 'idle');
if (process.env.SHOTS) { await sleep(800); await B.setViewportSize({ width: 1280, height: 720 }); await sleep(800); await B.screenshot({ path: `${process.env.SHOTS}/name.png` }); await B.setViewportSize({ width: 640, height: 360 }); await sleep(500); }
const chosen = await B.evaluate(() => { const el = document.querySelector('[data-id="save"]'); const r = el.getBoundingClientRect(); return { name: document.querySelector('.pn-banner .pb-name').textContent, x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await B.mouse.move(chosen.x, chosen.y); await sleep(300); await B.mouse.down(); await B.mouse.up();
await B.waitForFunction(() => window.__game.net.state.phase === 'lobby', null, { timeout: 15000 });
ok('the invite link joins the room', (await st(A)).names.length === 2, (await st(A)).names.join(' and '));
ok('both see the names that were picked', (await st(A)).names.join() === `Turbo Otter 7,${chosen.name}` && await B.evaluate(() => localStorage.getItem('kickoff.name.1')) === chosen.name);
if (process.env.SHOTS) { await A.screenshot({ path: `${process.env.SHOTS}/lobby.png` }); }
const seen = await B.evaluate(() => window.__game.net.state.players.find((p) => !p.me).look);
ok('the banner and logo that were picked arrive', seen?.banner === 'retro-sun' && seen?.logo === 'owl' && seen?.title === 'no-brakes', JSON.stringify(seen));
await A.evaluate(() => window.__game.net.start());
await B.waitForFunction(() => window.__game.net.active && window.__game.world.tick > 60, null, { timeout: 60000 });
await A.waitForFunction(() => window.__game.match.phase === 'playing', null, { timeout: 60000 });
const before = await st(A);
const s = (await st(B)).seat, far = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
// where each page had that car, step by step: the two are compared at the same step, not the same moment
for (const p of [A, B]) await p.evaluate((i) => { const at = window.__at = {}; setInterval(() => { const w = window.__game.world, c = w.cars[i].body.pos; at[w.tick] = { x: c.x, y: c.y }; }, 2); }, s);
await B.keyboard.down('KeyW');
await sleep(4000);
await B.keyboard.up('KeyW');
await sleep(3000);
const a1 = await st(A);
const [ta, tb] = await Promise.all([A, B].map((p) => p.evaluate(() => window.__at)));
const ks = Object.keys(ta).map(Number);
// (a slow page draws every few steps only: the other's place at a step is read between the two it has)
const between = (k) => {
  const i = ks.findIndex((x) => x >= k);
  if (i < 1) return null;
  const p = ta[ks[i - 1]], q = ta[ks[i]], f = (k - ks[i - 1]) / (ks[i] - ks[i - 1]);
  return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f };
};
const gaps = Object.keys(tb).map(Number).map((k) => [between(k), tb[k]]).filter((g) => g[0]).map((g) => far(g[0], g[1]));
const end = gaps.slice(-5), mid = [...gaps].sort((x, y) => x - y)[gaps.length >> 1];
ok('the guest drives, and the host sees it', far(before.cars[s], a1.cars[s]) > 4, `${far(before.cars[s], a1.cars[s]).toFixed(1)} metres`);
ok('both have that car in the same place', gaps.length > 3 && mid < 0.5 && Math.max(...end) < 0.5, `${mid.toFixed(3)} metres apart in the middle of ${gaps.length} steps, ${Math.max(...end).toFixed(3)} at the end`);
ok('fast updates are on', (await st(B)).fast);
if (process.env.SHOTS) { await A.screenshot({ path: `${process.env.SHOTS}/a.png` }); await B.screenshot({ path: `${process.env.SHOTS}/b.png` }); }
await B.keyboard.press('Digit2'); await sleep(400); await B.keyboard.press('Digit1'); await sleep(900);
const chat = await A.evaluate(() => [...document.querySelectorAll('.ch-m')].map((n) => n.textContent));
ok('quick chat arrives', chat.some((t) => t.includes('Nice shot!')), chat.join('|'));
await B.keyboard.press('KeyT'); await sleep(400);
ok('typed chat stays shut', await B.evaluate(() => !document.querySelector('.ch-box.on')));
await A.context().close();
await B.waitForFunction(() => window.__game.net.state.host, null, { timeout: 15000 });
const t0 = (await st(B)).tick; await sleep(3000);
const b2 = await st(B);
ok('the host leaves and the match goes on', b2.active && b2.tick > t0, `${b2.tick - t0} steps`);
const C = await open(`${URL_B}?${Q}`);
await C.evaluate(() => window.__game.net.join('NOPE22'));
await sleep(500);
ok('a wrong code says so', await C.evaluate(() => window.__game.net.state.why) === 'room_not_found');
await C.evaluate((c) => window.__game.net.join(c), code);
await C.waitForFunction(() => window.__game.net.active, null, { timeout: 20000 });
ok('a friend can come into a match that is on', (await st(C)).seat >= 0);
ok('no errors on any page', errs.length === 0, errs.slice(0, 3).join(' | '));
await b.close();
process.exit(bad ? 1 : 0);
