// The host's side of an online match: the one page whose simulation is the truth.
// It takes each player's inputs for the step they were made for, steps the world, drives the computer players in
// empty seats, runs the match (kickoff, clock, goals), and says how things stand several times a second.
// Nothing here knows how messages travel: see rooms.ts for that, and tests/net-sim.test.ts for a pretend network.

import { type Car, type Controls, noControls } from '../sim/car.ts';
import * as K from '../sim/consts.ts';
import { World } from '../sim/world.ts';
import type { Rules } from '../sim/rules.ts';
import { Match } from '../game/match.ts';
import { Reader, Writer } from './bytes.ts';
import {
  CAR_EVENT_CODE, type InputHead, MAX_CARS, type NetEvent, REC, type StateHead, applyRec, blankEvent, fromWorldEvent, newHead, packState,
  quantise, readBody, readHead, readInputHead, recJump,
} from './wire.ts';

export const SEAT_BOT = 0, SEAT_LOCAL = 1, SEAT_REMOTE = 2;
export type BotFn = (world: World, car: Car, skill: number, game: { match: { frozenCars: boolean } }) => Partial<Controls>;

const RING = 256; // steps of inputs kept per player (a little over two seconds)
const MASK = RING - 1;
const MARGIN_WINDOW = 64; // steps over which the least input lead is reported back to each player
const NONE = -32768;

export type HostOptions = {
  size: 1 | 2 | 3 | 4;
  eventWindow?: number; // steps of events repeated in each state, so a lost state loses none (default 16)
  botSkill?: number;
  replays?: boolean;
  rules?: Rules; // the mutators (sim/rules.ts); left out: the normal game
};

export class HostSession {
  world: World;
  match: Match;
  size: 1 | 2 | 3 | 4;
  seats: Uint8Array = new Uint8Array(MAX_CARS); // SEAT_BOT, SEAT_LOCAL or SEAT_REMOTE per car
  botFn: BotFn | null = null;
  botSkill: number;
  eventWindow: number;
  // per remote player
  private rings: Int8Array[] = [];
  private have: Int32Array[] = []; // which step each ring slot holds
  private newest = new Int32Array(MAX_CARS).fill(-1e9);
  private last: Int8Array[] = []; // the record applied on the last step
  private rescue: Int8Array[] = []; // a jump press that arrived too late for its own step: pressed on the next one instead
  private rescuePending = new Uint8Array(MAX_CARS);
  private margins: Int8Array[] = [];
  private marginAt = 0;
  skipVote = new Uint8Array(MAX_CARS); // a player asked to skip the goal replay
  shown = new Int32Array(MAX_CARS); // the newest state each player says it has put on screen
  private local = new Int8Array(REC);
  // what happened lately, for the states
  private events: NetEvent[] = Array.from({ length: 128 }, blankEvent);
  private evAt = 0;
  private evCount = 0;
  private seq = 1;
  private head: StateHead = newHead();
  private mine: StateHead = newHead();
  private writer = new Writer();
  private reader = new Reader(16);
  private inHead: InputHead = { tick: 0, count: 0, skip: false, shown: 0 };
  private inReader = new Reader(1024);
  private scratch: Controls = noControls();
  private botGame: { match: Match };
  private goals: { type: 'goal'; team: 0 | 1; pos: { x: number; y: number; z: number }; speed: number }[] = [];
  private demos: { car: number; other: number }[] = [];
  stats = { steps: 0, late: 0, missing: 0, rescued: 0, states: 0, bytes: 0 };
  missingBy = new Int32Array(MAX_CARS); // steps made without that player's input for them

