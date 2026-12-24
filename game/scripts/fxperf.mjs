// What the effects cost: the same scripted run drawn with and without them, timed per frame with the GPU
// made to finish each one. node scripts/fxperf.mjs [--frames 240] [--bloom]
// The run: a 3 v 3 match with every car boosting, then a goal with its blast.
import { open, arg } from './lib.mjs';
const frames = +arg('frames', 240);
const bloom = arg('bloom', false);

async function measure(query) {
  const { browser, page, errors } = await open({ query: '?manual=1&noui&noaudio&mode=match&team=3' + query, width: +arg('width', 1280), height: +arg('height', 720) });
  try {
    return await page.evaluate(async ([frames, bloom]) => {
      const g = window.__game;
      const gl = g.bundle.renderer.getContext();
      const fx = g.systems.find((s) => s.parts && s.marker);
      if (fx && bloom) {
        const r = g.bundle.renderer;
        const orig = r.render.bind(r);
        let inside = false;
        await fx.setBloom(true);
        r.render = (scene, camera) => {
          if (inside || scene !== g.bundle.scene) return orig(scene, camera);
          inside = true;
          try { if (!fx.render(r, scene, camera)) orig(scene, camera); } finally { inside = false; }
        };
      }
      let cpu = 0, cpuN = 0;
      if (fx) {
        const f = fx.frame.bind(fx);
        fx.frame = (game, dt) => { const t = performance.now(); f(game, dt); cpu += performance.now() - t; cpuN++; };
      }
      // through the countdown, then everyone boosts
      for (let i = 0; i < 680; i += 2) g.stepFrames(2);
      g.botFn = () => ({ throttle: 1, boost: true, steer: 0.15 });
      g.input.script = () => ({ throttle: 1, boost: true });
      for (const c of g.world.cars) c.unlimitedBoost = true;
      for (let i = 0; i < 60; i += 2) g.stepFrames(2);
      cpu = 0; cpuN = 0;
      const times = [];
      const px = new Uint8Array(4);
      for (let i = 0; i < frames; i++) {
        if (i === 60) { g.world.ball.pos = { x: 6, y: 96, z: 5 }; g.world.ball.vel = { x: 0, y: 60, z: 0 }; }
        const t = performance.now();
        g.stepFrames(2);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // waits for the GPU
        times.push(performance.now() - t);
      }
      times.sort((a, b) => a - b);
      const info = g.bundle.renderer.info;
      return { median: +times[frames >> 1].toFixed(2), p90: +times[Math.floor(frames * 0.9)].toFixed(2), fxCpuAvg: cpuN ? +(cpu / cpuN).toFixed(3) : 0, calls: info.render.calls, phase: g.match.phase };
    }, [frames, bloom]);
  } finally {
    if (errors.length) console.log('ERRORS', errors.slice(0, 4));
    await browser.close();
  }
}
setTimeout(() => process.exit(2), 240000);
const off = await measure('&nofx');
const on = await measure('');
console.log(JSON.stringify({ withoutFx: off, withFx: on, addedMedianMs: +(on.median - off.median).toFixed(2), addedP90Ms: +(on.p90 - off.p90).toFixed(2) }));
process.exit(0);
