// Views from the game's own camera (chase cam and ball cam) with the car placed on the turf, a wall or the roof:
// node scripts/nightviews2.mjs --out shots/night/ours [--only a,b]
// Before: GAME_URL=http://127.0.0.1:5581/ node scripts/nightviews2.mjs --out shots/night/before3
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';
const out = arg('out', 'shots/night/ours');
mkdirSync(out, { recursive: true });
const only = arg('only', '') ? String(arg('only', '')).split(',') : null;
// name: [car x, y, z (cm), yaw, roll about the car's forward axis (rad), ball x, y, z (cm), ball cam]
const V = {
  ballcam_goal: [-1500, 3000, 17, 0.6, 0, 400, 4600, 93, true],
  ballcam_mid: [1800, -800, 17, 1.2, 0, 0, 3500, 93, true],
  chase_shade: [-2500, 1500, 17, 1.5708, 0, -2500, 3500, 93, false],
  car_wall: [4030, 0, 300, 1.5708, -1.5708, 0, 2000, 93, false],
  car_wall_high: [4030, -800, 1200, 1.5708, -1.5708, 0, 2000, 93, false],
  car_ceiling: [0, -1000, 1983, 1.5708, Math.PI, 0, 2000, 93, false],
  corner_close: [3000, 4000, 17, 0.785, 0, 0, 0, 93, false],
  kickoff_back: [-250, -3750, 17, 1.5708, 0, 0, 0, 93, true],
  goal_mouth: [0, 4500, 17, 1.5708, 0, 0, 5000, 93, false],
};
const { browser, page, errors } = await open({ query: '?manual=1' + arg('query', '&noui&nobot'), width: 1600, height: 900 });
for (const [name, v] of Object.entries(V)) {
  if (only && !only.includes(name)) continue;
  await page.evaluate((v) => {
    const [x, y, z, yaw, roll, bx, by, bz, bc] = v;
    const g = window.__game;
    g.ballCam = bc;
    g.camInput = { swivelX: 0, swivelY: 0, rearView: false, ballCam: bc };
    g.world.ball.pos = { x: bx / 50, y: by / 50, z: bz / 50 };
    g.world.ball.vel = { x: 0, y: 0, z: 0 };
    g.world.ball.angVel = { x: 0, y: 0, z: 0 };
    const place = () => {
      g.player.place(x, y, z, yaw);
      if (roll) {
        const b = g.player.body, a = b.quat, s = Math.sin(roll / 2), c = Math.cos(roll / 2);
        // a * (s, 0, 0, c): roll about the car's own forward (local x) axis
        b.setRotation({ w: a.w * c - a.x * s, x: a.x * c + a.w * s, y: a.y * c + a.z * s, z: a.z * c - a.y * s });
      }
    };
    // hold the car in place for a second so the camera settles behind it
    for (let i = 0; i < 120; i += 2) { place(); g.world.ball.pos = { x: bx / 50, y: by / 50, z: bz / 50 }; g.world.ball.vel = { x: 0, y: 0, z: 0 }; g.stepFrames(2); }
  }, v);
  await page.screenshot({ path: `${out}/${name}.png` });
}
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
