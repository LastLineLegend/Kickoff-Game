// Many free-camera stills in one browser, for the night gap list: node scripts/nightviews.mjs --out shots/night/ours [--only a,b] [--query "&noui&nobot"]
// Before: GAME_URL=http://127.0.0.1:5581/ node scripts/nightviews.mjs --out shots/night/before
// Positions are simulation centimetres (x across, y goal to goal, z up). Car and ball placed per view.
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';
const out = arg('out', 'shots/night/ours');
mkdirSync(out, { recursive: true });
const only = arg('only', '') ? String(arg('only', '')).split(',') : null;
const W = +arg('width', 1600), H = +arg('height', 900);
// name: [car x, car y, yaw, ball x, ball y, ball z, cam pos, cam at, fov]
const V = {
  wall_chase: [3000, -1200, 1.5708, 3300, 200, 93, [2950, -1700, 150], [3250, 0, 130], 90],
  wall_close: [0, -3000, 1.5708, 0, 0, 93, [3300, -400, 120], [4000, 300, 260], 80],
  wall_up: [0, -3000, 1.5708, 0, 0, 93, [3700, -1200, 500], [3200, 1500, 2000], 95],
  wall_top_down: [0, -3000, 1.5708, 0, 0, 93, [3850, 2600, 1850], [1500, 3800, 0], 95],
  ceiling: [0, -3000, 1.5708, 0, 0, 93, [0, 3700, 1500], [0, 600, 2300], 100],
  goal_front: [300, 3600, 1.5708, -2500, 0, 93, [300, 3330, 117], [300, 3600, 95], 110],
  goal_inside: [0, 4800, 1.5708, 0, 0, 93, [0, 4500, 200], [0, 6000, 250], 100],
  behind_goal: [0, 0, 1.5708, 0, 0, 93, [0, 5500, 400], [0, 0, 100], 100],
  corner: [0, -3000, 1.5708, 0, 0, 93, [2600, 3300, 200], [4000, 4800, 300], 90],
  turf_low: [0, -3000, 1.5708, 0, 0, 93, [1200, -1800, 150], [1200, 0, 0], 70],
  centre_high: [0, -3000, 1.5708, 0, 0, 93, [0, -2600, 1200], [0, 0, 0], 80],
  goal_disc_high: [0, -3000, 1.5708, 0, 0, 93, [2000, 2400, 1300], [0, 4300, 0], 80],
};
const { browser, page, errors } = await open({ query: '?manual=1' + arg('query', '&noui&nobot'), width: W, height: H });
if (arg('eval', '')) await page.evaluate(String(arg('eval', '')));
for (const [name, v] of Object.entries(V)) {
  if (only && !only.includes(name)) continue;
  const [cx, cy, yaw, bx, by, bz, pos, at, fov] = v;
  await page.evaluate(([cx, cy, yaw, bx, by, bz, pos, at, fov]) => {
    const g = window.__game;
    g.world.ball.pos = { x: bx / 50, y: by / 50, z: bz / 50 };
    g.world.ball.vel = { x: 0, y: 0, z: 0 };
    g.world.ball.angVel = { x: 0, y: 0, z: 0 };
    g.player.place(cx, cy, 17, yaw);
    for (let i = 0; i < 6; i += 2) g.stepFrames(2);
    const f = [at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]];
    const l = Math.hypot(...f);
    const fw = { x: f[0] / l, y: f[1] / l, z: f[2] / l };
    let up = Math.abs(fw.z) > 0.999 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
    const d = up.x * fw.x + up.y * fw.y + up.z * fw.z;
    up = { x: up.x - fw.x * d, y: up.y - fw.y * d, z: up.z - fw.z * d };
    const ul = Math.hypot(up.x, up.y, up.z);
    up = { x: up.x / ul, y: up.y / ul, z: up.z / ul };
    g.render(1, 0, { pos: { x: pos[0], y: pos[1], z: pos[2] }, forward: fw, up, fov });
  }, [cx, cy, yaw, bx, by, bz, pos, at, fov]);
  await page.screenshot({ path: `${out}/${name}.png` });
}
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
