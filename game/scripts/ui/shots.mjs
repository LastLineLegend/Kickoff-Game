// Captures every interface screen and state and runs the layout check on each.
// node scripts/ui/shots.mjs [--size 1280x720] [--only title,pause] [--dir shots/ui]
// Exits with code 1 when any layout problem or console error was found.
import { mkdirSync } from 'node:fs';
import { arg } from '../lib.mjs';
import { launch, LAYOUT_CHECK } from './harness.mjs';

const sizes = String(arg('size', '1280x720,1920x1080,1024x640')).split(',').map((s) => s.split('x').map(Number));
const only = arg('only', '') ? String(arg('only', '')).split(',') : null;
const dir = String(arg('dir', 'shots/ui'));
const DONE = { 'carball.ui.v1': { onboarded: true, teamSize: 2, bot: 1, unlimited: true } };
let problems = 0;

const SCENES = {
  // ---- menus (keyboard driven) ----
  async menus(h, shot) {
    await h.frames(60);
    await shot('title');
    await h.key('Enter');
    await shot('play-match');
    await h.key('Escape');
    await h.key('ArrowDown');
    await h.key('Enter');
    await shot('free-play');
    await h.key('Escape');
    await h.key('ArrowDown');
    await h.key('Enter');
    await h.frames(30);
    await shot('settings-camera');
    await h.key('ArrowDown');
    await h.key('ArrowDown');
    await shot('settings-camera-slider');
    await h.key('KeyE');
    await h.key('ArrowDown');
    await shot('settings-controls');
    await h.key('KeyE');
    await shot('settings-audio');
    await h.key('KeyE');
    await h.key('ArrowDown');
    await shot('settings-video');
    await h.key('Escape');
    await h.key('ArrowDown');
    await h.key('Enter');
    await shot('controls-keyboard');
    await h.padOn();
    await h.press('up');
    await shot('controls-pad');
    await h.press('circle');
    await h.frames(20);
    await shot('title-pad');
    await h.press('down');
    await h.press('down');
    await h.press('cross');
    await h.page.waitForFunction(() => !!document.querySelector('.cr-item'), null, { timeout: 10000 });
    await h.frames(4);
    await shot('credits');
    await h.hold('down', true);
    await h.frames(70);
    await h.hold('down', false);
    await h.frames(2);
    await shot('credits-scrolled');
  },
  // ---- first run and the tutorial ----
  async tutorial(h, shot) {
    await h.frames(20);
    await h.key('Enter');
    await h.key('ArrowDown', 1);
    await h.key('ArrowDown', 1);
    await h.key('ArrowDown', 1);
    await h.key('Enter');
    await shot('first-run');
    await h.key('Enter');
    await h.frames(20);
    await shot('tutorial-drive');
    await h.eval(() => { window.__game.input.script = (t) => ({ throttle: 1 }); });
    await h.frames(80);
    await shot('tutorial-drive-done');
    await h.frames(40);
    await h.eval(() => { window.__game.input.script = (t) => ({ throttle: 1, boost: true }); });
    await h.frames(80);
    await h.eval(() => { let n = 0; window.__game.input.script = () => ({ jump: n++ < 20 }); });
    await h.frames(160);
    await shot('tutorial-double-jump');
    await h.padOn();
    await h.press('up');
    await h.eval(() => { let n = 0; window.__game.input.script = () => { n++; return { jump: n < 12 || (n > 30 && n < 40) }; }; });
    await h.frames(160);
    await shot('tutorial-dodge-pad');
    await h.eval(() => { window.__game.input.script = null; });
    await h.press('options');
    await shot('tutorial-pause');
  },
  // ---- free play display ----
  async freeplay(h, shot) {
    await h.eval(() => { const g = window.__game; g.start({ mode: 'freeplay', unlimitedBoost: true }); g.input.script = (t) => (t < 200 ? { throttle: 1, boost: true, ballCam: t === 2 } : {}); });
    await h.steps(200);
    await shot('hud-freeplay');
    // the same strip with the pad's symbols (L1 only rolls the car on the ground)
    await h.padOn();
    await h.press('l1');
    await shot('hud-freeplay-pad');
    // ball camera off: the ball ahead and far, then behind (arrow at the edge)
    await h.eval(() => { const g = window.__game; g.start({ mode: 'freeplay', unlimitedBoost: false }); g.ballCam = false; g.camInput.ballCam = false; g.player.boost = 64; g.input.script = () => ({}); });
    await h.eval(() => { const g = window.__game; g.settings.camera.ballCamToggle = true; const p = g.player.body; p.pos.y = -80; g.world.ball.pos.x = 30; });
    await h.steps(120);
    await shot('ball-marker-far');
    await h.eval(() => { const g = window.__game; const b = g.world.ball; b.pos.x = 70; b.pos.y = -70; b.pos.z = 30; b.vel.z = 0; g.player.boost = 14; });
    await h.steps(4);
    await shot('ball-arrow-right');
    await h.eval(() => { const g = window.__game; const b = g.world.ball; b.pos.x = -6; b.pos.y = -95; b.pos.z = 2; g.player.boost = 0; });
    await h.steps(4);
    await shot('ball-arrow-behind');
    await h.eval(() => { const g = window.__game; g.input.script = null; });
    await h.key('Escape');
    await shot('pause-freeplay');
  },
  // ---- match display ----
  async match(h, shot) {
    const start = () => h.eval(() => { const g = window.__game; g.start({ mode: 'match', teamSize: 2, botSkill: 0.6, unlimitedBoost: false }); g.ballCam = true; g.input.script = () => ({}); });
    await start();
    await h.steps(180 + 130);
    await shot('hud-countdown');
    await h.steps(360);
    await shot('hud-go');
    await h.steps(500);
    await shot('hud-playing');
    await h.eval(() => { const g = window.__game; g.match.clock = 60.004; g.match.clockRunning = true; });
    await h.steps(40);
    await shot('hud-one-minute');
    await h.eval(() => { window.__game.match.clock = 8.004; });
    await h.steps(30);
    await shot('hud-final-seconds');
    await h.eval(() => { const g = window.__game; g.match.clock = 141; g.player.boost = 100; const w = g.world; w.events.push({ type: 'pad', car: g.player.id, pad: 0, big: true }); });
    // an orange goal: put the ball in front of blue's goal, moving in
    await h.eval(() => { const b = window.__game.world.ball; b.pos.x = 0; b.pos.y = -96; b.pos.z = 4; b.vel.x = 0; b.vel.y = -60; b.vel.z = 0; window.__game.world.ballLastTouch.car = 2; });
    await h.steps(40);
    await shot('hud-goal-orange');
    for (let i = 0; i < 400 && (await h.eval(() => !window.__game.replaying)); i++) await h.steps(8);
    await h.steps(60);
    await shot('hud-replay');
    for (let i = 0; i < 900 && (await h.eval(() => window.__game.replaying)); i++) await h.steps(8);
    await h.steps(700);
    // a blue goal by the player
    await h.eval(() => { const g = window.__game; const b = g.world.ball; b.pos.x = 0; b.pos.y = 96; b.pos.z = 4; b.vel.x = 0; b.vel.y = 70; b.vel.z = 0; g.world.ballLastTouch.car = g.player.id; });
    await h.steps(40);
    await shot('hud-goal-you');
    for (let i = 0; i < 900 && (await h.eval(() => window.__game.match.phase !== 'playing')); i++) await h.steps(8);
    // demolished
    await h.eval(() => { window.__game.player.demolish(3); });
    await h.steps(100);
    await shot('hud-demolished');
    await h.steps(400);
    // overtime: level the score and run the clock out
    await h.eval(() => { const g = window.__game; g.match.score[0] = 1; g.match.score[1] = 1; g.match.clock = 0.02; g.match.clockRunning = true; });
    for (let i = 0; i < 400 && (await h.eval(() => !window.__game.match.overtime)); i++) await h.steps(8);
    await h.steps(60);
    await shot('hud-overtime');
    for (let i = 0; i < 900 && (await h.eval(() => window.__game.match.phase !== 'playing')); i++) await h.steps(8);
    await h.steps(360);
    await shot('hud-overtime-playing');
    await h.key('Escape');
    await shot('pause-match');
    await h.key('Escape');
    await h.frames(4);
    // the golden goal
    await h.eval(() => { const g = window.__game; const b = g.world.ball; b.pos.x = 0; b.pos.y = 96; b.pos.z = 4; b.vel.x = 0; b.vel.y = 70; b.vel.z = 0; g.world.ballLastTouch.car = g.player.id; });
    for (let i = 0; i < 900 && (await h.eval(() => window.__game.match.phase !== 'ended')); i++) await h.steps(8);
    await h.steps(40);
    await shot('hud-ended');
    await h.steps(480);
    await shot('end-screen');
  },
};

