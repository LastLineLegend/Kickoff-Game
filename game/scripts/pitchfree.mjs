// A free camera shot of the pitch: node scripts/pitchfree.mjs --out x.png --pos "45,3,0" --look "0,2,0" [--fov 60]
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { open, arg } from './lib.mjs';
const out = arg('out', 'shots/pitch/free.png');
mkdirSync(dirname(out), { recursive: true });
const { browser, page, errors } = await open({ query: '?manual=1&noui&noaudio&nofx' + arg('query', ''), width: +arg('width', 1600), height: +arg('height', 900) });
await page.evaluate(() => window.__game.bundle.ready);
await page.evaluate(([pos, look, fov]) => {
  const g = window.__game;
  for (let i = 0; i < 30; i++) g.stepFrames(2);
  const c = g.bundle.camera;
  c.position.set(...pos);
  c.up.set(0, 1, 0);
  c.lookAt(...look);
  c.fov = fov;
  c.updateProjectionMatrix();
  c.updateMatrixWorld();
  g.bundle.renderer.render(g.bundle.scene, c);
}, [arg('pos', '45,3,0').split(',').map(Number), arg('look', '0,2,0').split(',').map(Number), +arg('fov', 60)]);
await page.screenshot({ path: out });
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
