// Real-time smoothness: while boosting straight and while turning, how steady is the car on screen from frame to frame?
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?noui&noaudio', width: 1920, height: 1080 });
const r = await page.evaluate(async () => {
  const g = window.__game; g.menuOpen = false; g.paused = false; g.ballCam = false;
  g.player.place(0, -4500, 17, Math.PI / 2);
  const t0 = g.world.tick;
  g.input.script = (t) => { const k = t - t0; return { throttle: 1, boost: k < 480, steer: k > 600 && k < 900 ? 0.5 : 0 }; };
  const T = await import('/node_modules/.vite/deps/three.js').catch(() => null);
  const samples = [];
  await new Promise((res) => {
    let n = 0; let last = performance.now();
    const f = (now) => {
      const cam = g.bundle.camera; const v = g.visuals[0].root.position.clone().project(cam);
      samples.push({ dt: now - last, x: v.x * 960, y: v.y * 540, k: g.world.tick - t0 });
      last = now;
      if (++n < 560) requestAnimationFrame(f); else res();
    };
    requestAnimationFrame(f);
  });
  return samples;
});
const seg = (a, b) => r.filter((s) => s.k >= a && s.k < b);
const stats = (name, s) => {
  const d2y = [], d2x = [];
  for (let i = 2; i < s.length; i++) { d2y.push(s[i].y - 2 * s[i - 1].y + s[i - 2].y); d2x.push(s[i].x - 2 * s[i - 1].x + s[i - 2].x); }
  const rms = (a) => Math.sqrt(a.reduce((p, c) => p + c * c, 0) / Math.max(1, a.length));
  const dts = s.map((q) => q.dt);
  console.log(name, 'frames', s.length, 'frame time avg', (dts.reduce((p, c) => p + c, 0) / dts.length).toFixed(2), 'max', Math.max(...dts).toFixed(1), '| on-screen wobble (px, second difference rms) x', rms(d2x).toFixed(3), 'y', rms(d2y).toFixed(3));
};
stats('boost run   ', seg(60, 470));
stats('top speed   ', seg(480, 600));
stats('turning     ', seg(640, 880));
console.log(errors.length ? 'ERRORS ' + errors.slice(0, 3) : 'no console errors');
await browser.close();
