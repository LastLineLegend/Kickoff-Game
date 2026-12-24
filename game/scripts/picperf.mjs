// What each part of the picture costs: a 3v3 match, drawn with a part switched off, timing draws to GPU finish.
//   node scripts/picperf.mjs [--width 1920 --height 1080] [--variants "label=&query;label=&query"]
// (vsync cannot be turned off headless, so frames per second say nothing here; the draw is timed directly)
import { open, arg } from './lib.mjs';
const width = +arg('width', 1920), height = +arg('height', 1080);
const variants = (arg('variants', 'high=;no contact shade=&noao;no haze=&nohaze;no finishing pass=&nobloom;medium=&q=medium;low=&q=low')).split(';').map((v) => { const i = v.indexOf('='); return [v.slice(0, i), v.slice(i + 1)]; });
for (const [label, q] of variants) {
  const { browser, page, errors } = await open({ query: '?manual=1&mode=match&team=3&noui' + q, width, height });
  const r = await page.evaluate(async () => {
    const g = window.__game;
    for (let i = 0; i < 300; i++) g.stepFrames(2);
    const gl = g.bundle.renderer.getContext();
    // 40 draws of the same frame, then wait for the GPU: the time per draw, over 9 rounds
    const t = [];
    for (let i = 0; i < 9; i++) {
      g.stepFrames(2);
      gl.finish();
      const a = performance.now();
      for (let k = 0; k < 40; k++) g.render(1, 1 / 60);
      gl.finish();
      t.push((performance.now() - a) / 40);
    }
    t.sort((x, y) => x - y);
    const info = g.bundle.renderer.info;
    return { median: +t[4].toFixed(2), p90: +t[7].toFixed(2), calls: info.render.calls, tris: info.render.triangles, programs: info.programs.length };
  });
  console.log(`${label.padEnd(22)} draw ${r.median} ms (p90 ${r.p90})  ${r.calls} calls  ${r.tris} triangles  ${r.programs} programs${errors.length ? '  ERRORS ' + errors.slice(0, 2).join(' | ') : ''}`);
  await browser.close();
}