  constructor(o: HostOptions, from?: { world: World; match: Match; seq: number }) {
    this.size = o.size;
    this.botSkill = o.botSkill ?? 0.6;
    this.eventWindow = o.eventWindow ?? 16;
    if (from) {
      // carry on a match another page was hosting, from this page's own picture of it
      this.world = from.world;
      this.match = from.match;
      this.seq = (from.seq + 1000) & 0xffff;
    } else {
      this.world = new World(o.rules);
      for (let i = 0; i < o.size; i++) this.world.addCar(0, { ...K.CAR_HATCH });
      for (let i = 0; i < o.size; i++) this.world.addCar(1, { ...K.CAR_HATCH });
      this.match = new Match();
      this.match.replaysEnabled = o.replays ?? true;
    }
    this.world.goalsEnabled = true;
    this.world.demosEnabled = true;
    this.match.authority = true;
    this.match.steadyTime = true;
    this.botGame = { match: this.match };
    for (let i = 0; i < MAX_CARS; i++) {
      this.rings.push(new Int8Array(RING * REC));
      this.have.push(new Int32Array(RING).fill(-1));
      this.last.push(new Int8Array(REC));
      this.rescue.push(new Int8Array(REC));
      this.margins.push(new Int8Array(MARGIN_WINDOW).fill(127));
    }
    if (!from) this.match.start(this.world, 'match');
    else for (const car of this.world.cars) quantise(car.controls, K.CAR_HATCH.dodgeDeadzone, this.last[car.id], 0);
  }

  // Who drives a car from now on. A player who has just taken a seat starts from the controls the car has.
  setSeat(car: number, kind: number): void {
    this.seats[car] = kind;
    this.newest[car] = -1e9;
    this.have[car].fill(-1);
    this.margins[car].fill(127);
    this.rescuePending[car] = 0;
    this.skipVote[car] = 0;
    const c = this.world.cars[car];
    if (c) quantise(c.controls, K.CAR_HATCH.dodgeDeadzone, this.last[car], 0);
  }

  // The controls of the player on this page, for the next step.
  setLocal(c: Controls, dodgeDeadzone: number): void {
    quantise(c, dodgeDeadzone, this.local, 0);
  }
  // The same, as the six bytes already made (a new host playing steps again with this page's remembered controls).
  setLocalRec(rec: Int8Array): void {
    this.local.set(rec.subarray(0, REC));
  }

  // A player's input message. False if it was not one.
  receiveInput(car: number, text: string): boolean {
    const r = this.inReader;
    const h = this.inHead;
    if (car < 0 || car >= this.world.cars.length || this.seats[car] !== SEAT_REMOTE) return false;
    if (!r.fromText(text) || !readInputHead(r, h)) return false;
    const now = this.world.tick;
    if (h.tick > now + RING - 16 || h.tick < now - RING) return true; // nothing to do with the step we are at
    const ring = this.rings[car], have = this.have[car];
    for (let t = h.tick - h.count + 1; t <= h.tick; t++) {
      const slot = t & MASK;
      const at = slot * REC;
      if (have[slot] >= t) { r.n += REC; continue; } // held already (messages repeat steps), or the slot has moved on
      for (let k = 0; k < REC; k++) ring[at + k] = r.i8();
      have[slot] = t;
      if (t < now) {
        // its step has gone by on the last known controls. A jump pressed in it is not thrown away.
        this.stats.late++;
        if (recJump(ring, at) && !recJump(this.last[car], 0) && !this.rescuePending[car]) {
          this.rescue[car].set(ring.subarray(at, at + REC));
          this.rescuePending[car] = 1;
        }
      }
    }
    if (h.tick > this.newest[car]) this.newest[car] = h.tick;
    this.skipVote[car] = h.skip ? 1 : 0;
    this.shown[car] = h.shown;
    return true;
  }

