// Player stats in a match: points, goals, assists, saves, shots and demolitions, and the awards that pop up as they
// are earned (as in the genre's reference). The page that runs the match (the host online) works them out; everyone
// else is told them with the match (net/wire.ts) and shows the awards from the same list.
//
// A touch is judged once the car has let go of the ball (a dribble is one touch), from two paths of the ball on its
// own (bot/predict.ts): from just BEFORE the touch (the ball as it was on the step before) and from AFTER it.
//  - shot on goal: struck from at least SHOT_FROM into the attacking half (a kickoff, or a hit from deep, is not one),
//    it goes into the other goal within SHOT_S at SHOT_SPEED or more on average (a slow roll that would trickle in is
//    not one), and it was not already going in before (a tap on a ball that was going in anyway is not a new shot);
//  - save: before, it was going into the toucher's own goal by that same test; after, it is not (epic: it was under
//    EPIC_S from going in);
//  - clear: from the toucher's own third, sent hard up the pitch and out of that third;
//  - centre: from out wide in the attacking third, sent across into the middle in front of goal.
// A goal goes to the last player of the scoring team to touch the ball, even if a defender deflected it after (an own
// goal nobody on the scoring side touched has no scorer); an assist to the teammate who touched it before the scorer
// did, within ASSIST_S, if nobody on the other side touched it in between. tests/stats.test.ts tries every rule.

import * as K from '../sim/consts.ts';
import { NORMAL } from '../sim/rules.ts';
import { makePlay } from '../sim/play.ts';
import type { World } from '../sim/world.ts';
import { type BallPath, PATH_DT, makePath, predictBall } from './bot/predict.ts';

export type AwardKind =
  | 'goal' | 'aerialGoal' | 'longGoal' | 'overtimeGoal' | 'hatTrick' | 'assist'
  | 'save' | 'epicSave' | 'shot' | 'clear' | 'centre' | 'demolition';
export const AWARD_KINDS: AwardKind[] = ['goal', 'aerialGoal', 'longGoal', 'overtimeGoal', 'hatTrick', 'assist', 'save', 'epicSave', 'shot', 'clear', 'centre', 'demolition'];
// The reference's points (blendi, 2026-11-24: "exactly the same", no extras of our own). The bonus kinds stay in the
// list only so the wire's numbering is unchanged: they are never given.
export const AWARD: Record<AwardKind, { label: string; points: number }> = {
  goal: { label: 'Goal', points: 100 },
  aerialGoal: { label: 'Aerial goal', points: 25 },
  longGoal: { label: 'Long goal', points: 25 },
  overtimeGoal: { label: 'Overtime goal', points: 25 },
  hatTrick: { label: 'Hat trick', points: 25 },
  assist: { label: 'Assist', points: 50 },
  save: { label: 'Save', points: 50 },
  epicSave: { label: 'Epic save', points: 75 },
  shot: { label: 'Shot on goal', points: 10 },
  clear: { label: 'Clear', points: 20 },
  centre: { label: 'Centre', points: 10 },
  demolition: { label: 'Demolition', points: 0 },
};

export type PlayerStats = { score: number; goals: number; assists: number; saves: number; shots: number; demos: number };
export type Award = { seq: number; car: number; kind: AwardKind };
const blank = (): PlayerStats => ({ score: 0, goals: 0, assists: 0, saves: 0, shots: 0, demos: 0 });

type Touch = { car: number; team: 0 | 1; tick: number; air: boolean; ballZ: number; y: number; shot: boolean };
type Pending = { car: number; team: 0 | 1; last: number; threat: number; alreadyIn: boolean; air: boolean; ballZ: number; x: number; y: number };

const HY = K.ARENA.halfY, HX = K.ARENA.halfX;
export const STATS_RULES = {
  SHOT_S: 4.0, // a shot goes in within this many seconds of the touch ...
  SHOT_SPEED: 900 * K.CM, // ... and gets there at least this fast on average (a slow trickle from far off is no shot)
  SHOT_FROM: 500 * K.CM, // ... struck at least this far into the attacking half (no shots from a kickoff or from deep)
  THREAT_S: 4.0, // a save stops a ball that would have gone in within this, as fast as a shot (the same test)
  EPIC_S: 0.5,
  ASSIST_S: 5,
  THIRD: HY / 3,
  CLEAR_SPEED: 1300 * K.CM, // up the pitch, after the touch
  CLEAR_OUT_S: 2, // ... and out of the toucher's own third within this
  WIDE: HX * 0.45, // a centre starts at least this far out
  MIDDLE: HX * 0.25, // ... and goes within this of the middle, in the attacking third
  CENTRE_S: 2,
  REPEAT_S: 3, // a player's clears (and centres) at least this far apart
  TOUCH_POINTS: 2, // every touch of the ball (a dribble is one), as the reference; not shown, not on the scoreboard
  AERIAL_Z: 300 * K.CM, // an aerial goal: the scorer in the air and the ball at least this high at the touch
  LET_GO: 3, // steps without contact after which a touch is over
};
const R = STATS_RULES;
const KEEP_AWARDS = 8;

