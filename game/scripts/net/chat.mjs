// Chat on the stand-in: two pages in a 1v1; the guest sends a quick chat line (1 then 1) and a typed one (T, text,
// Enter); the host's feed shows both with the guest's name. Offline (free play), the same keys open nothing.
//   node scripts/net/chat.mjs
import { open } from '../lib.mjs';
import { Rig } from './rig.mjs';
const Q = '?online&q=low&nofx&noaudio&nopost&nocrowd&noscreens&norumble&nocars&noball';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'pass' : 'FAIL'} ${m}`); if (!c) fails++; };
const rig = new Rig({ rtt: 60, fast: true });
async function player(name) {
  const { browser, page, errors } = await open({ query: Q, width: 960, height: 540 });
  await page.routeWebSocket(/.*/, () => {});
  const id = await rig.attach(page, name, null);
  return { browser, page, errors, id };
}
const a = await player('Ada'), b = await player('Bo');
await a.page.evaluate(() => window.__game.net.create(1));
const code = await a.page.evaluate(() => window.__game.net.state.code);
await b.page.evaluate((c) => window.__game.net.join(c), code);
await sleep(800);
await a.page.evaluate(() => window.__game.net.start());
await sleep(7000); // the countdown
const feed = (p) => p.page.evaluate(() => [...document.querySelectorAll('.ch-m')].map((n) => n.textContent));
// quick chat: group 1 (info), then line 1
await b.page.keyboard.press('Digit1');
await sleep(200);
ok(await b.page.evaluate(() => document.querySelector('.ch-menu')?.classList.contains('on')), 'the first press opens the quick chat group');
await b.page.screenshot({ path: 'shots/chat/menu.png' });
await b.page.keyboard.press('Digit1');
await sleep(500);
ok(!(await feed(a)).some((t) => t.includes('I got it!')), `an Information line is team only: the opponent does not see it: ${JSON.stringify(await feed(a))}`);
ok((await feed(b)).some((t) => t.includes('Team') && t.includes('I got it!')), 'the sender sees their own line at once, marked Team');
await b.page.keyboard.press('Digit2'); await sleep(150); await b.page.keyboard.press('Digit1'); await sleep(500);
ok((await feed(a)).some((t) => t.includes('Bo') && t.includes('Nice shot!')), `a Compliments line goes to everyone: ${JSON.stringify(await feed(a))}`);
// typed: T, a message, Enter; the car does not take the keys
await b.page.keyboard.press('KeyT');
await sleep(150);
ok(await b.page.evaluate(() => document.activeElement?.classList.contains('ch-field')), 'T opens the message box');
await b.page.keyboard.type('gg wp <b>');
const thr = await b.page.evaluate(() => window.__game.player.controls.throttle);
await b.page.screenshot({ path: 'shots/chat/typing.png' });
await b.page.keyboard.press('Enter');
await sleep(500);
const fa = await feed(a);
ok(fa.some((t) => t.includes('gg wp <b>')) && !(await a.page.evaluate(() => !!document.querySelector('.ch-m b b'))), `the host sees the typed message, as text: ${JSON.stringify(fa)}`);
ok(thr === 0, `typing "w" does not drive the car (throttle ${thr})`);
await a.page.screenshot({ path: 'shots/chat/feed.png' });
// team chat (Y): the opponent never sees it, the sender does
await b.page.keyboard.press('KeyY');
await sleep(150);
await b.page.keyboard.type('secret plan');
await b.page.keyboard.press('Enter');
await sleep(500);
ok(!(await feed(a)).some((t) => t.includes('secret plan')) && (await feed(b)).some((t) => t.includes('Team') && t.includes('secret plan')), `team chat stays on the team: opponent ${JSON.stringify(await feed(a))}`);
await sleep(5200); // (the spam window from the messages above)
// spam: a fifth message within five seconds is held back
for (let k = 0; k < 5; k++) { await b.page.keyboard.press('Digit2'); await sleep(60); await b.page.keyboard.press('Digit2'); await sleep(80); }
await sleep(500);
ok((await feed(b)).some((t) => t.includes('Chat paused')), 'too many messages: chat pauses');
const errs = [...a.errors, ...b.errors];
ok(errs.length === 0, `no page errors ${errs.slice(0, 2).join(' | ')}`);
await a.browser.close(); await b.browser.close();
// offline: free play's 1 is the ball in front, never a chat
const { browser, page } = await open({ query: '?manual=1' });
await page.keyboard.press('Digit1');
await page.evaluate(() => { for (let i = 0; i < 10; i++) window.__game.stepFrames(2); });
ok(!(await page.evaluate(() => document.querySelector('.chat')?.classList.contains('on'))), 'no chat offline');
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
