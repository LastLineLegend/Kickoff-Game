// The netcode over a pretend network (tests/net-sim.ts). Run: node tests/net-sim.test.ts
import { type Controls, noControls } from '../src/sim/car.ts';
import * as K from '../src/sim/consts.ts';
import { botSeed } from '../src/game/bot.ts';
import type { MatchEvent } from '../src/game/match.ts';
import { type Driver, type Page, Sim, botDriver, cm, hitErrors, mean, ownFixes, pct } from './net-sim.ts';
import { rng } from './net-scen.ts';

// kickoff spots are drawn with Math.random: the same every run here
Math.random = rng(2024);
let failed = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
};
const only = process.argv[2];
const part = (name: string, fn: () => void): void => {
  if (only && !name.includes(only)) return;
  console.log(`\n-- ${name} --`);
  const t0 = performance.now();
  fn();
  console.log(`   (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
};
const LINK = { rtt: 80, jitter: 10, loss: 0.02 };
const types = (es: MatchEvent[], skip = ['message']): string => es.filter((e) => !skip.includes(e.type)).map((e) => (e.type === 'countdown' ? `c${e.n}` : e.type)).join(' ');
// the host's first kickoff is made before any other page is there to see it
const afterFirst = (s: string): string => s.replace(/^kickoffReset /, '');
const count = (es: MatchEvent[], type: string): number => es.filter((e) => e.type === type).length;

// Random hands: held controls in segments, with jump taps, dodges and boost. One stream per car.
function hands(seed: number, from = 300): Driver {
  const state = new Map<number, { rnd: () => number; held: Controls; until: number; jumpUntil: number }>();
  return (_world, car, tick, out) => {
    let s = state.get(car);
    if (!s) state.set(car, (s = { rnd: rng(seed * 31 + car), held: noControls(), until: 0, jumpUntil: 0 }));
    if (tick < from) { Object.assign(out, noControls()); return; }
    if (tick >= s.until) {
      const r = s.rnd;
      s.until = tick + 8 + Math.floor(r() * 70);
      const h = s.held;
      const x = r();
      h.throttle = x < 0.7 ? 1 : x < 0.8 ? -1 : x < 0.9 ? 0 : r() * 2 - 1;
      h.steer = r() < 0.3 ? 0 : r() * 2 - 1;
      h.pitch = r() < 0.4 ? 0 : r() * 2 - 1;
      h.yaw = r() < 0.5 ? 0 : r() * 2 - 1;
      h.roll = r() < 0.7 ? 0 : r() < 0.5 ? -1 : 1;
      h.boost = r() < 0.55;
      h.handbrake = r() < 0.15;
      if (r() < 0.5) s.jumpUntil = tick + 1 + Math.floor(r() * 26);
    }
    Object.assign(out, s.held);
    out.jump = tick < s.jumpUntil;
    out.dodgeMag = Math.abs(out.pitch) + Math.abs(out.yaw + out.roll);
  };
}

// ---- 1. A car that touches nobody is never corrected, at any delay ----
part('1. own car alone', () => {
  for (const rtt of [30, 80, 150, 250]) {
    botSeed(3);
    const sim = new Sim({ size: 3, clients: 5, link: { rtt, jitter: 10, loss: 0.02 }, seed: 9, snapshotEvery: 4, driver: hands(rtt), botsInEmptySeats: false });
    sim.run(45000);
    const clean: number[] = [], turn: number[] = [], all: number[] = [];
    let jumpsHost = 0, jumpsPage = 0, mismatched = 0;
    for (const p of sim.pages) {
      const o = ownFixes(sim, p, 600);
      clean.push(...o.clean); turn.push(...o.turnClean); all.push(...o.all);
      for (const type of ['jump', 'doubleJump', 'dodge']) {
        const h = sim.hostCar[`${type}:${p.seat}`] ?? 0, c = p.car[`${type}:${p.seat}`] ?? 0;
        jumpsHost += h; jumpsPage += c;
        if (h !== c) mismatched += Math.abs(h - c);
      }
    }
    check(`${rtt} ms: no correction of a page's own car while it touches nobody`, clean.length > 500 && Math.max(...clean) < 0.05 && Math.max(...turn) < 1e-3 && pct(clean, 0.99) < 0.002,
      `largest ${Math.max(...clean).toExponential(1)} cm and ${Math.max(...turn).toExponential(1)} rad, 99th ${pct(clean, 0.99).toExponential(1)} cm, over ${clean.length} corrections of ${all.length}: 32-bit rounding, grown where a wheel meets the ground a step sooner or later`);
    check(`${rtt} ms: each page fired its own jumps, double jumps and dodges once each`, mismatched <= jumpsHost * 0.03 + 1, `host saw ${jumpsHost}, the pages fired ${jumpsPage}, ${mismatched} differ (a press at the moment a car that was not really there knocked this one in its own picture)`);
    const steady = sim.pages.every((p) => p.client.stats.stalls === 0 && p.client.world.tick >= sim.host.world.tick);
    check(`${rtt} ms: every page kept ahead of the host and never stalled`, steady, sim.pages.map((p) => `${(p.client.lead).toFixed(1)}`).join(' ') + ' steps ahead');
  }
});

