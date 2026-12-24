// Stills for judging the goals, the wall base and the turf tint, all from one page:
//   node scripts/goalviews.mjs --dir shots/vq/goals/after [--only name,name] [--width 1600 --height 900] [--query "&q=low"]
//   GAME_URL=http://127.0.0.1:5581/ node scripts/goalviews.mjs --dir shots/vq/goals/before
// Positions are simulation centimetres (x across, y goal to goal, z up). `end` = +1 orange goal, -1 blue goal.
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';

const dir = arg('dir', 'shots/vq/goals/after');
mkdirSync(dir, { recursive: true });
const only = arg('only', '') ? String(arg('only', '')).split(',') : null;

const R = 93; // the ball resting on the turf
// ball: short of the line, on it, just over it (centre past the line by its radius and a little)
const SHORT = 4780, ON = 5000, OVER = 5120;
const V = [];
const add = (name, end, pos, at, fov, ball, car) => V.push({ name, end, pos, at, fov, ball, car });
for (const [tag, by] of [['short', SHORT], ['on', ON], ['over', OVER]]) {
  // 30 m out at car height, a little off centre
  add(`out30_${tag}`, 1, [-350, 2000, 130], [100, 5000, 260], 70, [320, by, R], [-650, 3900, 0]);
  // at the post, looking along the line
  add(`post_${tag}`, 1, [1750, 4720, 210], [0, 5080, 170], 70, [320, by, R]);
  // high, as the ball camera sees it from a car in the air
  add(`high_${tag}`, 1, [-900, 3300, 950], [200, 5050, 120], 65, [320, by, R]);
  // from behind the goal, through its back, as when defending
  add(`behind_${tag}`, 1, [420, 6450, 330], [150, 4200, 120], 75, [320, by, R], [-250, 5500, -Math.PI / 2]);
}
// the blue end, the same four with the ball on the line
add('blue_out30_on', -1, [-350, 2000, 130], [100, 5000, 260], 70, [320, ON, R], [-650, 3900, 0]);
add('blue_post_on', -1, [1750, 4720, 210], [0, 5080, 170], 70, [320, ON, R]);
add('blue_high_over', -1, [-900, 3300, 950], [200, 5050, 120], 65, [320, OVER, R]);
add('blue_behind_short', -1, [420, 6450, 330], [150, 4200, 120], 75, [320, SHORT, R], [-250, 5500, -Math.PI / 2]);
// a ball in the air inside the goal, seen from the side through the goal's wall, and from above through its roof
add('side_through', 1, [2300, 5500, 260], [0, 5350, 250], 65, [-200, 5400, 330]);
add('roof_through', 1, [300, 5200, 1500], [0, 5450, 0], 60, [-200, 5400, 200]);
// close on the frame and the line
add('close_post', 1, [1250, 4650, 120], [900, 5100, 200], 60, [500, 5010, R]);
// the wall base: close and far, side wall (halfway line), a corner, the end wall
add("base_side_close", 1, [3300, 900, 150], [4000, 100, 130], 60, [3700, 500, R]);
add('base_side_far', 1, [1200, 800, 220], [4000, -800, 100], 60, [3700, -200, R]);
add('base_corner', 1, [2300, 3300, 200], [3600, 4600, 120], 65, [3250, 4250, R]);
add('base_end', 1, [2600, 3900, 180], [1600, 5000, 120], 65, [2000, 4780, R]);
add('base_blue_end', -1, [2600, 3900, 180], [1600, 5000, 120], 65, [2000, 4780, R]);
// the whole pitch from high up, and the lines at distance
// from inside the goal looking out, from the far end of the pitch, and from 60 m
add('inside_out', 1, [500, 5650, 180], [-200, 4000, 150], 80, [-300, 4700, R], [-500, 5300, -Math.PI / 2]);
add('far100_on', 1, [300, -4400, 140], [0, 5000, 200], 60, [320, ON, R]);
add('mid60_over', 1, [-800, -900, 300], [0, 5000, 200], 60, [320, OVER, R]);
add('air_in_goal', 1, [-1300, 3600, 420], [300, 5300, 300], 60, [450, 5350, 380]);
// the ball on the board (its shade on the enamel), in the sun and in the roof's shade
add('contact_sun', 1, [3150, 1500, 160], [3950, 2050, 160], 60, [3899, 2000, 200]);
add('contact_shade', 1, [3150, -1500, 160], [3950, -2050, 160], 60, [3899, -2000, 200]);
add('contact_blue', -1, [-3150, 2700, 160], [-3950, 3250, 160], 60, [-3899, 3200, 200]);
add('pitch_high', 1, [0, -3600, 1700], [0, 1500, 0], 60, [0, 0, R]);
add('pitch_low', 1, [-2500, -2500, 160], [800, 5000, 200], 75, [0, 0, R]);
add('cove', 1, [0, 0, 300], [3500, 4200, 1900], 75, [0, 0, R]);

