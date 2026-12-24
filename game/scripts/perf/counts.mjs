// What a frame draws on each tier (draw calls, triangles) and the meshes with the most triangles in view.
//   node scripts/perf/counts.mjs
import { open } from '../lib.mjs';
for (const q of ['high', 'medium', 'low']) {
  const { browser, page } = await open({ query: `?manual=1&mode=match&team=3&q=${q}`, width: 1920, height: 1080 });
  const r = await page.evaluate(() => {
    const g = window.__game;
    for (let i = 0; i < 200; i++) g.stepFrames(2);
    g.stepFrames(2);
    const info = g.bundle.renderer.info;
    const top = [];
    g.bundle.scene.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      let v = true; for (let p = o.parent; p; p = p.parent) if (!p.visible) v = false;
      if (!v) return;
      const geo = o.geometry; const n = (geo.index ? geo.index.count : geo.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
      top.push([o.name || o.material?.name || o.type, Math.round(n)]);
    });
    top.sort((a, b) => b[1] - a[1]);
    return { calls: info.render.calls, tris: info.render.triangles, top: top.slice(0, 8) };
  });
  console.log(q, JSON.stringify(r));
  await browser.close();
}
