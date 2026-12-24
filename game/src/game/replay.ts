// Goal replays: keeps the last seconds of play, then plays them back through the same world objects,
// so models, effects and sound follow along without knowing a replay is running.

import { arenaCourt } from '../sim/arena.ts';
import type { Car } from '../sim/car.ts';
import * as K from '../sim/consts.ts';
import type { Fighter } from '../sim/fighter.ts';
import type { World, WorldEvent } from '../sim/world.ts';
import { type Quat, type V3, add, clamp, len, lerp, norm, scale, sub, v3 } from '../sim/vec.ts';
import type { View } from './camera.ts';
import type { MatchEvent } from './match.ts';
import type { CarEvent } from './systems.ts';

type CarSnap = {
  pos: V3; quat: Quat; vel: V3; angVel: V3;
  boosting: boolean; supersonic: boolean; onGround: boolean; demoed: boolean; handbrake: number; boost: number;
  throttle: number; steer: number;
  fighter: Fighter | null;
  wheels: { susp: number; steer: number; spin: number; contact: boolean }[];
};
type Frame = {
  tick: number;
  cars: CarSnap[];
  ball: { pos: V3; quat: Quat; vel: V3; angVel: V3; gone: boolean };
  world: WorldEvent[];
  car: { id: number; e: CarEvent }[];
  match: MatchEvent[];
};

const KEEP_SECONDS = 12;
const REPLAY_BEFORE = 7.1; // seconds of play shown before the goal (reference g_full3: at least 7.1)
const MAX = KEEP_SECONDS * K.TICK_RATE;

const copyV = (o: V3, a: V3): void => { o.x = a.x; o.y = a.y; o.z = a.z; };
const copyQ = (o: Quat, a: Quat): void => { o.x = a.x; o.y = a.y; o.z = a.z; o.w = a.w; };

// The last MAX steps, in a ring of frames written over in place, so recording makes no garbage. (A replay plays
// frames straight from the ring: nothing is recorded while one runs, and the recording is cleared before play
// resumes.)
export class ReplayRecorder {
  private ring: Frame[] = [];
  private first = 0; // the oldest frame's slot
  private count = 0;
  private pendingWorld: WorldEvent[] = [];
  private pendingCar: { id: number; e: CarEvent }[] = [];
  private pendingMatch: MatchEvent[] = [];

  // the frames kept, oldest first (a new list each time it is asked for)
  get frames(): Frame[] {
    const out: Frame[] = new Array(this.count);
    for (let i = 0; i < this.count; i++) out[i] = this.ring[(this.first + i) % MAX];
    return out;
  }

  clear(): void {
    this.first = 0;
    this.count = 0;
    this.pendingWorld = [];
    this.pendingCar = [];
    this.pendingMatch = [];
  }
  noteWorld(e: WorldEvent): void { this.pendingWorld.push(e); }
  noteCar(id: number, e: CarEvent): void { this.pendingCar.push({ id, e: { ...e } }); }
  noteMatch(e: MatchEvent): void { if (e.type === 'goal') this.pendingMatch.push(e); }

