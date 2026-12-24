// node scripts/uifix-shots.mjs: the "Connection lost" panel and the full-time screen with an MVP (shots/vfx/ui_*.png)
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?nobot&noaudio', width: 1280, height: 720 });
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const ui = window.__ui;
  ui.menu.show({ id: 'neterr', title: 'Connection lost', kicker: 'LE5TUV', layout: 'center', items: [
    { kind: 'button', id: 'rejoin', label: 'Rejoin', act: () => {}, primary: true }, { kind: 'button', id: 'back', label: 'Back', act: () => {} }] });
});
await page.waitForTimeout(500);
const fit = await page.evaluate(() => { const h = document.querySelector('.menu.on .m-head h1'); const b = h.parentElement; return { title: h.scrollWidth, box: b.clientWidth, font: h.style.fontSize }; });
console.log('connection lost: title', fit.title, 'px in a', fit.box, 'px box, font', fit.font);
await page.screenshot({ path: 'shots/vfx/ui_lost.png' });
await page.evaluate(() => {
  const ui = window.__ui, g = window.__game;
  g.start({ mode: 'match', teamSize: 1, botSkill: 0.6, unlimitedBoost: false });
  g.match.score = [4, 3]; g.match.mvp = g.player.id;
  ui.endInfo = { winner: g.player.team, overtime: false };
  ui.stack = ['end']; ui.render();
});
await page.waitForTimeout(600);
await page.screenshot({ path: 'shots/vfx/ui_end.png' });
const over = await page.evaluate(() => { const r = document.querySelector('.menu.on .st-r.you'); const m = r?.querySelector('.st-mvp'); if (!r || !m) return 'no mvp row'; const a = r.getBoundingClientRect(), b = m.getBoundingClientRect(); return `row ${Math.round(a.top)}-${Math.round(a.bottom)}, MVP tag ${Math.round(b.top)}-${Math.round(b.bottom)}`; });
console.log('end screen:', over);
if (errors.length) console.log('errors:', errors.slice(0, 3).join(' | '));
await browser.close();
