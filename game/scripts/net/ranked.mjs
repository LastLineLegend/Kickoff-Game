// node scripts/net/ranked.mjs [duel] [team] [hoops] [volleyball] [homing]: ranked matches through our own server (npm run
// build && npm run serve first), each player in a browser of their own. With no names it runs them all. Environment as
// for ownserver.mjs; SHOTS=folder saves pictures. The host's clock is run down so that a match takes seconds.
import { chromium } from 'playwright';
import { ARGS, CHROME } from '../lib.mjs';
const URL_A = process.env.GAME_URL ?? 'http://127.0.0.1:5590/';
const args = process.env.SOFTWARE ? ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] : ARGS;
const only = process.argv.slice(2), runs = (n) => !only.length || only.includes(n);
const b = await chromium.launch({ executablePath: CHROME, headless: true, args: [...args, '--no-proxy-server'] });
const errs = [];
let bad = 0;
const ok = (name, yes, more = '') => { if (!yes) bad++; console.log(yes ? 'ok  ' : 'BAD ', name, more); };
const SMALL = { width: 320, height: 180 };
const open = async (name, games = {}) => {
  const ctx = await b.newContext({ viewport: SMALL });
  await ctx.addInitScript(([n, g]) => { localStorage.setItem('kickoff.name.1', n); localStorage.setItem('kickoff.look.1', JSON.stringify({ banner: 'retro-sun', logo: 'owl', title: 'no-brakes' })); if (!localStorage.getItem('kickoff.rank.1')) localStorage.setItem('kickoff.rank.1', JSON.stringify({ games: g, open: {} })); }, [name, games]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${name}: ${e.message}`));
  await p.goto(`${URL_A}?ui=title&q=low&nofx&noaudio&nopost&nocrowd&noscreens`);
  await p.waitForFunction(() => window.__ready && window.__game?.net?.social?.connected, null, { timeout: 90000 });
  await p.waitForFunction(() => { const c = document.getElementById('boot'); return !c || c.classList.contains('off'); }, null, { timeout: 60000 });
  return p;
};
const until = (p, f, arg, ms = 60000) => p.waitForFunction(f, arg, { timeout: ms });
const shot = async (p, name) => {
  if (!process.env.SHOTS) return;
  await p.setViewportSize({ width: 1280, height: 720 }); await p.waitForTimeout(900);
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.jpg`, type: 'jpeg', quality: 88 });
  await p.setViewportSize(SMALL);
};
const rank = (p, id) => p.evaluate((i) => JSON.parse(localStorage.getItem('kickoff.rank.1')).games[i] ?? { points: 400, wins: 0, losses: 0 }, id);
const screen = (p) => p.evaluate(() => window.__ui.screen);
const press = (p, id) => p.evaluate((i) => { const it = window.__ui.menu.def.items.find((x) => x.id === i); if (!it || it.soon) throw new Error(`no button ${i} on ${window.__ui.screen}`); it.act(); }, id);
const search = async (p, id) => { await p.evaluate(() => { window.__ui.stack = ['title', 'play']; window.__ui.render(); }); await press(p, 'ranked'); await press(p, id); };
const begun = (p) => until(p, () => { const g = window.__game; return g.net.active && g.match.phase === 'playing' && g.world.tick > 60 && Object.keys(JSON.parse(localStorage.getItem('kickoff.rank.1')).open).length === 1; });
// the match is over in a moment, won by the side `team` (by enough that one more goal changes nothing)
const finish = async (all, team) => {
  for (const p of all) {
    if (!await p.evaluate(() => window.__game.net.state.host)) continue;
    await p.evaluate((t) => { const m = window.__game.match, w = window.__game.world; m.score = t === 0 ? [5, 1] : [1, 5]; m.clockRunning = true; m.clock = 0; w.ball.vel = { x: 0, y: 0, z: 0 }; w.ball.pos.z = 1.2; }, team);
  }
  for (const p of all) await until(p, () => window.__ui.screen === 'end');
};
const teamOf = (p) => p.evaluate(() => window.__game.net.state.players.find((x) => x.me).team);