const QUERY = { menus: '&ui=title', tutorial: '&ui=title', freeplay: '', match: '' };
const STORE = { tutorial: {} };

for (const [w, hgt] of sizes) {
  const out = `${dir}/${w}x${hgt}`;
  mkdirSync(out, { recursive: true });
  for (const [name, run] of Object.entries(SCENES)) {
    if (only && !only.includes(name)) continue;
    const h = await launch({ width: w, height: hgt, query: QUERY[name], storage: STORE[name] ?? DONE });
    const shot = async (id) => {
      await h.frames(2);
      await h.shot(`${out}/${id}.png`);
      const bad = await h.eval(LAYOUT_CHECK);
      if (bad.length) {
        problems += bad.length;
        console.log(`LAYOUT ${w}x${hgt} ${id}:\n  ` + [...new Set(bad)].join('\n  '));
      }
    };
    try {
      await run(h, shot);
    } catch (e) {
      problems++;
      console.log(`FAILED ${w}x${hgt} ${name}: ${e.message}`);
    }
    if (h.errors.length) {
      problems += h.errors.length;
      console.log(`CONSOLE ${w}x${hgt} ${name}:`, [...new Set(h.errors)].slice(0, 6));
    }
    await h.close();
  }
  console.log(`done ${w}x${hgt}`);
}
console.log(problems ? `${problems} problem(s)` : 'no layout problems, no console errors');
process.exit(problems ? 1 : 0);
