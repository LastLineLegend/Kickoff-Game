// Every other page's side of an online match.
//
// This page runs the same simulation as the host, a little AHEAD of it: far enough that the controls it samples for
// a step reach the host before the host makes that step. Its own car answers its own controls at once. Each time
// the host says how things stand (for a step this page played a moment ago), the world is set to that, and the
// steps since are played again with this page's own remembered controls, the other cars carrying on with the
// controls the host last saw them use. What is drawn is that predicted world, plus an offset per body that starts
// as the size of the correction and fades, so a correction is eased, never a pop.
//
// Nothing here knows how messages travel.

import { type Car, type Controls, noControls } from '../sim/car.ts';
import * as K from '../sim/consts.ts';
import type { Body } from '../sim/rigid.ts';
import { World } from '../sim/world.ts';
import type { Quat, V3 } from '../sim/vec.ts';
import type { Rules } from '../sim/rules.ts';
import { Match } from '../game/match.ts';
import { Reader, Writer } from './bytes.ts';
import { EventBook } from './events.ts';
import { REC, type StateHead, applyRec, newHead, packInput, quantise, readBody, readHead } from './wire.ts';

const RING = 256;
const MASK = RING - 1;
const TPM = K.TICK_RATE / 1000; // steps per millisecond
const NO_GOALS: never[] = [];
const NONE = -32768;

export type ClientOptions = {
  size: 1 | 2 | 3 | 4;
  seat: number; // which car is this page's (-1: none, watching)
  time: () => number; // the shared clock, ms (the room's)
  rules?: Rules; // the mutators, the same ones the host plays by (sim/rules.ts)
  inputEvery?: number; // steps between input messages (2 = sixty a second)
  inputRepeat?: number; // older steps repeated in each input message
  safeMargin?: number; // steps by which inputs should beat the host's step, at the least
  ease?: number; // seconds for a correction's offset to fade to about a third
  maxAhead?: number; // steps the prediction may run beyond the newest state before it stops and waits
};

type Pose = { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number };
const pose = (): Pose => ({ x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });
function take(p: Pose, b: Body): void {
  p.x = b.pos.x; p.y = b.pos.y; p.z = b.pos.z; p.qx = b.quat.x; p.qy = b.quat.y; p.qz = b.quat.z; p.qw = b.quat.w;
}
// One body's picture: its place on the last two steps, and the fading offset.
class Track {
  prev = pose();
  cur = pose();
  before = pose();
  ox = 0; oy = 0; oz = 0; // drawn = predicted + offset
  rx = 0; ry = 0; rz = 0; rw = 1; // drawn turn = offset turn * predicted turn
}

export class ClientSession {
  world: World;
  match: Match;
  size: 1 | 2 | 3 | 4;
  seat: number;
  time: () => number;
  book = new EventBook();
  started = false;
  hostHeld = false; // the host says it is not stepping (it is showing a goal replay)
  private heldSeen = false; // the host has said so since this page's own replay began
  private replayAt = 0;
  skip = false; // this player asks to skip the goal replay
  dodgeDeadzone: number = K.CAR_HATCH.dodgeDeadzone;
  input: Controls = noControls(); // filled by the sampler for each new step
  alpha = 1; // how far between the last two steps to draw
  // settings
  inputEvery: number;
  inputRepeat: number;
  safeMargin: number;
  ease: number;
  maxAhead: number;
  // the clock
  private anchor = NaN; // host step = anchor + shared ms * TPM
  lead = NaN; // steps this page runs ahead of the host
  leadTarget = NaN;
  private holdUntil = 0;
  private rebase = false; // the host changed: its first state moves the clock, the lead absorbs the move (no jump)
  private resendFrom = -1; // the host changed: the next input message carries every step since this one
  appliedText: string | null = null; // the newest state taken in, as it came (a new host carries on from it)
  private front = -Infinity; // fractional step the picture is at; only ever moves forward
  downMs = 0; // how old states are when they arrive, smoothed
  // states
  private pendingText: string | null = null;
  private pendingTick = -1;
  appliedTick = -1;
  private head: StateHead = newHead();
  private peek: StateHead = newHead();
  private reader = new Reader(2048);
  private peekReader = new Reader(2048);
  // inputs
  private ring = new Int8Array(RING * REC);
  private ringTick = new Int32Array(RING).fill(-1);
  private firstSampled = 0;
  private lastSampled = -1;
  private lastSent = -1;
  private lastSentAt = 0;
  private writer = new Writer(1024);
  // the picture
  tracks: Track[] = [];
  private spins: Float64Array;
  stats = {
    states: 0, stale: 0, reconciles: 0, resimSteps: 0, resimMs: 0, maxResimSteps: 0, stalls: 0, newSteps: 0, jumps: 0,
    // the last correction: how far this page's own car and the ball were from where the host's truth puts them
    ownErr: 0, ownTurn: 0, ballErr: 0, lastSteps: 0, lastMs: 0, margin: 127, bytesIn: 0, bytesOut: 0, messagesOut: 0,
    // over the whole match: the largest of those, and how many were over a centimetre
    ownMax: 0, ownOver1cm: 0, ballMax: 0, ballOver10cm: 0,
  };

