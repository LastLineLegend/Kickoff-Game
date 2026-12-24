// Plays whole matches between computer players with no rendering, and counts what happened.
import { type Controls, noControls } from '../src/sim/car.ts';
import * as K from '../src/sim/consts.ts';
import { NORMAL, type Rules } from '../src/sim/rules.ts';
import { World } from '../src/sim/world.ts';
import { botControls, botInfo, botSeed } from '../src/game/bot.ts';
import { makePath, predictBall } from '../src/game/bot/predict.ts';

export type MatchOpts = {
  size: 1 | 2 | 3;
  skill: [number, number];
  idle?: 0 | 1; // a team that does nothing
  seconds: number;
  seed: number;
  log?: boolean;
  swap?: boolean;
  spot?: number; // every kickoff from this spot
  rules?: Rules; // the mutators; left out: the normal game
  solo?: boolean; // nobody on the other side at all: a finishing drill
};
export type TeamStats = {
  goals: number; ownGoals: number; touches: number; shots: number; saves: number;
  pile: number; // share of play with two or more of the team within 5 m of the ball
  boostAvg: number; boosting: number; pads: number; upside: number; air: number;
  jumps: number; dodges: number;
  highTouches: number; // touches with the car more than 2 m off the floor
  quickGoals: number; // goals within 7 s of a kickoff
  states: Record<string, number>; // share of time by what the driver was doing
};
export type MatchStats = {
  teams: [TeamStats, TeamStats];
  stuck: number; stuckLog: string[];
  kickoffTouch: number; kickoffs: number; // mean seconds from kickoff to first touch
  botMs: number; botCalls: number;
  steerDelta: number; // mean change of steer per step, a measure of twitchy hands
  boostTaps: number; // boost presses per bot per minute
  minutes: number;
  demos: number;
};

const blank = (): TeamStats => ({ goals: 0, ownGoals: 0, touches: 0, shots: 0, saves: 0, pile: 0, boostAvg: 0, boosting: 0, pads: 0, upside: 0, air: 0, jumps: 0, dodges: 0, highTouches: 0, quickGoals: 0, states: {} });