  // One step. Leaves the world's, cars' and match's events for the caller to read and empty.
  step(): void {
    const world = this.world;
    const T = world.tick;
    const mAt = this.marginAt;
    for (const car of world.cars) {
      const i = car.id;
      const kind = this.seats[i];
      if (kind === SEAT_LOCAL) {
        applyRec(this.local, 0, car.controls);
      } else if (kind === SEAT_REMOTE) {
        const slot = T & MASK;
        const last = this.last[i];
        let lead = this.newest[i] - T;
        if (this.have[i][slot] === T) {
          last.set(this.rings[i].subarray(slot * REC, slot * REC + REC));
        } else {
          this.stats.missing++; // late or lost: the last known controls stand
          this.missingBy[i]++;
        }
        // (before a player's first input arrives there is nothing to measure)
        lead = this.newest[i] < -1e8 || lead > 127 ? 127 : lead < -127 ? -127 : lead;
        this.margins[i][mAt] = lead;
        if (this.rescuePending[i] && !recJump(last, 0)) {
          // the step after this one sees the jump released again (or still held, if the player holds it)
          this.stats.rescued++;
          applyRec(this.rescue[i], 0, car.controls);
        } else {
          applyRec(last, 0, car.controls);
        }
        this.rescuePending[i] = 0;
      } else {
        const c = this.scratch;
        Object.assign(c, noControls(), this.botFn ? this.botFn(world, car, this.botSkill, this.botGame) : null);
        // through the same six bytes as everyone's, so a bot's controls can be told exactly
        quantise(c, K.CAR_HATCH.dodgeDeadzone, this.last[i], 0);
        applyRec(this.last[i], 0, car.controls);
      }
    }
    this.marginAt = (mAt + 1) % MARGIN_WINDOW;
    this.match.pre(world);
    world.step();
    this.goals.length = 0;
    this.demos.length = 0;
    for (const e of world.events) {
      if (e.type === 'goal') this.goals.push(e);
      if (e.type === 'demo') this.demos.push({ car: e.car, other: e.other });
      const out = this.events[this.evAt];
      if (!fromWorldEvent(e, out)) continue;
      this.pushEvent(out, T);
    }
    for (const car of world.cars) {
      for (const e of car.events) {
        const code = CAR_EVENT_CODE[e.type];
        if (code === undefined) continue; // boost and demolition are levels: each page reads them off the state
        const out = this.events[this.evAt];
        out.code = code; out.a = car.id; out.b = -1; out.value = e.value ?? 0;
        out.x = out.y = out.z = 0; out.nx = out.ny = out.nz = 0;
        this.pushEvent(out, T);
      }
    }
    this.match.post(world, this.goals, this.demos);
    this.stats.steps++;
  }
  private pushEvent(e: NetEvent, tick: number): void {
    e.tick = tick;
    e.seq = this.seq;
    this.seq = (this.seq + 1) & 0xffff;
    this.evAt = (this.evAt + 1) % this.events.length;
    if (this.evCount < this.events.length) this.evCount++;
  }
  get lastSeq(): number { return (this.seq - 1) & 0xffff; }

  // Whether every player on another page has asked to skip the goal replay.
  get othersSkip(): boolean {
    let any = false;
    for (let i = 0; i < this.world.cars.length; i++) {
      if (this.seats[i] !== SEAT_REMOTE) continue;
      if (!this.skipVote[i]) return false;
      any = true;
    }
    return any;
  }

  // How things stand, as text for a message; and this page's own world is set to exactly what that says.
  // `time` is the shared clock now (ms).
  state(time: number): string {
    const world = this.world;
    const head = this.head;
    head.time = time;
    head.held = this.match.phase === 'replay';
    for (let i = 0; i < world.cars.length; i++) {
      if (this.seats[i] !== SEAT_REMOTE || this.newest[i] < -1e8) {
        head.ack[i] = NONE;
        head.margin[i] = 127;
        continue;
      }
      const d = this.newest[i] - world.tick;
      head.ack[i] = d < -32767 ? -32767 : d > 32767 ? 32767 : d;
      let m = 127;
      const ms = this.margins[i];
      for (let k = 0; k < MARGIN_WINDOW; k++) if (ms[k] < m) m = ms[k];
      head.margin[i] = m;
    }
    // events of the last few steps, oldest first
    let n = 0;
    const len = this.events.length;
    const since = world.tick - this.eventWindow;
    let start = this.evCount;
    for (let back = 1; back <= this.evCount; back++) {
      const e = this.events[(this.evAt - back + len) % len];
      if (e.tick < since || back > head.events.length) { start = back - 1; break; }
    }
    for (let back = start; back >= 1; back--) head.events[n++] = this.events[(this.evAt - back + len) % len];
    head.nEvents = n;
    packState(this.writer, world, this.match, head);
    this.reader.from(this.writer);
    readHead(this.reader, this.mine);
    readBody(this.reader, this.mine, world, this.match);
    this.stats.states++;
    this.stats.bytes += this.writer.n;
    return this.writer.text();
  }
  get stateBytes(): number { return this.writer.n; }
}
