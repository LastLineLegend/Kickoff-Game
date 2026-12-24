// Online play end to end on this PC, with no Patch: several headless, muted pages in one room of the stand-in
// (rig.mjs), playing through the real game loop.
//   node scripts/net/e2e.mjs [--rtt 80] [--jitter 10] [--loss 0.02] [--pages 3] [--nolinks] [--nofast] [--only nopatch,solo,match,quick]
// 0. "nopatch": with no window.patch, ?online changes nothing: no online play offered, single player as always, no errors.
// 1. "solo": a 1v1 where the page that is not the host drives alone (circles, jumps, dodges, boost) and the other car
//    stands still: its own car must never be corrected.
// 2. "match": a 3v3 with the computer in the empty seats. Kickoff, a goal, its replay and the next kickoff must be
//    shown alike on every page; one more page comes in part-way from an invite link and takes a computer player's
//    seat; the host's page is put away (Patch moves the host) and then closed; full time is agreed everywhere.
// 3. "quick": quick match by size: two pages asking for 1v1 meet and start on their own; a 2v2 page waits apart until a
//    second 2v2 page comes, then they play with the computer in the other seats.
// Exit code 1 on any failure.
// --real <test address>: the same, through Patch's real rooms on staging instead of the stand-in. Each page frames the
// game's test address (a release's -test origin on the game host) from http://localhost:3000, which
// scripts/net/frame-server.mjs serves, and plays as a guest. rtt, jitter and loss are then the real line's.
import { chromium } from 'playwright';
import { open, arg, CHROME, ARGS } from '../lib.mjs';
import { Rig } from './rig.mjs';

const rtt = +arg('rtt', 80), jitter = +arg('jitter', 10), loss = +arg('loss', 0.02);
const nPages = Math.max(2, Math.min(5, +arg('pages', 3)));
const links = !arg('nolinks', false);
const fast = !arg('nofast', false); // Patch's fast updates (room.stream)
const REAL = arg('real', null);
const only = String(arg('only', REAL ? 'solo,match,quick' : 'nopatch,solo,match,quick')).split(',');
// stands in for the stand-in when the rooms are Patch's own: pages are hidden for real, closed for real
class RealRooms {
  stats = 'real Patch rooms';
  async attach() { return null; }
  async detach() {}
  hide(id, _after, page) {
    return page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }
}
// as light as a page can be: placeholder cars, low quality, no effects, sound, interface or finishing pass
const QUERY = '?online&q=low&nofx&noaudio&noui&nopost&nocrowd&noscreens&norumble&nocars&noball';
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'pass' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const line = REAL ? `Patch's real rooms (${REAL})` : `round trip ${rtt} ms + ${jitter} ms jitter, ${loss * 100}% loss, ${fast ? 'fast updates' : 'no fast updates'}, ${links ? 'direct links' : 'no direct links'}`;