  constructor(o: ClientOptions) {
    this.size = o.size;
    this.seat = o.seat;
    this.time = o.time;
    this.inputEvery = o.inputEvery ?? 2;
    this.inputRepeat = o.inputRepeat ?? 6;
    this.safeMargin = o.safeMargin ?? 2;
    this.ease = o.ease ?? 0.09;
    this.maxAhead = o.maxAhead ?? 90;
    this.world = new World(o.rules);
    for (let i = 0; i < o.size; i++) this.world.addCar(0, { ...K.CAR_HATCH });
    for (let i = 0; i < o.size; i++) this.world.addCar(1, { ...K.CAR_HATCH });
    this.world.goalsEnabled = false; // goals and demolitions are the host's to call (events.ts, rule 2)
    this.world.demosEnabled = false;
    this.match = new Match();
    this.match.mode = 'match';
    this.match.authority = false;
    this.match.steadyTime = true;
    for (let i = 0; i <= this.world.cars.length; i++) this.tracks.push(new Track());
    this.spins = new Float64Array(this.world.cars.length * 4);
  }

  get car(): Car | null { return this.seat >= 0 ? this.world.cars[this.seat] : null; }
  private body(i: number): Body { return i === 0 ? this.world.ball : this.world.cars[i - 1].body; }

  // ---- hearing the host ----
  // A state message from the host, in whatever order they come. False if it was not one.
  onState(text: string): boolean {
    const r = this.peekReader;
    const h = this.peek;
    if (!r.fromText(text) || !readHead(r, h) || h.cars !== this.world.cars.length) return false;
    const now = this.time();
    this.stats.states++;
    this.stats.bytesIn += r.end;
    this.book.confirmed(h.events, h.nEvents, this.world, !this.started);
    const age = now - h.time;
    this.downMs = this.stats.states === 1 ? age : this.downMs + (age - this.downMs) * 0.1;
    this.hostHeld = h.held;
    if (h.held) this.heldSeen = true;
    if (!h.held) {
      const a = h.tick - h.time * TPM;
      if (this.rebase && !Number.isNaN(this.anchor) && !Number.isNaN(this.lead)) {
        // a new host's count: where this page is stays put; the lead takes the difference and eases back to its target
        this.lead += this.anchor - a;
        this.anchor = a;
        this.rebase = false;
      } else if (Number.isNaN(this.anchor) || Math.abs(a - this.anchor) > 12) this.anchor = a;
      else this.anchor += (a - this.anchor) * 0.1;
    }
    if (Number.isNaN(this.lead)) {
      // a first guess: the way up takes as long as the way down, plus the wait for the next message and a margin
      const down = Math.max(0, Math.min(40, age * TPM));
      this.lead = this.leadTarget = down + this.inputEvery + this.safeMargin + 2;
    }
    if (this.seat >= 0 && h.ack[this.seat] !== NONE) this.onMargin(h.margin[this.seat], now);
    if (h.tick < this.appliedTick - 600) this.appliedTick = this.pendingTick = -1; // a new count: another page has taken over from an older state
    if (h.held && this.started && this.match.phase === 'replay') {
      // both sides are standing still at the same step: nothing to take (and this page's world may be showing its own replay)
    } else if (h.tick > this.pendingTick && h.tick > this.appliedTick) {
      this.pendingTick = h.tick;
      this.pendingText = text;
    } else {
      this.stats.stale++;
    }
    return true;
  }