// Other helpers' edits reload the page under us: a still that fails is taken again on a fresh page, and stills
// already in the folder are kept (delete the folder to start over).
import { existsSync } from 'node:fs';
const start = async () => {
  const o = await open({ query: '?manual=1&noui&nobot' + arg('query', ''), width: +arg('width', 1600), height: +arg('height', 900) });
  await o.page.evaluate(() => { for (let i = 0; i < 20; i++) window.__game.stepFrames(2); });
  return o;
};
let { browser, page, errors } = await start();
const shoot = async (v) => {
  await page.evaluate((v) => {
    const g = window.__game;
    const e = v.end;
    // the car is placed and settled by the simulation (ball parked at the centre meanwhile); the ball is then
    // put where the still wants it without a step, so a ball over the line does not start a goal
    const b = g.world.ball;
    const zero = { x: 0, y: 0, z: 0 };
    b.pos = { x: 0, y: 0, z: 93 / 50 };
    b.vel = { ...zero };
    b.angVel = { ...zero };
    const c = v.car ?? [3000, -4000, 0];
    g.player.place(c[0], e * c[1], 17, e > 0 ? c[2] : -c[2]);
    g.stepFrames(2);
    g.stepFrames(2);
    const bp = { x: v.ball[0] / 50, y: (e * v.ball[1]) / 50, z: v.ball[2] / 50 };
    g.ballPrev = { pos: bp, quat: g.ballCur.quat };
    g.ballCur = { pos: bp, quat: g.ballCur.quat };
    const pos = { x: v.pos[0], y: e * v.pos[1], z: v.pos[2] };
    const f = [v.at[0] - v.pos[0], e * (v.at[1] - v.pos[1]), v.at[2] - v.pos[2]];
    const l = Math.hypot(...f);
    const fw = { x: f[0] / l, y: f[1] / l, z: f[2] / l };
    let up = { x: 0, y: 0, z: 1 };
    const d = fw.z;
    up = { x: -fw.x * d, y: -fw.y * d, z: 1 - fw.z * d };
    const ul = Math.hypot(up.x, up.y, up.z);
    up = { x: up.x / ul, y: up.y / ul, z: up.z / ul };
    const view = { pos, forward: fw, up, fov: v.fov };
    g.render(1, 0, view);
    g.render(1, 0, view);
  }, v);
  await page.screenshot({ path: `${dir}/${v.name}.png` });
};
for (const v of V) {
  if (only && !only.some((o) => v.name.startsWith(o))) continue;
  if (existsSync(`${dir}/${v.name}.png`)) continue;
  for (let tries = 0; tries < 4; tries++) {
    try {
      await shoot(v);
      break;
    } catch (e) {
      console.log('retaking', v.name, String(e).slice(0, 80));
      await browser.close().catch(() => undefined);
      await new Promise((r) => setTimeout(r, 4000));
      ({ browser, page, errors } = await start());
    }
  }
}
if (errors.length) console.log('ERRORS', errors.slice(0, 5));
await browser.close();