// ---- 2. A contested 3v3: events fire once, levels never stick, goals only on the host's word ----
part('2. contested 3v3', () => {
  botSeed(77);
  const sim = new Sim({ size: 3, clients: 5, link: LINK, seed: 5, snapshotEvery: 4, driver: botDriver });
  // make sure of a goal or two whatever the bots manage: now and then the ball is put on its way into a net
  sim.onHostStep = (s) => {
    const w = s.host.world;
    if (s.host.match.phase === 'playing' && (w.tick === 2400 || w.tick === 6000)) {
      w.ball.pos = { x: 5, y: (K.ARENA.halfY - 6) * (w.tick === 2400 ? 1 : -1), z: 4 };
      w.ball.vel = { x: 0, y: 60 * (w.tick === 2400 ? 1 : -1), z: 0 };
    }
  };
  sim.run(75000);
  const hostGoals = sim.host.match.score[0] + sim.host.match.score[1];
  check('the host scored goals to tell of', hostGoals >= 2, `${sim.host.match.score.join('-')}, host events ${JSON.stringify(sim.hostWorld)}`);
  for (const p of sim.pages) {
    const c = p.client;
    const tag = `seat ${p.seat}`;
    check(`${tag}: goals shown once each, and only once the host had called them`, (p.world.goal ?? 0) === hostGoals && count(p.match, 'goal') === hostGoals && c.match.score[0] === sim.host.match.score[0] && c.match.score[1] === sim.host.match.score[1] && p.goalTicks.every((t, i) => t > sim.goals[i]),
      `shown ${p.world.goal ?? 0} and ${count(p.match, 'goal')} of ${hostGoals}, at this page's steps ${p.goalTicks.join(', ')} for the host's ${sim.goals.join(', ')}`);
    // one-shots: nothing twice, nothing lost
    let twice = 0, lost = 0, total = 0;
    for (const type of ['ballHit', 'pad', 'bump', 'ballBounce']) {
      const h = sim.hostWorld[type] ?? 0, got = p.world[type] ?? 0;
      total += h;
      if (got > h) twice += got - h;
      if (got < h) lost += h - got;
    }
    check(`${tag}: hits, bounces, bumps and pads fire about once each`, twice <= total * 0.08 + 2 && lost <= total * 0.05 + 2, `${total} on the host; this page fired ${twice} more and ${lost} fewer; ${JSON.stringify(c.book.stats)}`);
    // levels
    let stuck = 0;
    for (let i = 0; i < 6; i++) {
      const on = p.boostOn[i] ?? 0;
      const car = c.world.cars[i];
      if (on !== (car.isBoosting && !car.isDemoed ? 1 : 0)) stuck++;
    }
    check(`${tag}: no boost flame left on or off against the state`, stuck === 0);
    check(`${tag}: kickoffs and countdowns as the host's`, types(p.match, ['message', 'goal']) === afterFirst(types(sim.hostMatch, ['message', 'goal'])), types(p.match, ['message', 'goal']));
  }
  // the numbers the report asks for, at this delay
  const own: number[] = [], others: number[] = [];
  for (const p of sim.pages) { const h = hitErrors(sim, p, 600); own.push(...h.own); others.push(...h.others); }
  console.log(`     ball after a hit, prediction off by: own hits median ${pct(own, 0.5).toFixed(1)} cm (${own.length}); others' hits median ${pct(others, 0.5).toFixed(1)} cm, 90th ${pct(others, 0.9).toFixed(0)} cm (${others.length})`);
});