// A page with the stand-in's window.patch (loaded again with it), noting every match event the game shows.
async function realPlayer(name, query, launch) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
  const top = await browser.newPage({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
  const errors = [];
  top.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  top.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const src = REAL.replace(/\/?$/, '/') + query;
  if (/-test-production\./.test(REAL)) {
    // production's game host lets only https://patch.gg frame a game: this test browser answers one made-up patch.gg
    // address with the frame page itself (nothing is fetched from patch.gg for it)
    const FRAME = 'https://patch.gg/__kickoff-online-test';
    await top.route(FRAME + '*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><html><body style="margin:0;background:#000"><iframe style="border:0;width:100vw;height:100vh" allow="autoplay; fullscreen; gamepad" src="${src.replace(/"/g, '&quot;')}"></iframe></body></html>` }));
    await top.goto(FRAME);
  } else await top.goto('http://localhost:3000/?src=' + encodeURIComponent(src));
  let page = null;
  for (let i = 0; i < 100 && !page; i++) { page = top.frames().find((f) => f.url().includes('patchusercontent.com')) ?? null; if (!page) await sleep(100); }
  await page.waitForFunction(() => !!window.__game && !!window.__ready && !!window.__game.net, null, { timeout: 60000 });
  await page.evaluate(() => window.__ready);
  await page.evaluate(() => { window.__ev = []; const g = window.__game; g.systems.push({ onMatchEvent: (e) => window.__ev.push(e.type === 'countdown' ? `c${e.n}` : e.type === 'goal' ? `goal${e.team}` : e.type) }); });
  if (launch) await page.evaluate((c) => window.__game.net.join(c), launch);
  return { browser, page, top, errors, id: null, name };
}
async function player(rig, name, { query = QUERY, launch = null } = {}) {
  if (REAL) return realPlayer(name, query, launch);
  const { browser, page, errors } = await open({ query, width: 480, height: 270 });
  // other helpers edit files while this runs: the page keeps the code it loads (the dev server's reload channel is cut)
  await page.routeWebSocket(/.*/, () => {});
  const id = await rig.attach(page, name, launch);
  await page.evaluate(() => {
    window.__ev = [];
    const g = window.__game;
    g.systems.push({ onMatchEvent: (e) => window.__ev.push(e.type === 'countdown' ? `c${e.n}` : e.type === 'goal' ? `goal${e.team}` : e.type) });
  });
  return { browser, page, errors, id, name };
}
const info = (p) => p.page.evaluate(() => {
  const g = window.__game, n = g.net, c = n.client, h = n.host;
  return {
    phase: n.state.phase, host: n.state.host, you: n.state.you, players: n.state.players.length, seats: n.state.seats, direct: n.state.direct, code: n.state.code, quick: n.state.quick, size: n.state.size,
    active: n.active, tick: g.world.tick, match: g.match.phase, score: g.match.score.join('-'), clock: Math.round(g.match.clock * 10) / 10, fps: Math.round(g.fps),
    car: g.player.id, finite: Number.isFinite(g.player.body.pos.x + g.world.ball.pos.x), cars: g.world.cars.length, visuals: g.visuals.length, ev: window.__ev.slice(),
    client: c ? { started: c.started, lead: Math.round(c.lead * 10) / 10, margin: c.stats.margin, recon: c.stats.reconciles, resim: c.stats.reconciles ? Math.round((c.stats.resimSteps / c.stats.reconciles) * 10) / 10 : 0, resimMax: c.stats.maxResimSteps, resimMs: c.stats.reconciles ? Math.round((c.stats.resimMs / c.stats.reconciles) * 100) / 100 : 0, stalls: c.stats.stalls, ownMaxCm: c.stats.ownMax * 50, ownOver1cm: c.stats.ownOver1cm, ballMaxCm: Math.round(c.stats.ballMax * 50), ballOver10cm: c.stats.ballOver10cm, kbIn: c.stats.bytesIn, kbOut: c.stats.bytesOut, events: c.book.stats } : null,
    hostStats: h ? { ...h.stats, missingBy: Array.from(h.missingBy), seats: Array.from(h.seats) } : null,
  };
});
const clearEv = (ps) => Promise.all(ps.map((p) => p.page.evaluate(() => { window.__ev.length = 0; })));
const drive = (p, k) => p.page.evaluate((k) => { const g = window.__game; g.menuOpen = false; g.input.script = (t) => ({ throttle: 1, boost: (t % 400) < 250, steer: Math.sin(t / 90 + k) * 0.6, jump: (t % 300) < 10 }); }, k);
const closeAll = async (rig, ps) => { for (const p of ps) { await rig.detach(p.id); await p.browser.close().catch(() => {}); } };
// wait until every page passes `ok` (or `ms` runs out); returns the last infos
async function until(ps, ok, ms) {
  const end = Date.now() + ms;
  let is = await Promise.all(ps.map(info));
  while (!is.every(ok) && Date.now() < end) {
    await sleep(250);
    is = await Promise.all(ps.map(info));
  }
  return is;
}
const hostOf = (ps, is) => ps[is.findIndex((x) => x.host)];
// the course of match events a page showed, from the first of `from`
const course = (ev, from) => { const i = ev.findIndex((e) => e.startsWith(from)); return i < 0 ? [] : ev.slice(i); };

// ---- 0. no Patch ----
if (only.includes('nopatch')) {
  console.log('\n-- no window.patch --');
  const { browser, page, errors } = await open({ query: QUERY, width: 480, height: 270 });
  await page.waitForFunction(() => !!window.__game.net, null, { timeout: 15000 });
  await page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.input.script = (t) => ({ throttle: 1, steer: 0.4, boost: (t % 200) < 80 }); });
  const t0 = await page.evaluate(() => window.__game.world.tick);
  await sleep(3000);
  const r = await page.evaluate(async () => { const n = window.__game.net; await n.quick(1); await n.create(1); return { available: n.available, phase: n.state.phase, active: n.active, tick: window.__game.world.tick, mode: window.__game.match.mode }; });
  check('online play is not offered and the game plays alone', !r.available && r.phase === 'off' && !r.active && r.mode === 'freeplay' && r.tick - t0 > 300, JSON.stringify(r));
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
}

