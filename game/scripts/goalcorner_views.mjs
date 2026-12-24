// Stills of the curve where a goal's back wall meets its roof: node scripts/goalcorner_views.mjs --out shots/night/goalcorner/after
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';
const out = arg('out', 'shots/night/goalcorner/after');
mkdirSync(out, { recursive: true });
// name: [cam pos, cam at, fov, car (x, y, z cm, yaw, pitch-up roll none) or null, ball (x, y, z cm)]
const V = {
  inside_up: [[0, 5100, 150], [0, 5900, 600], 100, null, [0, 0, 93]],
  inside_side: [[700, 5300, 300], [-300, 5750, 540], 95, null, [0, 0, 93]],
  outside_side: [[1800, 5500, 400], [0, 5600, 450], 80, null, [0, 0, 93]],
  from_pitch: [[0, 3300, 117], [0, 3600, 95], 110, null, [200, 5000, 300]],
  ball_in_goal: [[300, 3330, 117], [300, 3600, 95], 110, null, [200, 5600, 93]],
  behind_high: [[0, 6400, 900], [0, 5000, 300], 90, null, [0, 0, 93]],
};
const { browser, page, errors } = await open({ query: '?manual=1' + arg('query', '&noui&nobot&nofx'), width: 1600, height: 900 });
for (const [name, [pos, at, fov, , ball]] of Object.entries(V)) {
  await page.evaluate(([pos, at, fov, ball]) => {
    const g = window.__game;
    g.player.place(1500, 2000, 17, 1.5708);
    g.world.ball.pos = { x: ball[0] / 50, y: ball[1] / 50, z: ball[2] / 50 };
    g.world.ball.vel = { x: 0, y: 0, z: 0 };
    g.stepFrames(2);
    g.world.ball.pos = { x: ball[0] / 50, y: ball[1] / 50, z: ball[2] / 50 };
    const f = [at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]];
    const l = Math.hypot(...f);
    const fw = { x: f[0] / l, y: f[1] / l, z: f[2] / l };
    const d = fw.z;
    let up = { x: -fw.x * d, y: -fw.y * d, z: 1 - fw.z * d };
    const ul = Math.hypot(up.x, up.y, up.z);
    up = { x: up.x / ul, y: up.y / ul, z: up.z / ul };
    g.render(1, 0, { pos: { x: pos[0], y: pos[1], z: pos[2] }, forward: fw, up, fov });
  }, [pos, at, fov, ball]);
  await page.screenshot({ path: `${out}/${name}.png` });
}
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
