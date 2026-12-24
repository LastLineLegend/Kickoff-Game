// A pretend network for the netcode: one host and up to five other pages in one process, on a made-up clock,
// with messages that take time, vary, get lost and overtake each other. Every page draws 60 frames a second at its
// own moment. Nothing here is the netcode itself: it only carries text between HostSession and ClientSession and
// writes down what each page had, for the tests to judge.
import { type Controls, noControls } from '../src/sim/car.ts';
import * as K from '../src/sim/consts.ts';
import type { World, WorldEvent } from '../src/sim/world.ts';
import type { MatchEvent } from '../src/game/match.ts';
import { botControls } from '../src/game/bot.ts';
import { ClientSession, type ClientOptions } from '../src/net/client.ts';
import { HostSession, SEAT_BOT, SEAT_LOCAL, SEAT_REMOTE } from '../src/net/host.ts';
import { rng } from './net-scen.ts';

export type LinkOpts = { rtt: number; jitter: number; loss: number };
export type Driver = (world: World, car: number, tick: number, out: Controls) => void;
export type SimOpts = {
  size: 1 | 2 | 3;
  clients: number; // other pages (the host's own player has seat 0)
  link: LinkOpts;
  seed: number;
  snapshotEvery: number; // steps between states
  client?: Partial<ClientOptions>;
  driver?: Driver; // what "the player" on each page does (default: the game's computer player, looking at that page's own picture)
  hostDriver?: Driver | null;
  botsInEmptySeats?: boolean;
  frameJitter?: number; // ms by which frames come early or late
  clockError?: number; // ms by which each other page's shared clock may be off
  replays?: boolean;
};

type Ev = { t: number; n: number; fn: () => void };

export const botDriver: Driver = (world, car, _tick, out) => {
  Object.assign(out, noControls(), botControls(world, world.cars[car], 1));
};

// what a page showed or said, per kind
export type Tally = Record<string, number>;
const bump = (t: Tally, k: string): void => { t[k] = (t[k] ?? 0) + 1; };

export class Page {
  client: ClientSession;
  seat: number;
  alive = true;
  world: Tally = {}; // world events shown, by type
  car: Tally = {}; // car events shown, by "type:car"
  match: MatchEvent[] = [];
  goalTicks: number[] = []; // this page's own step when each goal was shown
  // per step, when first played at the front: where the ball and this page's own car were predicted and drawn
  frontBall = new Float32Array(3 * 65536);
  drawnBall = new Float32Array(3 * 65536);
  frontOwn = new Float32Array(3 * 65536);
  frontTick = new Int32Array(65536).fill(-1);
  nearPred = new Uint8Array(65536); // in this page's own picture, was its car near another car or the ball on this step
  // every correction: this page's step at the time, and how far its own car and the ball moved
  fixes: { tick: number; own: number; turn: number; ball: number; steps: number; ms: number }[] = [];
  boostOn: number[] = [];
  frames = 0;
  constructor(client: ClientSession, seat: number) {
    this.client = client;
    this.seat = seat;
  }
}

export class Sim {
  o: SimOpts;
  now = 1_000_000; // ms on the made-up shared clock
  host: HostSession;
  hostAlive = true;
  hostSeat = 0;
  pages: Page[] = [];
  rnd: () => number;
  private q: Ev[] = [];
  private n = 0;
  private hostAcc = 0;
  private hostLast = 0;
  private lastStateTick = -1;
  private lastStateAt = 0;
  private hostPage: Page | null = null; // set when another page has taken over as host
  // the truth, per step
  ball = new Float32Array(3 * 65536);
  cars: Float32Array[] = [];
  near = new Uint8Array(6 * 65536); // per car: was it near another car or the ball on this step
  missed = new Uint8Array(6 * 65536); // per car: did the host make this step without that player's input for it
  private missCount = new Int32Array(6);
  hostWorld: Tally = {};
  hostCar: Tally = {};
  hostMatch: MatchEvent[] = [];
  hits: { tick: number; car: number }[] = [];
  goals: number[] = [];
  bytes = { down: 0, up: 0, downMsgs: 0, upMsgs: 0 };
  ctl: Controls = noControls();
  // How close counts as "near" (simulation units). A page plays the other cars ahead on their last known controls,
  // so in its picture another car can be out by as far as cars close on each other in the time it looks ahead:
  // near is 3 m (2.5 m for the ball) plus that.
  nearCar: number;
  nearBall: number;
  onHostStep: ((sim: Sim) => void) | null = null;