// ---- 1. solo ----
if (only.includes('solo')) {
  console.log(`\n-- solo 1v1, ${line} --`);
  const rig = REAL ? new RealRooms() : new Rig({ rtt, jitter, loss, links, fast });
  const a = await player(rig, 'Host', { query: QUERY + '&nobot' });
  const b = await player(rig, 'Guest', { query: QUERY + '&nobot' });
  await a.page.evaluate(() => window.__game.net.create(1));
  const code = (await info(a)).code;
  await b.page.evaluate((c) => window.__game.net.join(c), code);
  await sleep(600 + rtt * 2 + (REAL ? 2500 : 0));
  let ia = await info(a), ib = await info(b);
  check('both pages are in the lobby, the first hosting', ia.phase === 'lobby' && ib.phase === 'lobby' && ia.host && !ib.host && ia.players === 2 && ib.players === 2, `${ia.phase}/${ib.phase}, code ${code}`);
  await a.page.evaluate(() => window.__game.net.start());
  // the guest drives alone: circles with boost, jumps and dodges, well away from the ball and the other car
  await b.page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.input.script = (t) => ({ throttle: 1, steer: 0.9, boost: (t % 300) < 120, jump: (t % 180) < 8 || ((t % 180) > 30 && (t % 180) < 34), pitch: (t % 360) < 180 ? -1 : 0, yaw: (t % 360) >= 180 ? 1 : 0 }); });
  await a.page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.input.script = () => ({}); });
  await sleep(26000);
  ia = await info(a); ib = await info(b);
  const c = ib.client;
  check('the match is being played on both pages', ia.active && ib.active && ia.match === 'playing' && ib.match === 'playing' && ib.tick >= ia.tick - 6 && ia.tick > 1800, `host step ${ia.tick}, guest ${ib.tick}, ${ia.fps}/${ib.fps} fps`);
  check('the guest keeps ahead of the host without stalling', c && c.started && c.stalls === 0 && c.margin >= 0, c ? `${c.lead} steps ahead, inputs beat the host's step by ${c.margin}; ${ia.hostStats.missingBy[1]} of ${ia.hostStats.steps} steps made without its input` : 'no session');
  check("the guest's own car, touching nobody, is never corrected", c && c.ownMaxCm < 0.05 && c.ownOver1cm === 0, c ? `largest correction ${c.ownMaxCm.toExponential(1)} cm over ${c.recon} states; re-simulated ${c.resim} steps a state (most ${c.resimMax}), ${c.resimMs} ms each` : '');
  check('no page errors', a.errors.length + b.errors.length === 0, [...a.errors, ...b.errors].slice(0, 3).join(' | '));
  if (c) console.log(`     guest: down ${(c.kbIn / 26 / 1000 * 4 / 3).toFixed(1)} KB/s, up ${(c.kbOut / 26 / 1000 * 4 / 3).toFixed(1)} KB/s as text; link ${ib.direct ? 'direct' : 'room'}; rig ${JSON.stringify(rig.stats)}`);
  await closeAll(rig, [a, b]);
}