  // The host says by how little this page's inputs beat its steps lately. Too little: run further ahead, at once.
  // More than needed for a while: come back, slowly.
  private onMargin(m: number, now: number): void {
    this.stats.margin = m;
    if (now < this.holdUntil || m === 127) return;
    if (m < this.safeMargin) {
      this.leadTarget += Math.min(this.safeMargin - m + 1, 24);
      this.holdUntil = now + 700 + 2 * Math.max(0, this.downMs);
    } else if (m > this.safeMargin + 3) {
      // well over: come back by half of the excess at a time
      this.leadTarget -= Math.max(1, Math.floor((m - this.safeMargin - 2) / 2));
      this.holdUntil = now + 500 + 2 * Math.max(0, this.downMs);
    }
    this.leadTarget = Math.max(2, Math.min(80, this.leadTarget));
  }

  // This page has begun showing a goal replay. It plays ahead of the host, so it gets there first: the replay lasts
  // until the host has been showing its own and has moved on (or, if the host is never heard holding, a moment).
  replayBegan(): void {
    this.heldSeen = this.hostHeld;
    this.replayAt = this.time();
  }
  get replayOver(): boolean {
    return this.heldSeen ? !this.hostHeld : this.time() - this.replayAt > 1500;
  }

  // Another page hosts now. The clock keeps running (a page with no clock would draw nothing sensible); the new host's
  // first state re-bases it without moving this page. Every step since the last state goes to the new host at once,
  // so it can play them again as they really were.
  hostChanged(): void {
    this.rebase = true;
    this.pendingText = null;
    this.pendingTick = -1;
    this.holdUntil = 0;
    this.resendFrom = this.appliedTick + 1;
    this.lastSent = -1e9;
  }
  // This page's own controls for a step, if it still has them (for a new host playing steps again).
  ownRec(tick: number, out: Int8Array): boolean {
    const slot = tick & MASK;
    if (this.ringTick[slot] !== tick) return false;
    out.set(this.ring.subarray(slot * REC, slot * REC + REC));
    return true;
  }

  // ---- one drawn frame ----
  // Takes in the newest state, then plays as many new steps as the clock asks. `sample` fills `this.input` for a step.
  // `stepped`, if given, is called after each new step. Returns the number of new steps played.
  frame(dtReal: number, sample: (tick: number, c: Controls) => void, stepped?: () => void): number {
    if (this.pendingText !== null && this.pendingTick > this.appliedTick) this.reconcile();
    if (!this.started) return 0;
    const world = this.world;
    // the lead moves toward its target: up briskly, down gently
    if (this.lead < this.leadTarget) this.lead = Math.min(this.leadTarget, this.lead + dtReal * 60);
    else if (this.lead > this.leadTarget) this.lead = Math.max(this.leadTarget, this.lead - dtReal * 8);
    let x = this.anchor + this.time() * TPM + this.lead;
    if (!(x >= this.front)) x = this.front; // never backward (and never unknown)
    const holding = this.match.phase === 'replay' || this.match.phase === 'ended'; // the host is not stepping while a replay plays, nor once the match is over
    let steps = holding ? 0 : Math.floor(x) - world.tick;
    if (steps > 16) {
      // far behind (just joined, or the page was held up): close the gap over a few frames
      steps = 16;
      this.stats.jumps++;
      x = world.tick + steps;
    }
    const room = this.appliedTick + this.maxAhead - world.tick;
    if (steps > room) {
      // nothing heard from the host for too long: wait where we are
      steps = Math.max(0, room);
      this.stats.stalls++;
      x = Math.min(x, world.tick + steps + 0.999);
    }
    this.front = x;
    const own = this.car;
    for (let k = 0; k < steps; k++) {
      const t = world.tick;
      if (own) {
        sample(t, this.input);
        const slot = t & MASK;
        quantise(this.input, this.dodgeDeadzone, this.ring, slot * REC);
        this.ringTick[slot] = t;
        if (this.lastSampled !== t - 1) this.firstSampled = t;
        this.lastSampled = t;
        applyRec(this.ring, slot * REC, own.controls);
      }
      if (k === steps - 1) this.capture(false);
      this.match.pre(world);
      world.step();
      this.match.post(world, NO_GOALS);
      this.match.events.length = 0;
      this.book.predicted(world, t);
      if (stepped) stepped();
    }
    if (steps > 0) this.capture(true);
    this.stats.newSteps += steps;
    const a = x - world.tick;
    this.alpha = holding ? 1 : a < 0 ? 0 : a > 1 ? 1 : a;
    // corrections fade
    const keep = Math.exp(-dtReal / this.ease);
    for (const tr of this.tracks) {
      tr.ox *= keep; tr.oy *= keep; tr.oz *= keep;
      if (tr.rw < 0) { tr.rx = -tr.rx; tr.ry = -tr.ry; tr.rz = -tr.rz; tr.rw = -tr.rw; }
      tr.rx *= keep; tr.ry *= keep; tr.rz *= keep;
      tr.rw = Math.sqrt(Math.max(0, 1 - tr.rx * tr.rx - tr.ry * tr.ry - tr.rz * tr.rz));
    }
    this.book.levels(world, this.match);
    return steps;
  }

