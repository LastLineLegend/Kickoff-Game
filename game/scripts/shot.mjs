// node scripts/shot.mjs --out shots/first.png [--steps 240] [--script "t<120?{throttle:1}:{}"]
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { open, arg } from './lib.mjs';
const out = arg('out', 'shots/shot.png');
const steps = +arg('steps', 120);
const script = arg('script', '');
const eval0 = arg('eval', '');
mkdirSync(dirname(out), { recursive: true });
const { browser, page, errors } = await open({ query: '?manual=1' + arg('query', ''), width: +arg('width', 1280), height: +arg('height', 720) });
if (script) await page.evaluate((s) => { window.__game.input.script = new Function('t', 'return (' + s + ')'); }, script);
if (eval0) await page.evaluate(eval0);
await page.evaluate((n) => { for (let i = 0; i < n; i += 2) window.__game.stepFrames(2); }, steps);
await page.screenshot({ path: out });
console.log(JSON.stringify(await page.evaluate(() => window.__game.state())));
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
