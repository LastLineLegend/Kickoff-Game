// Events on a page that plays ahead of the host and is corrected by it.
//
// The simulation says what happened on each step (a hit, a bounce, a jump, a pad taken). A page that predicts,
// rewinds and plays the same steps again would say each of them again, would say some that turn out never to have
// happened, and would miss those the host saw between two of its states. Three rules settle it:
//
//  1. ONE-SHOTS (hits, bounces, bumps, jumps, dodges, landings, pads): fired the first time a step is played, at the
//     front of the prediction, so the player hears their own jump at once. Steps played again after a correction
//     fire only what was not fired before. The host also tells what it saw; each of those is paired with a one-shot this page already fired
//     (same kind, same car, within a fifth of a second), and only an unpaired one is fired, late. So nothing fires
//     twice and nothing the host saw is lost. A one-shot this page fired that the host never confirms was a wrong
//     guess: it has played and is over; nothing of it stays.
//  2. WHAT MUST NOT BE GUESSED (goals, demolitions): the predicting world cannot produce them at all (its goals and
//     demolitions are switched off), so they only ever come from the host. The ball flies on into the net and the
//     car is shoved, until the host's word arrives.
//  3. LEVELS (boosting or not, demolished or not, and everything about the match: countdown, kickoff, clock calls,
//     overtime, full time, replay): not taken from events at all but from comparing what is on show now with what was
//     on show last frame. A wrong guess corrects itself on the next state and its "end" is fired like any other
//     change, so nothing can linger and nothing depends on a message getting through.

import type { Car } from '../sim/car.ts';
import type { World, WorldEvent } from '../sim/world.ts';
import type { Match, MatchEvent, MatchPhase } from '../game/match.ts';
import { CAR_EVENT_CODE, EV, type NetEvent, carEventName, fromWorldEvent, toWorldEvent } from './wire.ts';

export type CarEventOut = { car: number; e: { type: string; value?: number } };
const LEVEL_CAR_EVENTS = new Set(['boostStart', 'boostEnd', 'demolished', 'respawned']);
export const MATCH_WINDOW = 24; // steps either side within which a host's event is the one this page already fired

type Fired = { code: number; a: number; b: number; tick: number; paired: boolean };

