// Rebinding: open Controls, rebind Jump to L on the keyboard, check L jumps and K no longer does, Escape cancels,
// reset defaults puts K back. Stills of both tabs. node scripts/bindtest.mjs
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&ui=title' });
const step = () => page.evaluate(() => window.__game.stepFrames(2));
const read = () => page.evaluate(() => { const g = window.__game; return g.input.read(g.settings, false, 0).controls; });
let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'pass' : 'FAIL'} ${m}`); if (!c) fails++; };
await page.evaluate(() => { localStorage.clear(); });
await step();
await page.click('.menu .mi[data-id="controls"]');
await step();
ok(await page.evaluate(() => !!document.querySelector('[data-screen="controls"] .mi.bind')), 'controls screen lists bindings');
await page.screenshot({ path: 'shots/binds/pad.png' });
// keyboard tab
await page.click('[data-screen="controls"] .tab[data-o="1"]');
await step();
const tabNow = await page.evaluate(() => document.querySelector('[data-screen="controls"] .tab.on')?.textContent);
await page.screenshot({ path: 'shots/binds/keys.png' });
ok(tabNow === 'Keyboard', `keyboard tab opens (${tabNow})`);
// click the Jump row, then press L
const jumpRow = await page.$('[data-screen="controls"] .mi.bind[data-id="jump"]');
await jumpRow.scrollIntoViewIfNeeded();
await jumpRow.click();
await step();
ok(await page.evaluate(() => document.querySelector('.bind-box.on') !== null && window.__game.input.capturing), 'picking Jump waits for a key');
await page.screenshot({ path: 'shots/binds/waiting.png' });
await page.keyboard.press('KeyL');
await step(); await step();
ok(await page.evaluate(() => window.__game.settings.binds.keys.jump[0] === 'KeyL'), 'Jump is now L');
await page.keyboard.down('KeyL'); ok((await read()).jump === true, 'L jumps'); await page.keyboard.up('KeyL');
await page.keyboard.down('KeyK'); ok((await read()).jump === false, 'K no longer jumps'); await page.keyboard.up('KeyK');
ok(await page.evaluate(() => JSON.parse(localStorage.getItem('carball.settings.v1')).binds.keys.jump[0] === 'KeyL'), 'the binding is saved');
// Escape cancels
await page.click('[data-screen="controls"] .mi.bind[data-id="jump"]'); await step();
await page.keyboard.press('Escape'); await step(); await step();
ok(await page.evaluate(() => !window.__game.input.capturing && window.__game.settings.binds.keys.jump[0] === 'KeyL' && document.querySelector('[data-screen="controls"]') !== null), 'Escape cancels and stays on Controls');
// reset defaults
await page.click('[data-screen="controls"] .mi[data-id="defaults"]'); await step();
await page.screenshot({ path: 'shots/binds/after-reset.png' });
console.log(await page.evaluate(() => ({ jump: window.__game.settings.binds.keys.jump, focus: document.querySelector('[data-screen="controls"] .mi.focus')?.dataset.id })));
ok(await page.evaluate(() => window.__game.settings.binds.keys.jump[0] === 'KeyK'), 'reset defaults puts K back');
if (errors.length) console.log('ERRORS', errors.slice(0, 3));
await browser.close();
process.exit(fails ? 1 : 0);
