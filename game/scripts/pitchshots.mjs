// The pitch helper's fixed set of views, all from one headless page.
//   node scripts/pitchshots.mjs --dir shots/pitch/before [--only kickoff,wall_up] [--query "&q=low"] [--width 1280 --height 720]
import { mkdirSync } from 'node:fs';
import { open, arg } from './lib.mjs';

const dir = arg('dir', 'shots/pitch/tmp');
const only = arg('only', '');
const extra = arg('query', '');
const iso = arg('full', false) ? '' : '&noui&noaudio&nofx';
mkdirSync(dir, { recursive: true });

const PI = Math.PI;
// place: [x cm, y cm, z cm, yaw]; yaw 0 faces +x, PI/2 faces +y (the orange goal)
const VIEWS = [
  { name: 'kickoff', steps: 90 },
  { name: 'mid_speed', steps: 300, script: 't<300?{throttle:1,boost:true}:{}' },
  { name: 'centre_circle', place: [0, -1400, 17, PI / 2], steps: 60 },
  { name: 'wall_near', place: [3000, 0, 17, 0], steps: 60 },
  { name: 'wall_up', place: [3000, 0, 17, 0], steps: 150, script: '{throttle:1,boost:true}' },
  { name: 'wall_along', place: [3600, -2500, 17, PI / 2], steps: 60 },
  { name: 'goal_blue_front', place: [300, -3300, 17, -PI / 2], steps: 60 },
  { name: 'goal_blue_inside', place: [0, -5150, 17, -PI / 2], steps: 60 },
  { name: 'goal_blue_out', place: [200, -5600, 17, PI / 2], steps: 60 },
  { name: 'goal_orange_front', place: [-300, 3300, 17, PI / 2], steps: 60 },
  { name: 'goal_orange_inside', place: [0, 5150, 17, PI / 2], steps: 60 },
  { name: 'goal_orange_side', place: [1900, 4300, 17, PI * 0.8], steps: 60 },
  { name: 'corner', place: [2300, 3300, 17, PI / 4], steps: 60 },
  { name: 'air_down', place: [-1200, -2200, 1500, PI / 3], steps: 24, script: '{ballCam:true}', ballCam: true },
  { name: 'air_ceiling', place: [0, -1500, 1700, PI / 2], steps: 20, script: '{pitch:-0.2}' },
  { name: 'ballcam_side', place: [2500, -1500, 17, PI], steps: 90, script: '{ballCam:true}', ballCam: true },
  { name: 'ballcam_far', place: [-1500, -4300, 17, PI / 2], steps: 90, script: '{ballCam:true}', ballCam: true },
  { name: 'far_end_shadow', place: [1500, 4000, 17, PI * 0.75], steps: 60, ball: [800, 4300, 93] },
  { name: 'near_end_shadow', place: [-2500, -4200, 17, -PI * 0.25], steps: 60, ball: [-1800, -4500, 93] },
  { name: 'low_grass', place: [-800, 900, 17, PI * 0.3], steps: 60 },
  { name: 'ramp_close', place: [3640, -600, 45, PI / 2], steps: 40 },
  { name: 'ramp_side', place: [3300, 1200, 17, PI * 0.2], steps: 60 },
  { name: 'match3_kickoff', match: 3, steps: 40 },
  { name: 'match3_play', match: 3, steps: 900, script: 't<700?{throttle:1,boost:t<200}:{throttle:1,steer:0.4}' },
];

const { browser, page, errors } = await open({ query: '?manual=1' + iso + extra, width: +arg('width', 1280), height: +arg('height', 720) });
await page.evaluate(() => window.__game.bundle.ready);
const list = only ? VIEWS.filter((v) => only.split(',').includes(v.name)) : VIEWS;
for (const v of list) {
  await page.evaluate((v) => {
    const g = window.__game;
    g.input.script = null;
    g.start(v.match ? { mode: 'match', teamSize: v.match } : { mode: 'freeplay', teamSize: 1 });
    g.ballCam = !!v.ballCam;
    if (v.place) g.player.place(...v.place);
    if (v.ball) {
      const b = g.world.ball;
      b.pos.x = v.ball[0] / 50; b.pos.y = v.ball[1] / 50; b.pos.z = v.ball[2] / 50;
    }
    g.cam.reset();
    const f = new Function('t', 'return (' + (v.script || '{}') + ')');
    const t0 = g.world.tick;
    g.input.script = (tick) => f(tick - t0);
    for (let i = 0; i < v.steps; i += 2) g.stepFrames(2);
  }, v);
  await page.screenshot({ path: `${dir}/${v.name}.png` });
}
if (errors.length) console.log('ERRORS', errors.slice(0, 8));
console.log('done', list.length, 'views ->', dir);
await browser.close();
