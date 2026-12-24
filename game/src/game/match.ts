// Match flow: kickoff countdown, clock, goals, overtime, the end. Free play is the same world with no clock.
// Runs once per simulation step, before the world steps.

import * as K from '../sim/consts.ts';
import type { World } from '../sim/world.ts';
import { type V3, add, len, norm, scale, sub, v3 } from '../sim/vec.ts';
import { type Award, MatchStats, type PlayerStats } from './stats.ts';

export type MatchMode = 'freeplay' | 'match';
export type MatchPhase = 'warmup' | 'countdown' | 'playing' | 'goal' | 'replay' | 'ended';

export type MatchEvent =
  | { type: 'countdown'; n: 3 | 2 | 1 | 0 } // 0 = GO
  | { type: 'goal'; team: 0 | 1; scorer: number; speedKph: number; pos: V3 }
  | { type: 'kickoffReset' }
  | { type: 'message'; text: string }
  | { type: 'overtime' }
  | { type: 'ended'; winner: 0 | 1 }
  | { type: 'replayStart' }
  | { type: 'replayEnd' };

// Everything a match remembers between steps, for online play: the host's match is told to the other pages, which
// load it and carry it forward themselves until the next telling (see src/net).
export type MatchState = {
  mode: MatchMode; phase: MatchPhase; phaseTime: number; clock: number; overtime: boolean; clockRunning: boolean;
  score: [number, number]; timeScale: number;
  lastGoal: { team: 0 | 1; scorer: number; tick: number; pos: V3; speedKph?: number } | null;
  order: number[]; kickoffIndex: number; sinceGo: number; waitingForGround: boolean;
  frozen: { x: number; y: number }[];
  pendingKnock: { car: number; at: number; dv: V3 }[];
  endAnnounced: number[];
  players: PlayerStats[]; awards: Award[]; awardSeq: number; mvp: number;
};

export const MATCH_LENGTH = 300;
const COUNTDOWN = 4.0;
const WARMUP = 1.5;
const GOAL_WAIT = 3.0; // game seconds between a goal and the reset (or replay)

export class Match {
  mode: MatchMode = 'freeplay';
  phase: MatchPhase = 'playing';
  phaseTime = 0;
  clock = MATCH_LENGTH;
  overtime = false;
  clockRunning = false;
  score: [number, number] = [0, 0];
  events: MatchEvent[] = [];
  timeScale = 1; // the post-goal slow motion; the game loop reads it
  goalResetInFreeplay = true;
  replaysEnabled = true;
  lastGoal: { team: 0 | 1; scorer: number; tick: number; pos: V3; speedKph?: number } | null = null;
  // Online play. A page that is shown another page's match carries it forward but leaves the calls that depend on
  // exactly where the ball is (goals, full time) to that page: `authority` is false there.
  authority = true;
  steadyTime = false; // no slow motion after a goal: every page's clock must run at the same rate
  private order = [0, 1, 2, 3, 4];
  private kickoffIndex = 0;
  private sinceGo = 0;
  private frozen: { x: number; y: number }[] = [];
  private pendingKnock: { car: number; at: number; dv: V3 }[] = [];
  private endAnnounced = new Set<number>();
  private waitingForGround = false;
  stats = new MatchStats(); // points, goals, assists, saves, shots, demolitions (stats.ts)
  mvp = -1; // at full time

