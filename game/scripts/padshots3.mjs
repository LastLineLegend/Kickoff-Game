// Third pass pad stills (copy of padshots.mjs with the vq3 cameras). Stills of the boost pads from set cameras, one browser for the lot (run one at a time):
//   node scripts/padshots.mjs --dir shots/vq2/pads/after [--only name,name] [--states ready,dead] [--query "&nobloom"]
//   GAME_URL=http://127.0.0.1:5581/ node scripts/padshots.mjs --dir shots/vq2/pads/before
// Positions are simulation centimetres. A state puts every pad into: ready | taken | dead | charge:<0-1> | back
// ("taken" is the instant of the burst, "dead" a moment later). The car is parked beside the pad in the "car" views.
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';
const dir = arg('dir', 'shots/vq2/pads/after');
const only = arg('only', '');
mkdirSync(dir, { recursive: true });
const chase = (px, py, dist, dirx = 0, diry = -1) => ({ pos: [px + dirx * dist * 100, py + diry * dist * 100, 117], at: [px, py, 60], fov: 110 });
const VIEWS = {
  // the vqref cameras (01, 03, 04) with the car where vqref.sh parks it
  vq01: { pos: [2600, -1770, 117], at: [2600, -1500, 95], fov: 110, car: [2600, -1500, Math.PI / 2] },
  vq03: { pos: [3900, -1500, 900], at: [0, 600, 0], fov: 100, car: [0, -3000, Math.PI / 2] },
  vq04: { pos: [1730, 0, 117], at: [2000, 0, 95], fov: 110, car: [2000, 0, 0] },
  // low by the side wall looking up the pitch (like blendi's newest still of ours)
  low_wall: { pos: [3550, -3200, 50], at: [2000, 4000, 130], fov: 90 },
  // like reference stills 07 to 10
  ref07_small: { pos: [-220, -1256, 90], at: [0, -1000, 10], fov: 50 },
  ref08_small_car: { pos: [-60, -1420, 230], at: [70, -1000, 20], fov: 60, car: [150, -1000, Math.PI / 2] },
  ref09_big: { pos: [3040, -330, 75], at: [3500, 0, 55], fov: 50 },
  ref10_big_car: { pos: [3300, -540, 250], at: [3400, 0, 25], fov: 64, car: [3225, 70, Math.PI / 2] },
  big_close: { pos: [3250, -260, 150], at: [3500, 0, 45], fov: 45 },
  small_close: { pos: [-130, -1170, 95], at: [0, -1000, 8], fov: 45 },
  small_5m: chase(0, -1000, 5),
  small_20m: chase(0, -1000, 20),
  big_20m: chase(3000, 4000, 20, -0.6, -0.8),
};
const STATES = (arg('states', 'ready')).split(',');
const { browser, page, errors } = await open({ query: '?manual=1&noui&nobot' + arg('query', ''), width: +arg('width', 1600), height: +arg('height', 900) });
for (const state of STATES) {
  await page.evaluate((state) => {
    const g = window.__game;
    const fx = g.systems.find((s) => s.pads);
    const [kind, v] = state.split(':');
    const hold = (f) => g.world.pads.forEach((p) => { p.cooldown = (p.big ? 10 : 4) * (1 - f); p.active = false; });
    g.player.place(0, -4600, 17, Math.PI / 2);
    g.world.ball.pos = { x: 0, y: 0, z: 93 / 50 };
    g.world.ball.vel = { x: 0, y: 0, z: 0 };
    if (kind === 'ready') {
      g.world.pads.forEach((p) => { p.cooldown = 0; p.active = true; });
      for (let i = 0; i < 60; i += 2) g.stepFrames(2);
    } else if (kind === 'taken' || kind === 'dead') {
      g.world.pads.forEach((p, i) => { p.cooldown = p.big ? 10 : 4; p.active = false; if (fx) fx.onWorldEvent({ type: 'pad', car: 0, pad: i, big: p.big }, g); });
      for (let i = 0; i < (kind === 'taken' ? 10 : 90); i += 2) { if (kind === 'dead') hold(0.02); g.stepFrames(2); }
    } else if (kind === 'charge') {
      for (let i = 0; i < 44; i += 2) { hold(+v); g.stepFrames(2); }
    } else if (kind === 'back') {
      g.world.pads.forEach((p) => { p.cooldown = 4 / 120; p.active = false; });
      for (let i = 0; i < 16; i += 2) g.stepFrames(2);
    }
  }, state);
  for (const [name, v] of Object.entries(VIEWS)) {
    if (only && !only.split(',').includes(name)) continue;
    await page.evaluate(([pos, at, fov, car]) => {
      const g = window.__game;
      // park the car where the view wants it, without letting the pads' clocks move
      const keep = g.world.pads.map((p) => [p.cooldown, p.active]);
      if (car) g.player.place(car[0], car[1], 17, car[2]); else g.player.place(0, -4600, 17, Math.PI / 2);
      g.stepFrames(2);
      g.stepFrames(2);
      g.world.pads.forEach((p, i) => { p.cooldown = keep[i][0]; p.active = keep[i][1]; });
      const f = [at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]];
      const l = Math.hypot(...f);
      const fw = { x: f[0] / l, y: f[1] / l, z: f[2] / l };
      let up = Math.abs(fw.z) > 0.999 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
      const d = up.x * fw.x + up.y * fw.y + up.z * fw.z;
      up = { x: up.x - fw.x * d, y: up.y - fw.y * d, z: up.z - fw.z * d };
      const ul = Math.hypot(up.x, up.y, up.z);
      up = { x: up.x / ul, y: up.y / ul, z: up.z / ul };
      g.render(1, 0, { pos: { x: pos[0], y: pos[1], z: pos[2] }, forward: fw, up, fov });
    }, [v.pos, v.at, v.fov, v.car ?? null]);
    await page.screenshot({ path: `${dir}/${name}_${state.replace(':', '')}.png` });
  }
}
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
