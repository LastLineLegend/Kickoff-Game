// Checks that the near shadow map only ever moves in whole texels.
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&noaudio&nofx' });
await page.evaluate(() => window.__game.bundle.ready);
const r = await page.evaluate(() => {
  const g = window.__game;
  const sh = g.bundle.sunLight.shadow;
  g.input.script = () => ({ throttle: 1, boost: true, steer: 0.3 });
  const out = [];
  let worst = 0;
  for (let i = 0; i < 60; i++) {
    g.stepFrames(2);
    const cam = sh.getCamera(0);
    const e = cam.matrixWorld.elements;
    const x = [e[0], e[1], e[2]], y = [e[4], e[5], e[6]];
    const p = cam.position;
    const res = sh.mapSize.x * sh.getViewport(0).z;
    const texel = (cam.right - cam.left) / res;
    const fx = (p.x * x[0] + p.y * x[1] + p.z * x[2]) / texel, fy = (p.x * y[0] + p.y * y[1] + p.z * y[2]) / texel;
    worst = Math.max(worst, Math.abs(fx - Math.round(fx)), Math.abs(fy - Math.round(fy)));
    if (i % 20 === 0) out.push({ texelCm: +(texel * 100).toFixed(2), size: +(cam.right - cam.left).toFixed(2), nearDepth: sh.nearDepth, far: [+(sh.getCamera(1).right * 2).toFixed(1), +(sh.getCamera(1).top * 2).toFixed(1)], bias: sh.bias });
  }
  return { worstOffTexel: worst, samples: out, map: [sh.map.width, sh.map.height] };
});
console.log(JSON.stringify(r));
await browser.close();
