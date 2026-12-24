// Ranked play: how good a player is at each ranked game, as one number (their points), and the rank that number has.
//
// The idea (it is called Elo, and chess uses it): before a match, the two sides' points say how likely each is to
// win. Winning when you were expected to moves few points; an upset moves many. The winners gain what the losers lose.
//
// Points are kept on this device only, in the browser's own storage: nobody has an account. So a player who knows how
// could change their own, and clearing the browser's data starts them again. The other players' points come with the
// room (the server only checks that they are whole numbers in range, and forgets them when the player leaves).
//
// No page code runs when this loads: the server uses checkRating from here too. tests/rank.test.ts tries every rule.

// ---- numbers to change ----
export const START = 400; // everyone's points before their first match: the bottom of the third rank
const STEP = 200; // points from one rank to the next
const SWING = 40; // the most a match can move; an even one moves half of it
const SPREAD = 400; // this many points better: about ten wins to one
const LEAST = 5; // a win always gives at least this, and a loss takes at least this
const SHORT = 0.5; // a loss with a player missing from your side costs this much of the usual
export const MOST_POINTS = 3000;

export const RANKS = ['Rust', 'Steel', 'Chrome', 'Cobalt', 'Ember', 'Neon', 'Supernova'] as const;

// Each ranked game has its own points. `mode` is the kind of match (soccer: the normal game). To open one that says
// "Coming soon", take away `soon`.
export type RankedId = '1v1' | '2v2' | '3v3' | 'hoops' | 'volleyball' | 'homing';
export type RankedGame = { id: RankedId; label: string; mode: string; size: 1 | 2 | 3; soon?: boolean };
export const RANKED: readonly RankedGame[] = [
  { id: '1v1', label: '1v1', mode: 'soccer', size: 1 },
  { id: '2v2', label: '2v2', mode: 'soccer', size: 2 },
  { id: '3v3', label: '3v3', mode: 'soccer', size: 3 },
  { id: 'hoops', label: 'Hoops', mode: 'hoops', size: 2 },
  { id: 'volleyball', label: 'Volleyball', mode: 'volleyball', size: 2 },
  { id: 'homing', label: 'Homing Ball', mode: 'homing', size: 2 },
];
export const rankedGame = (mode: string, size: number): RankedGame | undefined => RANKED.find((g) => g.mode === mode && g.size === size);

// ---- points ----
// Points that are safe to use, whatever was handed in.
export const checkRating = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(MOST_POINTS, Math.max(0, Math.round(v))) : START);

export type Rank = { index: number; name: string; into: number; next: number | null }; // into: 0 to 1, how far to the next rank; next: points still needed
export function rankOf(points: number): Rank {
  const index = Math.min(RANKS.length - 1, Math.floor(points / STEP));
  const last = index === RANKS.length - 1;
  return { index, name: RANKS[index], into: last ? 1 : (points - index * STEP) / STEP, next: last ? null : (index + 1) * STEP - points };
}

const average = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
// How many points a match moves for one player, up or down. A side is as good as the average of its players, and
// everyone on it moves by the same amount, a party too.
export function change(mine: readonly number[], theirs: readonly number[], won: boolean, short = false): number {
  const expected = 1 / (1 + 10 ** ((average(theirs) - average(mine)) / SPREAD));
  const moved = Math.min(SWING - LEAST, Math.max(LEAST, Math.round(SWING * (won ? 1 - expected : expected))));
  return won ? moved : -Math.round(moved * (short ? SHORT : 1));
}

// ---- saving, on this device only ----
export type Standing = { points: number; wins: number; losses: number };
export type Result = { game: RankedId; won: boolean; before: number; after: number; left?: boolean }; // left: the player went before the end
type Saved = { games: Partial<Record<RankedId, Standing>>; open: Record<string, Open> };
// a match that has begun and has no result yet, by the browser tab it is played in; loss: what leaving costs; seen: when it was last known to be on, ms
type Open = { game: RankedId; loss: number; seen: number };
const KEY = 'kickoff.rank.1';
const GONE_MS = 120_000; // a match not seen for this long is over: its tab was closed
let kept: Saved | null = null; // for a browser that stores nothing: at least until the page closes

const count = (v: unknown): number => (typeof v === 'number' && v > 0 && Number.isFinite(v) ? Math.floor(v) : 0);
const isGame = (v: unknown): v is RankedId => RANKED.some((g) => g.id === v);
function load(): Saved {
  let raw: unknown = kept;
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? kept; } catch { /* nothing readable saved */ }
  const o = (raw !== null && typeof raw === 'object' ? raw : {}) as { games?: Record<string, Partial<Standing> | undefined>; open?: Record<string, { game?: unknown; loss?: unknown; seen?: unknown } | null> | null };
  const games: Saved['games'] = {};
  for (const { id } of RANKED) {
    const s = o.games?.[id];
    if (s && typeof s === 'object') games[id] = { points: checkRating(s.points), wins: count(s.wins), losses: count(s.losses) };
  }
  const open: Saved['open'] = {};
  for (const [tab, m] of Object.entries(o.open && typeof o.open === 'object' ? o.open : {})) {
    if (m && isGame(m.game)) open[tab] = { game: m.game, loss: Math.min(0, Math.max(-SWING, Number(m.loss) || 0)), seen: Number(m.seen) || 0 };
  }
  return { games, open };
}
function save(s: Saved): void {
  kept = s;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window: kept above */ }
}

export const standing = (game: RankedId): Standing => load().games[game] ?? { points: START, wins: 0, losses: 0 };
// This player's points for a search of this size and mode (the 'rating' that goes with it).
export const myRating = (size: number, mode = 'soccer'): number => { const g = rankedGame(mode, size); return g ? standing(g.id).points : START; };
export const played = (s: Standing): number => s.wins + s.losses;

function finish(s: Saved, tab: string, won: boolean, by: number, left = false): Result {
  const game = s.open[tab].game;
  const was = s.games[game] ?? { points: START, wins: 0, losses: 0 };
  const after = checkRating(was.points + by);
  s.games[game] = { points: after, wins: was.wins + (won ? 1 : 0), losses: was.losses + (won ? 0 : 1) };
  delete s.open[tab];
  save(s);
  return { game, won, before: was.points, after, ...(left ? { left } : {}) };
}

// A ranked match has begun in this tab. What leaving would cost is written down at once, so closing the page counts too.
export function beginRanked(tab: string, game: RankedId, mine: readonly number[], theirs: readonly number[]): void {
  const s = load();
  s.open[tab] = { game, loss: change(mine, theirs, false), seen: Date.now() };
  save(s);
}
// It is still on.
export function keepRanked(tab: string): void {
  const s = load();
  if (!s.open[tab]) return;
  s.open[tab].seen = Date.now();
  save(s);
}
// It ended. Null if it had been settled already (each match counts once).
export function endRanked(tab: string, mine: readonly number[], theirs: readonly number[], won: boolean, short = false): Result | null {
  const s = load();
  return s.open[tab] ? finish(s, tab, won, change(mine, theirs, won, short)) : null;
}
// The player left before the end: a loss. Null if nothing was open.
export function leaveRanked(tab: string): Result | null {
  const s = load();
  return s.open[tab] ? finish(s, tab, false, s.open[tab].loss, true) : null;
}
// Matches whose tab was closed in the middle are losses too. (Another tab may be playing one right now: those stay.)
export function settleClosed(now = Date.now()): Result | null {
  const s = load();
  let last: Result | null = null;
  for (const tab of Object.keys(s.open)) if (now - s.open[tab].seen > GONE_MS) last = finish(s, tab, false, s.open[tab].loss, true);
  return last;
}
