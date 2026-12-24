// Rough frame cost of the scene per quality tier (headless, so only good for comparing).
//   node scripts/pitchperf.mjs [--width 2560 --height 1440] [--query "&nostadium"]
import { open, arg } from './lib.mjs';

for (const q of ['low', 'medium', 'high']) {
  const { browser, page, errors } = await open({ query: `?manual=1&noui&noaudio&q=${q}` + arg('query', ''), width: +arg('width', 2560), height: +arg('height', 1440) });
  await page.evaluate(() => window.__game.bundle.ready);
  const r = await page.evaluate(() => {
    const g = window.__game;
    g.start({ mode: 'match', teamSize: 3 });
    g.input.script = () => ({ throttle: 1, boost: true, steer: 0.15 });
    const gl = g.bundle.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    for (let i = 0; i < 30; i++) g.stepFrames(2);
    gl.finish();
    const px = new Uint8Array(4);
    const t0 = performance.now();
    const N = 240;
    for (let i = 0; i < N; i++) g.stepFrames(2);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // forces the queue to drain
    const ms = (performance.now() - t0) / N;
    const info = g.bundle.renderer.info;
    return {
      ms: +ms.toFixed(2), calls: info.render.calls, tris: info.render.triangles, programs: info.programs.length, textures: info.memory.textures,
      size: [gl.drawingBufferWidth, gl.drawingBufferHeight], gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?',
    };
  });
  console.log(q, JSON.stringify(r));
  if (errors.length) console.log('ERRORS', errors.slice(0, 4));
  await browser.close();
}
