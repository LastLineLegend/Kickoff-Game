// Muted headless Chromium for checks and captures. Never grabs the real mouse.
import { chromium } from 'playwright';
import { guard as noPointerLock } from './no-pointer-lock.mjs';
noPointerLock(chromium);
export const CHROME = process.env.CHROME ?? process.env.PATCH_CHROME ?? undefined;
export const ARGS = ['--mute-audio', '--ignore-gpu-blocklist', process.platform === 'darwin' ? '--use-angle=metal' : '--use-angle=d3d11', '--enable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'];
export const URL_BASE = process.env.GAME_URL ?? 'http://127.0.0.1:5580/';
export async function open({ width = 1280, height = 720, query = '' } = {}) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(URL_BASE + query, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__game && !!window.__ready, null, { timeout: 30000 });
  await page.evaluate(() => window.__ready);
  return { browser, page, errors };
}
export function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
}
