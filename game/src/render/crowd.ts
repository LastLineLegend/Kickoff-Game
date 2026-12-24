// The crowd gets to its feet and jumps on goals, cheers its own team's shots and saves, rises when the ball comes near a
// goal and stirs in slow waves the rest of the time. All of it is one number, so it costs the same whatever they do. The people themselves
// are drawn by the stadium's crowd material (./pitch/stadium.ts); this only moves its three numbers.
import type { Game } from '../game/game.ts';
import type { MatchEvent } from '../game/match.ts';
import type { AwardKind } from '../game/stats.ts';
import type { Subsystem } from '../game/systems.ts';
import { ARENA } from '../sim/consts.ts';
import { crowdUniforms, setCrowdDetail, setStadiumDetail } from './pitch/stadium.ts';

const QUIET = 0.04; // nobody up
const STIR = 0.09; // how much higher the slow waves lift it between the action
const NEAR = 0.3; // the ball is close to a goal
// what a play is worth: how high the fans of the team that made it rise (0..1), and for how many seconds
const CHEERS: Partial<Record<AwardKind, [number, number]>> = {
  shot: [0.55, 1.4], save: [0.7, 2.0], epicSave: [0.85, 2.6],
};

export class CrowdLife implements Subsystem {
  private cheer = QUIET;
  private target = QUIET;
  private hold = 0;
  private seen = -1; // the last play cheered (the match's own count), -1 before the first look

  onMatchEvent(e: MatchEvent, game: Game): void {
    if (e.type === 'goal') {
      this.target = 1;
      this.hold = game.replaying ? 1.2 : 4.5;
      // team 0 (blue) scores in the +z goal: its fans sit at the blue (-z) end
      crowdUniforms.uEnd.value = e.team === 0 ? -1 : 1;
    } else if (e.type === 'ended' || e.type === 'overtime') {
      this.target = 0.8;
      this.hold = 4;
      crowdUniforms.uEnd.value = 0;
    } else if (e.type === 'countdown' && e.n === 0) {
      this.target = 0.35;
      this.hold = 1.5;
      crowdUniforms.uEnd.value = 0;
    }
  }

  frame(game: Game, dt: number): void {
    // the 'low' tier draws a cheaper crowd that only moves for goals
    setCrowdDetail(game.bundle.quality !== 'low');
    setStadiumDetail(game.bundle.quality);
    if (game.paused || game.over) return;
    crowdUniforms.uTime.value += dt;
    crowdUniforms.uHalfH.value = game.bundle.renderer.getContext().drawingBufferHeight * 0.5;
    if (this.hold > 0) {
      this.hold -= dt;
    }
    this.plays(game);
    if (this.hold <= 0) {
      // between plays: slow waves of people getting up and sitting down, and more of them when a goal may be coming
      const t = crowdUniforms.uTime.value;
      const wave = 0.5 + 0.5 * Math.sin(t * 0.55) * Math.sin(t * 0.23 + 1.0);
      const near = !game.replaying && !game.world.ballGone && Math.abs(game.world.ball.pos.y) > ARENA.halfY * 0.72;
      this.target = near ? NEAR : QUIET + STIR * wave;
      // (one end's fans have sat down again before the whole stadium stirs together)
      if (this.cheer < 0.2) crowdUniforms.uEnd.value = 0;
    }
    const k = 1 - Math.exp(-(this.target > this.cheer ? 9 : 1.6) * dt);
    this.cheer += (this.target - this.cheer) * k;
    crowdUniforms.uCheer.value = this.cheer;
  }

  // shots and saves, from the match's own list of plays (the one the awards on screen come from)
  private plays(game: Game): void {
    const st = game.match.stats;
    if (this.seen < 0 || game.replaying) { this.seen = st.seq; return; }
    if (st.seq === this.seen) return;
    for (const a of st.awards) {
      const c = CHEERS[a.kind], car = game.world.cars[a.car];
      // (the count wraps round at 65536: only what came after the last look)
      const d = (a.seq - this.seen) & 0xffff;
      if (!c || !car || d === 0 || d > 0x7fff) continue;
      if (this.hold > 0 && this.target > c[0]) continue; // a goal's cheer is never cut short
      this.target = c[0];
      this.hold = c[1];
      crowdUniforms.uEnd.value = car.team === 0 ? -1 : 1; // each team's fans sit at the end it defends
    }
    this.seen = st.seq;
  }
}