// ---- 3. Demolitions: only ever on the host's word ----
part('3. demolitions', () => {
  botSeed(5);
  const rnd = rng(31);
  const charge: Driver = (world, car, tick, out) => {
    Object.assign(out, noControls());
    const phase = tick % 480;
    out.throttle = 1;
    out.boost = phase < 330;
    if (phase > 340) out.steer = car % 2 ? 0.6 : -0.6;
    void world;
  };
  const sim = new Sim({ size: 3, clients: 5, link: LINK, seed: 6, snapshotEvery: 4, driver: charge, botsInEmptySeats: false });
  sim.onHostStep = (s) => {
    const w = s.host.world;
    if (s.host.match.phase !== 'playing' || w.tick % 480 !== 0) return;
    for (let lane = 0; lane < 3; lane++) {
      const x = (lane - 1) * 1500 + (rnd() - 0.5) * 40;
      const off = (rnd() - 0.5) * 30;
      for (const [car, px, py, yaw] of [[lane, x + off, -3200, Math.PI / 2], [3 + lane, x - off, 3200 + (rnd() - 0.5) * 300, -Math.PI / 2]] as const) {
        if (w.cars[car].isDemoed) continue;
        w.cars[car].place(px, py, 17, yaw);
        w.cars[car].boost = 100;
      }
    }
    w.ball.pos = { x: 70, y: 0, z: 2 };
  };
  sim.run(40000);
  const demos = sim.hostWorld.demo ?? 0;
  check('the host saw demolitions to tell of', demos >= 4, `${demos}`);
  for (const p of sim.pages) {
    let ok = (p.world.demo ?? 0) === demos;
    let detail = `demo shown ${p.world.demo ?? 0} of ${demos}`;
    for (let i = 0; i < 6; i++) {
      const h = sim.hostCar[`demolished:${i}`] ?? 0, got = p.car[`demolished:${i}`] ?? 0;
      const hr = sim.hostCar[`respawned:${i}`] ?? 0, gr = p.car[`respawned:${i}`] ?? 0;
      if (h !== got || Math.abs(hr - gr) > 1) { ok = false; detail += `; car ${i}: demolished ${got}/${h}, respawned ${gr}/${hr}`; }
    }
    check(`seat ${p.seat}: each demolition shown once, with its car going and coming back`, ok, detail);
  }
});

// ---- 4. The match: goal, replay, kickoff, the last seconds, overtime, the end ----
part('4. match flow', () => {
  for (const variant of ['goal then full time', 'level at full time, then overtime']) {
    botSeed(11);
    const sim = new Sim({ size: 2, clients: 3, link: { rtt: 120, jitter: 10, loss: 0.02 }, seed: 12, snapshotEvery: 4, driver: hands(4, 800), botsInEmptySeats: false, replays: true });
    let stage = 0;
    let replayAt = 0, replayLen = 0;
    const net = (w: typeof sim.host.world, side: number): void => {
      w.ball.pos = { x: 0, y: (K.ARENA.halfY - 5) * side, z: 4 };
      w.ball.vel = { x: 0, y: 70 * side, z: 0 };
    };
    sim.onHostStep = (s) => {
      const m = s.host.match, w = s.host.world;
      if (variant === 'goal then full time') {
        if (stage === 0 && m.phase === 'playing' && m.phaseTime > 2) { net(w, 1); stage = 1; }
        if (stage === 1 && m.phase === 'playing' && m.score[0] === 1 && m.phaseTime > 1) { m.clock = 5; stage = 2; }
        if (stage === 2 && m.clock < 0.5 && m.phase === 'playing') { w.ball.pos = { x: 0, y: 0, z: 1.9 }; w.ball.vel = { x: 0, y: 0, z: 0 }; }
      } else {
        if (stage === 0 && m.phase === 'playing' && m.phaseTime > 2) { m.clock = 4; stage = 1; }
        if (stage === 1 && m.clock < 0.5 && m.phase === 'playing' && !m.overtime) { w.ball.pos = { x: 0, y: 0, z: 1.9 }; w.ball.vel = { x: 0, y: 0, z: 0 }; }
        if (stage === 1 && m.overtime && m.phase === 'playing' && m.phaseTime > 1.5) { net(w, -1); stage = 2; }
      }
    };
    // every page asks to skip the second replay only (in the first variant there is one replay: let it run)
    let t = 0;
    while (t < 60000 && sim.host.match.phase !== 'ended') {
      sim.run(100);
      t += 100;
      if (sim.host.match.phase === 'replay') { if (!replayAt) replayAt = sim.now; } else if (replayAt && !replayLen) replayLen = sim.now - replayAt;
    }
    sim.run(1500);
    const want = afterFirst(types(sim.hostMatch));
    check(`${variant}: the host's match ran its course`, sim.host.match.phase === 'ended' && want.includes('ended'), want);
    for (const p of sim.pages) {
      const got = types(p.match);
      // a page hears of the replay's end and the kickoff in one state, so those two may swap
      const norm = (s: string): string => s.replace('replayEnd kickoffReset', 'kickoffReset replayEnd');
      check(`${variant}, seat ${p.seat}: the same course on this page`, norm(got) === norm(want) && p.client.match.phase === 'ended' && p.client.match.score.join() === sim.host.match.score.join(), got);
      const said = (es: MatchEvent[]): string => es.filter((e) => e.type === 'message').map((e) => (e as { text: string }).text).join(',');
      check(`${variant}, seat ${p.seat}: the last seconds called once each`, said(p.match) === said(sim.hostMatch), said(p.match));
    }
    if (variant === 'goal then full time') check('the goal replay held everyone, then play went on', replayLen > 1500 && replayLen < 3000, `${replayLen.toFixed(0)} ms`);
  }
  // skipping the replay: when every other page asks, the host ends it
  {
    botSeed(11);
    const sim = new Sim({ size: 1, clients: 1, link: LINK, seed: 13, snapshotEvery: 4, driver: hands(5, 800), replays: true });
    let done = false;
    sim.onHostStep = (s) => {
      const m = s.host.match, w = s.host.world;
      if (!done && m.phase === 'playing' && m.phaseTime > 1) { w.ball.pos = { x: 0, y: K.ARENA.halfY - 5, z: 4 }; w.ball.vel = { x: 0, y: 70, z: 0 }; done = true; }
    };
    let replayAt = 0, replayLen = 0;
    for (let t = 0; t < 20000 && !replayLen; t += 50) {
      sim.run(50);
      if (sim.host.match.phase === 'replay') { if (!replayAt) replayAt = sim.now; if (sim.now - replayAt > 400) sim.pages[0].client.skip = true; } else if (replayAt) replayLen = sim.now - replayAt;
    }
    check('a replay ends early when the other players ask to skip', replayLen > 400 && replayLen < 1200, `${replayLen.toFixed(0)} ms`);
  }
});