// ---- 2. a 3v3 with the computer filling seats, a goal, a late joiner, the host going, full time ----
if (only.includes('match')) {
  console.log(`\n-- 3v3 with ${nPages} pages then one more, ${line} --`);
  const rig = REAL ? new RealRooms() : new Rig({ rtt, jitter, loss, links, fast });
  let ps = [];
  for (let i = 0; i < nPages; i++) ps.push(await player(rig, `P${i + 1}`));
  await ps[0].page.evaluate(() => window.__game.net.create(3));
  const code = (await info(ps[0])).code;
  for (const p of ps.slice(1)) await p.page.evaluate((c) => window.__game.net.join(c), code);
  await sleep(800 + rtt * 2 + (REAL ? 3000 : 0));
  await clearEv(ps);
  await ps[0].page.evaluate(() => { window.__game.net.setSize(3); window.__game.net.start(); });
  for (let i = 0; i < ps.length; i++) await drive(ps[i], i);
  // kickoff: the countdown and GO on every page
  let is = await until(ps, (x) => x.match === 'playing' && x.ev.includes('c0'), 12000);
  check('kickoff: every page counts down 3, 2, 1, go', is.every((x) => course(x.ev, 'c3').slice(0, 4).join(' ') === 'c3 c2 c1 c0'), is.map((x) => x.ev.join(' ')).join(' | '));
  await sleep(8000);
  is = await Promise.all(ps.map(info));
  check('every page plays the same 3v3, bots in the empty seats', is.every((x) => x.active && x.cars === 6 && x.visuals === 6 && x.match === 'playing' && x.finite) && is[0].seats.filter((s) => s === null).length === 6 - nPages,
    is.map((x) => `${x.host ? 'host' : 'car ' + x.car} step ${x.tick} ${x.fps} fps`).join('; '));
  check('each page has its own car', new Set(is.map((x) => x.car)).size === nPages && is.every((x) => x.car === x.you), is.map((x) => `${x.car}/${x.you}`).join(' '));
  check('the other pages keep ahead of the host', is.slice(1).every((x) => x.client && x.client.started && x.client.stalls === 0 && x.tick >= is[0].tick - 8), is.slice(1).map((x) => `${x.client?.lead} ahead, margin ${x.client?.margin}, re-sim ${x.client?.resim} steps ${x.client?.resimMs} ms`).join('; '));
  if (links && !fast && !REAL) check('direct links to the host are open', is.slice(1).every((x) => x.direct));

  // a goal, its replay and the next kickoff, alike everywhere
  await clearEv(ps);
  await ps[0].page.evaluate(() => { const w = window.__game.world; w.ball.pos = { x: 0, y: 92, z: 3 }; w.ball.vel = { x: 0, y: 40, z: 0 }; w.ball.angVel = { x: 0, y: 0, z: 0 }; });
  is = await until(ps, (x) => x.ev.includes('kickoffReset') && x.ev.includes('c0'), 25000);
  // (the replay shows the goal again, as in single player)
  const live = (ev) => ev.filter((e, i) => { const s = ev.lastIndexOf('replayStart', i), t = ev.lastIndexOf('replayEnd', i); return s < 0 || t > s || s === i; });
  const inReplay = (ev) => ev.slice(ev.indexOf('replayStart') + 1, ev.indexOf('replayEnd'));
  check('a goal is shown once on every page, with the same score', is.every((x) => live(x.ev).filter((e) => e.startsWith('goal')).length === 1 && x.score === is[0].score && x.score !== '0-0'), is.map((x) => `${x.score} [${x.ev.join(' ')}]`).join(' | '));
  check('then its replay (with the goal in it), the next kickoff and its countdown, in that order on every page', is.every((x) => live(course(x.ev, 'goal')).join(' ').replace(/goal\d/, 'goal').startsWith('goal replayStart replayEnd kickoffReset c3 c2 c1 c0') && inReplay(x.ev).filter((e) => e.startsWith('goal')).length === 1), is.map((x) => x.ev.join(' ')).join(' | '));

  // someone comes in part-way, from the invite link
  const late = await player(rig, 'Late', { launch: code });
  await drive(late, 7);
  let il = (await until([late], (x) => x.active && x.client?.started && x.you >= 0, REAL ? 20000 : 8000))[0];
  if (REAL) late.id = il.seats[il.you];
  await sleep(3000);
  il = await info(late);
  const ih = await info(ps[0]);
  check('a page opened from the invite link joins part-way, takes a computer player\'s seat and plays', il.active && il.you >= 0 && il.client?.started && il.cars === 6 && il.tick >= ih.tick - 8 && ih.seats[il.you] === late.id && ih.hostStats.seats[il.you] === 2 && il.score === ih.score,
    `car ${il.you}, step ${il.tick} (host ${ih.tick}), ${il.client?.lead} ahead, score ${il.score} (host ${ih.score})`);
  ps.push(late);

  // the host's page is put away: Patch gives the room to another page, which carries on; the old one follows it
  const was = await info(ps[1]);
  await rig.hide(ps[0].id, 0, ps[0].page);
  await sleep(3000 + rtt * 2 + (REAL ? 6000 : 0)); // Patch counts a page away after 5 s hidden
  is = await Promise.all(ps.map(info));
  let host = hostOf(ps, is);
  check('when the host is put away, the next page hosts and the match goes on', is.filter((x) => x.host).length === 1 && !is[0].host && is.every((x) => x.active && x.finite && x.tick > was.tick + 200),
    is.map((x) => `${x.host ? 'HOST' : 'car ' + x.car} step ${x.tick} ${x.match} ${x.score}`).join('; '));
  check('the page that was host follows the new one with its own car', is[0].client?.started && is[0].car === 0 && is[0].you === 0 && Math.abs(is[0].tick - Math.max(...is.map((x) => x.tick))) < 30, `step ${is[0].tick}, ${is[0].client?.lead} ahead`);

  // the new host's page closes
  const before = await info(ps[0]);
  await rig.detach(host.id);
  await host.browser.close();
  ps = ps.filter((p) => p !== host);
  await sleep(4000 + rtt * 2 + (REAL ? 4000 : 0));
  is = await Promise.all(ps.map(info));
  const hosts = is.filter((x) => x.host);
  host = hostOf(ps, is);
  check('when the host\'s page closes, one other page hosts and the match goes on', hosts.length === 1 && is.every((x) => x.active && x.tick > before.tick + 300 && x.finite && x.match !== 'ended'),
    is.map((x) => `${x.host ? 'HOST' : 'car ' + x.car} step ${x.tick} ${x.match} ${x.score} clock ${x.clock}`).join('; ') + `; was step ${before.tick}`);
  check('the others follow the new host', is.filter((x) => !x.host).every((x) => x.client && x.client.started && x.tick >= hosts[0]?.tick - 8 && x.score === hosts[0]?.score && Math.abs(x.clock - hosts[0]?.clock) < 1.5),
    is.filter((x) => !x.host).map((x) => `${x.client?.lead} ahead, margin ${x.client?.margin}, waited ${x.client?.stalls} frames`).join('; '));
  check('the closed page\'s car is the computer\'s now', hosts[0] && hosts[0].seats.filter((s) => s === null).length === 6 - ps.length, hosts[0] ? JSON.stringify(hosts[0].seats) : '');

  // full time
  await clearEv(ps);
  await until(ps, (x) => x.match === 'playing', 15000);
  // (with the score level it would go to overtime: a goal first, then the clock run down)
  if ((await info(host)).score.split('-')[0] === (await info(host)).score.split('-')[1]) {
    await host.page.evaluate(() => { const w = window.__game.world; w.ball.pos = { x: 0, y: -92, z: 3 }; w.ball.vel = { x: 0, y: -40, z: 0 }; w.ball.angVel = { x: 0, y: 0, z: 0 }; });
    await until(ps, (x) => x.ev.includes('c0'), 25000);
    await clearEv(ps);
  }
  await host.page.evaluate(() => { window.__game.net.host.match.clock = 1.5; });
  is = await until(ps, (x) => x.match === 'ended' && x.ev.includes('ended'), 20000);
  check('full time is shown once on every page, with the same score', is.every((x) => x.match === 'ended' && x.ev.filter((e) => e === 'ended').length === 1 && x.score === is[0].score), is.map((x) => `${x.score} ${x.match} [${x.ev.join(' ')}]`).join(' | '));

  const st = await Promise.all(ps.map((p) => p.page.evaluate(() => JSON.stringify({ p: window.__game.match.stats.players, mvp: window.__game.match.mvp }))));
  check('every page ends with the same player stats and MVP', st.every((x) => x === st[0]) && JSON.parse(st[0]).p.reduce((a, q) => a + q.goals, 0) >= 1, st[0].slice(0, 160));
  const errs = ps.flatMap((p) => p.errors);
  check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  for (const x of is) if (x.client) console.log(`     car ${x.car}: own car corrected by at most ${x.client.ownMaxCm.toFixed(1)} cm (over 1 cm ${x.client.ownOver1cm} times of ${x.client.recon}), ball by at most ${x.client.ballMaxCm} cm (over 10 cm ${x.client.ballOver10cm} times); re-sim ${x.client.resim} steps, ${x.client.resimMs} ms a state; events ${JSON.stringify(x.client.events)}`);
  console.log(`     rig ${JSON.stringify(rig.stats)}`);
  await closeAll(rig, ps);
}

