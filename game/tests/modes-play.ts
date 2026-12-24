// How the modes play between computer players: points a minute, touches a minute, how long a point lasts.
// Run: node tests/modes-play.ts [mode] [minutes] [skill] [size]
import { noControls } from '../src/sim/car.ts';
import * as K from '../src/sim/consts.ts';
import { MODE_IDS, checkMode } from '../src/sim/modes.ts';
import { rulesFor } from '../src/sim/rules.ts';
import { World } from '../src/sim/world.ts';
import { botControls, botSeed } from '../src/game/bot.ts';
import { Match } from '../src/game/match.ts';

const [, , only, minutes = '10', skill = '0.6', size = '2'] = process.argv;
for (const mode of only && only !== 'all' ? [checkMode(only)] : MODE_IDS) {
  botSeed(11);
  const w = new World(rulesFor({ time: '10' }, mode));
  for (let i = 0; i < +size * 2; i++) w.addCar(i < +size ? 0 : 1);
  const m = new Match();
  m.replaysEnabled = false;
  m.start(w, 'match');
  let hits = 0, tiles = 0, played = 0, rally = 0, best = 0;
  const t0 = performance.now();
  for (let i = 0; i < +minutes * 60 * K.TICK_RATE && m.phase !== 'ended'; i++) {
    for (const c of w.cars) Object.assign(c.controls, noControls(), botControls(w, c, +skill, { match: m } as never));
    m.pre(w);
    w.step();
    const goals = w.events.filter((e) => e.type === 'goal');
    for (const e of w.events) { if (e.type === 'ballHit') { hits++; rally++; } if (e.type === 'tile') tiles++; }
    w.events.length = 0;
    if (m.phase === 'playing') played += K.DT;
    m.post(w, goals as never);
    if (m.phase !== 'playing') { best = Math.max(best, rally); rally = 0; }
    m.events.length = 0;
  }
  const n = m.score[0] + m.score[1];
  console.log(`${mode.padEnd(11)} ${m.score.join('-').padEnd(6)} ${(n / (played / 60)).toFixed(1)} points/min, one every ${(played / Math.max(1, n)).toFixed(1)} s, ${(hits / (played / 60)).toFixed(0)} hits/min, ${(hits / Math.max(1, n)).toFixed(1)} hits/point, longest ${best}, tiles ${tiles}, ${((performance.now() - t0) / 1000).toFixed(0)} s to run`);
}
