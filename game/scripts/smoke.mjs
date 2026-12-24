// Smoke check: free play and a 3v3 match on the real-time clock; fails on console errors, low frame rate or a stalled game.
import { open, arg } from './lib.mjs';
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'pass' : 'FAIL'} ${name} ${detail}`); if (!ok) failed++; };
// SMOKE_QUERY adds address flags to both, e.g. SMOKE_QUERY='&q=low'
const extra = process.env.SMOKE_QUERY ?? '';
for (const [label, query] of [['free play', '?' + extra.replace(/^[?&]/, '')], ['match 3v3', '?mode=match&team=3' + (extra ? '&' + extra.replace(/^[?&]/, '') : '')]]) {
  const { browser, page, errors } = await open({ query, width: 1920, height: 1080 });
  await page.evaluate(() => { const g = window.__game; g.menuOpen = false; g.paused = false; g.input.script = (t) => ({ throttle: 1, boost: (t % 400) < 250, steer: Math.sin(t / 90) * 0.6, jump: (t % 300) < 10, ballCam: (t % 600) < 6 }); });
  const t0 = await page.evaluate(() => window.__game.world.tick);
  await page.waitForTimeout(+arg('secs', 12) * 1000);
  const r = await page.evaluate(() => { const g = window.__game; const i = g.bundle.renderer.info; return { fps: Math.round(g.fps), tick: g.world.tick, calls: i.render.calls, tris: i.render.triangles, phase: g.match.phase, finite: Number.isFinite(g.player.body.pos.x + g.world.ball.pos.x) }; });
  check(`${label}: no console errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  check(`${label}: frame rate`, r.fps >= 55, `${r.fps} fps, ${r.calls} draw calls, ${r.tris} triangles`);
  check(`${label}: simulation advanced`, r.tick - t0 > 300, `${r.tick - t0} steps, phase ${r.phase}`);
  check(`${label}: state finite`, r.finite);
  await page.screenshot({ path: `shots/smoke-${label.replace(/\W+/g, '-')}.png` });
  await browser.close();
}
console.log(failed ? `${failed} FAILED` : 'smoke passed');
process.exit(failed ? 1 : 0);