  constructor(o: SimOpts) {
    this.o = o;
    this.rnd = rng(o.seed);
    const ahead = (o.link.rtt + o.link.jitter + 75) * 0.12; // steps a page plays beyond the host's newest word
    this.nearCar = 6 + ahead * 0.77;
    this.nearBall = 5 + ahead * 1.4;
    this.host = new HostSession({ size: o.size, replays: o.replays ?? false, botSkill: 1 });
    this.host.botFn = o.botsInEmptySeats === false ? null : (botControls as never);
    for (let i = 0; i < o.size * 2; i++) this.cars.push(new Float32Array(3 * 65536));
    this.host.setSeat(0, SEAT_LOCAL);
    for (let i = 0; i < o.clients; i++) this.join(i + 1);
    this.hostLast = this.now;
    this.at(this.now + 1, () => this.hostFrame());
  }

  at(t: number, fn: () => void): void {
    this.q.push({ t, n: this.n++, fn });
  }
  // Run the made-up clock forward.
  run(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      let best = -1;
      for (let i = 0; i < this.q.length; i++) if (best < 0 || this.q[i].t < this.q[best].t || (this.q[i].t === this.q[best].t && this.q[i].n < this.q[best].n)) best = i;
      if (best < 0 || this.q[best].t > end) break;
      const e = this.q[best];
      this.q[best] = this.q[this.q.length - 1];
      this.q.pop();
      this.now = e.t;
      e.fn();
    }
    this.now = end;
  }
  private delay(): number {
    return this.o.link.rtt / 2 + this.rnd() * this.o.link.jitter;
  }
  private lost(): boolean {
    return this.rnd() < this.o.link.loss;
  }
  private frameGap(): number {
    return 1000 / 60 + (this.rnd() - 0.5) * 2 * (this.o.frameJitter ?? 1);
  }

  // Another page comes in and takes a seat.
  join(seat: number): Page {
    const err = (this.rnd() - 0.5) * 2 * (this.o.clockError ?? 0);
    const client = new ClientSession({ size: this.o.size, seat, time: () => this.now + err, ...this.o.client });
    const page = new Page(client, seat);
    this.pages.push(page);
    if (this.hostPage) this.host.setSeat(seat, SEAT_REMOTE);
    else this.host.setSeat(seat, SEAT_REMOTE);
    let last = this.now;
    const frame = (): void => {
      if (!page.alive || page === this.hostPage) return;
      const dt = (this.now - last) / 1000;
      last = this.now;
      this.pageFrame(page, dt);
      this.at(this.now + this.frameGap(), frame);
    };
    this.at(this.now + this.rnd() * 16, frame);
    return page;
  }

  private drive(world: World, car: number, tick: number, c: Controls, driver: Driver | null | undefined): void {
    if (driver === null) { Object.assign(c, noControls()); return; }
    (driver ?? botDriver)(world, car, tick, c);
  }

  private pageFrame(page: Page, dt: number): void {
    const c = page.client;
    const before = c.stats.reconciles;
    const tick0 = c.world.tick;
    const steps = c.frame(dt, (tick, out) => this.drive(c.world, page.seat, tick, out, this.o.driver));
    page.frames++;
    if (c.stats.reconciles !== before) {
      page.fixes.push({ tick: tick0, own: c.stats.ownErr, turn: c.stats.ownTurn, ball: c.stats.ballErr, steps: c.stats.lastSteps, ms: c.stats.lastMs });
    }
    if (steps > 0 && c.started) {
      const t = c.world.tick & 65535;
      const b = c.world.ball.pos;
      page.frontBall[t * 3] = b.x; page.frontBall[t * 3 + 1] = b.y; page.frontBall[t * 3 + 2] = b.z;
      const tr = c.tracks[0];
      page.drawnBall[t * 3] = tr.cur.x + tr.ox; page.drawnBall[t * 3 + 1] = tr.cur.y + tr.oy; page.drawnBall[t * 3 + 2] = tr.cur.z + tr.oz;
      const own = c.car;
      if (own) { page.frontOwn[t * 3] = own.body.pos.x; page.frontOwn[t * 3 + 1] = own.body.pos.y; page.frontOwn[t * 3 + 2] = own.body.pos.z; }
      page.frontTick[t] = c.world.tick;
      if (own) {
        // a car that is not really there can still knock this page's car in its own picture, until the host's word comes
        let near = 0;
        const p = own.body.pos;
        if (Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) < this.nearBall) near = 1;
        for (const other of c.world.cars) {
          if (other === own) continue;
          const q = other.body.pos;
          if (Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < this.nearCar) near = 1;
        }
        for (let k = 0; k < steps; k++) page.nearPred[(c.world.tick - k) & 65535] = near;
      }
    }
    // what the game would show and sound this frame
    for (const e of c.book.world) {
      bump(page.world, e.type);
      if (e.type === 'goal') page.goalTicks.push(c.world.tick);
    }
    for (const e of c.book.car) {
      bump(page.car, `${e.e.type}:${e.car}`);
      if (e.e.type === 'boostStart') page.boostOn[e.car] = (page.boostOn[e.car] ?? 0) + 1;
      if (e.e.type === 'boostEnd') page.boostOn[e.car] = (page.boostOn[e.car] ?? 0) - 1;
    }
    for (const e of c.book.match) page.match.push(e);
    c.book.clear();
    const text = c.outgoing();
    if (text !== null) {
      this.bytes.up += text.length + 12;
      this.bytes.upMsgs++;
      if (!this.lost()) {
        const host = this.host;
        const seat = page.seat;
        this.at(this.now + this.delay(), () => { if (this.hostAlive && this.host === host) host.receiveInput(seat, text); });
      }
    }
  }

  private hostFrame(): void {
    if (!this.hostAlive) return;
    const host = this.host;
    const dt = this.now - this.hostLast;
    this.hostLast = this.now;
    if (host.match.phase === 'replay') {
      // the game would be playing its replay here; the test's ends after two seconds or when everyone asks to skip
      if (host.match.phaseTime !== this.replayMark) { this.replayMark = host.match.phaseTime; this.replayUntil = this.now + 2000; }
      if (this.now >= this.replayUntil || host.othersSkip) { host.match.endReplay(host.world); this.replayUntil = 0; this.noteMatch(); }
    } else {
      this.hostAcc += dt * K.TICK_RATE / 1000;
      let n = 0;
      while (this.hostAcc >= 1 && n < 12) {
        this.hostAcc -= 1;
        n++;
        this.hostStep();
        if (host.match.phase === 'replay') break;
      }
      if (n === 12) this.hostAcc = 0;
    }
    const w = host.world;
    const due = host.match.phase === 'replay' ? this.now - this.lastStateAt >= 100 : w.tick - this.lastStateTick >= this.o.snapshotEvery;
    if (due) {
      this.lastStateTick = w.tick;
      this.lastStateAt = this.now;
      const text = host.state(this.now);
      for (const page of this.pages) {
        if (!page.alive || page === this.hostPage) continue;
        this.bytes.down += text.length + 12;
        this.bytes.downMsgs++;
        if (this.lost()) continue;
        this.at(this.now + this.delay(), () => { if (page.alive && this.host === host) page.client.onState(text); });
      }
    }
    this.at(this.now + this.frameGap(), () => this.hostFrame());
  }
  private replayMark = -1;
  private replayUntil = 0;

  private hostStep(): void {
    const host = this.host;
    const w = host.world;
    const T = w.tick;
    this.drive(w, this.hostSeat, T, this.ctl, this.hostPage ? this.o.driver : this.o.hostDriver === undefined ? this.o.driver : this.o.hostDriver);
    host.setLocal(this.ctl, 0.5);
    host.step();
    for (const e of w.events as WorldEvent[]) {
      bump(this.hostWorld, e.type);
      if (e.type === 'ballHit') this.hits.push({ tick: T, car: e.car });
      if (e.type === 'goal' && host.match.phase === 'goal' && host.match.lastGoal?.tick === w.tick) this.goals.push(T);
    }
    w.events.length = 0;
    for (const car of w.cars) {
      for (const e of car.events) bump(this.hostCar, `${e.type}:${car.id}`);
      car.events.length = 0;
    }
    this.noteMatch();
    // the truth of this step
    const t = w.tick & 65535;
    const b = w.ball.pos;
    this.ball[t * 3] = b.x; this.ball[t * 3 + 1] = b.y; this.ball[t * 3 + 2] = b.z;
    for (const car of w.cars) {
      const p = car.body.pos;
      const a = this.cars[car.id];
      a[t * 3] = p.x; a[t * 3 + 1] = p.y; a[t * 3 + 2] = p.z;
      let near = car.isDemoed || host.match.frozenCars || host.match.phase === 'goal' ? 1 : 0;
      if (Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) < this.nearBall) near = 1;
      for (const other of w.cars) {
        if (other === car) continue;
        const q = other.body.pos;
        if (Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < this.nearCar) near = 1;
      }
      this.near[car.id * 65536 + t] = near;
    }
    for (let i = 0; i < w.cars.length; i++) {
      this.missed[i * 65536 + (T & 65535)] = host.missingBy[i] !== this.missCount[i] ? 1 : 0;
      this.missCount[i] = host.missingBy[i];
    }
    this.onHostStep?.(this);
  }
  private noteMatch(): void {
    for (const e of this.host.match.events) this.hostMatch.push(e);
    this.host.match.events.length = 0;
  }

  // The host's page goes. After `gap` ms the room names another page, which carries on from its own picture.
  hostLeaves(gap: number, next: Page): void {
    this.hostAlive = false;
    const oldSeat = this.hostSeat;
    this.at(this.now + gap, () => {
      const c = next.client;
      const host = new HostSession({ size: this.o.size, botSkill: 1 }, { world: c.world, match: c.match, seq: c.book.heardSeq });
      host.botFn = this.host.botFn;
      for (let i = 0; i < this.o.size * 2; i++) host.setSeat(i, SEAT_BOT);
      host.setSeat(next.seat, SEAT_LOCAL);
      for (const p of this.pages) if (p !== next && p.alive) host.setSeat(p.seat, SEAT_REMOTE);
      host.setSeat(oldSeat, SEAT_BOT);
      this.host = host;
      this.hostSeat = next.seat;
      this.hostPage = next;
      this.hostAlive = true;
      this.hostAcc = 0;
      this.hostLast = this.now;
      this.lastStateTick = -1;
      this.missCount.fill(0);
      for (const p of this.pages) if (p !== next && p.alive) p.client.hostChanged();
      this.at(this.now + 1, () => this.hostFrame());
    });
  }
}

