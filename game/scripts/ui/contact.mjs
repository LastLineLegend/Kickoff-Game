// Lays the main 1280 x 720 captures out on one sheet: shots/ui/contact.png
// node scripts/ui/contact.mjs   (run scripts/ui/shots.mjs first)
import { writeFileSync, existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { open } from '../lib.mjs';

const SHOTS = [
  ['title', 'Title'], ['play-match', 'Play match'], ['credits', 'Credits'], ['first-run', 'First run'],
  ['settings-camera-slider', 'Settings: camera'], ['settings-controls', 'Settings: controls'], ['settings-audio', 'Settings: audio'], ['settings-video', 'Settings: video'],
  ['controls-pad', 'Controls: pad'], ['controls-keyboard', 'Controls: keyboard'], ['tutorial-drive', 'Tutorial'], ['tutorial-dodge-pad', 'Tutorial on the pad'],
  ['hud-countdown', 'Kickoff countdown'], ['hud-playing', 'In play'], ['hud-goal-orange', 'Goal'], ['hud-replay', 'Replay'],
  ['hud-final-seconds', 'Final seconds'], ['hud-overtime-playing', 'Overtime'], ['hud-demolished', 'Demolished'], ['hud-freeplay', 'Free play'],
  ['ball-arrow-right', 'Ball arrow (off screen)'], ['ball-marker-far', 'Ball marker (far)'], ['pause-match', 'Pause'], ['end-screen', 'End of match'],
];
const dir = resolve('shots/ui');
const cells = SHOTS.filter(([f]) => existsSync(`${dir}/1280x720/${f}.png`)).map(([f, label]) =>
  `<figure><img src="${pathToFileURL(`${dir}/1280x720/${f}.png`).href}"><figcaption>${label}</figcaption></figure>`).join('');
const html = `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; padding: 28px; background: #0b0e16; color: #f4f7fc; font: 600 20px/1.2 'Segoe UI', system-ui, sans-serif; }
  h1 { margin: 0 0 22px; font-size: 30px; letter-spacing: .04em; }
  main { display: grid; grid-template-columns: repeat(4, 640px); gap: 22px 18px; }
  figure { margin: 0; } img { display: block; width: 640px; height: 360px; border-radius: 8px; }
  figcaption { margin-top: 8px; color: rgba(244,247,252,.7); font-size: 17px; letter-spacing: .06em; text-transform: uppercase; }
</style><h1>KICKOFF interface: main screens at 1280 x 720</h1><main>${cells}</main>`;
const file = `${dir}/contact.html`;
writeFileSync(file, html);
const { browser } = await open({ query: '?manual=1&noaudio&noui&nofx&nocars' });
const page = await browser.newPage({ viewport: { width: 2670, height: 1200 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(file).href);
await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete && i.naturalWidth > 0));
await page.screenshot({ path: `${dir}/contact.png`, fullPage: true });
await browser.close();
rmSync(file);
console.log('wrote shots/ui/contact.png');
