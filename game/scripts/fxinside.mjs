// Do particles stay inside the pitch? Sets off a goal, a demolition-sized burst at a wall and a few bounces, then
// follows every live particle on the CPU (the same two legs the shader follows) and counts those that are more
// than 15 cm into a surface at any of a few moments of their lives.
// node scripts/fxinside.mjs   (dev server on 5580 only: it imports the game's own modules)
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ query: '?manual=1&noui&nobot', width: 640, height: 360 });
const out = await page.evaluate(async () => {
  const { arenaDistance } = await import('/src/sim/arena.ts');
  const g = window.__game;
  const fx = g.systems.find((s) => s.parts && s.flames);
  // a goal, a ball into a side wall, a car into a wall
  g.world.ball.pos = { x: 6, y: 96, z: 5 }; g.world.ball.vel = { x: 0, y: 40, z: 0 };
  g.player.body.pos = { x: 70, y: -40, z: 12 }; g.player.body.vel = { x: 30, y: 24, z: 2 };
  for (let i = 0; i < 60; i += 2) g.stepFrames(2);
  const P = fx.parts, d = P.data, S = 36, now = P.time;
  const fly = (p, v, k, grav, t) => {
    const e = Math.exp(-k * t), f = k > 1e-4 ? (1 - e) / k : t, gf = k > 1e-4 ? (t - f) / k : 0.5 * t * t;
    return [[p[0] + v[0] * f, p[1] + v[1] * f - grav * gf, p[2] + v[2] * f], [v[0] * e, v[1] * e - grav * f, v[2] * e]];
  };
  let live = 0, checked = 0, inside = 0, worst = 0, bounced = 0, rested = 0;
  const kinds = {};
  for (let n = 0; n < P.max; n++) {
    const i = n * S, life = d[i + 7], start = d[i + 3];
    if (!(life > 0) || now - start >= life) continue;
    live++;
    const hitT = d[i + 35], rest = d[i + 28], k = d[i + 16], grav = d[i + 17];
    if (hitT > 0) bounced++;
    if (rest > 0) rested++;
    for (let s = 1; s <= 8; s++) {
      const age = (life * s) / 8.001;
      let [p, v] = [[d[i], d[i + 1], d[i + 2]], [d[i + 4], d[i + 5], d[i + 6]]];
      if (hitT > 0 && age > hitT) {
        [p] = fly(p, v, k, grav, hitT);
        v = [d[i + 32], d[i + 33], d[i + 34]];
        [p] = fly(p, v, k, grav, rest > 0 && age >= rest ? rest - hitT : age - hitT);
      } else [p] = fly(p, v, k, grav, age);
      const dist = arenaDistance(p[0] * 2, p[2] * 2, p[1] * 2) * 0.5;
      checked++;
      if (dist < -0.15) { inside++; if (dist < worst) worst = dist; kinds[d[i + 18]] = (kinds[d[i + 18]] || 0) + 1; }
    }
  }
  return { live, bounced, rested, checked, inside, worstMetres: +worst.toFixed(2), insideBySprite: kinds };
});
console.log(JSON.stringify(out));
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
