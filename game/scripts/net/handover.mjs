// What a host handover looks like on screen: three pages in a 3v3 on the stand-in (or Patch's real rooms with
// --real), everyone driving; then the host's page closes. On every page that stays, each drawn frame's own car and
// ball positions are recorded, and a "pop" is how far a frame's position is from where the two frames before it
// say it should be (a smooth path, a bounce or a hit included, stays small). Reported for the 3 s before (the
// usual) and the 3 s after the host goes, plus how much the pages' own cars were corrected and how late inputs were.
//   node scripts/net/handover.mjs [--rtt 80] [--jitter 10] [--loss 0.02] [--runs 2] [--real <test address>]
import { chromium } from 'playwright';
import { open, arg, CHROME, ARGS } from '../lib.mjs';
import { Rig } from './rig.mjs';

const rtt = +arg('rtt', 80), jitter = +arg('jitter', 10), loss = +arg('loss', 0.02);
const runs = +arg('runs', 2);
const REAL = arg('real', null);
const QUERY = '?online&q=low&nofx&noaudio&noui&nopost&nocrowd&noscreens&norumble&nocars&noball';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HOOK = () => {
  window.__tr = [];
  const g = window.__game;
  g.systems.push({
    frame: (game) => {
      const v = game.visuals[game.player.id];
      const b = game.bundle.ball;
      if (!v || !b) return;
      window.__tr.push([performance.now(), v.root.position.x, v.root.position.y, v.root.position.z, b.position.x, b.position.y, b.position.z, game.net?.host ? 1 : 0]);
      if (window.__tr.length > 4000) window.__tr.splice(0, 1000);
    },
  });
};

async function player(rig, name) {
  if (REAL) {
    const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
    const top = await browser.newPage({ viewport: { width: 480, height: 270 } });
    const src = REAL.replace(/\/?$/, '/') + QUERY;
    if (/-test-production\./.test(REAL)) {
      const FRAME = 'https://patch.gg/__kickoff-online-test';
      await top.route(FRAME + '*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: `<iframe style="border:0;width:100vw;height:100vh" src="${src}"></iframe>` }));
      await top.goto(FRAME);
    } else await top.goto('http://localhost:3000/?src=' + encodeURIComponent(src));
    let page = null;
    for (let i = 0; i < 100 && !page; i++) { page = top.frames().find((f) => f.url().includes('patchusercontent.com')) ?? null; if (!page) await sleep(100); }
    await page.waitForFunction(() => !!window.__game && !!window.__ready && !!window.__game.net, null, { timeout: 60000 });
    await page.evaluate(() => window.__ready);
    await page.evaluate(HOOK);
    return { browser, page, id: null, name };
  }
  const { browser, page } = await open({ query: QUERY, width: 480, height: 270 });
  await page.routeWebSocket(/.*/, () => {});
  const id = await rig.attach(page, name, null);
  await page.evaluate(HOOK);
  return { browser, page, id, name };
}
const drive = (p, k) => p.page.evaluate((k) => { const g = window.__game; g.menuOpen = false; g.input.script = (t) => ({ throttle: 1, boost: (t % 400) < 250, steer: Math.sin(t / 90 + k) * 0.6, jump: (t % 300) < 10 }); }, k);
const info = (p) => p.page.evaluate(() => { const n = window.__game.net, c = n.client; return { host: n.state.host, tick: window.__game.world.tick, match: window.__game.match.phase, c: c ? { own: c.stats.ownMax * 50, over: c.stats.ownOver1cm, jumps: c.stats.jumps, margin: c.stats.margin } : null }; });

function pops(tr, from, to) {
  // [time, car xyz, ball xyz]: the largest departure from a straight continuation, cm
  let car = 0, ball = 0, n = 0, nan = 0, firstNan = null, carAt = 0, ballAt = 0;
  for (let i = 2; i < tr.length; i++) {
    if (tr[i][0] < from || tr[i][0] > to) continue;
    const a = tr[i - 2], b = tr[i - 1], c = tr[i];
    const dt1 = b[0] - a[0], dt2 = c[0] - b[0];
    if (dt1 <= 0 || dt2 <= 0) continue;
    const k = dt2 / dt1;
    const off = (o) => Math.hypot(c[o] - (b[o] + (b[o] - a[o]) * k), c[o + 1] - (b[o + 1] + (b[o + 1] - a[o + 1]) * k), c[o + 2] - (b[o + 2] + (b[o + 2] - a[o + 2]) * k)) * 100;
    const oc = off(1), ob = off(4);
    if (!Number.isFinite(oc) || !Number.isFinite(ob)) { nan++; if (nan === 1) firstNan = [i, JSON.stringify(a), JSON.stringify(b), JSON.stringify(c)]; continue; }
    if (oc > car) { car = oc; carAt = c[0] - from; }
    if (ob > ball) { ball = ob; ballAt = c[0] - from; }
    n++;
  }
  return { car: Math.round(car), ball: Math.round(ball), carAtMs: Math.round(carAt), ballAtMs: Math.round(ballAt), frames: n, ...(nan ? { nan, firstNan } : {}) };
}

const results = [];
for (let run = 0; run < runs; run++) {
  const rig = REAL ? { attach: async () => null, detach: async () => {} } : new Rig({ rtt, jitter, loss, links: true, fast: true });
  const ps = [];
  for (let i = 0; i < 3; i++) ps.push(await player(rig, `P${i + 1}`));
  await ps[0].page.evaluate(() => window.__game.net.create(3));
  const code = (await ps[0].page.evaluate(() => window.__game.net.state.code));
  for (const p of ps.slice(1)) await p.page.evaluate((c) => window.__game.net.join(c), code);
  await sleep(1200 + (REAL ? 3000 : 0));
  await ps[0].page.evaluate(() => { window.__game.net.setSize(3); window.__game.net.start(); });
  for (let i = 0; i < ps.length; i++) await drive(ps[i], i + run);
  await sleep(14000);
  const before = await Promise.all(ps.slice(1).map(info));
  const at = await Promise.all(ps.slice(1).map((p) => p.page.evaluate(() => performance.now())));
  await rig.detach(ps[0].id);
  await ps[0].browser.close();
  await sleep(4500 + (REAL ? 3000 : 0));
  const after = await Promise.all(ps.slice(1).map(info));
  for (let i = 1; i < ps.length; i++) {
    const tr = await ps[i].page.evaluate(() => window.__tr);
    const t = at[i - 1];
    const usual = pops(tr, t - 3000, t - 100);
    const hand = pops(tr, t, t + 3000 + (REAL ? 3000 : 0));
    const b = before[i - 1].c, a = after[i - 1];
    results.push({ run, page: ps[i].name, role: a.host ? 'new host' : 'client', usual, handover: hand, ownCorrectedCm: a.c ? +(a.c.own).toFixed(1) : null, jumps: a.c && b ? a.c.jumps - b.jumps : null, margin: a.c?.margin ?? null, match: a.match });
  }
  for (const p of ps.slice(1)) await p.browser.close();
}
for (const r of results) console.log(JSON.stringify(r));
const worst = (k) => Math.max(...results.map((r) => r.handover[k]));
const usualW = (k) => Math.max(...results.map((r) => r.usual[k]));
console.log(`\nworst pop around the handover: car ${worst('car')} cm, ball ${worst('ball')} cm (usual play: car ${usualW('car')} cm, ball ${usualW('ball')} cm)`);
