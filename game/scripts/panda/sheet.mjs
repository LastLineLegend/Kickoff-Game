// Stills of the panda through a scripted run, on one sheet, to look at how he moves.
//   node scripts/panda/sheet.mjs [--out shots/panda/moves] [--view side|front|chase|back34] [--query "&q=high"] [--scenario moves|air|match]
// Needs the dev server (npm run dev) or GAME_URL. Each still is also saved on its own.
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { open, arg } from '../lib.mjs';

const out = arg('out', 'shots/panda/moves');
const viewName = arg('view', 'side');
const scenario = arg('scenario', 'moves');
const W = +arg('width', 640), H = +arg('height', 400);
mkdirSync(out, { recursive: true });

// scenario: the driver's hands by simulation tick (120 a second), and the ticks to take stills at
const SCEN = {
  moves: {
    script: 't<60?{}:t<420?{throttle:1}:t<424?{throttle:1,jump:true}:t<470?{throttle:1}:t<474?{throttle:1,jump:true}:t<560?{throttle:1}:t<760?{throttle:1,steer:1}:t<900?{throttle:-1}:{}',
    at: [40, 110, 200, 400, 436, 452, 486, 520, 640, 720, 860, 980],
  },
  air: {
    script: 't<40?{}:t<160?{throttle:1}:t<166?{throttle:1,jump:true}:t<176?{throttle:1,pitch:1}:t<330?{throttle:1,pitch:t<250?0.9:0,boost:true}:t<420?{pitch:-0.4}:{throttle:1}',
    at: [150, 172, 186, 200, 230, 270, 320, 380, 430, 470, 520, 600],
  },
  // a 2v2 against the computer: kickoff, then whatever happens
  match: {
    script: 't<400?{}:{throttle:1,boost:t%240<90}',
    at: [60, 380, 440, 520, 640, 800, 1000, 1300, 1700, 2200, 2800, 3400],
  },
  dodge: {
    script: 't<40?{}:t<200?{throttle:1}:t<204?{throttle:1,jump:true}:t<216?{throttle:1}:t<220?{throttle:1,jump:true,pitch:-1}:{throttle:1}',
    at: [190, 208, 222, 232, 242, 252, 262, 276, 290, 310, 340, 400],
  },
};
const S = { ...(SCEN[scenario] ?? SCEN.moves) };
if (arg('script', '')) S.script = arg('script', '');
if (arg('at', '')) S.at = String(arg('at', '')).split(',').map(Number);
const { browser, page, errors } = await open({ query: '?manual=1&noui&fantasy=1' + arg('query', ''), width: W, height: H });
await page.evaluate((s) => { window.__game.input.script = new Function('t', 'return (' + s + ')'); }, S.script);
if (arg('eval', '')) await page.evaluate(arg('eval', ''));
let tick = 0;
const files = [];
for (const [i, at] of S.at.entries()) {
  await page.evaluate(([n, view, who]) => {
    const g = window.__game;
    for (let k = 0; k < n; k += 2) g.stepFrames(2);
    if (view === 'chase') return;
    const c = g.world.cars[who] ?? g.player, p = c.body.pos, f = c.forward, r = c.right;
    const cm = 50, P = { x: p.x * cm, y: p.y * cm, z: p.z * cm };
    const fx = f.x, fy = f.y, fl = Math.hypot(fx, fy) || 1;
    const F = { x: fx / fl, y: fy / fl }, R = { x: F.y, y: -F.x };
    const off = view === 'front' ? { a: 330, b: 60, h: 70 } : view === 'back34' ? { a: -260, b: 170, h: 110 } : view === 'top' ? { a: -40, b: 0, h: 420 } : { a: 40, b: 360, h: 60 };
    const pos = { x: P.x + F.x * off.a + R.x * off.b, y: P.y + F.y * off.a + R.y * off.b, z: Math.max(20, P.z + off.h) };
    const aim = { x: P.x - pos.x, y: P.y - pos.y, z: P.z + 45 - pos.z };
    const l = Math.hypot(aim.x, aim.y, aim.z);
    const fw = { x: aim.x / l, y: aim.y / l, z: aim.z / l };
    g.render(1, 0, { pos, forward: fw, up: { x: 0, y: 0, z: 1 }, fov: 62 });
  }, [at - tick, viewName, +arg('who', -1)]);
  tick = at;
  if (arg('log', false)) console.log(at, JSON.stringify(await page.evaluate(() => {
    const g = window.__game, c = g.player, a = g.visuals[c.id].root.userData.panda, r = (x) => Math.round(x * 100) / 100;
    return a ? { v: r(c.forwardSpeed * 0.5), stride: r(a.stride), ground: c.isOnGround, flip: c.isFlipping, z: r(c.body.pos.z * 0.5), spin: r(Math.hypot(c.body.angVel.x, c.body.angVel.y, c.body.angVel.z)), curled: a.curled, reaching: a.reaching, flying: a.flying, tuck: r(a.tuck), fly: r(a.fly), hop: r(a.hop), reach: r(a.reach), crouch: r(a.crouch), centre: r(a.centre), carry: r(a.carry), ahead: r(a.ahead) } : null;
  })));
  const file = `${out}/${scenario}-${viewName}-${String(i).padStart(2, '0')}-t${at}.png`;
  await page.screenshot({ path: file });
  files.push(file);
}
const st = await page.evaluate(() => window.__game.state());
console.log(JSON.stringify(st.car));
if (errors.length) console.log('ERRORS', errors.slice(0, 8));
await browser.close();
// the sheet: python with Pillow, as the other sheet tools here
const py = `
import sys
from PIL import Image, ImageDraw
files = sys.argv[2:]
ims = [Image.open(f).convert('RGB') for f in files]
w, h = ims[0].size
cols = 4
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * w, rows * h))
d = ImageDraw.Draw(sheet)
for i, im in enumerate(ims):
    x, y = (i % cols) * w, (i // cols) * h
    sheet.paste(im, (x, y))
    d.text((x + 6, y + 4), files[i].split('-t')[-1][:-4], fill=(255, 255, 0))
sheet.save(sys.argv[1], quality=88)
`;
writeFileSync(`${out}/_sheet.py`, py);
const sheet = `${out}/${scenario}-${viewName}.jpg`;
execFileSync('python3', [`${out}/_sheet.py`, sheet, ...files]);
console.log('sheet', sheet);
