// A first visit (fresh profile, nothing remembered): Play > Training > Free play and Play > Exhibition > 1v1 go straight into play, with
// no "First time?" question. node scripts/straightin.mjs (GAME_URL, default the dev server)
import { chromium } from 'playwright';
import { CHROME, ARGS, URL_BASE } from './lib.mjs';

const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
let failed = 0;
for (const path of [['play', 'training', 'freeplay'], ['play', 'exhibition', 's1']]) {
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
  await p.goto(URL_BASE + '?noaudio');
  await p.waitForFunction(() => window.__loadTimes?.lift, null, { timeout: 60000 });
  await p.waitForTimeout(800);
  for (const id of path) {
    await p.click(`.menu.on .mi[data-id="${id}"]`);
    await p.waitForTimeout(500);
  }
  const r = await p.evaluate(() => ({ mode: window.__game.match.mode, menuOpen: window.__game.menuOpen, asked: /first time/i.test(document.body.innerText) }));
  const ok = !r.asked && !r.menuOpen && r.mode === (path[1] === 'training' ? 'freeplay' : 'match');
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${path.join(' > ')}: mode ${r.mode}, menu ${r.menuOpen ? 'open' : 'closed'}, asked first time: ${r.asked}`);
  await p.close();
}
await b.close();
process.exit(failed ? 1 : 0);