  start(world: World, mode: MatchMode): void {
    this.mode = mode;
    this.score = [0, 0];
    this.clock = world.rules.seconds;
    this.overtime = false;
    this.endAnnounced.clear();
    this.waitingForGround = false;
    this.lastGoal = null;
    this.stats.reset(world.cars.length);
    this.mvp = -1;
    // one shuffled order per match
    this.order = [0, 1, 2, 3, 4];
    for (let i = this.order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.order[i], this.order[j]] = [this.order[j], this.order[i]];
    }
    this.kickoffIndex = 0;
    if (mode === 'freeplay') {
      world.kickoff([4]);
      this.phase = 'playing';
      this.clockRunning = false;
      this.timeScale = 1;
    } else {
      this.beginKickoff(world, true);
    }
  }

  private beginKickoff(world: World, first: boolean): void {
    const o = this.order;
    const k = this.kickoffIndex++;
    world.serve = ((o[0] + k) % 2) as 0 | 1; // Volleyball, Homing Ball: the ball starts on each team's side in turn
    world.kickoff([o[k % 5], o[(k + 1) % 5], o[(k + 2) % 5], o[(k + 3) % 5], o[(k + 4) % 5]]);
    this.frozen = world.cars.map((c) => ({ x: c.body.pos.x, y: c.body.pos.y }));
    this.phase = first ? 'warmup' : 'countdown';
    this.phaseTime = 0;
    this.clockRunning = false;
    this.timeScale = 1;
    this.pendingKnock = [];
    this.stats.kickoff();
    this.events.push({ type: 'kickoffReset' });
  }

  get frozenCars(): boolean {
    return this.phase === 'warmup' || this.phase === 'countdown' || this.phase === 'ended';
  }

  // Before the world steps: gate inputs.
  pre(world: World): void {
    if (this.frozenCars) {
      for (const car of world.cars) {
        const steer = car.controls.steer;
        Object.assign(car.controls, { throttle: 0, steer, pitch: 0, yaw: 0, roll: 0, jump: false, boost: false, handbrake: false });
      }
    }
  }

  // After the world stepped: hold frozen cars, run the phase clock, handle goals.
  post(world: World, goals: { team: 0 | 1; pos: V3; speed: number }[], demos: { car: number; other: number }[] = []): void {
    const dt = K.DT;
    this.phaseTime += dt;
    if (this.mode === 'freeplay') {
      for (const g of goals) {
        this.onGoal(world, g);
      }
      if (this.phase === 'goal') {
        this.runGoalPhase(world);
        if (this.replaysEnabled && this.goalResetInFreeplay && this.phaseTime >= GOAL_WAIT) {
          // as in the reference's free play: the goal is replayed, then the car goes back to a kickoff spot
          this.phase = 'replay';
          this.phaseTime = 0;
          this.timeScale = 1;
          this.events.push({ type: 'replayStart' });
        } else if (!(this.replaysEnabled && this.goalResetInFreeplay) && this.phaseTime >= (this.goalResetInFreeplay ? 2.0 : 0.6)) {
          if (this.goalResetInFreeplay) world.kickoff([4]);
          else world.resetBall();
          this.phase = 'playing';
          this.timeScale = 1;
          this.events.push({ type: 'kickoffReset' });
        }
      }
      return;
    }

    if (this.frozenCars && this.phase !== 'ended') {
      for (let i = 0; i < world.cars.length; i++) {
        const c = world.cars[i];
        const f = this.frozen[i];
        if (!f) continue;
        c.body.pos.x = f.x;
        c.body.pos.y = f.y;
        c.body.vel.x = 0;
        c.body.vel.y = 0;
        c.body.angVel = v3();
      }
      world.ball.vel = v3();
      world.ball.angVel = v3();
    }

    switch (this.phase) {
      case 'warmup':
        if (this.phaseTime >= WARMUP) {
          this.phase = 'countdown';
          this.phaseTime = 0;
        }
        break;
      case 'countdown': {
        const prev = this.phaseTime - dt;
        for (const [t, n] of [[1, 3], [2, 2], [3, 1], [4, 0]] as const) {
          if (prev < t && this.phaseTime >= t) this.events.push({ type: 'countdown', n });
        }
        if (this.phaseTime >= COUNTDOWN) {
          this.phase = 'playing';
          this.phaseTime = 0;
          this.sinceGo = 0;
          world.release();
        }
        break;
      }
      case 'playing': {
        this.sinceGo += dt;
        if (this.authority && this.mode === 'match') this.stats.step(world, demos);
        // (Volleyball's serve can land untouched in less than that, so there it runs from "go")
        if (!this.clockRunning && (world.ballLastTouch.tick > world.tick - 3 || this.sinceGo >= 5 || world.rules.mode === 'volleyball')) this.clockRunning = true;
        if (this.clockRunning) {
          if (this.overtime) this.clock += dt;
          else if (!this.waitingForGround) {
            const before = this.clock;
            this.clock = Math.max(0, this.clock - dt);
            for (const m of [60, 30]) {
              if (before > m && this.clock <= m) this.events.push({ type: 'message', text: m === 60 ? 'One minute remaining' : '30 seconds remaining' });
            }
            const sec = Math.ceil(this.clock);
            if (sec <= 10 && sec >= 1 && !this.endAnnounced.has(sec) && this.clock <= sec && before > sec - 1 + 1e-9 && Math.ceil(before) !== sec) {
              // handled below
            }
            if (sec <= 10 && sec >= 1 && !this.endAnnounced.has(sec)) {
              this.endAnnounced.add(sec);
              this.events.push({ type: 'message', text: String(sec) });
            }
            if (this.clock <= 0) this.waitingForGround = true;
          }
        }
        for (const g of goals) {
          this.onGoal(world, g);
          break;
        }
        if (this.phase === 'playing' && this.waitingForGround && this.authority) {
          // time is up: play on until the ball touches the ground
          const b = world.ball;
          const onGround = b.pos.z <= world.rules.ballRadius + K.ARENA.margin + 0.06;
          if (onGround || len(b.vel) < 0.01) this.finishRegulation(world);
        }
        break;
      }
      case 'goal':
        this.runGoalPhase(world);
        if (this.phaseTime >= GOAL_WAIT) {
          const cap = world.rules.goalsToWin; // the first to this many wins there and then (0: no such rule)
          if (this.overtime || (cap > 0 && Math.max(this.score[0], this.score[1]) >= cap) || (this.clock <= 0 && this.score[0] !== this.score[1])) {
            this.end(world);
          } else if (this.clock <= 0) {
            this.startOvertime(world);
          } else if (this.replaysEnabled) {
            this.phase = 'replay';
            this.phaseTime = 0;
            this.timeScale = 1;
            this.events.push({ type: 'replayStart' });
          } else {
            this.beginKickoff(world, false);
          }
        }
        break;
      case 'replay':
        // the game layer plays the replay and calls endReplay()
        break;
      case 'ended':
        break;
    }
  }

  endReplay(world: World): void {
    if (this.phase !== 'replay') return;
    this.events.push({ type: 'replayEnd' });
    if (this.mode === 'freeplay') {
      // free play has no countdown: straight back to play from a kickoff spot
      world.kickoff([this.kickoffIndex++ % 5]);
      this.phase = 'playing';
      this.phaseTime = 0;
      this.timeScale = 1;
      this.events.push({ type: 'kickoffReset' });
      return;
    }
    this.beginKickoff(world, false);
  }

  private finishRegulation(world: World): void {
    this.waitingForGround = false;
    if (this.score[0] === this.score[1]) this.startOvertime(world);
    else this.end(world);
  }
  private startOvertime(world: World): void {
    this.overtime = true;
    this.clock = 0;
    this.waitingForGround = false;
    this.events.push({ type: 'overtime' });
    this.beginKickoff(world, false);
  }
  private end(world: World): void {
    if (this.authority && this.mode === 'match') this.mvp = this.stats.mvp(world, this.score[0] > this.score[1] ? 0 : 1);
    this.phase = 'ended';
    this.phaseTime = 0;
    this.timeScale = 1;
    this.clockRunning = false;
    this.events.push({ type: 'ended', winner: this.score[0] > this.score[1] ? 0 : 1 });
  }

  // Free play: a reset after a goal drops the goal's wait, so no replay comes up later (blendi, 2026-11-24)
  cancelGoal(): void {
    if (this.mode !== 'freeplay' || this.phase !== 'goal') return;
    this.phase = 'playing';
    this.phaseTime = 0;
    this.timeScale = 1;
    this.pendingKnock = [];
  }

  private onGoal(world: World, g: { team: 0 | 1; pos: V3; speed: number }): void {
    if (this.phase !== 'playing') return;
    this.score[g.team]++;
    // in a match the goal is the scoring side's (an own goal has no scorer); free play's is whoever touched it last
    const scorer = this.mode === 'match' && this.authority ? this.stats.goal(world, g.team, this.overtime).scorer : world.ballLastTouch.car;
    this.lastGoal = { team: g.team, scorer, tick: world.tick, pos: g.pos, speedKph: g.speed * K.TO_CM * 0.036 };
    this.phase = 'goal';
    this.phaseTime = 0;
    this.clockRunning = false;
    world.ballGone = true;
    world.ball.vel = v3();
    world.ball.angVel = v3();
    this.events.push({ type: 'goal', team: g.team, scorer, speedKph: g.speed * K.TO_CM * 0.036, pos: g.pos });
    // the blast throws every car away from the goal
    const side = g.pos.y > 0 ? 1 : -1;
    const centre = add(g.pos, v3(0, -side * 500 * K.CM, -500 * K.CM));
    this.pendingKnock = [];
    for (const car of world.cars) {
      if (car.isDemoed) continue;
      const d = sub(car.body.pos, centre);
      const r = len(d) * K.TO_CM;
      if (r >= 3000) continue;
      const dv = 5000 * Math.pow(1 - r / 3000, 0.1) * K.CM;
      this.pendingKnock.push({ car: car.id, at: r / 10000, dv: scale(norm(d), dv) });
    }
  }

  private runGoalPhase(world: World): void {
    const t = this.phaseTime;
    // slow motion dip
    if (this.steadyTime || t < 0.125) this.timeScale = 1;
    else if (t < 0.225) this.timeScale = 1 + ((t - 0.125) / 0.1) * (0.1875 - 1);
    else if (t < 0.625) this.timeScale = 0.1875 + ((t - 0.225) / 0.4) * (1 - 0.1875);
    else this.timeScale = 1;
    for (const k of this.pendingKnock) {
      if (k.at >= 0 && t >= k.at) {
        const car = world.cars[k.car];
        car.velocityImpulseCache = add(car.velocityImpulseCache, k.dv);
        car.body.angVel = add(car.body.angVel, v3((k.dv.y) * 0.02, -(k.dv.x) * 0.02, 0));
        k.at = -1;
      }
    }
  }

  // how many kickoffs there have been, and which of the last ten seconds have been called (bit n = n seconds)
  get kickoffCount(): number { return this.kickoffIndex; }
  get calledSeconds(): number {
    let m = 0;
    for (const n of this.endAnnounced) m |= 1 << n;
    return m;
  }

  // ---- saving and restoring, for online play ----
  save(): MatchState {
    return {
      mode: this.mode, phase: this.phase, phaseTime: this.phaseTime, clock: this.clock, overtime: this.overtime, clockRunning: this.clockRunning,
      score: [this.score[0], this.score[1]], timeScale: this.timeScale,
      lastGoal: this.lastGoal ? { ...this.lastGoal, pos: { ...this.lastGoal.pos } } : null,
      order: [...this.order], kickoffIndex: this.kickoffIndex, sinceGo: this.sinceGo, waitingForGround: this.waitingForGround,
      frozen: this.frozen.map((f) => ({ x: f.x, y: f.y })),
      pendingKnock: this.pendingKnock.map((k) => ({ car: k.car, at: k.at, dv: { ...k.dv } })),
      endAnnounced: [...this.endAnnounced].sort((a, b) => a - b),
      players: this.stats.players.map((x) => ({ ...x })), awards: this.stats.awards.map((x) => ({ ...x })), awardSeq: this.stats.seq, mvp: this.mvp,
    };
  }
  load(s: MatchState): void {
    this.mode = s.mode; this.phase = s.phase; this.phaseTime = s.phaseTime; this.clock = s.clock; this.overtime = s.overtime;
    this.clockRunning = s.clockRunning; this.score = [s.score[0], s.score[1]]; this.timeScale = s.timeScale;
    this.lastGoal = s.lastGoal ? { ...s.lastGoal, pos: { ...s.lastGoal.pos } } : null;
    this.order = [...s.order]; this.kickoffIndex = s.kickoffIndex; this.sinceGo = s.sinceGo; this.waitingForGround = s.waitingForGround;
    this.frozen = s.frozen.map((f) => ({ x: f.x, y: f.y }));
    this.pendingKnock = s.pendingKnock.map((k) => ({ car: k.car, at: k.at, dv: { ...k.dv } }));
    this.endAnnounced = new Set(s.endAnnounced);
    if (s.players) { this.stats.players = s.players.map((x) => ({ ...x })); this.stats.awards = s.awards.map((x) => ({ ...x })); this.stats.seq = s.awardSeq; this.mvp = s.mvp; }
  }

  clockText(): string {
    if (this.mode === 'freeplay') return '';
    const t = this.overtime ? this.clock : Math.ceil(this.clock - 1e-6);
    const s = Math.max(0, Math.floor(t));
    return `${this.overtime ? '+' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
}
