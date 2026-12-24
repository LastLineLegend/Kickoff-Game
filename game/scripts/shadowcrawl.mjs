// Is the car's sun shadow stable while the car moves? Renders the car at small steps sideways from one camera and
// writes the luma profile across the shadow's edge for each step (the edge should slide smoothly, without jumps or
// sparkle). node scripts/shadowcrawl.mjs [--query "&..."] [--step 0.4] [--n 8]
import { open, arg } from './lib.mjs';
const step = +arg('step', 0.4), n = +arg('n', 8);
const { browser, page } = await open({ query: '?manual=1&noui&nobot' + arg('query', ''), width: 1280, height: 720 });
const rows = [];
for (let i = 0; i < n; i++) {
  const prof = [];
  await page.evaluate(([x]) => {
    const g = window.__game;
    g.world.ball.pos = { x: 0, y: -2500 / 50, z: 93 / 50 };
    g.player.place(-250 + x, -3750, 17, 1.5708);
    g.stepFrames(2);
    const pos = { x: -250, y: -4050, z: 150 }, at = { x: -250, y: -3750, z: 110 };
    const f = [at.x - pos.x, at.y - pos.y, at.z - pos.z], l = Math.hypot(...f);
    const fw = { x: f[0] / l, y: f[1] / l, z: f[2] / l };
    const d = fw.z; let up = { x: -fw.x * d, y: -fw.y * d, z: 1 - fw.z * d }; const ul = Math.hypot(up.x, up.y, up.z);
    up = { x: up.x / ul, y: up.y / ul, z: up.z / ul };
    g.render(1, 0, { pos, forward: fw, up, fov: 100 });
    // read straight back in the same task, before the frame is handed on
    const gl = g.bundle.renderer.getContext();
    const H = gl.drawingBufferHeight, px = new Uint8Array(40 * 10 * 4);
    gl.readPixels(530, H - 510, 40, 10, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const prof = [];
    for (let x = 0; x < 40; x++) { let s = 0; for (let y = 0; y < 10; y++) { const k = (y * 40 + x) * 4; s += 0.2126 * px[k] + 0.7152 * px[k + 1] + 0.0722 * px[k + 2]; } prof.push(Math.round(s / 10)); }
    return prof;
  }, [i * step]).then((p) => { prof.push(...p); });
  rows.push(prof);
  console.log(`${(i * step).toFixed(1)} cm  ${prof.join(' ')}`);
}
await browser.close();