export const cm = (units: number): number => units * K.TO_CM;
export function pct(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}
export const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

// ---- judging a run ----
// A page's corrections of its own car, in cm: all of them, and those made while the car had touched nobody and
// nothing (no car and no ball near, see nearCar above, either in the host's truth or in this page's own picture,
// no kickoff, goal blast or demolition) and none of its inputs had reached the host late, for the whole of the
// last three quarters of a second.
export function ownFixes(sim: Sim, page: Page, from = 0): { all: number[]; alone: number[]; clean: number[]; turnClean: number[] } {
  const all: number[] = [], alone: number[] = [], clean: number[] = [], turnClean: number[] = [];
  const hostTick = sim.host.world.tick;
  for (const f of page.fixes) {
    if (f.tick < from || f.tick > hostTick) continue;
    all.push(cm(f.own));
    let touched = false, late = false;
    for (let t = f.tick - 90; t <= f.tick; t++) {
      if (t < 0) continue;
      if (sim.near[page.seat * 65536 + (t & 65535)] || page.nearPred[t & 65535]) touched = true;
      if (sim.missed[page.seat * 65536 + (t & 65535)]) late = true;
    }
    if (!touched) alone.push(cm(f.own)); // touching nobody, whether or not its inputs were on time
    if (!touched && !late) { clean.push(cm(f.own)); turnClean.push(f.turn); }
  }
  return { all, alone, clean, turnClean };
}