if (runs('duel')) {
  const [A, B] = await Promise.all([open('Turbo Otter 7', { '1v1': { points: 590, wins: 9, losses: 2 } }), open('Lucky Fox 3')]);
  await search(A, '1v1');
  await until(A, () => window.__ui.screen === 'quick');
  await A.waitForTimeout(6000);
  ok('alone, the search waits and no bots come', await A.evaluate(() => !window.__game.net.active && window.__ui.screen === 'quick'), await A.evaluate(() => document.querySelector('.m-head').innerText.replace(/\n/g, ' ')));
  await shot(A, 'waiting');
  await search(B, '1v1');
  await Promise.all([begun(A), begun(B)]);
  ok('no bots, and no flying help', await A.evaluate(() => window.__game.bots.size === 0 && window.__game.assistAllowed === false));
  await finish([A, B], await teamOf(A));
  const a = await rank(A, '1v1'), l = await rank(B, '1v1');
  ok('the winner gains what the other loses', a.points > 590 && a.points - 590 === 400 - l.points && a.wins === 10 && l.losses === 1, `${a.points} and ${l.points}`);
  await shot(A, 'win'); await shot(B, 'loss');
  ok('there is no rematch', await A.evaluate(() => window.__ui.menu.def.items.map((i) => i.id).join()) === 'next,leave');
  await Promise.all([press(A, 'next'), press(B, 'next')]);
  await until(A, () => window.__game.match.phase !== 'ended' && window.__ui.screen !== 'end');
  await Promise.all([begun(A), begun(B)]);
  ok('next match finds another one', (await rank(A, '1v1')).points === a.points);
  await B.evaluate(() => window.__ui.pause());
  await shot(B, 'pause');
  await press(B, 'leave');
  await Promise.all([A, B].map((p) => until(p, () => window.__ui.screen === 'rankresult')));
  ok('leaving is a loss, and the one who stayed wins', (await rank(B, '1v1')).losses === 2 && (await rank(A, '1v1')).wins === 11, `${(await rank(A, '1v1')).points} and ${(await rank(B, '1v1')).points}`);
  await shot(B, 'left'); await shot(A, 'alone');
  await A.context().close(); await B.context().close();
}

const four = runs('team') || ['hoops', 'volleyball', 'homing'].some(runs) ? await Promise.all([open('Turbo Otter 7'), open('Lucky Fox 3'), open('Neon Shark 12'), open('Brave Wolf 5')]) : [];
for (const id of ['hoops', 'volleyball', 'homing']) {
  if (!runs(id)) continue;
  for (const p of four) await search(p, id);
  await Promise.all(four.map(begun));
  const kind = await four[0].evaluate(() => window.__game.net.state.mode);
  await finish(four, 1);
  const r = await Promise.all(four.map(async (p) => ({ team: await teamOf(p), ...await rank(p, id) })));
  ok(`${id}: two win and two lose, for ${id} only`, kind === id && r.every((x) => x.points === (x.team === 1 ? 420 : 380)) && (await rank(four[0], '2v2')).points === 400, r.map((x) => x.points).join(' '));
  for (const p of four) await press(p, 'leave');
  await Promise.all(four.map((p) => until(p, () => window.__ui.screen === 'ranked')));
}
if (runs('team')) {
  for (const p of four) await search(p, '2v2');
  await Promise.all(four.map(begun));
  const t = await Promise.all(four.map(teamOf));
  const quitter = four[3], mate = four[t.indexOf(t[3])], others = four.filter((_, i) => t[i] !== t[3]);
  await press4(quitter);
  await until(mate, () => window.__game.world.cars.some((c) => c.out));
  ok('a leaver\'s car is gone and no bot takes it', await mate.evaluate(() => window.__game.net.active && window.__game.bots.size === 0));
  await finish([mate, ...others], 1 - t[3]);
  const [m, q, o] = [await rank(mate, '2v2'), await rank(quitter, '2v2'), await rank(others[0], '2v2')];
  ok('left with one fewer, a loss costs half', m.points === 390 && q.points === 380 && o.points === 420, `${m.points}, the one who left ${q.points}, the winners ${o.points}`);
}
async function press4(p) { await p.evaluate(() => window.__ui.pause()); await press(p, 'leave'); }
ok('no errors on any page', errs.length === 0, errs.slice(0, 3).join(' | '));
await b.close();
process.exit(bad ? 1 : 0);
