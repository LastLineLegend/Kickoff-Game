// The stadium's share of a 3v3 match's draw calls and triangles: the same match with and without it, per quality tier.
//   node scripts/stadiumcost.mjs [--q high,medium,low]
import { open, arg } from './lib.mjs';
const tiers = String(arg('q', 'high,medium,low')).split(',');
for (const q of tiers) {
  const row = {};
  for (const [label, extra] of [['with', ''], ['without', '&nostadium']]) {
    const { browser, page } = await open({ query: `?mode=match&team=3&q=${q}${extra}`, width: 1920, height: 1080 });
    await page.evaluate((q) => { const g = window.__game; g.menuOpen = false; g.paused = false; try { g.bundle.setQuality?.(q); } catch { /* */ } }, q);
    await page.waitForTimeout(5000);
    row[label] = await page.evaluate(() => { const g = window.__game; const i = g.bundle.renderer.info; return { calls: i.render.calls, tris: i.render.triangles, q: g.bundle.quality, fps: Math.round(g.fps) }; });
    await browser.close();
  }
  console.log(`${q}: with ${row.with.calls} calls ${row.with.tris} tris (tier ${row.with.q}, ${row.with.fps} fps) | without ${row.without.calls} calls ${row.without.tris} tris | stadium ${row.with.calls - row.without.calls} calls ${row.with.tris - row.without.tris} tris`);
}