export class EventBook {
  // what the game should now show and sound, filled during a frame and emptied by the game
  world: WorldEvent[] = [];
  car: CarEventOut[] = [];
  match: MatchEvent[] = [];
  private fired: Fired[] = Array.from({ length: 96 }, () => ({ code: -1, a: 0, b: 0, tick: -1e9, paired: true }));
  private at = 0;
  private lastSeq = -1;
  private scratch: NetEvent = { seq: 0, tick: 0, code: 0, a: -1, b: -1, value: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
  stats = { predicted: 0, found: 0, paired: 0, late: 0, unconfirmed: 0 };
  // levels on show
  private boosting: boolean[] = [];
  private demoed: boolean[] = [];
  private m = { known: false, phase: 'playing' as MatchPhase, phaseTime: 0, clock: 0, overtime: false, score0: 0, score1: 0, kickoffs: 0, called: 0, stage: 0 };

  get heardSeq(): number { return this.lastSeq < 0 ? 0 : this.lastSeq; }

  clear(): void {
    this.world.length = 0; this.car.length = 0; this.match.length = 0;
  }

  private note(code: number, a: number, b: number, tick: number): void {
    const f = this.fired[this.at];
    if (f.code >= 0 && !f.paired) this.stats.unconfirmed++;
    f.code = code; f.a = a; f.b = b; f.tick = tick; f.paired = false;
    this.at = (this.at + 1) % this.fired.length;
  }

  // Rule 1, first half: a step played for the first time. Takes the world's and cars' events and empties them.
  predicted(world: World, tick: number): void {
    for (const e of world.events) {
      if (e.type === 'goal' || e.type === 'demo') continue; // cannot happen here; never guessed
      if (!fromWorldEvent(e, this.scratch)) continue;
      this.world.push(e);
      this.note(this.scratch.code, this.scratch.a, this.scratch.b, tick);
      this.stats.predicted++;
    }
    world.events.length = 0;
    for (const car of world.cars) {
      for (const e of car.events) {
        if (LEVEL_CAR_EVENTS.has(e.type)) continue;
        const code = CAR_EVENT_CODE[e.type];
        if (code === undefined) continue;
        this.car.push({ car: car.id, e });
        this.note(code, car.id, -1, tick);
        this.stats.predicted++;
      }
      car.events.length = 0;
    }
  }
  private has(code: number, a: number, b: number, tick: number): boolean {
    for (const f of this.fired) {
      if (f.code !== code) continue;
      if (code === EV.pad ? f.b !== b : f.a !== a) continue;
      const d = f.tick - tick;
      if (d <= MATCH_WINDOW && d >= -MATCH_WINDOW) return true;
    }
    return false;
  }
  // A step played again after a correction. What it says has nearly always been said already (rule 1). Something new
  // (the corrected world has a car reaching the ball that the guess had missing it) is fired now and remembered,
  // so that the host's own word on it pairs up later.
  replayed(world: World, tick: number): void {
    for (const e of world.events) {
      if (e.type === 'goal' || e.type === 'demo') continue;
      if (!fromWorldEvent(e, this.scratch)) continue;
      if (this.has(this.scratch.code, this.scratch.a, this.scratch.b, tick)) continue;
      this.world.push(e);
      this.note(this.scratch.code, this.scratch.a, this.scratch.b, tick);
      this.stats.found++;
    }
    world.events.length = 0;
    for (const car of world.cars) {
      for (const e of car.events) {
        if (LEVEL_CAR_EVENTS.has(e.type)) continue;
        const code = CAR_EVENT_CODE[e.type];
        if (code === undefined || this.has(code, car.id, -1, tick)) continue;
        this.car.push({ car: car.id, e });
        this.note(code, car.id, -1, tick);
        this.stats.found++;
      }
      car.events.length = 0;
    }
  }

  // Rule 1, second half, and rule 2: what the host says happened. `first` is true for the first state this page hears
  // (it joined part-way: what happened before it came is not shown).
  confirmed(events: NetEvent[], n: number, world: World, first: boolean): void {
    for (let k = 0; k < n; k++) {
      const e = events[k];
      if (this.lastSeq >= 0) {
        const d = (e.seq - this.lastSeq) & 0xffff;
        if (d === 0 || d >= 32768) continue; // heard before
      }
      this.lastSeq = e.seq;
      if (first) continue;
      // a pad is the same pad whoever took it; everything else is told apart by who did it
      let best: Fired | null = null;
      for (const f of this.fired) {
        if (f.paired || f.code !== e.code) continue;
        if (e.code === EV.pad ? f.b !== e.b : f.a !== e.a) continue;
        const d = Math.abs(f.tick - e.tick);
        if (d <= MATCH_WINDOW && (!best || d < Math.abs(best.tick - e.tick))) best = f;
      }
      if (best) {
        best.paired = true;
        this.stats.paired++;
        continue;
      }
      this.stats.late++;
      const name = carEventName(e.code);
      if (name) {
        if (e.a >= 0 && e.a < world.cars.length) this.car.push({ car: e.a, e: name === 'land' ? { type: name, value: e.value } : { type: name } });
      } else {
        const we = toWorldEvent(e, world);
        if (we) this.world.push(we);
      }
    }
  }

  // Rule 3: compare what is on show with last frame's. `quiet` only notes the levels (after a join, or a host change).
  levels(world: World, match: Match, quiet = false): void {
    const cars: Car[] = world.cars;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (this.boosting[i] !== undefined && !quiet) {
        if (c.isDemoed !== this.demoed[i]) this.car.push({ car: i, e: { type: c.isDemoed ? 'demolished' : 'respawned' } });
        // a demolished car's flame goes out with it
        const b = c.isBoosting && !c.isDemoed;
        if (b !== this.boosting[i]) this.car.push({ car: i, e: { type: b ? 'boostStart' : 'boostEnd' } });
      }
      this.boosting[i] = c.isBoosting && !c.isDemoed;
      this.demoed[i] = c.isDemoed;
    }
    const m = this.m;
    const kickoffs = match.kickoffCount;
    const stage = match.phase === 'countdown' ? Math.min(3, Math.floor(match.phaseTime + 1e-9)) : match.phase === 'warmup' ? 0 : 4;
    if (m.known && !quiet) {
      const out = this.match;
      if (match.phase === 'replay' && m.phase !== 'replay') out.push({ type: 'replayStart' });
      if (match.phase !== 'replay' && m.phase === 'replay') out.push({ type: 'replayEnd' });
      const s0 = match.score[0], s1 = match.score[1];
      if (s0 + s1 > m.score0 + m.score1) {
        const g = match.lastGoal;
        const team = s1 > m.score1 ? 1 : 0;
        out.push({ type: 'goal', team, scorer: g ? g.scorer : -1, speedKph: g?.speedKph ?? 0, pos: g ? { ...g.pos } : { x: 0, y: 0, z: 0 } });
      }
      if (match.overtime && !m.overtime) out.push({ type: 'overtime' });
      if (kickoffs !== m.kickoffs) {
        out.push({ type: 'kickoffReset' });
        m.stage = 0;
      }
      // 3, 2, 1 as each second of the countdown passes, GO when play begins
      if (kickoffs === m.kickoffs || m.stage === 0) {
        for (let st = m.stage + 1; st <= stage; st++) out.push({ type: 'countdown', n: (4 - st) as 3 | 2 | 1 | 0 });
      }
      if (match.phase === 'playing' && !match.overtime) {
        for (const mark of [60, 30]) {
          if (m.clock > mark && match.clock <= mark && m.clock - match.clock < 5) out.push({ type: 'message', text: mark === 60 ? 'One minute remaining' : '30 seconds remaining' });
        }
        const called = match.calledSeconds;
        if (called !== m.called) {
          for (let sec = 10; sec >= 1; sec--) if (called & (1 << sec) && !(m.called & (1 << sec))) out.push({ type: 'message', text: String(sec) });
        }
      }
      if (match.phase === 'ended' && m.phase !== 'ended') out.push({ type: 'ended', winner: s0 > s1 ? 0 : 1 });
    }
    m.known = true;
    m.phase = match.phase; m.phaseTime = match.phaseTime; m.clock = match.clock; m.overtime = match.overtime;
    m.score0 = match.score[0]; m.score1 = match.score[1]; m.kickoffs = kickoffs; m.called = match.calledSeconds;
    if (stage > m.stage || quiet) m.stage = stage;
  }
}
