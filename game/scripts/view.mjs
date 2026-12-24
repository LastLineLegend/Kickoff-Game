// A still from a free camera: node scripts/view.mjs --out shots/x.png --pos "x,y,z" --at "x,y,z" [--fov 90] [--eval "..."] [--query "&car=..."]
// Positions are simulation centimetres (x across, y goal to goal, z up).
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { open, arg } from './lib.mjs';
const out = arg('out', 'shots/view.png');
mkdirSync(dirname(out), { recursive: true });
const pos = arg('pos', '0,0,3000').split(',').map(Number);
const at = arg('at', '0,0,0').split(',').map(Number);
const fov = +arg('fov', 90);
const eval0 = arg('eval', '');
const { browser, page, errors } = await open({ query: '?manual=1' + arg('query', ''), width: +arg('width', 1280), height: +arg('height', 720) });
if (eval0) await page.evaluate(eval0);
await page.evaluate(([pos, at, fov, steps]) => {
  const g = window.__game;
  for (let i = 0; i < steps; i += 2) g.stepFrames(2);
  const f = [at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]];
  const l = Math.hypot(...f);
  const fw = { x: f[0] / l, y: f[1] / l, z: f[2] / l };
  // up: world up made square to the view (or +y when looking straight down)
  let up = Math.abs(fw.z) > 0.999 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
  const d = up.x * fw.x + up.y * fw.y + up.z * fw.z;
  up = { x: up.x - fw.x * d, y: up.y - fw.y * d, z: up.z - fw.z * d };
  const ul = Math.hypot(up.x, up.y, up.z);
  up = { x: up.x / ul, y: up.y / ul, z: up.z / ul };
  g.render(1, 0, { pos: { x: pos[0], y: pos[1], z: pos[2] }, forward: fw, up, fov });
}, [pos, at, fov, +arg('steps', 30)]);
await page.screenshot({ path: out });
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
