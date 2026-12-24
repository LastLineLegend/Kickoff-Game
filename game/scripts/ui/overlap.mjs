// Sweeps the ball round the car with ball camera off and checks that the ball arrow never touches the gauge, the
// ball-camera light, the score, the free-play strip or the car, and that no fixed display element sits on the car.
// node scripts/ui/overlap.mjs   (exit code 1 on any overlap)
import { launch } from './harness.mjs';

let fails = 0;
for (const [w, hgt] of [[1280, 720], [1920, 1080], [1024, 640]]) {
  for (const mode of ['match', 'freeplay']) {
    const h = await launch({ width: w, height: hgt, storage: { 'carball.ui.v1': { onboarded: true } } });
    await h.eval((m) => {
      const g = window.__game;
      g.start({ mode: m, teamSize: 1, botSkill: 0.3, unlimitedBoost: true });
      g.input.script = () => ({});
      window.__game.botFn = null;
    }, mode);
    await h.steps(mode === 'match' ? 900 : 120);
    await h.eval(() => { const g = window.__game; g.ballCam = false; g.camInput.ballCam = false; });
    await h.steps(60);
    const res = await h.eval(() => {
      const g = window.__game;
      const cam = g.bundle.camera;
      const V = cam.position.constructor;
      const W = innerWidth, H = innerHeight;
      const p = g.player;
      // the car's box on screen
      const c = p.body.pos, f = p.forward, r = p.right;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      // (lengths in simulation units: the car is about 2.4 long, 1.7 wide and 0.75 high)
      for (const a of [-1, 1]) for (const b of [-1, 1]) for (const z of [0, 1.1]) {
        const sx = c.x + f.x * 1.3 * a + r.x * 0.9 * b, sy = c.y + f.y * 1.3 * a + r.y * 0.9 * b, sz = c.z - 0.35 + z;
        const v = new V(sx * 0.5, sz * 0.5, sy * 0.5).project(cam);
        const px = (v.x * 0.5 + 0.5) * W, py = (0.5 - v.y * 0.5) * H;
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
      }
      const car = { left: x0, right: x1, top: y0, bottom: y1 };
      const rect = (sel) => { const n = document.querySelector(sel); return n && n.classList.contains('on') ? n.getBoundingClientRect() : null; };
      const hit = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const out = [];
      const fixed = { boost: rect('.boost'), ballCam: rect('.bc'), score: rect('.sb'), strip: rect('.strip') };
      for (const [k, v] of Object.entries(fixed)) if (hit(v, car)) out.push(`${k} overlaps the car`);
      let shown = 0, seen = 0;
      for (let ring = 0; ring < 4; ring++) {
        for (let i = 0; i < 72; i++) {
          const a = (i / 72) * Math.PI * 2;
          const d = [14, 40, 90, 160][ring];
          const b = g.world.ball;
          b.pos.x = Math.max(-78, Math.min(78, c.x + Math.cos(a) * d));
          b.pos.y = Math.max(-98, Math.min(98, c.y + Math.sin(a) * d));
          b.pos.z = [2, 12, 30, 38][(i + ring) % 4];
          b.vel.x = b.vel.y = b.vel.z = 0;
          g.ballPrev.pos = { ...b.pos };
          g.ballCur.pos = { ...b.pos };
          g.render(1, 1 / 60);
          const arrow = document.querySelector('.arrow');
          const marker = document.querySelector('.marker');
          seen++;
          if (!arrow.classList.contains('on')) {
            if (marker.classList.contains('on')) shown++;
            continue;
          }
          shown++;
          const ar = arrow.getBoundingClientRect();
          // the arrow is round: test its circle against each box
          const cx = (ar.left + ar.right) / 2, cy = (ar.top + ar.bottom) / 2, rad = 2.5 * Math.min(W / 128, H / 72);
          const near = (q) => { if (!q) return false; const nx = Math.max(q.left, Math.min(cx, q.right)), ny = Math.max(q.top, Math.min(cy, q.bottom)); return Math.hypot(nx - cx, ny - cy) < rad; };
          for (const [k, v] of Object.entries(fixed)) {
            if (k === 'boost' && v) { const bx = (v.left + v.right) / 2, by = (v.top + v.bottom) / 2; if (Math.hypot(bx - cx, by - cy) < v.width / 2 + rad) out.push(`arrow touches boost at ${Math.round(cx)},${Math.round(cy)}`); } else if (near(v)) out.push(`arrow touches ${k} at ${Math.round(cx)},${Math.round(cy)}`);
          }
          if (near(car)) out.push(`arrow touches the car at ${Math.round(cx)},${Math.round(cy)} (car ${Math.round(car.left)},${Math.round(car.top)},${Math.round(car.right)},${Math.round(car.bottom)})`);
          if (cx - rad < 0 || cx + rad > W || cy - rad < 0 || cy + rad > H) out.push(`arrow off screen at ${Math.round(cx)},${Math.round(cy)}`);
        }
      }
      return { out: [...new Set(out)], shown, seen, car };
    });
    console.log(`${w}x${hgt} ${mode}: ${res.seen} ball positions, pointer shown for ${res.shown}, ${res.out.length} overlap(s)`);
    if (res.out.length) {
      fails += res.out.length;
      console.log('  ' + res.out.slice(0, 12).join('\n  '));
    }
    if (h.errors.length) {
      fails++;
      console.log('CONSOLE', h.errors.slice(0, 5));
    }
    await h.close();
  }
}
console.log(fails ? `${fails} overlap(s)` : 'no overlaps');
process.exit(fails ? 1 : 0);