export class MatchStats {
  players: PlayerStats[] = [];
  awards: Award[] = []; // the newest last
  seq = 0;
  private history: Touch[] = [];
  private pending: Pending | null = null;
  private before: BallPath = makePath();
  private after: BallPath = makePath();
  // the ball as it was at the end of the last step, to see where it was heading before a touch
  private prev = { tick: -1, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, angVel: { x: 0, y: 0, z: 0 }, gone: true, rules: NORMAL, play: makePlay('soccer') };
  private quiet = new Map<string, number>(); // `${kind}:${car}` -> tick it was last given (clears and centres)

  reset(cars: number): void {
    this.players = Array.from({ length: cars }, blank);
    this.awards = [];
    this.seq = 0;
    this.kickoff();
    this.quiet.clear();
    this.totals = {};
  }
  // a new kickoff: what happened before it is not part of the next goal
  kickoff(): void {
    this.history = [];
    this.pending = null;
    this.prev.tick = -1;
  }

  private give(car: number, kind: AwardKind, count?: keyof PlayerStats): void {
    const p = this.players[car];
    if (!p) return;
    p.score += AWARD[kind].points;
    if (count) p[count]++;
    this.seq = (this.seq + 1) & 0xffff;
    this.awards.push({ seq: this.seq, car, kind });
    this.totals[kind] = (this.totals[kind] ?? 0) + 1;
    if (this.awards.length > KEEP_AWARDS) this.awards.shift();
  }

  // Seconds (from the path's start) until the ball goes into the goal `team` defends, or -1.
  private static into(path: BallPath, defending: 0 | 1): number {
    if (path.goalIndex < 0 || path.goalTeam === defending) return -1; // goalTeam is the side that scores
    return path.goalIndex * PATH_DT;
  }
  // The same, only for a ball that goes in like a shot: within SHOT_S and fast enough on average. Else -1.
  private static onTarget(path: BallPath, defending: 0 | 1): number {
    const s = MatchStats.into(path, defending);
    if (s < 0 || s > R.SHOT_S) return -1;
    const i = path.goalIndex;
    const d = Math.hypot(path.x[i] - path.x[0], path.y[i] - path.y[0], path.z[i] - path.z[0]);
    return s <= 0 || d / s >= R.SHOT_SPEED ? s : -1;
  }
  totals: Record<string, number> = {}; // how many of each award this match (for tests; not sent)

  // One step of play, after the world stepped. `demos`: [attacker, victim] pairs this step.
  step(world: World, demos: { car: number; other: number }[]): void {
    for (const d of demos) {
      const a = world.cars[d.car], v = world.cars[d.other];
      if (a && v && a.team !== v.team && this.players[d.car]) this.players[d.car].demos++; // counted, no points (as the reference)
    }
    const t = world.tick;
    const lt = world.ballLastTouch;
    const touchedNow = lt.tick === t - 1 && lt.car >= 0 && !!world.cars[lt.car];
    const p = this.pending;
    if (p && (touchedNow ? lt.car !== p.car : t - 1 - p.last >= R.LET_GO)) {
      // the car has let go, or someone else has the ball now: judge the touch from where the ball is heading now
      // (when someone else touched it this step, from the ball as it was before their touch)
      if (touchedNow) this.predictFromPrev();
      else predictBall(world, this.after);
      this.judge(p, touchedNow ? this.before : this.after);
      this.pending = null;
    }
    if (touchedNow) {
      const car = world.cars[lt.car];
      const b = world.ball.pos;
      if (this.pending && this.pending.car === lt.car) {
        const q = this.pending;
        q.last = lt.tick; q.air = !car.isOnGround; q.ballZ = b.z; q.x = b.x; q.y = b.y;
      } else {
        // where the ball was heading on the step before this touch
        let threat = -1, alreadyIn = false;
        if (this.prev.tick === t - 1 && !this.prev.gone) {
          this.predictFromPrev();
          threat = MatchStats.onTarget(this.before, car.team);
          alreadyIn = MatchStats.onTarget(this.before, (1 - car.team) as 0 | 1) >= 0;
        }
        this.pending = { car: lt.car, team: car.team, last: lt.tick, threat, alreadyIn, air: !car.isOnGround, ballZ: b.z, x: b.x, y: b.y };
        const pl = this.players[lt.car];
        if (pl) { pl.score += R.TOUCH_POINTS; this.totals.touch = (this.totals.touch ?? 0) + 1; }
      }
    }
    const b = world.ball;
    const s = this.prev;
    s.tick = t; s.gone = world.ballGone; s.rules = world.rules; s.play = { ...world.play };
    s.pos.x = b.pos.x; s.pos.y = b.pos.y; s.pos.z = b.pos.z;
    s.vel.x = b.vel.x; s.vel.y = b.vel.y; s.vel.z = b.vel.z;
    s.angVel.x = b.angVel.x; s.angVel.y = b.angVel.y; s.angVel.z = b.angVel.z;
  }
  private predictFromPrev(): void {
    const s = this.prev;
    predictBall({ ball: { pos: s.pos, vel: s.vel, angVel: s.angVel }, tick: s.tick, ballLastTouch: { car: -1, tick: -1 }, ballGone: false, rules: s.rules, play: s.play } as unknown as World, this.before);
  }

