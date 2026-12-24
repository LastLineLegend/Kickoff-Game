// Projections through our resting car camera (headless, muted): hitbox corners and ball outlines at given car-frame points,
// to read reference stills against. node scripts/mechproj.mjs
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&noui&nobot&noaudio' });
const res = await page.evaluate(() => {
  const g = window.__game;
  const car = g.player;
  car.place(0, -2000, 17, Math.PI / 2);
  g.world.ball.pos = { x: 60, y: 60, z: 2 };
  g.ballCam = false; g.camInput = { swivelX: 0, swivelY: 0, rearView: false, ballCam: false }; g.cam.reset();
  for (let i = 0; i < 12; i++) g.stepFrames(10);
  const cam = g.bundle.camera;
  const V = cam.position.constructor;
  const cp = car.body.pos; // sim units
  const f = car.forward, r = car.right;
  const toScreen = (fx, sx, z) => { // car frame cm: forward, right, absolute height
    const x = cp.x * 50 + f.x * fx + r.x * sx, y = cp.y * 50 + f.y * fx + r.y * sx;
    const v = new V(x * 0.01, z * 0.01, y * 0.01).project(cam);
    return [Math.round((v.x + 1) * 640 * 10) / 10, Math.round((1 - v.y) * 360 * 10) / 10];
  };
  const out = { carz: cp.z * 50, fwd: [f.x, f.y, f.z], cam: [cam.position.x, cam.position.y, cam.position.z], fov: cam.fov, view: g.view };
  const he = [118.01 / 2, 84.2 / 2, 36.16 / 2], off = [13.88, 0, 20.75];
  out.hitbox = {};
  for (const [n, fx, sx, z] of [['rearTopL', -1, -1, 1], ['rearTopR', -1, 1, 1], ['frontTopL', 1, -1, 1], ['rearBotL', -1, -1, -1]]) {
    out.hitbox[n] = toScreen(off[0] + fx * he[0], sx * he[1], cp.z * 50 + off[2] + z * he[2]);
  }
  out.ball = {};
  const R = 92.75;
  for (const [fx, z] of [[30, 168], [30, 148.5], [237, 92.75], [117, 92.75], [237, 113], [0, 148.5]]) {
    const c = toScreen(fx, 0, z);
    const tp = toScreen(fx, 0, z + R); const bt = toScreen(fx, 0, z - R);
    out.ball[fx + ',' + z] = { c, top: tp[1], bottom: bt[1], r: Math.round((bt[1] - tp[1]) / 2 * 10) / 10 };
  }
  return out;
});
console.log(JSON.stringify(res, null, 1));
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
