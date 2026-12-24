// Draw calls and triangles of one frame from a fixed camera: node scripts/padperf.mjs [--query "&q=low"]
import { open, arg } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&noui&nobot' + arg('query', ''), width: 1600, height: 900 });
const out = await page.evaluate(() => {
  const g = window.__game;
  for (let i = 0; i < 30; i += 2) g.stepFrames(2);
  const fw = { x: 0, y: 0.957, z: -0.29 };
  g.render(1, 0, { pos: { x: 0, y: -5600, z: 1500 }, forward: fw, up: { x: 0, y: 0.29, z: 0.957 }, fov: 60 });
  const i = g.bundle.renderer.info;
  const pads = g.bundle.scene.getObjectByName('pads');
  const mine = pads ? pads.children.map((m) => [m.name, m.geometry.index.count / 3 * (m.geometry.instanceCount ?? 1)]) : null;
  return { calls: i.render.calls, triangles: i.render.triangles, programs: i.programs?.length, mine };
});
console.log(JSON.stringify(out));
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
