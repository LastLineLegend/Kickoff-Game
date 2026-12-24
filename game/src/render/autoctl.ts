// Auto quality's decisions (render/autoquality.ts measures, this decides), kept apart from the browser so they can be
// tested in Node (tests/autoq.test.ts).
//
// Once a second Auto hands over what that second was like: the display's frame interval, how often a frame came late,
// and how long the game's own work took, on the processor (JavaScript) and, where the browser can time it, on the GPU.
// From that:
//  - A second is bad when frames came late, and good when none did with plenty of time to spare. A second when frames
//    were slow but the game's own work was small is the browser holding frames back (a hidden or covered page, a
//    preview pane in the background), not the game: it counts for nothing.
//  - A bad second on a computer that is quick enough is not the game's doing either: other programs are using the GPU
//    or the processor. The game's own cost is what it usually took over the last 20 seconds of play (OwnCost); when that fits
//    easily, drawing less would only make the picture worse, so it keeps (or goes back to) full resolution and rate.
//  - Two bad seconds in a row and it draws fewer pixels (a rung down the ladder of resolution scales; two rungs when far
//    over). Resolution does nothing for a frame held up by JavaScript, so then it draws every other frame instead, on a
//    display fast enough that half its rate is still 60 or more (72 on 144 Hz). On a fast display, once a few rungs of
//    resolution are gone, a steady half rate is the next step too: a steady 72 looks better than 100-odd with a stumble.
//  - Five good seconds in a row and it tries a rung back up; going back to the full rate first if the work fits it.
//    A rung up that turns bad straight away is taken back, and the next try waits longer (8 s, then 16, 32 ... 2 min).
//  - What a visit settled on is kept for the next (render/autoquality.ts): a visit that settles low on resolution
//    starts the next one a tier down, and one with a lot of time to spare at full resolution a tier up, never back up
//    to a tier this computer has already failed on.

export type Tier = 'low' | 'medium' | 'high';
export const TIER_ORDER: Tier[] = ['low', 'medium', 'high'];
// the share of the tier's pixels drawn, by side (0.7 draws about half the pixels)
export const SCALES = [1, 0.9, 0.8, 0.7, 0.6, 0.5];

export type Second = {
  frames: number; // frames drawn
  missed: number; // drawn frames that came more than half a budget late
  displayMs: number; // the display's frame interval
  intervalP50: number; // median time between drawn frames
  cpuP90: number; // the game's JavaScript per frame (ms)
  gpuP90: number | null; // the GPU's time per frame (ms), null when the browser can't time it
  hidden: boolean; // the page was hidden for any of it
  own?: number | null; // the game's own work per frame at full resolution (ms) with nothing else running, when known
};

// The game's own work per frame, as if it had the computer to itself: the middle of the last 20 seconds of play. Not the
// quietest second: a moment looking at a wall costs a slow chip little too, and must not pass it off as a quick one.
export class OwnCost {
  private secs: number[] = [];

  add(ms: number): void {
    this.secs.push(ms);
    if (this.secs.length > 20) this.secs.shift();
  }

  // a second of play that could not be measured
  forget(): void {
    this.secs.shift();
  }

  // null until there is enough play to say
  value(): number | null {
    return this.secs.length < 10 ? null : [...this.secs].sort((a, b) => a - b)[this.secs.length >> 1];
  }
}

export type Verdict = 'bad' | 'good' | 'ok' | 'held' | 'idle' | 'shared';

export type Change = { scale: number; divider: number; why: string };

const UP_AFTER = 4; // good seconds in a row before a rung up
const DOWN_AFTER = 2; // bad seconds in a row before a rung down
const QUICK = 0.6; // the game's own work under this share of a display frame: this computer is quick enough

export class AutoController {
  idx: number;
  divider = 1;
  private bad = 0;
  private good = 0;
  private holdUntil = 0;
  private backoff = 8000;
  private lastUpAt = -1e9;
  private lastUpFrom: { idx: number; divider: number } | null = null;
  // what this visit says about the next one
  goodTopMs = 0; // time spent at full resolution and full rate with lots to spare
  bottomBadMs = 0; // time spent bad with nothing left to give
  starvedMs = 0; // time spent under 50 frames a second though the game's own work, as far as it can be timed, was small
  playMs = 0;
  cpuBound = false;

  constructor(startIdx = 0) {
    this.idx = Math.max(0, Math.min(SCALES.length - 1, startIdx));
  }

  get scale(): number {
    return SCALES[this.idx];
  }

  // the most frames per display frame it may skip to: half the display's rate must stay at 60 or more
  static maxDivider(displayMs: number): number {
    return Math.max(1, Math.floor(1000 / displayMs / 60 + 0.08));
  }

  // the game on its own fits this display at full resolution and rate with room to spare
  static quick(s: Second): boolean {
    return s.own !== undefined && s.own !== null && s.own < s.displayMs * QUICK;
  }