// A well-mixed number from a small one, so that neighbouring seeds share nothing.
export function mix(n: number): number {
  let h = (n ^ 0x9e3779b1) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

// The harness's own random numbers (kickoff spots), and the seed it hands the bots.
export function makeRng(n: number): () => number {
  let seed = mix(n);
  return (): number => {
    // mulberry32
    let t = (seed = (seed + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const botSeedFor = (n: number): number => mix(n * 7919 + 13) || 1;

export function runMatch(o: MatchOpts): MatchStats {
  botSeed(botSeedFor(o.seed));
  const rnd = makeRng(o.seed);
  const world = new World(o.rules ?? NORMAL);
  // which team's cars are made (and so driven and solved) first can be swapped, to check that it does not matter
  for (let i = 0; i < o.size; i++) world.addCar(o.swap ? 1 : 0);
  if (!o.solo) for (let i = 0; i < o.size; i++) world.addCar(o.swap ? 0 : 1);
  const order = [0, 1, 2, 3, 4];
  const shuffle = (): void => {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    if (o.spot !== undefined) {
      const k = order.indexOf(o.spot);
      [order[0], order[k]] = [order[k], order[0]];
    }
  };
  shuffle();
  world.kickoff(order);
  const stats: MatchStats = { teams: [blank(), blank()], stuck: 0, stuckLog: [], kickoffTouch: 0, kickoffs: 0, botMs: 0, botCalls: 0, steerDelta: 0, boostTaps: 0, minutes: o.seconds / 60, demos: 0 };
  const total = Math.round(o.seconds * K.TICK_RATE);
  const anchors = world.cars.map((c) => ({ x: c.body.pos.x, y: c.body.pos.y, z: c.body.pos.z, tick: 0 }));
  const prevSteer = world.cars.map(() => 0);
  const prevBoost = world.cars.map(() => false);
  const path = makePath();
  let predicted = -1; // team a goal is predicted for
  let touchWhileGoingIn = false; // the last touch was on a ball already heading into that player's own goal
  let kickoffAt = 0;
  let waitingTouch = true;
  let playTicks = 0;
  let wait = 0; // steps left before the next kickoff after a goal
  const ctl: Controls[] = world.cars.map(() => noControls());
  let steerSum = 0;
  let steerN = 0;
  let taps = 0;
  const botCount = o.idle === undefined ? o.size * 2 : o.size;

  for (let tick = 0; tick < total; tick++) {
    const t0 = performance.now();
    for (const car of world.cars) {
      if (o.idle === car.team) continue;
      Object.assign(ctl[car.id], noControls(), botControls(world, car, o.skill[car.team]));
      stats.botCalls++;
    }
    stats.botMs += performance.now() - t0;
    for (const car of world.cars) {
      const c = ctl[car.id];
      Object.assign(car.controls, c);
      if (o.idle === car.team) continue;
      steerSum += Math.abs(c.steer - prevSteer[car.id]);
      steerN++;
      prevSteer[car.id] = c.steer;
      if (c.boost && !prevBoost[car.id]) taps++;
      prevBoost[car.id] = c.boost;
    }
    world.step();

    // events
    let goal: { team: 0 | 1 } | null = null;
    for (const e of world.events) {
      if (e.type === 'goal' && wait === 0) goal = e;
      else if (e.type === 'ballHit') {
        stats.teams[world.cars[e.car].team].touches++;
        if (world.cars[e.car].body.pos.z > 4 && world.cars[e.car].up.z > 0.3) stats.teams[world.cars[e.car].team].highTouches++;
        touchWhileGoingIn = predicted === 1 - world.cars[e.car].team;
      }
      else if (e.type === 'pad') stats.teams[world.cars[e.car].team].pads++;
      else if (e.type === 'demo') stats.demos++;
    }
    world.events.length = 0;
    for (const car of world.cars) {
      for (const e of car.events) {
        if (e.type === 'jump') stats.teams[car.team].jumps++;
        else if (e.type === 'dodge') stats.teams[car.team].dodges++;
      }
      car.events.length = 0;
    }
    if (waitingTouch && world.ballLastTouch.tick >= kickoffAt && world.ballLastTouch.tick > 0) {
      waitingTouch = false;
      stats.kickoffTouch += (world.tick - kickoffAt) * K.DT;
      stats.kickoffs++;
    }
    if (wait > 0) {
      if (--wait === 0) {
        shuffle();
        world.kickoff(order);
        kickoffAt = world.tick;
        waitingTouch = true;
        predicted = -1;
        for (const a of anchors) a.tick = world.tick;
      }
      continue;
    }
    if (goal) {
      const ts = stats.teams[goal.team];
      ts.goals++;
      if (world.tick - kickoffAt < 7 * K.TICK_RATE) ts.quickGoals++;
      const toucher = world.ballLastTouch.car;
      if (toucher >= 0 && world.cars[toucher].team !== goal.team && !touchWhileGoingIn) stats.teams[1 - goal.team].ownGoals++;
      if (o.log) console.log(`  ${(tick * K.DT).toFixed(1)}s goal for team ${goal.team} (last touch car ${toucher})`);
      world.ballGone = true;
      world.ball.vel = { x: 0, y: 0, z: 0 };
      world.ball.angVel = { x: 0, y: 0, z: 0 };
      wait = 120;
      continue;
    }
    playTicks++;

    // shots on target and saves, read from where the ball is heading
    if (tick % 6 === 0) {
      predictBall(world, path);
      const g = path.goalIndex >= 0 ? path.goalTeam : -1;
      if (g !== predicted) {
        const toucher = world.ballLastTouch.car;
        const tTeam = toucher >= 0 ? world.cars[toucher].team : -1;
        if (g >= 0 && tTeam === g) stats.teams[g].shots++;
        if (predicted >= 0 && g < 0 && tTeam === 1 - predicted && world.tick - world.ballLastTouch.tick < 30) stats.teams[1 - predicted].saves++;
        predicted = g;
      }
    }
    // per car measures
    const ball = world.ball.pos;
    for (let team = 0; team < 2; team++) {
      let near = 0;
      for (const car of world.cars) {
        if (car.team !== team || car.isDemoed) continue;
        const p = car.body.pos;
        if (Math.hypot(p.x - ball.x, p.y - ball.y, p.z - ball.z) < 10) near++;
        const ts = stats.teams[team];
        ts.boostAvg += car.boost;
        if (car.isBoosting) ts.boosting++;
        if (car.up.z < -0.3) ts.upside++;
        if (!car.isOnGround) ts.air++;
        const info = botInfo(car);
        if (info) {
          const mech = Number(info.mech);
          const key = mech ? ['', 'dodge', 'jump', 'aerial', 'unstick'][mech] : !car.isOnGround ? 'recover' : info.kind === 3 ? 'cover' : info.kind === 1 ? 'kickoff' : info.kind === 0 ? 'idle' : info.go ? 'ball' : 'wait';
          ts.states[key] = (ts.states[key] ?? 0) + 1;
        }
      }
      if (near >= 2) stats.teams[team].pile++;
    }
    for (const car of world.cars) {
      if (o.idle === car.team) continue;
      const a = anchors[car.id];
      const p = car.body.pos;
      if (car.isDemoed || Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z) > 6) {
        a.x = p.x; a.y = p.y; a.z = p.z; a.tick = world.tick;
      } else if (world.tick - a.tick > 6 * K.TICK_RATE && Math.hypot(ball.x - a.x, ball.y - a.y) > 30) {
        stats.stuck++;
        const info = botInfo(car);
        stats.stuckLog.push(`t=${(tick * K.DT).toFixed(1)} car ${car.id} team ${car.team} at ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)} up.z ${car.up.z.toFixed(2)} ground ${car.isOnGround} ball ${ball.x.toFixed(1)},${ball.y.toFixed(1)} plan ${JSON.stringify(info)}`);
        a.tick = world.tick;
      }
    }
  }
  for (const ts of stats.teams) {
    const n = Math.max(1, playTicks * o.size);
    ts.boostAvg /= n; ts.boosting /= n; ts.upside /= n; ts.air /= n;
    ts.pile /= Math.max(1, playTicks);
    for (const k of Object.keys(ts.states)) ts.states[k] = Math.round((ts.states[k] / n) * 1000) / 10;
  }
  if (stats.kickoffs) stats.kickoffTouch /= stats.kickoffs;
  stats.steerDelta = steerSum / Math.max(1, steerN);
  stats.boostTaps = taps / botCount / stats.minutes;
  return stats;
}

export function line(name: string, s: MatchStats): string {
  const [a, b] = s.teams;
  const f = (x: number, d = 1): string => x.toFixed(d);
  const m = s.minutes;
  return `${name.padEnd(26)} ${String(a.goals).padStart(2)}-${String(b.goals).padEnd(2)} og ${a.ownGoals}/${b.ownGoals} shots ${a.shots}/${b.shots} saves ${a.saves}/${b.saves} touch/min ${f(a.touches / m)}/${f(b.touches / m)} pile ${f(a.pile * 100)}%/${f(b.pile * 100)}% boost ${f(a.boostAvg, 0)}/${f(b.boostAvg, 0)} on ${f(a.boosting * 100, 0)}%/${f(b.boosting * 100, 0)}% pads/min ${f(a.pads / m)}/${f(b.pads / m)} upside ${f(a.upside * 100)}%/${f(b.upside * 100)}% air ${f(a.air * 100, 0)}%/${f(b.air * 100, 0)}% jumps/min ${f(a.jumps / m)}/${f(b.jumps / m)} dodges/min ${f(a.dodges / m)}/${f(b.dodges / m)} stuck ${s.stuck} ko ${f(s.kickoffTouch, 2)}s ${f((s.botMs / s.botCalls) * 1000, 1)}us`;
}