// ---- 5. The host goes; the page the room names next carries on from its own picture ----
part('5. host change', () => {
  botSeed(21);
  const sim = new Sim({ size: 3, clients: 5, link: LINK, seed: 14, snapshotEvery: 4, driver: botDriver });
  sim.onHostStep = (s) => {
    const w = s.host.world;
    if (s.host.match.phase === 'playing' && w.tick === 1500) { w.ball.pos = { x: 5, y: K.ARENA.halfY - 6, z: 4 }; w.ball.vel = { x: 0, y: 60, z: 0 }; }
  };
  sim.run(22000);
  const before = { tick: sim.host.world.tick, score: sim.host.match.score.join('-'), clock: sim.host.match.clock, kick: sim.host.match.kickoffCount };
  const next = sim.pages[1];
  const others = sim.pages.filter((p) => p !== next);
  const ballBefore = { ...next.client.world.ball.pos };
  sim.hostLeaves(450, next);
  sim.run(450 + 50);
  const taken = sim.host.world.tick;
  check('the new host carries on from its own step, ahead of the old host', sim.host.world === next.client.world && taken >= before.tick, `old host stopped at ${before.tick}, new host at ${taken}; ball moved ${cm(Math.hypot(sim.host.world.ball.pos.x - ballBefore.x, sim.host.world.ball.pos.y - ballBefore.y)).toFixed(0)} cm since`);
  sim.run(20000);
  const m = sim.host.match;
  check('the match went on: same score or more, clock run down, steps counted on', m.score.join('-') >= before.score && m.clock < before.clock - 5 && sim.host.world.tick > taken + 2200, `score ${before.score} -> ${m.score.join('-')}, clock ${before.clock.toFixed(1)} -> ${m.clock.toFixed(1)}, step ${sim.host.world.tick}`);
  for (const p of others) {
    const c = p.client;
    const late = ownFixes(sim, p, sim.host.world.tick - 1200);
    const ball = p.fixes.filter((f) => f.tick > sim.host.world.tick - 1200).map((f) => cm(f.ball));
    check(`seat ${p.seat}: follows the new host`, c.world.tick >= sim.host.world.tick && c.match.score.join('-') === m.score.join('-') && c.stats.stalls < 40 && pct(late.all, 0.5) < 0.01 && Math.max(0, ...late.clean) < 0.05,
      `step ${c.world.tick}, ${c.lead.toFixed(1)} ahead, waited ${c.stats.stalls} frames in all, own car corrected by a median of ${pct(late.all, 0.5).toExponential(1)} cm (99th ${pct(late.all, 0.99).toFixed(1)}), ball corrections median ${pct(ball, 0.5).toFixed(2)} cm`);
    check(`seat ${p.seat}: no goal shown twice, no kickoff replayed`, count(p.match, 'goal') === m.score[0] + m.score[1] && count(p.match, 'kickoffReset') === m.kickoffCount - 1, `${count(p.match, 'goal')} goals, ${count(p.match, 'kickoffReset')} kickoffs after the first, of ${m.kickoffCount}`);
  }
});

