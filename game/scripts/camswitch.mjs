// node scripts/camswitch.mjs: drive straight at the ball (free play, ball in the middle) and switch the camera twice;
// the car must not jump on screen. Prints the car's place in the view (degrees below the centre, and its distance)
// around each switch, and the biggest change from one frame to the next against plain driving.
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&nobot&noaudio', width: 640, height: 360 });
const out = await page.evaluate(() => {
  const g = window.__game; g.menuOpen = false; g.paused = false;
  g.freeplayReset();
  const car = g.player; const b = g.world.ball.pos;
  car.place(0, -3500, 17, Math.PI / 2); // on the line to the ball, facing it
  g.snapAll?.();
  let t0 = null;
  const sw = [90, 150]; // frames at which the button goes down (two switches)
  g.input.script = (tick) => { if (t0 === null) t0 = tick; const f = (tick - t0) / 2; return { throttle: 1, ballCam: sw.some((s) => f >= s && f < s + 3) }; };
  const rows = [];
  for (let f = 0; f < 220; f++) {
    g.stepFrames(2);
    const v = g.view, p = g.player.body.pos, K = 50; // sim units -> cm (TO_CM)
    const c = { x: p.x * K - v.pos.x, y: p.y * K - v.pos.y, z: p.z * K - v.pos.z };
    const fw = v.forward, up = v.up;
    const side = { x: fw.y * up.z - fw.z * up.y, y: fw.z * up.x - fw.x * up.z, z: fw.x * up.y - fw.y * up.x };
    const dz = c.x * fw.x + c.y * fw.y + c.z * fw.z, dy = c.x * up.x + c.y * up.y + c.z * up.z, dx = c.x * side.x + c.y * side.y + c.z * side.z;
    rows.push({ f, below: Math.atan2(-dy, dz) * 57.3, side: Math.atan2(dx, dz) * 57.3, dist: Math.hypot(c.x, c.y, c.z), ballCam: g.ballCam });
  }
  return rows;
});
const step = (a, b) => Math.hypot(a.below - b.below, a.side - b.side);
const steady = Math.max(...out.slice(40, 88).map((r, i, A) => (i ? step(r, A[i - 1]) : 0)));
for (const s of [90, 150]) {
  const seg = out.slice(s - 2, s + 32);
  const jump = Math.max(...seg.map((r, i, A) => (i ? step(r, A[i - 1]) : 0)));
  const range = Math.max(...seg.map((r) => r.below)) - Math.min(...seg.map((r) => r.below));
  const dr = Math.max(...seg.map((r) => r.dist)) - Math.min(...seg.map((r) => r.dist));
  console.log(`switch at frame ${s} (to ${seg[5].ballCam ? 'ball' : 'car'} cam): biggest frame step ${jump.toFixed(2)} deg (plain driving ${steady.toFixed(2)}), the car moves ${range.toFixed(2)} deg up/down and ${dr.toFixed(0)} cm nearer/farther over 0.5 s`);
  console.log('   below centre every 4 frames:', seg.filter((_, i) => i % 4 === 0).map((r) => r.below.toFixed(1)).join(' '), ' | distance:', seg.filter((_, i) => i % 4 === 0).map((r) => r.dist.toFixed(0)).join(' '));
}
if (errors.length) console.log('console errors:', errors.slice(0, 3).join(' | '));
await browser.close();
