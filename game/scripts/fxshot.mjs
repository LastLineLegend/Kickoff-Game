// Effects captures: one run, several stills.
// node scripts/fxshot.mjs --name boost --steps 300 --at 60,120,300 --script "t<300?{throttle:1,boost:true}:{}"
//   [--eval "js run first"] [--query "&mode=match"] [--side "x,y,z"] (camera offset from the car in metres, looking at it)
//   [--fixed "x,y,z,tx,ty,tz"] (a fixed camera and target, metres, render axes) [--fov 40] [--bloom]
//   [--after "js run before each still"] [--perf] (prints the average CPU time of the effects' frame())
// Stills land in shots/fx/<name>_<step>.png. The dev server reloads the page when anyone edits a file, so a
// run that is interrupted that way is simply started again.
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';
const name = arg('name', 'fx');
const steps = +arg('steps', 240);
const at = String(arg('at', String(steps))).split(',').map(Number);
const script = arg('script', '');
const side = arg('side', '');
const fixed = arg('fixed', '');
const fov = +arg('fov', 0);
mkdirSync('shots/fx', { recursive: true });

async function run() {
  const { browser, page, errors } = await open({ query: '?manual=1' + arg('query', ''), width: +arg('width', 1280), height: +arg('height', 720) });
  try {
    if (arg('eval', '')) await page.evaluate(arg('eval', ''));
    if (script) await page.evaluate((s) => { const g = window.__game; const t0 = g.world.tick; const f = new Function('t', 'return (' + s + ')'); g.input.script = (tick) => f(tick - t0); }, script);
    if (side || fixed) {
      await page.evaluate(([side, fixed, fov]) => {
        const g = window.__game;
        g.systems.unshift({
          frame(game) {
            const cam = game.bundle.camera;
            if (fixed) {
              const [x, y, z, tx, ty, tz] = fixed.split(',').map(Number);
              cam.position.set(x, y, z);
              cam.up.set(0, 1, 0);
              cam.lookAt(tx, ty, tz);
            } else {
              const [x, y, z] = side.split(',').map(Number);
              const r = game.visuals[game.player.id].root;
              cam.position.set(r.position.x + x, r.position.y + y, r.position.z + z);
              cam.up.set(0, 1, 0);
              cam.lookAt(r.position.x, r.position.y + 0.2, r.position.z);
            }
            if (fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
            cam.updateMatrixWorld();
          },
        });
      }, [side, fixed, fov]);
    }
    if (arg('bloom', false)) await page.evaluate(async () => {
      // stands in for the change the game loop needs: draw through the effects' render() when it says yes
      const g = window.__game;
      const fx = g.systems.find((s) => s.parts && s.flames);
      const r = g.bundle.renderer;
      const orig = r.render.bind(r);
      let inside = false;
      await fx.setBloom(true);
      r.render = (scene, camera) => {
        if (inside || scene !== g.bundle.scene) return orig(scene, camera);
        inside = true;
        try { if (!fx.render(r, scene, camera)) orig(scene, camera); } finally { inside = false; }
      };
    });
    if (arg('perf', false)) await page.evaluate(() => {
      const g = window.__game;
      const fx = g.systems.find((s) => s.parts && s.flames);
      const f = fx.frame.bind(fx);
      window.__fxPerf = { ms: 0, n: 0, max: 0 };
      fx.frame = (game, dt) => { const t = performance.now(); f(game, dt); const d = performance.now() - t; const p = window.__fxPerf; p.ms += d; p.n++; if (d > p.max) p.max = d; };
    });
    const after = arg('after', '');
    let done = 0;
    const t0 = Date.now();
    for (const n of at) {
      await page.evaluate(([from, to]) => { for (let i = from; i < to; i += 2) window.__game.stepFrames(2); }, [done, n]);
      done = n;
      if (after) await page.evaluate(after);
      await page.screenshot({ path: `shots/fx/${name}_${String(n).padStart(4, '0')}.png` });
    }
    const st = await page.evaluate(() => window.__game.state());
    const perf = await page.evaluate(() => window.__fxPerf ? { avgMs: +(window.__fxPerf.ms / window.__fxPerf.n).toFixed(4), maxMs: +window.__fxPerf.max.toFixed(3), frames: window.__fxPerf.n } : undefined);
    console.log(JSON.stringify({ ms: Date.now() - t0, tick: st.tick, car: st.car.pos, speed: st.car.speed, ball: st.ball.pos, match: st.match, perf }));
    if (arg('print', '')) console.log(JSON.stringify(await page.evaluate(arg('print', ''))));
    if (errors.length) console.log('ERRORS', errors.slice(0, 8));
  } finally {
    await browser.close();
  }
}

// never linger: a run that stalls is given up on, and the script always ends by itself
const limit = +arg('limit', 100) * 1000;
setTimeout(() => { console.log('gave up after', limit * 3 / 1000, 's'); process.exit(2); }, limit * 3);
for (let attempt = 1; ; attempt++) {
  try {
    await Promise.race([run(), new Promise((_, no) => setTimeout(() => no(new Error('stalled')), limit))]);
    break;
  } catch (e) {
    if (attempt >= 3) { console.log('failed: ' + String(e.message).split('\n')[0]); process.exit(1); }
    console.log('interrupted (' + String(e.message).split('\n')[0] + '), again');
  }
}
process.exit(0);
