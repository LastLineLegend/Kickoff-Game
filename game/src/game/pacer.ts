// How much time each drawn frame moves the match on.
//
// A frame that comes late (another program using the GPU, a busy browser) used to move everything on by the whole gap at
// once: a car at full speed held still for a moment, then jumped. Here the gap is paid back over the next few frames
// instead. No time is lost and the match keeps to the clock, a few milliseconds behind it at worst. Only a real stall
// (a frame far slower than its neighbours) loses time: the match waits for it rather than leaping ahead.
//
// None of that is for a computer that is simply slow, or whose frames come unevenly all the time. A gap that keeps coming
// back is one of its usual ones and is played exactly, down to 10 frames a second; and stalls only lose time now and
// then: when they keep coming they are paid back like any late frame, so the match never runs in slow motion.
//
// Offline only: online play keeps to the room's clock by itself. The simulation's fixed steps are untouched; this only
// decides how many of them a frame runs.

const KEEP = 9; // frames looked back over for the usual time between frames
const PAYBACK = 0.15; // the share of what is owed paid back each frame
const MOST = 0.04; // seconds: never further behind the clock than this, so the controls stay quick
const AHEAD = 0.02; // seconds: nor further ahead of it, when frames turn quicker
const LONGEST = 0.1; // seconds: the most one frame plays, so under 10 frames a second the match slows rather than skips
const STALL = 0.05; // seconds: past this, and several times the usual gap, a frame is a stall
const APART = 2; // seconds: stalls that come quicker than this after one another lose no time
const HELD = 0.12; // seconds: past this the browser is holding frames back (a covered page or pane): the match waits ...
const SLOW = 0.16; // seconds: ... unless the usual gap is long too, yet under this: then the computer is just that slow
const WAITS = 2.5; // seconds: the most it waits like that while the usual gap is still short; earned back at 3%

const middle = (a: number[]): number => [...a].sort((x, y) => x - y)[a.length >> 1];

export class Pacer {
  private recent: number[] = []; // the gaps played
  private gaps: number[] = []; // every gap, held back or not
  private owed = 0; // time passed and not yet played (below zero: played ahead of the clock)

  private sinceStall = APART; // seconds since a stall last lost time
  private waits = WAITS;
  private quick = false; // this computer has been seen drawing at a playable rate

  reset(): void {
    this.recent.length = 0;
    this.gaps.length = 0;
    this.owed = 0;
  }

  // dt: seconds since the last frame. Returns the seconds to play.
  step(dt: number): number {
    if (!(dt > 0)) return 0;
    const r = this.recent, all = this.gaps;
    all.push(dt);
    if (all.length > KEEP) all.shift();
    this.sinceStall += dt;
    this.waits = Math.min(WAITS, this.waits + Math.min(dt, LONGEST) * 0.03);
    if (!this.quick && all.length === KEEP && middle(all) < HELD / 2) this.quick = true;
    if (dt > STALL) {
      const usual = all.length >= 5 ? middle(all) : 0;
      const short = dt > HELD && usual < HELD * 0.6 && this.waits > 0;
      // (a computer never seen quicker than this is not held back, only very slow: it plays on as well as it can)
      if (short || (usual > SLOW && this.quick)) {
        // one ordinary frame's worth, and nothing owed for the rest
        if (short) this.waits -= dt;
        this.owed = 0;
        return Math.min(1 / 60, r.length ? middle(r) : 1 / 60);
      }
    }
    dt = Math.min(dt, LONGEST);
    let alike = 0;
    for (const x of r) if (Math.abs(x - dt) < dt * 0.2) alike++;
    const usual = r.length < 3 || alike >= 3 ? dt : middle(r);
    const stalled = dt > STALL && dt > usual * 3 && this.sinceStall > APART;
    if (stalled) this.sinceStall = 0;
    r.push(dt);
    if (r.length > KEEP) r.shift();
    this.owed += stalled ? usual : dt;
    const out = Math.max(0, Math.min(this.owed + AHEAD, Math.max(usual + (this.owed - usual) * PAYBACK, this.owed - MOST)));
    this.owed -= out;
    return out;
  }
}