  private capture(cur: boolean): void {
    for (let i = 0; i < this.tracks.length; i++) take(cur ? this.tracks[i].cur : this.tracks[i].prev, this.body(i));
  }

  // Set the world to the host's newest state and play the steps since again.
  private reconcile(): void {
    const r = this.reader;
    const h = this.head;
    const text = this.pendingText as string;
    this.pendingText = null;
    if (!r.fromText(text) || !readHead(r, h)) return;
    const world = this.world;
    const first = !this.started;
    const t0 = performance.now();
    const C = first ? h.tick : world.tick;
    const kickoffs = this.match.kickoffCount;
    // what is on show now, to carry the picture over the correction
    for (let i = 0; i < this.tracks.length; i++) {
      const tr = this.tracks[i];
      const c = tr.cur, b = tr.before;
      b.x = c.x + tr.ox; b.y = c.y + tr.oy; b.z = c.z + tr.oz;
      b.qx = tr.rw * c.qx + tr.rx * c.qw + tr.ry * c.qz - tr.rz * c.qy;
      b.qy = tr.rw * c.qy - tr.rx * c.qz + tr.ry * c.qw + tr.rz * c.qx;
      b.qz = tr.rw * c.qz + tr.rx * c.qy - tr.ry * c.qx + tr.rz * c.qw;
      b.qw = tr.rw * c.qw - tr.rx * c.qx - tr.ry * c.qy - tr.rz * c.qz;
    }
    const cars = world.cars;
    for (let i = 0; i < cars.length; i++) for (let w = 0; w < 4; w++) this.spins[i * 4 + w] = cars[i].wheels[w].spin;
    const own = this.car;
    const ownWas = own && !first ? this.tracks[this.seat + 1].cur : null;
    const ox = ownWas ? ownWas.x : 0, oy = ownWas ? ownWas.y : 0, oz = ownWas ? ownWas.z : 0;
    const oqx = ownWas ? ownWas.qx : 0, oqy = ownWas ? ownWas.qy : 0, oqz = ownWas ? ownWas.qz : 0, oqw = ownWas ? ownWas.qw : 1;
    const bx = this.tracks[0].cur.x, by = this.tracks[0].cur.y, bz = this.tracks[0].cur.z;

    if (!readBody(r, h, world, this.match)) return;
    this.appliedText = text;
    world.goalsEnabled = false;
    world.demosEnabled = false;
    this.appliedTick = h.tick;
    let target = Math.max(C, h.tick);
    if (target - h.tick > this.maxAhead) target = h.tick + this.maxAhead;
    if (h.tick > C && !first) this.stats.jumps++;
    let steps = 0;
    if (target === world.tick) this.capture(false);
    while (world.tick < target) {
      const t = world.tick;
      const slot = t & MASK;
      if (own && this.ringTick[slot] === t) applyRec(this.ring, slot * REC, own.controls); // otherwise what the host last saw stands
      if (t === target - 1) this.capture(false);
      this.match.pre(world);
      world.step();
      this.match.post(world, NO_GOALS);
      this.match.events.length = 0;
      this.book.replayed(world, t);
      steps++;
    }
    this.capture(true);

    const teleport = first || this.match.kickoffCount !== kickoffs;
    for (let i = 0; i < this.tracks.length; i++) {
      const tr = this.tracks[i];
      const c = tr.cur, b = tr.before;
      const dx = b.x - c.x, dy = b.y - c.y, dz = b.z - c.z;
      const gone = i === 0 ? world.ballGone : cars[i - 1].isDemoed;
      // more than three metres is not a correction to ease but a new place (a kickoff, a respawn)
      if (teleport || gone || dx * dx + dy * dy + dz * dz > 36) {
        tr.ox = tr.oy = tr.oz = 0; tr.rx = tr.ry = tr.rz = 0; tr.rw = 1;
        continue;
      }
      tr.ox = dx; tr.oy = dy; tr.oz = dz;
      // offset turn = shown * inverse(predicted)
      tr.rx = -b.qw * c.qx + b.qx * c.qw - b.qy * c.qz + b.qz * c.qy;
      tr.ry = -b.qw * c.qy + b.qx * c.qz + b.qy * c.qw - b.qz * c.qx;
      tr.rz = -b.qw * c.qz - b.qx * c.qy + b.qy * c.qx + b.qz * c.qw;
      tr.rw = b.qw * c.qw + b.qx * c.qx + b.qy * c.qy + b.qz * c.qz;
    }
    if (!first) for (let i = 0; i < cars.length; i++) for (let w = 0; w < 4; w++) cars[i].wheels[w].spin = this.spins[i * 4 + w];
    if (first) {
      this.started = true;
      this.front = world.tick;
      this.book.levels(world, this.match, true);
    }
    // how far off the prediction was
    const st = this.stats;
    // (a kickoff or a respawn puts things somewhere new: that is not a correction and is not counted as one)
    if (own && ownWas && target === C && !teleport && !own.isDemoed) {
      const c = this.tracks[this.seat + 1].cur;
      st.ownErr = Math.hypot(c.x - ox, c.y - oy, c.z - oz);
      const d = Math.abs(c.qx * oqx + c.qy * oqy + c.qz * oqz + c.qw * oqw);
      st.ownTurn = 2 * Math.acos(d > 1 ? 1 : d);
    } else {
      st.ownErr = 0;
      st.ownTurn = 0;
    }
    const bc = this.tracks[0].cur;
    st.ballErr = teleport || target !== C || world.ballGone ? 0 : Math.hypot(bc.x - bx, bc.y - by, bc.z - bz);
    if (st.ownErr > st.ownMax) st.ownMax = st.ownErr;
    if (st.ownErr > 0.02) st.ownOver1cm++;
    if (st.ballErr > st.ballMax) st.ballMax = st.ballErr;
    if (st.ballErr > 0.2) st.ballOver10cm++;
    st.reconciles++;
    st.resimSteps += steps;
    st.lastSteps = steps;
    if (steps > st.maxResimSteps) st.maxResimSteps = steps;
    st.lastMs = performance.now() - t0;
    st.resimMs += st.lastMs;
  }

