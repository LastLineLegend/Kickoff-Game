// node scripts/lawn-probe.mjs: is the lawn shader (render/pitch/lawn.ts) the one the banks are drawn with?
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&nobot&noaudio', width: 800, height: 450 });
const logs = [];
page.on('console', (m) => { if (/error|warn/i.test(m.type())) logs.push(m.text().slice(0, 300)); });
await page.waitForFunction(() => window.__game?.systems?.some((s) => s.boost && s.ready), null, { timeout: 30000 });
await page.waitForTimeout(2500);
const out = await page.evaluate(() => {
  const g = window.__game;
  let st = null;
  g.bundle.scene.traverse((o) => { if (o.name === 'stadium') st = o; });
  const rows = [];
  st.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox;
    const m = Array.isArray(o.material) ? o.material.map((q) => q.name).join('/') : o.material.name;
    rows.push([o.name, m, !!o.material.map, o.geometry.attributes.position.count, [b.min.x, b.min.y, b.max.x, b.max.y].map((v) => Math.round(v))].join(' '));
  });
  return rows;
});
console.log(out.join(String.fromCharCode(10)));
console.log(logs.slice(0, 5).join('\n'));
await browser.close();