// ---- 6. A page that comes in part-way takes a computer player's seat ----
part('6. late join', () => {
  botSeed(31);
  const sim = new Sim({ size: 3, clients: 2, link: LINK, seed: 15, snapshotEvery: 4, driver: botDriver });
  sim.run(15000);
  const p = sim.join(4);
  sim.run(600);
  const early = Object.values(p.world).reduce((a, b) => a + b, 0) + Object.values(p.car).reduce((a, b) => a + b, 0) + p.match.length;
  check('the newcomer is not shown what happened before it came', early <= 15 && p.match.length === 0 && p.client.started, `${early} events in its first 0.6 s; ${JSON.stringify(p.match.map((e) => e.type))}`);
  sim.run(15000);
  const o = ownFixes(sim, p, 15000 * 0.12 + 300);
  check('the newcomer drives its car and is not corrected while alone', o.all.length > 300 && pct(o.all, 0.5) < 0.01 && Math.max(0, ...o.clean) < 0.05 && sim.host.missingBy[4] < 200, `${o.all.length} corrections, median ${pct(o.all, 0.5).toExponential(1)} cm, 99th ${pct(o.all, 0.99).toFixed(1)} cm; ${sim.host.missingBy[4]} steps before its inputs began`);
  check('the newcomer keeps with the host', p.client.world.tick >= sim.host.world.tick && p.client.stats.stalls === 0 && Math.abs(p.client.match.clock - sim.host.match.clock) < 0.5);
});

// ---- 7. A bad line: a tenth of messages lost, 40 ms of jitter, clocks 25 ms apart, uneven frames ----
part('7. bad line', () => {
  botSeed(41);
  const sim = new Sim({ size: 3, clients: 5, link: { rtt: 120, jitter: 40, loss: 0.1 }, seed: 16, snapshotEvery: 4, driver: hands(8), botsInEmptySeats: false, clockError: 25, frameJitter: 6 });
  sim.run(45000);
  const alone: number[] = [], clean: number[] = [];
  let missing = 0, stalls = 0;
  for (const p of sim.pages) {
    const o = ownFixes(sim, p, 900);
    alone.push(...o.alone); clean.push(...o.clean);
    missing += sim.host.missingBy[p.seat];
    stalls += p.client.stats.stalls;
  }
  const big = alone.filter((x) => x > 1).length;
  check('inputs still reach the host in time, nearly always', missing < sim.host.stats.steps * 5 * 0.02, `${missing} of ${sim.host.stats.steps * 5} player-steps made without their input (${((missing / (sim.host.stats.steps * 5)) * 100).toFixed(2)}%), ${sim.host.stats.rescued} late jumps rescued`);
  check('a car alone is corrected only when its input was late, and rarely', Math.max(...clean) < 0.01 && big < alone.length * 0.01, `on time: largest ${Math.max(...clean).toExponential(1)} cm; late or not: over 1 cm in ${big} of ${alone.length}, largest ${Math.max(...alone).toFixed(1)} cm`);
  check('no page stalled', stalls === 0, `${stalls} frames waited; leads ${sim.pages.map((p) => p.client.lead.toFixed(0)).join(' ')}`);
});

// ---- 8. The room alone (no direct links): 20 states a second, inputs 20 a second ----
part('8. through the room', () => {
  botSeed(51);
  const sim = new Sim({ size: 3, clients: 5, link: { rtt: 120, jitter: 15, loss: 0 }, seed: 17, snapshotEvery: 6, driver: hands(9), botsInEmptySeats: false, client: { inputEvery: 6, inputRepeat: 12 } });
  sim.run(45000);
  const clean: number[] = [];
  let missing = 0;
  for (const p of sim.pages) { clean.push(...ownFixes(sim, p, 900).clean); missing += sim.host.missingBy[p.seat]; }
  const up = sim.bytes.upMsgs / 5 / 45, down = sim.bytes.downMsgs / 5 / 45;
  check('within a room\'s 30 messages a second each way', up <= 21 && down <= 21, `${up.toFixed(1)} up, ${down.toFixed(1)} down per player; ${(sim.bytes.down / 5 / 45 / 1000).toFixed(1)} KB/s down`);
  check('own car alone still uncorrected', clean.length > 500 && Math.max(...clean) < 0.01, `largest ${Math.max(...clean).toExponential(1)} cm; ${sim.pages.map((p) => p.client.lead.toFixed(0)).join(' ')} steps ahead; ${missing} player-steps without input`);
});

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
void mean;