  capture(world: World): void {
    let slot: number;
    if (this.count < MAX) slot = (this.first + this.count++) % MAX;
    else { slot = this.first; this.first = (this.first + 1) % MAX; }
    let f = this.ring[slot];
    if (!f) {
      f = { tick: 0, cars: [], ball: { pos: v3(), quat: { x: 0, y: 0, z: 0, w: 1 }, vel: v3(), angVel: v3(), gone: false }, world: [], car: [], match: [] };
      this.ring[slot] = f;
    }
    f.tick = world.tick;
    const cars = world.cars;
    if (f.cars.length > cars.length) f.cars.length = cars.length;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      let s = f.cars[i];
      if (!s) {
        s = {
          pos: v3(), quat: { x: 0, y: 0, z: 0, w: 1 }, vel: v3(), angVel: v3(),
          boosting: false, supersonic: false, onGround: false, demoed: false, handbrake: 0, boost: 0, throttle: 0, steer: 0, fighter: null, wheels: [],
        };
        f.cars[i] = s;
      }
      copyV(s.pos, c.body.pos); copyQ(s.quat, c.body.quat); copyV(s.vel, c.body.vel); copyV(s.angVel, c.body.angVel);
      s.boosting = c.isBoosting; s.supersonic = c.isSupersonic; s.onGround = c.isOnGround; s.demoed = c.isDemoed; s.handbrake = c.handbrakeVal; s.boost = c.boost;
      s.throttle = c.controls.throttle; s.steer = c.controls.steer;
      // the character drawn over the car, if there is one: copied into the frame's own object, as the rest is
      if (!c.fighter) s.fighter = null;
      else if (s.fighter) Object.assign(s.fighter, c.fighter);
      else s.fighter = { ...c.fighter };
      const ws = s.wheels, cw = c.wheels;
      if (ws.length > cw.length) ws.length = cw.length;
      for (let k = 0; k < cw.length; k++) {
        const w = cw[k];
        let o = ws[k];
        if (!o) { o = { susp: 0, steer: 0, spin: 0, contact: false }; ws[k] = o; }
        o.susp = w.suspensionLength; o.steer = w.steerAngle; o.spin = w.spin; o.contact = w.inContact;
      }
    }
    const b = f.ball;
    copyV(b.pos, world.ball.pos); copyQ(b.quat, world.ball.quat); copyV(b.vel, world.ball.vel); copyV(b.angVel, world.ball.angVel);
    b.gone = world.ballGone;
    // the events since the last step go with this frame; its old lists, emptied, collect the next step's
    const ew = f.world, ec = f.car, em = f.match;
    f.world = this.pendingWorld; f.car = this.pendingCar; f.match = this.pendingMatch;
    ew.length = 0; ec.length = 0; em.length = 0;
    this.pendingWorld = ew; this.pendingCar = ec; this.pendingMatch = em;
  }
}

export function applyFrame(world: World, f: Frame): void {
  for (let i = 0; i < world.cars.length && i < f.cars.length; i++) {
    const c: Car = world.cars[i];
    const s = f.cars[i];
    c.body.pos = { ...s.pos };
    c.body.setRotation({ ...s.quat });
    c.body.vel = { ...s.vel };
    c.body.angVel = { ...s.angVel };
    c.isBoosting = s.boosting;
    c.isSupersonic = s.supersonic;
    c.isOnGround = s.onGround;
    c.isDemoed = s.demoed;
    c.body.active = !s.demoed;
    c.handbrakeVal = s.handbrake;
    c.boost = s.boost;
    c.controls.throttle = s.throttle;
    c.controls.steer = s.steer;
    c.controls.boost = s.boosting;
    if (c.fighter && s.fighter) Object.assign(c.fighter, s.fighter);
    for (let w = 0; w < 4; w++) {
      c.wheels[w].suspensionLength = s.wheels[w].susp;
      c.wheels[w].steerAngle = s.wheels[w].steer;
      c.wheels[w].spin = s.wheels[w].spin;
      c.wheels[w].inContact = s.wheels[w].contact;
    }
  }
  world.ball.pos = { ...f.ball.pos };
  world.ball.setRotation({ ...f.ball.quat });
  world.ball.vel = { ...f.ball.vel };
  world.ball.angVel = { ...f.ball.angVel };
  world.ballGone = f.ball.gone;
}

// Plays a stretch of recorded frames. `advance` returns the frames crossed this step so their events can be re-sent.
export class ReplayPlayer {
  frames: Frame[] = [];
  index = 0; // fractional position in frames
  goalIndex = 0;
  done = false;
  speed = 1;
  private camPos: V3 | null = null;
  private camLook: V3 = v3();

  start(rec: ReplayRecorder, goalTick: number): boolean {
    const all = rec.frames;
    if (all.length < K.TICK_RATE) return false;
    let gi = all.findIndex((f) => f.tick >= goalTick);
    if (gi < 0) gi = all.length - 1;
    // the play before the goal: the reference's replay (g_full3) showed 7.1 s before the goal, which was all the play
    // since its kickoff, so at least that much; the recording itself starts at the kickoff
    const start = Math.max(0, gi - Math.round(REPLAY_BEFORE * K.TICK_RATE));
    this.frames = all.slice(start);
    this.goalIndex = gi - start;
    this.index = 0;
    this.done = false;
    this.camPos = null;
    return true;
  }

