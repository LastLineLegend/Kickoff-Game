// node scripts/perf/warmlog.mjs [query]: what the warm-up missed (programs and slow pictures new at the first drawn frames)
import { chromium } from 'playwright';
import { CHROME, ARGS } from '../lib.mjs';
const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', (m) => { if (m.text().startsWith('[warm]') || m.type() === 'warning' || m.type() === 'error') console.log(m.type(), m.text().slice(0, 300)); });
await p.goto((process.env.GAME_URL ?? 'http://127.0.0.1:5580/') + (process.argv[2] ?? '?warmlog'));
await p.waitForFunction(() => window.__loadTimes?.lift, null, { timeout: 60000 });
await p.waitForTimeout(1500);
await b.close();