// For each time a car hit the ball on the host: how far off this page's prediction of the ball got in the moments
// after (cm, against the host's truth for the same step), and how long until what it DREW was back within 10 cm.
export function hitErrors(sim: Sim, page: Page, from = 0): { own: number[]; others: number[]; easeOwn: number[]; easeOthers: number[] } {
  const out = { own: [] as number[], others: [] as number[], easeOwn: [] as number[], easeOthers: [] as number[] };
  const end = sim.host.world.tick;
  for (let k = 0; k < sim.hits.length; k++) {
    const h = sim.hits[k];
    if (h.tick < from || h.tick + 200 > end) continue;
    if (k + 1 < sim.hits.length && sim.hits[k + 1].tick < h.tick + 200) continue; // one hit at a time: the next would be counted into this one
    let peak = 0;
    let lastBad = -1;
    for (let t = h.tick + 1; t <= h.tick + 180; t++) {
      const i = t & 65535;
      if (page.frontTick[i] !== t) continue;
      const tx = sim.ball[i * 3], ty = sim.ball[i * 3 + 1], tz = sim.ball[i * 3 + 2];
      if (t <= h.tick + 90) {
        const e = Math.hypot(page.frontBall[i * 3] - tx, page.frontBall[i * 3 + 1] - ty, page.frontBall[i * 3 + 2] - tz);
        if (e > peak) peak = e;
      }
      const d = Math.hypot(page.drawnBall[i * 3] - tx, page.drawnBall[i * 3 + 1] - ty, page.drawnBall[i * 3 + 2] - tz);
      if (cm(d) > 10) lastBad = t;
    }
    const mine = h.car === page.seat;
    (mine ? out.own : out.others).push(cm(peak));
    (mine ? out.easeOwn : out.easeOthers).push(lastBad < 0 ? 0 : ((lastBad - h.tick) / K.TICK_RATE) * 1000);
  }
  return out;
}
