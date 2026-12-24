// node scripts/fpboost.mjs: Free play starts straight from its card; its pause menu switches unlimited boost on
// and off at once (and the boost then drains), and a restart keeps the choice. Presses are sent as page events
// (a headless page's key focus comes and goes).
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?noaudio', width: 1280, height: 720 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const screen = () => page.evaluate(() => document.querySelector('.menu.on .m-screen')?.dataset.screen ?? '');
const tap = (sel) => page.evaluate((sel) => { const n = document.querySelector(sel); if (!n) return false; n.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); n.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); return true; }, sel);
const key = async (code) => { await page.evaluate((code) => window.dispatchEvent(new KeyboardEvent('keydown', { code })), code); await sleep(80); await page.evaluate((code) => window.dispatchEvent(new KeyboardEvent('keyup', { code })), code); await sleep(300); };
const pause = async () => { for (let i = 0; i < 6 && (await screen()) !== 'pause'; i++) await key('Escape'); };
const st = () => page.evaluate(() => ({ mode: window.__game.match.mode, open: window.__game.menuOpen, inf: window.__game.player.unlimitedBoost, boost: Math.round(window.__game.player.boost) }));
await page.waitForSelector('.menu.on .mi[data-id="play"]', { timeout: 30000 });
await page.evaluate(() => localStorage.setItem('carball.ui.v1', JSON.stringify({ onboarded: true, teamSize: 1, bot: 1, unlimited: true })));
await page.reload(); await page.waitForSelector('.menu.on .mi[data-id="play"]', { timeout: 30000 }); await sleep(600);
await tap('.mi[data-id="play"]'); await sleep(400); await tap('.mi[data-id="freeplay"]'); await sleep(900);
let s = await st();
ok(s.mode === 'freeplay' && (await screen()) === '', `Free play starts straight from its card (screen '${await screen()}')`);
await pause();
const items = await page.evaluate(() => [...document.querySelectorAll('.menu.on .mi')].map((n) => n.dataset.id));
ok(items.includes('unlimited'), `pause menu has Unlimited boost (${items.join(', ')})`);
await tap('.mi[data-id="unlimited"] .seg-o[data-o="1"]'); await sleep(200);
s = await st(); ok(s.inf === false, `switched off at once (${s.inf})`);
await tap('.mi[data-id="resume"]'); await sleep(500);
await page.evaluate(() => { window.__game.input.script = () => ({ boost: true, throttle: 1 }); }); await sleep(1500);
await page.evaluate(() => { window.__game.input.script = null; });
s = await st(); ok(s.boost < 100, `boost drains with it off (${s.boost})`);
await pause(); await tap('.mi[data-id="restart"]'); await sleep(900);
s = await st(); ok(s.inf === false, `restart keeps it off (${s.inf})`);
await pause(); await tap('.mi[data-id="unlimited"] .seg-o[data-o="0"]'); await sleep(200);
s = await st(); ok(s.inf === true && s.boost === 100, `switched back on: full boost (${s.inf}, ${s.boost})`);
if (errors.length) console.log('console errors:', errors.slice(0, 3).join(' | '));
await browser.close(); process.exit(fails ? 1 : 0);
