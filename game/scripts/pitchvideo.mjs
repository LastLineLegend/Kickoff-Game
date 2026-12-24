// Checks that bundle.applyVideo changes tier, resolution and keeps a camera view offset through resize.
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&noaudio&nofx' });
await page.evaluate(() => window.__game.bundle.ready);
const r = await page.evaluate(() => {
  const g = window.__game, b = g.bundle, gl = b.renderer.getContext();
  const snap = () => ({ q: b.quality, buf: [gl.drawingBufferWidth, gl.drawingBufferHeight], shadow: b.sunLight.shadow.mapSize.x, view: b.camera.view && b.camera.view.enabled ? b.camera.view.offsetX : null, programs: b.renderer.info.programs.length });
  const out = [];
  g.stepFrames(2); out.push(snap());
  b.camera.setViewOffset(1280, 720, 100, 0, 1280, 720);
  for (const v of [{ quality: 'low', pixelRatioCap: 2, resolutionScale: 0.5 }, { quality: 'medium', pixelRatioCap: 2, resolutionScale: 0.75 }, { quality: 'high', pixelRatioCap: 2, resolutionScale: 1 }]) {
    Object.assign(g.settings.video, v);
    b.applyVideo(g.settings.video);
    window.dispatchEvent(new Event('resize'));
    g.stepFrames(2); out.push(snap());
  }
  return out;
});
console.log(JSON.stringify(r));
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
