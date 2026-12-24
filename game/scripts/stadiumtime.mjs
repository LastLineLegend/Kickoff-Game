// Draw cost of the stadium: node scripts/stadiumtime.mjs [--query "&stadium=stadium_v2.glb"] : median ms for one frame at 2560x1440,
// from views that fill the picture with stands (GPU finish included). One run at a time.
import { open, arg } from './lib.mjs';
const q = arg('query', '');
const { browser, page } = await open({ query: '?manual=1&mode=match&team=3&noui' + (q === true ? '' : q), width: 2560, height: 1440 });
const r = await page.evaluate(async () => {
  const g = window.__game; for (let i = 0; i < 200; i++) g.stepFrames(2);
  const gl = g.bundle.renderer.getContext();
  const views = { mid: [[0, -700, 130], [0, 5000, 420]], wall: [[3700, -1500, 1250], [4900, 600, 1000]], high: [[0, -3200, 1750], [0, 2500, 250]] };
  const out = {};
  for (const [name, [pos, at]] of Object.entries(views)) {
    const f = [at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]]; const l = Math.hypot(...f);
    const fw = { x: f[0] / l, y: f[1] / l, z: f[2] / l };
    const d = fw.z; let up = { x: -fw.x * d, y: -fw.y * d, z: 1 - fw.z * d }; const ul = Math.hypot(up.x, up.y, up.z); up = { x: up.x / ul, y: up.y / ul, z: up.z / ul };
    const view = { pos: { x: pos[0], y: pos[1], z: pos[2] }, forward: fw, up, fov: 110 };
    const t = [];
    for (let i = 0; i < 50; i++) { const a = performance.now(); g.render(1, 1 / 60, view); gl.finish(); t.push(performance.now() - a); }
    t.sort((x, y) => x - y); out[name] = +t[25].toFixed(2);
  }
  const i = g.bundle.renderer.info; out.calls = i.render.calls; out.tris = i.render.triangles;
  return out;
});
console.log(JSON.stringify(r));
await browser.close();
