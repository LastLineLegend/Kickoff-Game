// A still of what a first visit shows once the cover lifts (the real loading path, not the test harness's), and one
// a few seconds into a match, for checking that loading changes nothing in the picture.
//   GAME_URL=... node scripts/perf/menushot.mjs <out-prefix>
import { chromium } from 'playwright';
import { CHROME, ARGS } from '../lib.mjs';
const url = process.env.GAME_URL ?? 'http://127.0.0.1:5581/';
const out = process.argv[2] ?? 'shots/perf/menu';
const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto(url + '?noaudio');
await p.waitForFunction(() => { const e = document.getElementById('boot'); return !e || e.classList.contains('off'); }, null, { timeout: 60000, polling: 50 });
await p.waitForTimeout(1500);
await p.screenshot({ path: `${out}_menu.png` });
await p.evaluate(() => { const g = window.__game; g.start({ mode: 'match', teamSize: 1 }); });
await p.waitForTimeout(4500);
await p.screenshot({ path: `${out}_match.png` });
await b.close();