  // how a second went
  static judge(s: Second, divider: number): Verdict {
    if (s.hidden || s.frames < 3) return 'idle';
    const budget = s.displayMs * divider;
    const work = Math.max(s.cpuP90, s.gpuP90 ?? 0);
    const share = s.missed / s.frames;
    // one frame in 25 late already reads as a stumble
    const slow = share > 0.04 || s.intervalP50 > budget * 1.2;
    if (slow && AutoController.quick(s)) return 'shared';
    if (slow) {
      // slow with little work of our own: the browser is holding frames back (with no GPU timer, only when very slow)
      if (s.gpuP90 !== null && work < budget * 0.45) return 'held';
      if (s.gpuP90 === null && s.intervalP50 > 250 && s.cpuP90 < budget * 0.25) return 'held';
      return 'bad';
    }
    const roomy = s.gpuP90 !== null ? work < budget * 0.55 : s.cpuP90 < budget * 0.4;
    return share < 0.02 && roomy ? 'good' : 'ok';
  }

  // one second's verdict; returns what to change, if anything
  step(s: Second, now: number): Change | null {
    const maxDiv = AutoController.maxDivider(s.displayMs);
    if (this.divider > maxDiv) {
      // the window moved to a slower display: skipping frames there would go under 60
      this.divider = maxDiv;
      this.bad = this.good = 0;
      this.lastUpFrom = null;
      return { scale: this.scale, divider: this.divider, why: 'a slower display: fewer frames skipped' };
    }
    const v = AutoController.judge(s, this.divider);
    const budget = s.displayMs * this.divider;
    const work = Math.max(s.cpuP90, s.gpuP90 ?? 0);
    if (v !== 'idle') this.playMs += 1000;
    if ((v === 'shared' || v === 'held') && s.intervalP50 > Math.max(20.5, s.displayMs * 1.2) && s.intervalP50 < 100) this.starvedMs += 1000;
    if (v === 'idle' || v === 'held') return null;
    if (AutoController.quick(s)) {
      // nothing to gain from drawing less: full resolution and rate, in one step
      this.bad = 0;
      if (v === 'good' && this.idx === 0 && this.divider === 1 && work < budget * 0.3) this.goodTopMs += 1000;
      if (this.idx === 0 && this.divider === 1) return null;
      this.idx = 0;
      this.divider = 1;
      this.lastUpFrom = null;
      return { scale: this.scale, divider: this.divider, why: 'quick enough on its own: full resolution and rate' };
    }
    if (v === 'good' && this.idx === 0 && this.divider === 1 && work < budget * 0.3) this.goodTopMs += 1000;
    if (v === 'bad') {
      this.good = 0;
      if (++this.bad < DOWN_AFTER) return null;
      this.bad = 0;
      return this.down(s, maxDiv, now);
    }
    this.bad = 0;
    if (v === 'ok' && !this.climbable(s)) {
      this.good = 0;
      return null;
    }
    if (++this.good < UP_AFTER || now < this.holdUntil) return null;
    this.good = 0;
    return this.up(s, now);
  }

  // frames on time but without much to spare: a rung of resolution up is still worth trying when, with the GPU timed,
  // its cost there is predicted to fit (taking half the GPU's time to grow with the pixels and half not)
  private climbable(s: Second): boolean {
    if (s.gpuP90 === null || s.missed > 0 || this.idx === 0) return false;
    const budget = s.displayMs * this.divider;
    const k = SCALES[this.idx - 1] / SCALES[this.idx];
    return s.cpuP90 < budget * 0.6 && s.gpuP90 * (0.5 + 0.5 * k * k) < budget * 0.75;
  }

  // how many rungs down: as far as it takes for the GPU's time to fit in 80% of the budget if all of it grew with the
  // pixels (the most a rung can buy, so it never drops further than needed), one to three rungs
  private rungsDown(s: Second, budget: number): number {
    if (s.gpuP90 === null || s.gpuP90 <= budget * 0.8) return 1;
    const want = this.scale * Math.sqrt((budget * 0.8) / s.gpuP90);
    let n = 1;
    while (n < 3 && this.idx + n < SCALES.length - 1 && SCALES[this.idx + n] > want) n++;
    return n;
  }

  // how many rungs up: as many as still fit in 55% of the budget if all the GPU's time grew with the pixels (the most a
  // rung can cost), at least one
  private rungsUp(s: Second): number {
    if (s.gpuP90 === null) return 1;
    const budget = s.displayMs * this.divider;
    let n = 1;
    while (this.idx - n - 1 >= 0) {
      const k = SCALES[this.idx - n - 1] / this.scale;
      if (s.gpuP90 * k * k > budget * 0.55 || Math.max(s.cpuP90, 0) > budget * 0.55) break;
      n++;
    }
    return n;
  }

