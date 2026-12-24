// A clip of one scripted move, two views side by side: the game's own camera, and one that stays close beside him.
//   node scripts/panda/moves.mjs --name run --script "t<60?{}:{throttle:1}" --ticks 720 [--eval "js"] [--query "&x=1"]
// Writes <out>/<name>.mp4 and <name>-sheet.jpg (the close view, ten frames a second, to check it by eye).
// Needs the dev server (npm run dev) or GAME_URL, ffmpeg, and python with Pillow.
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { open, arg } from '../lib.mjs';

const name = arg('name', 'move'), out = arg('out', '../work/shots/moves'), ticks = +arg('ticks', 600);
const W = 960, H = 540;
const dir = `${homedir()}/Library/Caches/kickoff-panda-moves/${name}`;
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
mkdirSync(out, { recursive: true });
const { browser, page, errors } = await open({ query: '?manual=1&noui&noaudio&q=high&fantasy=1' + arg('query', ''), width: W, height: H });
await page.evaluate((s) => { window.__game.input.script = new Function('t', 'return (' + s + ')'); }, arg('script', '{}'));
if (arg('eval', '')) await page.evaluate(arg('eval', ''));
const lines = [];
for (let i = 0; i < ticks / 2; i++) {
  const n = String(i).padStart(5, '0');
  await page.evaluate(() => window.__game.stepFrames(2));
  await page.screenshot({ path: `${dir}/a${n}.jpg`, type: 'jpeg', quality: 92 });
  const st = await page.evaluate(() => {
    const g = window.__game, c = g.player, p = c.body.pos, v = c.body.vel, cm = 50;
    // beside and a little ahead of where he is going (not where he faces: in a flip that spins), eased so it does not jerk
    const sp = Math.hypot(v.x, v.y), f = c.forward, fl = Math.hypot(f.x, f.y) || 1;
    const want = sp > 2 ? { x: v.x / sp, y: v.y / sp } : { x: f.x / fl, y: f.y / fl };
    const k = (window.__camF ??= { ...want });
    k.x += (want.x - k.x) * 0.12; k.y += (want.y - k.y) * 0.12;
    const l = Math.hypot(k.x, k.y) || 1, F = { x: k.x / l, y: k.y / l }, R = { x: F.y, y: -F.x };
    const P = { x: p.x * cm, y: p.y * cm, z: p.z * cm };
    const pos = { x: P.x + F.x * 190 - R.x * 300, y: P.y + F.y * 190 - R.y * 300, z: Math.max(25, P.z + 55) };
    const aim = { x: P.x - pos.x, y: P.y - pos.y, z: P.z + 40 - pos.z }, al = Math.hypot(aim.x, aim.y, aim.z);
    g.render(1, 0, { pos, forward: { x: aim.x / al, y: aim.y / al, z: aim.z / al }, up: { x: 0, y: 0, z: 1 }, fov: 52 });
    const a = g.visuals[c.id].root.userData.panda;
    return `v ${(c.forwardSpeed * 0.5).toFixed(1)} z ${(p.z * 0.5).toFixed(2)} at ${(p.x * 0.5).toFixed(0)},${(p.y * 0.5).toFixed(0)} ${c.isOnGround ? 'ground' : 'air'}${c.isBoosting ? ' boost' : ''}${c.isFlipping ? ' flip' : ''}${a.flying ? ' flying' : ''}${a.curled ? ' curled' : ''} boost ${c.boost?.toFixed?.(0) ?? ''}`;
  });
  if (i % 30 === 0) lines.push(`${(i / 60).toFixed(1)}s ${st}`);
  await page.screenshot({ path: `${dir}/b${n}.jpg`, type: 'jpeg', quality: 92 });
}
console.log(lines.join('\n'));
if (errors.length) console.log('ERRORS', errors.slice(0, 8));
await browser.close();
execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '60', '-i', `${dir}/a%05d.jpg`, '-framerate', '60', '-i', `${dir}/b%05d.jpg`, '-filter_complex', 'hstack', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '25', '-movflags', '+faststart', `${out}/${name}.mp4`]);
execFileSync('python3', ['-c', `
import sys, glob
from PIL import Image
fs = sorted(glob.glob(sys.argv[1] + '/b*.jpg'))[::6]
cols = 8; rows = (len(fs) + cols - 1) // cols
s = Image.new('RGB', (cols * 240, rows * 135))
for i, f in enumerate(fs): s.paste(Image.open(f).resize((240, 135)), ((i % cols) * 240, (i // cols) * 135))
s.save(sys.argv[2], quality=84)
`, dir, `${out}/${name}-sheet.jpg`]);
console.log(`${out}/${name}.mp4`);
