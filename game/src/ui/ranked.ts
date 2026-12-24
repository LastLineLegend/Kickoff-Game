// Ranked play on this page: it watches the online match, and works out this player's points when it ends. ui.ts calls
// watch() every frame and ended() at full time, and shows what `last` holds. How points move is in game/rank.ts.

import './ranked.css';
import type { Online } from '../net/online.ts';
import { type RankedGame, type Result, RANKED, beginRanked, change, checkRating, endRanked, keepRanked, leaveRanked, played, rankOf, rankedGame, settleClosed, standing } from '../game/rank.ts';
import { rankBadge } from './rankbadge.ts';

const KEEP_EVERY = 5; // seconds between saying that the match is still on

// This tab's own mark: it stays the same when the page is loaded again, and another tab has another.
function tabId(): string {
  try {
    const was = sessionStorage.getItem('kickoff.tab');
    if (was) return was;
    const id = Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem('kickoff.tab', id);
    return id;
  } catch { return 'tab'; }
}

type Live = { key: string; team: 0 | 1; game: RankedGame; mine: number[]; theirs: number[]; done: boolean };

export class RankedPlay {
  last: (Result & { alone?: boolean }) | null = null; // the newest result; alone: the other side had all left
  private live: Live | null = null;
  private tab = tabId();
  private keepIn = 0;

  constructor() {
    // a match this tab was in when its page was closed or loaded again, or that a closed tab was in, was left
    leaveRanked(this.tab);
    settleClosed();
  }

  // Every frame. True when a match has just been settled early (the player left, or everyone on the other side did).
  watch(net: Online, dt: number): boolean {
    const s = net.state;
    const on = net.active && s.phase === 'match' && s.ranked;
    const key = on ? `${s.code} ${s.n}` : '';
    const live = this.live;
    if (live && live.key !== key) {
      this.live = null;
      if (!live.done) {
        const r = leaveRanked(this.tab);
        if (r) { this.last = r; return true; }
      }
    }
    if (!on) return false;
    (net.game as { assistAllowed?: boolean }).assistAllowed = false; // no flying help here: everyone flies their own car
    if (!this.live) {
      const me = s.players.find((p) => p.me), game = rankedGame(s.mode ?? 'soccer', s.size);
      if (!me || !game) return false;
      // everyone's points as they stand now: someone who goes later still counts
      const side = (t: number): number[] => s.players.filter((p) => p.team === t).map((p) => checkRating(p.rating));
      this.live = { key, team: me.team, game, mine: side(me.team), theirs: side(1 - me.team), done: false };
      this.last = null;
      this.keepIn = KEEP_EVERY;
      beginRanked(this.tab, game.id, this.live.mine, this.live.theirs);
      return false;
    }
    const m = this.live;
    if (m.done) return false;
    if ((this.keepIn -= dt) <= 0) { this.keepIn = KEEP_EVERY; keepRanked(this.tab); }
    if (!s.players.some((p) => p.team !== m.team)) {
      // nobody left to play against: that is a win
      this.settle(true, false);
      if (this.last) (this.last as { alone?: boolean }).alone = true;
      return true;
    }
    return false;
  }

  // Full time.
  ended(net: Online, winner: number): void {
    const m = this.live;
    if (!m || m.done) return;
    this.settle(winner === m.team, net.state.players.filter((p) => p.team === m.team).length < m.game.size);
  }
  private settle(won: boolean, short: boolean): void {
    const m = this.live as Live;
    m.done = true;
    this.last = endRanked(this.tab, m.mine, m.theirs, won, short);
  }

  // What leaving now would cost, or 0 when there is nothing to lose.
  get leaveCost(): number {
    const m = this.live;
    return m && !m.done ? -change(m.mine, m.theirs, false) : 0;
  }
}

const label = (id: string): string => RANKED.find((g) => g.id === id)?.label ?? '';

// ---- drawing ----
// The words and the badge on a ranked game's box in the menu.
export function rankTile(g: RankedGame): { sub: string; art: string } {
  if (g.soon) return { sub: 'Coming soon', art: '' };
  const s = standing(g.id), r = rankOf(s.points);
  return { sub: `${r.name}  ·  ${s.points}`, art: `<span class="rk-art">${rankBadge(r.index)}</span>` };
}
export const RANKED_NOTE = '<div class="rk-note">Win to gain points, lose and they drop. Beating stronger players is worth more. Leaving early is a loss.</div>';

// The strip that shows what a match did to the player's points.
export function resultHtml(r: Result): string {
  const a = rankOf(r.before), b = rankOf(r.after), by = r.after - r.before;
  const moved = b.index > a.index ? `Up to ${b.name}!` : b.index < a.index ? `Down to ${b.name}` : b.name;
  // the bar shows this rank from its start to the next; what was just won or lost stands out
  const from = b.index === a.index ? a.into : b.index > a.index ? 0 : 1;
  const lo = Math.min(from, b.into) * 100, hi = Math.max(from, b.into) * 100;
  return `<div class="rk-res${by < 0 ? ' down' : ''}"><span class="rk-art">${rankBadge(b.index)}</span><div class="rk-mid"><div class="rk-top"><b>${moved}</b><span>Ranked ${label(r.game)}</span></div>`
    + `<div class="rk-bar"><i style="width:${lo.toFixed(1)}%"></i><u style="left:${lo.toFixed(1)}%;width:${(hi - lo).toFixed(1)}%"></u></div>`
    + `<div class="rk-low"><span>${r.after} points</span><span>${b.next === null ? 'Top rank' : `${b.next} to go`}</span></div></div>`
    + `<strong>${by < 0 ? '−' : '+'}${Math.abs(by)}</strong></div>`;
}
export const recordText = (g: RankedGame): string => { const s = standing(g.id); return played(s) ? `${s.wins} won, ${s.losses} lost` : 'No matches yet'; };
