// Runs the game on its real-time clock for a few seconds and reports frame rate and console errors.
import { open, arg } from './lib.mjs';
const { browser, page, errors } = await open({ query: (arg('query', '?mode=match&team=3')), width: +arg('width', 1920), height: +arg('height', 1080) });
await page.evaluate(() => { window.__game.input.script = (t) => ({ throttle: 1, boost: (t % 400) < 250, steer: Math.sin(t / 90) * 0.6, jump: (t % 300) < 10 }); });
await page.waitForTimeout(+arg('secs', 8) * 1000);
const r = await page.evaluate(() => { const g = window.__game; const i = g.bundle.renderer.info; return { fps: Math.round(g.fps), calls: i.render.calls, tris: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, phase: g.match.phase, tick: g.world.tick }; });
console.log(JSON.stringify(r));
await page.screenshot({ path: arg('out', 'shots/fps.png') });
console.log(errors.length ? 'ERRORS ' + JSON.stringify(errors.slice(0, 6)) : 'no console errors');
await browser.close();
