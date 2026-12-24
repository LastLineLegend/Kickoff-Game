// The in-play display in every state, from fixed cameras and moments, for before/after pairs.
// node scripts/ui/hudshots.mjs --tag after [--size 1600x900,1280x720] [--only meter,match]
// GAME_URL=http://127.0.0.1:5581/ node scripts/ui/hudshots.mjs --tag before
// Writes shots/vq2/hud/raw/<tag>/<WxH>/<name>.png and runs the layout check on each.
import { mkdirSync } from 'node:fs';
import { arg } from '../lib.mjs';
import { launch, LAYOUT_CHECK } from './harness.mjs';

const sizes = String(arg('size', '1600x900,1280x720')).split(',').map((s) => s.split('x').map(Number));
const only = arg('only', '') ? String(arg('only', '')).split(',') : null;
const tag = String(arg('tag', 'after'));
const dir = String(arg('dir', 'shots/vq2/hud/raw'));
const extraCss = arg('css', ''); // e.g. --css ".hud{--num:'Segoe UI'}" to try another numeral face
const DONE = { 'carball.ui.v1': { onboarded: true, teamSize: 3, bot: 1, unlimited: false } };
let problems = 0;

// the same numbers every run, so a match starts from the same kickoff in both builds
const SEED = () => {
  let a = 0x2f6e2b1;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const SUN = [2000, -1500];
const SHADE = [-2500, -1500];

const SCENES = {
  // ---- boost meter: three levels over sunlit and shaded turf, draining, a pick-up, ball camera off ----
  async meter(h, shot) {
    const park = (at, boost, yaw = Math.PI / 2) => h.eval(([x, y, b, yw]) => {
      const g = window.__game;
      g.start({ mode: 'freeplay', unlimitedBoost: false });
      g.ballCam = false;
      g.camInput.ballCam = false;
      g.input.script = () => ({});
      g.player.place(x, y, 17, yw);
      g.player.boost = b;
    }, [at[0], at[1], boost, yaw]);
    for (const [where, at] of [['sun', SUN], ['shade', SHADE]]) {
      for (const b of [100, 33, 12, 0]) {
        await park(at, b);
        await h.steps(240);
        await shot(`meter-${b}-${where}`);
      }
    }
    // beside the pale side wall, which fills the corner behind the meter
    await park([3880, 600], 64, -Math.PI / 2);
    await h.steps(240);
    await shot('meter-64-wall');
    // draining: boost held from 70
    await park([2500, -2600], 70);
    await h.steps(120);
    await h.eval(() => { window.__game.input.script = () => ({ throttle: 1, boost: true }); });
    await h.steps(84);
    await shot('meter-boosting');
    // a big pad taken at 20
    await park(SUN, 20);
    await h.steps(120);
    await h.eval(() => { const g = window.__game; g.player.boost = 100; g.world.events.push({ type: 'pad', car: g.player.id, pad: 0, big: true }); });
    await h.steps(12);
    await shot('meter-pickup');
    await h.steps(120);
    // ball camera on, the pad in use
    await h.eval(() => { const g = window.__game; g.ballCam = true; g.camInput.ballCam = true; });
    await h.steps(120);
    await shot('ballcam-on');
    await h.padOn();
    await h.press('up');
    await h.steps(8);
    await shot('ballcam-on-pad');
  },
  // ---- a 3v3 match with every car parked (no bots), so both builds show the same frame ----
  async match(h, shot) {
    await h.eval(SEED);
    await h.eval(() => { const g = window.__game; g.start({ mode: 'match', teamSize: 3, botSkill: 0.6, unlimitedBoost: false }); g.ballCam = true; g.camInput.ballCam = true; g.input.script = () => ({}); });
    await h.steps(180 + 130);
    await shot('match-countdown-3');
    await h.steps(240);
    await shot('match-countdown-1');
    await h.steps(130);
    await shot('match-go');
    await h.eval(() => { const g = window.__game; g.match.score[0] = 2; g.match.score[1] = 1; });
    await h.steps(500);
    await h.eval(() => { const g = window.__game; g.match.clock = 221.004; g.match.clockRunning = true; g.player.boost = 64; });
    await h.steps(60);
    await shot('match-play');
    await h.eval(() => { const g = window.__game; g.match.clock = 60.004; });
    await h.steps(40);
    await shot('match-one-minute');
    await h.eval(() => { window.__game.match.clock = 47.004; });
    await h.steps(420);
    await shot('match-last-minute');
    await h.eval(() => { window.__game.match.clock = 8.004; });
    await h.steps(30);
    await shot('match-final-seconds');
    await h.eval(() => { window.__game.match.clock = 141; });
    await h.steps(200);
    // an orange goal
    await h.eval(() => { const b = window.__game.world.ball; b.pos.x = 0; b.pos.y = -96; b.pos.z = 4; b.vel.x = 0; b.vel.y = -60; b.vel.z = 0; window.__game.world.ballLastTouch.car = 3; });
    for (let i = 0; i < 200 && (await h.eval(() => window.__game.match.phase !== 'goal')); i++) await h.steps(2);
    await h.steps(10);
    await shot('match-goal-orange-early');
    await h.steps(60);
    await shot('match-goal-orange');
    for (let i = 0; i < 400 && (await h.eval(() => !window.__game.replaying)); i++) await h.steps(8);
    await h.steps(60);
    await shot('match-replay');
    for (let i = 0; i < 900 && (await h.eval(() => window.__game.replaying)); i++) await h.steps(8);
    await h.steps(700);
    // a blue goal by the player
    await h.eval(() => { const g = window.__game; const b = g.world.ball; b.pos.x = 0; b.pos.y = 96; b.pos.z = 4; b.vel.x = 0; b.vel.y = 70; b.vel.z = 0; g.world.ballLastTouch.car = g.player.id; });
    for (let i = 0; i < 200 && (await h.eval(() => window.__game.match.phase !== 'goal')); i++) await h.steps(2);
    await h.steps(70);
    await shot('match-goal-you');
    for (let i = 0; i < 900 && (await h.eval(() => window.__game.match.phase !== 'playing')); i++) await h.steps(8);
    // demolished
    await h.eval(() => { window.__game.player.demolish(3); });
    await h.steps(100);
    await shot('match-demolished');
    await h.steps(400);
    // overtime: level the score and run the clock out
    await h.eval(() => { const g = window.__game; g.match.score[0] = 3; g.match.score[1] = 3; g.match.clock = 0.02; g.match.clockRunning = true; });
    for (let i = 0; i < 400 && (await h.eval(() => !window.__game.match.overtime)); i++) await h.steps(8);
    await h.steps(60);
    await shot('match-overtime');
    for (let i = 0; i < 900 && (await h.eval(() => window.__game.match.phase !== 'playing')); i++) await h.steps(8);
    await h.steps(2900);
    await shot('match-overtime-play');
    // the golden goal
    await h.eval(() => { const g = window.__game; const b = g.world.ball; b.pos.x = 0; b.pos.y = 96; b.pos.z = 4; b.vel.x = 0; b.vel.y = 70; b.vel.z = 0; g.world.ballLastTouch.car = g.player.id; });
    for (let i = 0; i < 900 && (await h.eval(() => window.__game.match.phase !== 'ended')); i++) await h.steps(8);
    await h.steps(40);
    await shot('match-full-time');
  },
  // ---- the same match with the bots playing: how it looks in real play (frames differ between builds) ----
  async live(h, shot) {
    await h.eval(SEED);
    await h.eval(() => { const g = window.__game; g.start({ mode: 'match', teamSize: 3, botSkill: 0.6, unlimitedBoost: false }); g.ballCam = true; g.camInput.ballCam = true; g.input.script = (t) => ({ throttle: 1, boost: t % 500 < 200, steer: Math.sin(t / 140) * 0.5 }); });
    await h.steps(600 + 600);
    await shot('live-1');
    await h.steps(900);
    await shot('live-2');
  },
};

const QUERY = { meter: '', match: '&nobot', live: '' };

for (const [w, hgt] of sizes) {
  const out = `${dir}/${tag}/${w}x${hgt}`;
  mkdirSync(out, { recursive: true });
  for (const [name, run] of Object.entries(SCENES)) {
    if (only && !only.includes(name)) continue;
    const h = await launch({ width: w, height: hgt, query: QUERY[name], storage: DONE });
    if (extraCss) await h.eval((css) => { const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st); }, String(extraCss));
    const shot = async (id) => {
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
  console.log(`done ${tag} ${w}x${hgt}`);
}
console.log(problems ? `${problems} problem(s)` : 'no layout problems, no console errors');
process.exit(problems ? 1 : 0);
