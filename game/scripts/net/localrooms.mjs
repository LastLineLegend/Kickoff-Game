// node scripts/net/localrooms.mjs: the ?localrooms test mode, two tabs in one browser (dev server on 5580)
// two pages in one browser (so they share a BroadcastChannel) with ?localrooms: create, join, start, chat
import { chromium } from 'playwright';
import { CHROME, ARGS } from '../lib.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
const Q = 'http://127.0.0.1:5580/?localrooms&q=low&nofx&noaudio&nopost&nocrowd&noscreens';
const A = await ctx.newPage(), B = await ctx.newPage();
const errs = []; for (const p of [A, B]) p.on('pageerror', (e) => errs.push(e.message));
await A.goto(Q + '&name=Ada'); await B.goto(Q + '&name=Bo');
for (const p of [A, B]) { await p.waitForFunction(() => window.__ready && window.__game?.net); await p.evaluate(() => window.__ready); }
await A.evaluate(() => window.__game.net.create(1));
await sleep(300);
const code = await A.evaluate(() => window.__game.net.state.code);
await B.evaluate((c) => window.__game.net.join(c), code);
await sleep(1500);
console.log('lobby', await A.evaluate(() => window.__game.net.state.players.map((p) => p.name)), await B.evaluate(() => window.__game.net.state.phase));
await A.evaluate(() => window.__game.net.start());
await sleep(8000);
const st = (p) => p.evaluate(() => ({ active: window.__game.net.active, phase: window.__game.match.phase, tick: window.__game.world.tick, host: window.__game.net.state.host }));
console.log('match', await st(A), await st(B));
await B.keyboard.press('Digit2'); await sleep(100); await B.keyboard.press('Digit1'); await sleep(400);
console.log('chat on A', await A.evaluate(() => [...document.querySelectorAll('.ch-m')].map((n) => n.textContent)));
console.log('errors', errs.slice(0, 3));
await b.close();