  private down(s: Second, maxDiv: number, now: number): Change | null {
    const budget = s.displayMs * this.divider;
    // a rung up that went bad straight away: take it back and wait longer before the next try
    if (this.lastUpFrom && now - this.lastUpAt < 15000) {
      const from = this.lastUpFrom;
      this.lastUpFrom = null;
      this.holdUntil = now + this.backoff;
      this.backoff = Math.min(this.backoff * 2, 120000);
      this.idx = from.idx;
      this.divider = from.divider;
      return { scale: this.scale, divider: this.divider, why: 'back down: the step up did not hold' };
    }
    this.lastUpFrom = null;
    // held up by JavaScript, not the GPU: fewer pixels would not help
    this.cpuBound = s.cpuP90 > budget * 0.7 && (s.gpuP90 === null || s.cpuP90 >= s.gpuP90);
    if (this.cpuBound) {
      if (this.divider < maxDiv) {
        this.divider++;
        return { scale: this.scale, divider: this.divider, why: 'JavaScript-bound: a frame every ' + this.divider + ' display frames' };
      }
      this.bottomBadMs += 2000;
      return null;
    }
    const last = SCALES.length - 1;
    // on a display fast enough to halve, a few rungs of resolution first, then the half rate, then the rest
    const floor = this.divider < maxDiv ? 3 : last;
    const rungs = this.rungsDown(s, budget);
    if (this.idx < floor) {
      this.idx = Math.min(floor, this.idx + rungs);
      return { scale: this.scale, divider: this.divider, why: 'GPU-bound: fewer pixels' };
    }
    if (this.divider < maxDiv) {
      this.divider++;
      return { scale: this.scale, divider: this.divider, why: 'GPU-bound at ' + this.scale + ': a frame every ' + this.divider + ' display frames' };
    }
    if (this.idx < last) {
      this.idx = Math.min(last, this.idx + rungs);
      return { scale: this.scale, divider: this.divider, why: 'GPU-bound: fewer pixels' };
    }
    this.bottomBadMs += 2000;
    return null;
  }

  private up(s: Second, now: number): Change | null {
    const from = { idx: this.idx, divider: this.divider };
    const work = Math.max(s.cpuP90, s.gpuP90 ?? 0);
    // back to the full rate when the work would fit it (with no GPU timer: try it, and come back if it fails)
    if (this.divider > 1 && (s.gpuP90 === null || work < (s.displayMs * (this.divider - 1)) * 0.5)) this.divider--;
    else if (this.idx > 0) this.idx = Math.max(0, this.idx - this.rungsUp(s));
    else return null;
    this.lastUpAt = now;
    this.lastUpFrom = from;
    return { scale: this.scale, divider: this.divider, why: 'room to spare: up a rung' };
  }
}

// What the next visit starts on, from what this one settled on.
// A visit that settles low may only have shared the computer with something heavy for a while, so one low visit takes
// the next a tier down but bars nothing: given time to spare there, the visit after climbs back. Only a tier that was
// stepped up to and then did not hold is marked as failed on this computer, and that mark lasts two weeks, so Auto does
// not swing between two tiers visit after visit.
export type Failed = { tier: Tier; at: number };
export type Visit = { tier: Tier; idx: number; divider: number; failed: Failed[]; up: boolean };
export const FAILED_FOR_MS = 14 * 24 * 3600 * 1000;
export function nextVisit(cur: Visit, ctl: { goodTopMs: number; bottomBadMs: number; starvedMs?: number; playMs?: number }, ceiling: Tier = 'high', now = 0): Visit {
  const i = TIER_ORDER.indexOf(cur.tier);
  const failed = cur.failed.filter((f) => now - f.at < FAILED_FOR_MS);
  // settled on few pixels, still bad with nothing left, or slow most of the time for a cause it could not time (the
  // browser's own work for every thing drawn, say): a tier down, starting near full resolution
  const starved = (ctl.starvedMs ?? 0) >= 60000 && (ctl.starvedMs ?? 0) > (ctl.playMs ?? 0) / 2;
  if (i > 0 && (cur.idx >= 4 || ctl.bottomBadMs >= 6000 || starved)) {
    if (cur.up && !failed.some((f) => f.tier === cur.tier)) failed.push({ tier: cur.tier, at: now });
    return { tier: TIER_ORDER[i - 1], idx: 1, divider: 1, failed, up: false };
  }
  // half a minute with lots to spare at full resolution and rate: a tier up, unless it failed here lately
  const up = TIER_ORDER[i + 1];
  if (up && ctl.goodTopMs >= 30000 && !failed.some((f) => f.tier === up) && TIER_ORDER.indexOf(up) <= TIER_ORDER.indexOf(ceiling)) {
    return { tier: up, idx: 1, divider: 1, failed, up: true };
  }
  // the same tier (now proven here), a rung above where it settled: it climbs from there if it can
  return { tier: cur.tier, idx: Math.max(0, cur.idx - 1), divider: cur.divider, failed, up: false };
}