  // ---- telling the host ----
  // This page's input message, if one is due; otherwise null.
  outgoing(): string | null {
    if (!this.started || this.seat < 0 || this.lastSampled < 0) return null;
    const fresh = this.lastSampled - this.lastSent;
    if (this.match.phase === 'replay') {
      // not stepping: only the wish to skip is news, said now and then
      const now = this.time();
      if (now - this.lastSentAt < 100) return null;
      this.lastSentAt = now;
    } else if (fresh < this.inputEvery) return null;
    let count = Math.max(0, Math.min(fresh, 60)) + this.inputRepeat;
    if (this.resendFrom >= 0) {
      count = Math.max(count, this.lastSampled - this.resendFrom + 1);
      this.resendFrom = -1;
    }
    const held = this.lastSampled - this.firstSampled + 1;
    if (count > held) count = held;
    if (count > 120) count = 120;
    packInput(this.writer, this.ring, MASK, this.lastSampled, count, this.skip, this.appliedTick < 0 ? 0 : this.appliedTick);
    this.lastSent = this.lastSampled;
    this.stats.messagesOut++;
    this.stats.bytesOut += this.writer.n;
    return this.writer.text();
  }

  // ---- for drawing ----
  // A body's drawn place on the step before last (which = 0) or the last step (1), offset included. Body 0 is the ball, 1 + i car i.
  drawn(i: number, which: 0 | 1, pos: V3, quat: Quat): void {
    const tr = this.tracks[i];
    const p = which ? tr.cur : tr.prev;
    pos.x = p.x + tr.ox; pos.y = p.y + tr.oy; pos.z = p.z + tr.oz;
    quat.x = tr.rw * p.qx + tr.rx * p.qw + tr.ry * p.qz - tr.rz * p.qy;
    quat.y = tr.rw * p.qy - tr.rx * p.qz + tr.ry * p.qw + tr.rz * p.qx;
    quat.z = tr.rw * p.qz + tr.rx * p.qy - tr.ry * p.qx + tr.rz * p.qw;
    quat.w = tr.rw * p.qw - tr.rx * p.qx - tr.ry * p.qy - tr.rz * p.qz;
  }
  // How far a body is drawn from where the prediction has it (simulation units).
  offset(i: number): number {
    const tr = this.tracks[i];
    return Math.hypot(tr.ox, tr.oy, tr.oz);
  }
}