// ---- 3. quick match by size ----
if (only.includes('quick')) {
  console.log(`\n-- quick match, ${line} --`);
  const rig = REAL ? new RealRooms() : new Rig({ rtt, jitter, loss, links, fast });
  const a = await player(rig, 'A'), b = await player(rig, 'B'), c = await player(rig, 'C'), d = await player(rig, 'D');
  await a.page.evaluate(() => window.__game.net.quick(1));
  await c.page.evaluate(() => window.__game.net.quick(2));
  await b.page.evaluate(() => window.__game.net.quick(1));
  let [ia, ib, ic] = await Promise.all([a, b, c].map(info));
  check('two 1v1 seekers share a room; a 2v2 seeker waits in another', ia.code === ib.code && ic.code !== ia.code && ia.quick && ic.quick && ic.phase === 'lobby', `${ia.code} ${ib.code} ${ic.code}`);
  [ia, ib] = await until([a, b], (x) => x.active && x.match !== 'warmup', 12000);
  check('the 1v1 begins on its own, one car each', ia.active && ib.active && ia.cars === 2 && ib.cars === 2 && ia.car !== ib.car && ia.host !== ib.host, `${ia.phase}/${ib.phase} ${ia.match}/${ib.match} cars ${ia.car}/${ib.car}`);
  ic = await info(c);
  check('the 2v2 seeker alone does not begin', ic.phase === 'lobby' && !ic.active, ic.phase);
  await d.page.evaluate(() => window.__game.net.quick(2));
  const [jc, jd] = await until([c, d], (x) => x.active && x.match !== 'warmup', 12000);
  check('a second 2v2 seeker joins it and the 2v2 begins, the computer in the other seats', jc.code === jd.code && jc.active && jd.active && jc.cars === 4 && jd.cars === 4 && jc.seats.filter((s) => s === null).length === 2, `${jc.code}/${jd.code} seats ${JSON.stringify(jc.seats)}`);
  const errs = [a, b, c, d].flatMap((p) => p.errors);
  check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await closeAll(rig, [a, b, c, d]);
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
