// Tries light settings on one loaded page and reads boxes of the picture back, so the numbers compare like with like.
//   node scripts/pictune.mjs --sets "env=0.46,exposure=1.25;env=0.9,exposure=1.08" [--query "&..."]
// Settings: env (sky light), exposure, shade (sun taken by the roof's shadow), skyshade, sun.
import { open, arg } from './lib.mjs';
const P = (x, y, yaw, bx, by) => `const g=window.__game; g.world.ball.pos={x:${bx}/50,y:${by}/50,z:93/50}; g.world.ball.vel={x:0,y:0,z:0}; g.world.ball.angVel={x:0,y:0,z:0}; g.player.place(${x},${y},17,${yaw});`;
// boxes are x0,y0,x1,y1 in a 1600x900 picture
const CAMS = [
  { name: 'shadow', eval: P(2000, 0, 3.1416, 1700, 300), pos: [2260, 80, 120], at: [2000, 0, 25], fov: 50, boxes: { 'near sunlit turf': [1250, 450, 1450, 550], 'car shadow': [650, 760, 850, 860] } },
  { name: 'shadeside', eval: P(-2600, 0, 3.1416, -2900, 300), pos: [-2340, 80, 120], at: [-2600, 0, 25], fov: 50, boxes: { 'roof shade turf': [1250, 450, 1450, 550] } },
  { name: '04', eval: P(2000, 0, 0, 0, 0), pos: [1730, 0, 117], at: [2000, 0, 95], fov: 110, boxes: { '04 mid turf': [200, 700, 600, 850], '04 wall panel': [900, 385, 1000, 400] } },
  { name: '01', eval: P(2600, -1500, 1.5708, 0, 0), pos: [2600, -1770, 117], at: [2600, -1500, 95], fov: 110, boxes: { '01 near turf': [200, 700, 600, 850], '01 far turf': [900, 440, 1100, 470] } },
];
const sets = arg('sets', 'env=0.46,exposure=1.25').split(';').map((s) => Object.fromEntries(s.split(',').map((kv) => { const [k, v] = kv.split('='); return [k, +v]; })));
const { browser, page } = await open({ query: '?manual=1&noui&nobot' + arg('query', ''), width: 1600, height: 900 });
const rows = {};
for (const cam of CAMS) {
  await page.evaluate(cam.eval);
  await page.evaluate(() => { const g = window.__game; for (let i = 0; i < 4; i += 2) g.stepFrames(2); });
  for (let si = 0; si < sets.length; si++) {
    const r = await page.evaluate(([cam, set]) => {
      const g = window.__game, B = g.bundle;
      if (set.env !== undefined) B.scene.environmentIntensity = set.env;
      if (set.exposure !== undefined) B.renderer.toneMappingExposure = set.exposure;
      if (set.shade !== undefined) B.sunMask.uniforms.uSunShade.value = set.shade;
      if (set.skyshade !== undefined) B.sunMask.uniforms.uSkyShade.value = set.skyshade;
      if (set.sun !== undefined) B.sun.intensity = set.sun;
      const { pos, at, fov } = cam;
      const f = [at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]];
      const l = Math.hypot(...f);
      const fw = { x: f[0] / l, y: f[1] / l, z: f[2] / l };
      let up = { x: 0, y: 0, z: 1 };
      const d = fw.z;
      up = { x: -fw.x * d, y: -fw.y * d, z: 1 - fw.z * d };
      const ul = Math.hypot(up.x, up.y, up.z);
      up = { x: up.x / ul, y: up.y / ul, z: up.z / ul };
      g.render(1, 0, { pos: { x: pos[0], y: pos[1], z: pos[2] }, forward: fw, up, fov });
      const gl = B.renderer.getContext();
      const out = {};
      for (const [name, b] of Object.entries(cam.boxes)) {
        const w = b[2] - b[0], h = b[3] - b[1];
        const px = new Uint8Array(w * h * 4);
        gl.readPixels(b[0], gl.drawingBufferHeight - b[3], w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let R = 0, G = 0, Bl = 0;
        for (let i = 0; i < px.length; i += 4) { R += px[i]; G += px[i + 1]; Bl += px[i + 2]; }
        const n = w * h;
        out[name] = [R / n, G / n, Bl / n];
      }
      return out;
    }, [cam, sets[si]]);
    for (const [name, c] of Object.entries(r)) (rows[name] ??= [])[si] = c;
  }
}
await browser.close();
console.log('sets: ' + sets.map((s, i) => `[${i}] ` + Object.entries(s).map(([k, v]) => k + ' ' + v).join(' ')).join('   '));
for (const [name, cols] of Object.entries(rows)) {
  console.log(name.padEnd(18) + cols.map((c) => `${c.map((v) => String(Math.round(v)).padStart(3)).join(' ')} (${((0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255).toFixed(2)})`).join('   '));
}