  // Advance by real seconds. Returns the recorded frames passed, in order.
  advance(dtReal: number): Frame[] {
    const before = Math.floor(this.index);
    // at the speed it was played, the goal included: the reference's replay has no slow motion (its goal board springs
    // up 0.6 s after the replayed blast and the replay ends 3.0 s after it, both game seconds at full speed)
    this.speed = 1;
    this.index = Math.min(this.frames.length - 1, this.index + dtReal * K.TICK_RATE * this.speed);
    if (this.index >= this.frames.length - 1) this.done = true;
    const out: Frame[] = [];
    for (let i = before + 1; i <= Math.floor(this.index); i++) out.push(this.frames[i]);
    return out;
  }

  current(): { a: Frame; b: Frame; t: number } {
    const i = Math.min(this.frames.length - 2, Math.floor(this.index));
    return { a: this.frames[i], b: this.frames[i + 1], t: clamp(this.index - i, 0, 1) };
  }

  // A high camera trailing the play toward the goal it ends in, as the reference's replay camera does: well above and
  // behind the ball and the scorer, looking up the pitch at the goal; it stops some 26 m out and watches the ball go in.
  view(dt: number, scorer: number): View {
    const { a, b, t } = this.current();
    const lp = (p: V3, q: V3): V3 => v3(lerp(p.x, q.x, t), lerp(p.y, q.y, t), lerp(p.z, q.z, t));
    const ball = scale(lp(a.ball.pos, b.ball.pos), K.TO_CM);
    const ci = scorer >= 0 && scorer < a.cars.length ? scorer : 0;
    const car = scale(lp(a.cars[ci].pos, b.cars[ci].pos), K.TO_CM);
    const goalBall = scale(this.frames[this.goalIndex].ball.pos, K.TO_CM);
    const afterGoal = this.index >= this.goalIndex;
    const subject = afterGoal ? goalBall : ball;
    const mid = add(scale(subject, 0.65), scale(car, 0.35));
    const court = arenaCourt() ?? K.ARENA, HX = court.halfX * K.TO_CM, HY = court.halfY * K.TO_CM;
    const gs = goalBall.y >= 0 ? 1 : -1;
    let dx = -mid.x, dy = gs * HY - mid.y;
    const dl = Math.hypot(dx, dy);
    if (dl < 1) { dx = 0; dy = gs; } else { dx /= dl; dy /= dl; }
    const want = v3(
      clamp(mid.x - dx * 1600, -(HX - 300), HX - 300),
      clamp(mid.y - dy * 1600, -(HY - 300), HY - 300),
      Math.min(1800, 760 + mid.z * 0.4),
    );
    // (it holds back from the goal: the last of the run and the blast are watched from there)
    if (want.y * gs > HY - 2600) want.y = gs * (HY - 2600);
    if (!this.camPos) {
      this.camPos = want;
      this.camLook = mid;
    }
    const k = 1 - Math.exp(-2.2 * dt);
    this.camPos = add(this.camPos, scale(sub(want, this.camPos), k));
    const kl = 1 - Math.exp(-7 * dt);
    this.camLook = add(this.camLook, scale(sub(mid, this.camLook), kl));
    const fwd = norm(sub(this.camLook, this.camPos));
    let side = v3(-fwd.y, fwd.x, 0);
    side = len(side) > 1e-4 ? norm(side) : v3(1, 0, 0);
    const up = norm(v3(side.y * fwd.z - 0 * fwd.y, 0 * fwd.x - side.x * fwd.z, side.x * fwd.y - side.y * fwd.x));
    const dist = len(sub(this.camLook, this.camPos));
    // zoom so the action fills the frame; expressed as the 16:9 horizontal angle the renderer expects
    const fov = clamp(2 * Math.atan(1500 / Math.max(600, dist)) * (180 / Math.PI) * 1.25, 38, 95);
    return { pos: this.camPos, forward: fwd, up: up.z < 0 ? scale(up, -1) : up, fov };
  }
}
