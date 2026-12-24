// Stills of the stadium from fixed cameras, for before/after pairs.
//   node scripts/stadiumviews.mjs --dir shots/vq/stadium/after [--only chase_mid,wall_close] [--query "&q=low"] [--eval "..."] [--cheer 1]
//   GAME_URL=http://127.0.0.1:5581/ node scripts/stadiumviews.mjs --dir shots/vq/stadium/before
// Positions are simulation centimetres (x across, y goal to goal, z up).
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';

export const VIEWS = {
  chase_mid: { pos: [0, -700, 130], at: [0, 5000, 420], fov: 110 },
  chase_side: { pos: [-1500, -2600, 130], at: [4000, 1500, 600], fov: 110 },
  corner_up: { pos: [3000, 4100, 160], at: [-1200, -1500, 2600], fov: 100 },
  ballcam_high: { pos: [0, -3200, 1750], at: [0, 2500, 250], fov: 100 },
  wall_close: { pos: [3550, 800, 260], at: [4800, 2300, 900], fov: 90 },
  wall_ride: { pos: [3700, -1500, 1250], at: [4900, 600, 1000], fov: 100 },
  goal_blue_out: { pos: [0, -5650, 260], at: [0, 0, 700], fov: 100 },
  goal_orange_out: { pos: [0, 5650, 260], at: [0, 0, 700], fov: 100 },
  goal_orange_front: { pos: [600, 2600, 220], at: [-200, 5200, 620], fov: 90 },
  goal_blue_front: { pos: [-600, -2600, 220], at: [200, -5200, 620], fov: 90 },
  ceiling_down: { pos: [1500, -2000, 1900], at: [5200, 1500, 600], fov: 100 },
  aerial: { pos: [9500, -12500, 8500], at: [0, 0, 600], fov: 60 },
  top_down: { pos: [0, 0, 11000], at: [0, 1, 0], fov: 60 },
  roof_up: { pos: [0, 0, 200], at: [900, 2600, 4000], fov: 110 },
};

const dir = arg('dir', 'shots/vq/stadium/after');
mkdirSync(dir, { recursive: true });
const only = arg('only', '');
const names = only && only !== true ? String(only).split(',') : Object.keys(VIEWS);
const eval0 = arg('eval', '');
const { browser, page, errors } = await open({ query: '?manual=1&noui&nobot' + (arg('query', '') === true ? '' : arg('query', '')), width: +arg('width', 1600), height: +arg('height', 900) });
if (eval0 && eval0 !== true) await page.evaluate(eval0);
// park the player's car and the ball where every view shows them at a known size
await page.evaluate((cheer) => {
  const g = window.__game;
  try { g.player.place(900, 1800, 17, Math.PI / 2); } catch { /* older builds */ }
  for (let i = 0; i < 40; i += 2) g.stepFrames(2);
  if (cheer > 0) {
    for (const s of g.systems ?? []) if (s.constructor && /Crowd/.test(s.constructor.name) && s.onMatchEvent) s.onMatchEvent({ type: 'goal', team: 0 }, g);
    for (let i = 0; i < cheer * 120; i += 2) g.stepFrames(2);
  }
}, +arg('cheer', 0));
for (const name of names) {
  const v = VIEWS[name];
  if (!v) { console.log('no such view', name); continue; }
  await page.evaluate(([pos, at, fov]) => {
    const g = window.__game;
    const f = [at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]];
    const l = Math.hypot(...f);
    const fw = { x: f[0] / l, y: f[1] / l, z: f[2] / l };
    let up = Math.abs(fw.z) > 0.999 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
    const d = up.x * fw.x + up.y * fw.y + up.z * fw.z;
    up = { x: up.x - fw.x * d, y: up.y - fw.y * d, z: up.z - fw.z * d };
    const ul = Math.hypot(up.x, up.y, up.z);
    up = { x: up.x / ul, y: up.y / ul, z: up.z / ul };
    g.render(1, 0, { pos: { x: pos[0], y: pos[1], z: pos[2] }, forward: fw, up, fov });
  }, [v.pos, v.at, v.fov]);
  await page.screenshot({ path: `${dir}/${name}.png` });
}
const info = await page.evaluate(() => {
  const r = window.__game.bundle.renderer.info;
  return { calls: r.render.calls, triangles: r.render.triangles, programs: r.programs?.length };
});
console.log('last view render info', JSON.stringify(info));
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