  private judge(p: Pending, path: BallPath): void {
    const own = p.team;
    const sign = own === 0 ? 1 : -1; // the way the team attacks (+y for blue)
    const stillIn = MatchStats.onTarget(path, own) >= 0;
    const intoOther = MatchStats.onTarget(path, (1 - own) as 0 | 1);
    let shot = false, saved = false;
    if (p.threat >= 0 && !stillIn) {
      this.give(p.car, p.threat < R.EPIC_S ? 'epicSave' : 'save', 'saves');
      saved = true;
    }
    if (intoOther >= 0 && !p.alreadyIn && p.y * sign > R.SHOT_FROM) {
      this.give(p.car, 'shot', 'shots');
      shot = true;
    }
    if (!saved && !shot) {
      const ownY = p.y * sign; // below -THIRD: the toucher's own third
      if (ownY < -R.THIRD && path.vy[0] * sign > R.CLEAR_SPEED && this.leaves(path, sign) && this.ready('clear', p.car, p.last)) this.give(p.car, 'clear');
      else if (ownY > R.THIRD && Math.abs(p.x) > R.WIDE && this.crosses(path, sign) && this.ready('centre', p.car, p.last)) this.give(p.car, 'centre');
    }
    this.history.push({ car: p.car, team: own, tick: p.last, air: p.air, ballZ: p.ballZ, y: p.y, shot });
    if (this.history.length > 32) this.history.shift();
  }
  // out of the toucher's own third within CLEAR_OUT_S
  private leaves(path: BallPath, sign: number): boolean {
    const n = Math.min(path.n, Math.round(R.CLEAR_OUT_S / PATH_DT) + 1);
    for (let i = 1; i < n; i++) if (path.y[i] * sign > -R.THIRD) return true;
    return false;
  }
  // across into the middle in front of the attacked goal within CENTRE_S
  private crosses(path: BallPath, sign: number): boolean {
    const n = Math.min(path.n, Math.round(R.CENTRE_S / PATH_DT) + 1);
    for (let i = 1; i < n; i++) if (Math.abs(path.x[i]) < R.MIDDLE && path.y[i] * sign > R.THIRD) return true;
    return false;
  }
  private ready(kind: string, car: number, now: number): boolean {
    const k = `${kind}:${car}`;
    const at = this.quiet.get(k);
    if (at !== undefined && now - at < R.REPEAT_S * K.TICK_RATE) return false;
    this.quiet.set(k, now);
    return true;
  }

  // A goal for `team`, called on the step it went in: who scored and who assisted (-1 for none), points given.
  goal(world: World, team: 0 | 1, _overtime = false): { scorer: number; assist: number } {
    const t = world.tick;
    if (this.pending) {
      predictBall(world, this.after);
      this.judge(this.pending, this.after);
      this.pending = null;
    }
    const h = this.history;
    let si = -1;
    for (let i = h.length - 1; i >= 0; i--) if (h[i].team === team) { si = i; break; }
    this.history = [];
    if (si < 0) return { scorer: -1, assist: -1 }; // an own goal: nobody on the scoring side touched it
    const s = h[si];
    let assist = -1;
    for (let i = si - 1; i >= 0; i--) {
      if (h[i].car === s.car) continue;
      if (h[i].team === team && s.tick - h[i].tick <= R.ASSIST_S * K.TICK_RATE) assist = h[i].car;
      break;
    }
    // every goal is a shot on goal (the scoring touch may not have looked like one: a deflection, a bounce)
    if (!s.shot) { const pl = this.players[s.car]; if (pl) { pl.shots++; pl.score += AWARD.shot.points; } }
    this.give(s.car, 'goal', 'goals');
    if (assist >= 0) this.give(assist, 'assist', 'assists');
    return { scorer: s.car, assist };
  }

  // The most valuable player: the most points on the winning team (then goals, then saves).
  mvp(world: World, winner: 0 | 1): number {
    let best = -1;
    for (let i = 0; i < this.players.length; i++) {
      if (world.cars[i]?.team !== winner || world.cars[i].out) continue;
      const a = this.players[i], b = best >= 0 ? this.players[best] : null;
      if (!b || a.score > b.score || (a.score === b.score && (a.goals > b.goals || (a.goals === b.goals && a.saves > b.saves)))) best = i;
    }
    return best;
  }
}
