// Two stills 3 cm apart from the same page and the same instant, and their difference (thin lines that shimmer
// light up): node scripts/shimmer.mjs --out shots/night/shim --pos "x,y,z" --at "x,y,z" [--fov 90] [--dx 3]
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';
const out = arg('out', 'shots/night/shim');
mkdirSync(out, { recursive: true });
const pos = arg('pos', '0,-2600,1200').split(',').map(Number);
const at = arg('at', '0,3000,300').split(',').map(Number);
const fov = +arg('fov', 90), dx = +arg('dx', 3);
const { browser, page } = await open({ query: '?manual=1' + arg('query', '&noui&nobot'), width: 1600, height: 900 });
await page.evaluate(() => { const g = window.__game; g.player.place(0, -3000, 17, 1.5708); for (let i = 0; i < 6; i += 2) g.stepFrames(2); });
for (const [k, off] of [['a', 0], ['b', dx]]) {
  await page.evaluate(([pos, at, fov, off]) => {
    const g = window.__game;
    const p = [pos[0] + off, pos[1], pos[2]];
    const f = [at[0] - p[0], at[1] - p[1], at[2] - p[2]];
    const l = Math.hypot(...f);
    const fw = { x: f[0] / l, y: f[1] / l, z: f[2] / l };
    let up = { x: 0, y: 0, z: 1 };
    const d = fw.z;
    up = { x: -fw.x * d, y: -fw.y * d, z: 1 - fw.z * d };
    const ul = Math.hypot(up.x, up.y, up.z);
    up = { x: up.x / ul, y: up.y / ul, z: up.z / ul };
    g.render(1, 0, { pos: { x: p[0], y: p[1], z: p[2] }, forward: fw, up, fov });
  }, [pos, at, fov, off]);
  await page.screenshot({ path: `${out}/${k}.png` });
}
await browser.close();
