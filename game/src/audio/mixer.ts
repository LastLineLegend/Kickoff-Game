// The sound graph. Works on any BaseAudioContext and takes every time from its caller, so the same code
// plays the live game (AudioContext, t = currentTime) and renders a recorded stretch offline for measuring
// (OfflineAudioContext, t = the recorded times). All levels come from mix.ts.
//
// Space: metres in the renderer's axes (x across, y up, z goal to goal), which is right-handed like Web Audio.
//
//   one-shots -> [air lowpass] -> panner -> sfx bus  \
//   car loops -> car panner -> loop tone/gate -> engine bus  \
//   crowd beds and reactions -> crowd bus                     > sum -> compressor -> limiter -> soft clip -> master
//   music in -> level -> duck -> music bus                   /
//   ui -> ui bus                                            /

import { type Cat, type FileRef, MIX, type Shot, db } from './mix.ts';

export type CarSnap = {
  x: number; y: number; z: number; // m
  speed: number; // m/s
  lat: number; // sideways speed, m/s
  throttle: number; // -1..1
  boosting: boolean; onGround: boolean; handbrake: number; demoed: boolean;
  frozen: boolean; // held on the kickoff spot: throttle only revs the engine
  onFoot?: boolean; // a runner, not a car (the panda): no engine, no tyres; the boost still burns
};
export type Snap = {
  lx: number; ly: number; lz: number; fx: number; fy: number; fz: number; ux: number; uy: number; uz: number;
  cars: CarSnap[]; nCars: number; player: number;
  bx: number; by: number; bz: number; bvx: number; bvy: number; bvz: number; ballGone: boolean;
  match: boolean; phase: string; paused: boolean; menu: boolean; timeScale: number;
  replay: boolean; replaySpeed: number;
  vMaster: number; vSfx: number; vMusic: number; vCrowd: number;
};
export const makeCarSnap = (): CarSnap => ({ x: 0, y: 0, z: 0, speed: 0, lat: 0, throttle: 0, boosting: false, onGround: true, handbrake: 0, demoed: false, frozen: false });
export const makeSnap = (): Snap => ({
  lx: 0, ly: 2, lz: 0, fx: 0, fy: 0, fz: 1, ux: 0, uy: 1, uz: 0, cars: [], nCars: 0, player: 0,
  bx: 0, by: 1, bz: 0, bvx: 0, bvy: 0, bvz: 0, ballGone: false,
  match: false, phase: 'playing', paused: false, menu: false, timeScale: 1, replay: false, replaySpeed: 1,
  vMaster: 0.8, vSfx: 1, vMusic: 0.5, vCrowd: 0.7,
});

// Events, already in audio space (m) with speeds in cm/s. `rp` marks one re-sent by a goal replay.
export type AEvent =
  | { k: 'ballHit'; car: number; speed: number; x: number; y: number; z: number; rp?: boolean }
  | { k: 'ballBounce'; speed: number; x: number; y: number; z: number; ny: number; nz: number; rp?: boolean }
  | { k: 'carImpact'; car: number; speed: number; x: number; y: number; z: number; ny: number; rp?: boolean }
  | { k: 'bump'; car: number; speed: number; x: number; y: number; z: number; rp?: boolean }
  | { k: 'demo'; car: number; x: number; y: number; z: number; rp?: boolean }
  | { k: 'pad'; car: number; big: boolean; x: number; y: number; z: number; rp?: boolean }
  | { k: 'car'; car: number; type: string; value: number; rp?: boolean }
  | { k: 'countdown'; n: number; rp?: boolean }
  | { k: 'goal'; x: number; y: number; z: number; rp?: boolean }
  | { k: 'tick' | 'overtime' | 'ended' | 'cut' | 'reset'; rp?: boolean }
  | { k: 'ui'; name: 'hover' | 'click' | 'select' | 'back' | 'chat' | 'ballcam'; rp?: boolean };

export type LogEntry = { t: number; name: string; group: string; cat: string; db: number; dist: number; rate: number; replay: boolean; note?: string };
export type Trims = { comp: number; limiter: number };
export type MixerOptions = {
  trims: Trims;
  seed?: number;
  solo?: 'music' | 'engine' | 'sfx' | 'crowd' | null; // render one bus alone (measuring)
  playerOnly?: boolean; // no voices for the other cars (measuring the player's engine)
  bypassMaster?: boolean;
  arena: { halfLen: number; goalHalfW: number; goalH: number; gravity: number }; // m
};

type P = { p: AudioParam; v: number };
const P = (p: AudioParam, v: number): P => {
  p.value = v;
  return { p, v };
};
// Move a parameter towards v from time t; skipped when the target has not changed.
const set = (c: P, v: number, t: number, tc: number): void => {
  if (Math.abs(v - c.v) <= 1e-4 * (1 + Math.abs(v))) return;
  c.v = v;
  c.p.setTargetAtTime(v, t, tc);
};
const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const HALF_PI = Math.PI / 2;
const vol = (v: number): number => Math.pow(clamp(v, 0, 1), MIX.volumeCurve); // a player's slider -> gain

type Loop = { src: AudioBufferSourceNode; g: GainNode; gain: P; rate: P };
type CarVoice = {
  isPlayer: boolean;
  out: GainNode; outGain: P; // everything of this car
  panner: PannerNode; px: P; py: P; pz: P;
  direct: P | null; spatial: P | null; // the player's car: straight to the bus in play, placed in the world in a replay
  air: BiquadFilterNode | null; airF: P | null;
  layers: Loop[]; idle: Loop | null;
  engLp: BiquadFilterNode; engF: P; engF2: P; engGain: P; hiss: P;
  boost: Loop; skid: Loop; roll: Loop | null;
  rev: number; detune: number; dist: number; doppler: number;
  gear: number; shiftAt: number; loadSlow: number; // the engine's one gear change, and the launch flare
  boostOn: boolean; boostSince: number; lastBoostShot: number; gasAt: number; boostShot: Voice | null; lastImpact: number; lastLand: number; lastBump: number;
  stride: number; // a runner's way to the next footfall, 0..1
};
type Voice = { cat: Cat; end: number; src: AudioBufferSourceNode; g: GainNode; world: boolean };

export class Mixer {
  ctx: BaseAudioContext;
  buffers: Map<string, AudioBuffer>;
  opts: MixerOptions;
  musicIn: GainNode;
  output: AudioNode; // after the master chain, before the master volume
  log: LogEntry[] | null = null;
  stats = { started: {} as Record<string, number>, dropped: {} as Record<string, number>, maxVoices: {} as Record<string, number>, maxTotal: 0, loops: 0, cuts: 0, pauses: 0 };
  excitement = 0;

  private sum: GainNode;
  private master: P;
  private bus: Record<'sfx' | 'engine' | 'crowd' | 'music' | 'ui', { node: GainNode; gain: P }>;
  private gate: P; private loopTone: P; private loopLevel: P;
  private loopsIn: GainNode;
  private musicLevel: P; private duckGain: GainNode;
  private listener: P[] | null = null;
  private cars: CarVoice[] = [];
  private voices: Voice[] = [];
  private lastPick = new Map<Shot, number>();
  private last: Snap = makeSnap();
  private lastT = -1;
  private worldRate = 1;
  private replay = false;
  private paused = false;
  private gateHold = -1;
  private snapRevs = true;
  private murmur: Loop | null = null;
  private chant: Loop | null = null; private chantF: P | null = null;
  private excHold = 0;
  private lastReact = -100; private pendingOoh = -1; private shotOnTarget = -100;
  private lastBallHit = -100; private lastBounce = -100;
  private kickoffs = 0;
  private rng: number;

  constructor(ctx: BaseAudioContext, buffers: Map<string, AudioBuffer>, opts: MixerOptions) {
    this.ctx = ctx;
    this.buffers = buffers;
    this.opts = opts;
    this.rng = (opts.seed ?? 12345) >>> 0;
    const M = MIX.master;

    this.sum = ctx.createGain();
    const masterNode = ctx.createGain();
    this.master = P(masterNode.gain, 0);
    if (opts.bypassMaster) {
      this.sum.connect(masterNode);
      this.output = this.sum;
    } else {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = M.comp.threshold; comp.knee.value = M.comp.knee; comp.ratio.value = M.comp.ratio;
      comp.attack.value = M.comp.attack; comp.release.value = M.comp.release;
      const t1 = ctx.createGain(); t1.gain.value = opts.trims.comp; // undoes the node's built-in make-up gain
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = M.limiter.threshold; lim.knee.value = M.limiter.knee; lim.ratio.value = M.limiter.ratio;
      lim.attack.value = M.limiter.attack; lim.release.value = M.limiter.release;
      const t2 = ctx.createGain(); t2.gain.value = opts.trims.limiter * 0.5; // halved: the clip curve covers inputs up to +6 dBFS
      const clip = ctx.createWaveShaper();
      clip.curve = softClipCurve(db(M.clipKneeDb), db(M.ceilingDb));
      clip.oversample = '4x';
      this.sum.connect(comp).connect(t1).connect(lim).connect(t2).connect(clip).connect(masterNode);
      this.output = clip;
    }
    masterNode.connect(ctx.destination);

    const mk = (name: 'sfx' | 'engine' | 'crowd' | 'music' | 'ui'): { node: GainNode; gain: P } => {
      const node = ctx.createGain();
      node.connect(this.sum);
      return { node, gain: P(node.gain, 0) };
    };
    this.bus = { sfx: mk('sfx'), engine: mk('engine'), crowd: mk('crowd'), music: mk('music'), ui: mk('ui') };

    // car loops share a gate (pause, camera cuts) and a tone (replays)
    this.loopsIn = ctx.createGain();
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass'; tone.Q.value = 0.5;
    this.loopTone = P(tone.frequency, 20000);
    const lvl = ctx.createGain();
    this.loopLevel = P(lvl.gain, 1);
    const gate = ctx.createGain();
    this.gate = P(gate.gain, 0);
    this.loopsIn.connect(tone).connect(lvl).connect(gate).connect(this.bus.engine.node);

    this.musicIn = ctx.createGain();
    const ml = ctx.createGain();
    this.musicLevel = P(ml.gain, db(MIX.music.playDb));
    this.duckGain = ctx.createGain();
    this.musicIn.connect(ml).connect(this.duckGain).connect(this.bus.music.node);

    const L = ctx.listener;
    if (L.positionX) {
      this.listener = [P(L.positionX, 0), P(L.positionY, 2), P(L.positionZ, 0), P(L.forwardX, 0), P(L.forwardY, 0), P(L.forwardZ, 1), P(L.upX, 0), P(L.upY, 1), P(L.upZ, 0)];
    }
  }

  private rand(): number {
    let t = (this.rng += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // ------------------------------------------------------------------ loops

  private loop(file: string, dest: AudioNode, t: number, gain = 0, filter?: { type: BiquadFilterType; f: number; shelf?: number }): Loop {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    const buf = this.buffers.get(file);
    if (buf) src.buffer = buf;
    src.loop = true;
    const g = ctx.createGain();
    if (filter) {
      const bq = ctx.createBiquadFilter();
      bq.type = filter.type; bq.frequency.value = filter.f; bq.Q.value = 0.6;
      if (filter.shelf) {
        // a low shelf after it keeps a little of the sub the filter took
        const sh = ctx.createBiquadFilter();
        sh.type = 'lowshelf'; sh.frequency.value = 90; sh.gain.value = filter.shelf;
        const dry = ctx.createBiquadFilter();
        dry.type = 'lowpass'; dry.frequency.value = 110; dry.Q.value = 0.6;
        src.connect(g);
        g.connect(bq).connect(dest);
        g.connect(dry).connect(sh).connect(dest);
      } else src.connect(g).connect(bq).connect(dest);
    } else src.connect(g).connect(dest);
    // every voice starts somewhere else in the recording, so two cars never play it in step
    src.start(t, buf ? this.rand() * buf.duration * 0.9 : 0);
    this.stats.loops++;
    return { src, g, gain: P(g.gain, gain), rate: P(src.playbackRate, 1) };
  }

  private makeCar(isPlayer: boolean, index: number, t: number): CarVoice {
    const ctx = this.ctx;
    const E = MIX.engine;
    const out = ctx.createGain();
    const panner = ctx.createPanner();
    panner.panningModel = MIX.space.panning;
    panner.distanceModel = 'inverse';
    panner.refDistance = E.othersRef; panner.rolloffFactor = E.othersRolloff; panner.maxDistance = MIX.space.maxDist;
    let direct: P | null = null, spatial: P | null = null, air: BiquadFilterNode | null = null, airF: P | null = null;
    if (isPlayer) {
      const d = ctx.createGain(), s = ctx.createGain();
      direct = P(d.gain, 1); spatial = P(s.gain, 0);
      out.connect(d).connect(this.loopsIn);
      out.connect(s).connect(panner).connect(this.loopsIn);
    } else {
      air = ctx.createBiquadFilter();
      air.type = 'lowpass'; air.Q.value = 0.5;
      airF = P(air.frequency, MIX.space.airFull);
      out.connect(air).connect(panner).connect(this.loopsIn);
    }
    // two lowpass stages: the reference's engine is a dark drone whose harmonics fade out near 1 kHz
    const engLp = ctx.createBiquadFilter();
    engLp.type = 'lowpass'; engLp.Q.value = 0.6;
    const engLp2 = ctx.createBiquadFilter();
    engLp2.type = 'lowpass'; engLp2.Q.value = 0.6;
    const engG = ctx.createGain();
    engLp.connect(engLp2).connect(engG).connect(out);
    const layerHp = ctx.createBiquadFilter();
    layerHp.type = 'highpass'; layerHp.Q.value = 0.7; layerHp.frequency.value = E.hp;
    layerHp.connect(engLp);
    const hissHp = ctx.createBiquadFilter();
    hissHp.type = 'highpass'; hissHp.Q.value = 0.7; hissHp.frequency.value = E.hissHp;
    const hissG = ctx.createGain();
    hissG.gain.value = 0;
    layerHp.connect(hissHp).connect(hissG).connect(engG);
    const layers = E.layers.map((l) => this.loop(l.file, layerHp, t));
    const idle = isPlayer ? this.loop(E.idle.file, engLp, t) : null;
    return {
      isPlayer, out, outGain: P(out.gain, 1), panner, px: P(panner.positionX, 0), py: P(panner.positionY, 0), pz: P(panner.positionZ, 0), direct, spatial, air, airF,
      layers, idle, engLp, engF: P(engLp.frequency, E.lpLift), engF2: P(engLp2.frequency, E.lpLift), engGain: P(engG.gain, 0), hiss: P(hissG.gain, 0),
      boost: this.loop(MIX.boost.loop.file, out, t, 0, { type: 'highpass', f: MIX.boost.loop.hp, shelf: MIX.boost.loop.sub }),
      skid: this.loop(MIX.tyre.skid.file, out, t, 0, { type: 'lowpass', f: MIX.tyre.skid.lp }),
      roll: isPlayer ? this.loop(MIX.tyre.roll.file, out, t) : null,
      rev: 1, detune: isPlayer ? 1 : 1 + (((index * 0.618) % 1) * 2 - 1) * E.detune, dist: -1, doppler: 1,
      gear: 1, shiftAt: -10, loadSlow: 0,
      boostOn: false, boostSince: 0, lastBoostShot: -10, gasAt: 0, boostShot: null, lastImpact: -10, lastLand: -10, lastBump: -10, stride: 0.5,
    };
  }

  private dropCar(c: CarVoice, t: number): void {
    c.out.gain.setTargetAtTime(0, t, 0.03);
    const stop = t + 0.3;
    for (const l of [...c.layers, c.idle, c.boost, c.skid, c.roll]) if (l) l.src.stop(stop);
    const out = c.out, pan = c.panner;
    c.boost.src.onended = () => { out.disconnect(); pan.disconnect(); };
  }

  private ensureCars(s: Snap, t: number): void {
    const n = this.opts.playerOnly ? Math.min(1, s.nCars) : s.nCars;
    if (this.cars.length === n && (n === 0 || this.cars[s.player]?.isPlayer)) return;
    for (const c of this.cars) this.dropCar(c, t);
    this.cars = [];
    for (let i = 0; i < n; i++) this.cars.push(this.makeCar(i === s.player, i, t));
    this.snapRevs = true;
  }

  private updateCar(c: CarVoice, s: CarSnap, snap: Snap, t: number, dt: number): void {
    const E = MIX.engine, B = MIX.boost.loop, T = MIX.tyre;
    const alive = !s.demoed;
    const tc = E.tc;

    // ---- where it is
    if (!c.isPlayer || snap.replay) {
      set(c.px, s.x, t, 0.03); set(c.py, s.y, t, 0.03); set(c.pz, s.z, t, 0.03);
      const dx = s.x - snap.lx, dy = s.y - snap.ly, dz = s.z - snap.lz;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      // pitch follows how fast the distance is closing; a jump of the camera is not movement
      if (c.dist >= 0 && Math.abs(d - c.dist) < 5) {
        const v = (d - c.dist) / dt;
        c.doppler = clamp(1 - (v / MIX.space.soundSpeed) * E.doppler, 0.88, 1.12);
      } else c.doppler = 1;
      c.dist = d;
      if (c.airF) set(c.airF, airCutoff(d), t, 0.08);
      // a replay is watched from the touchline but heard from closer in
      let near = 1;
      if (snap.replay) {
        const R = MIX.replay.ref, r0 = E.othersRef, k = E.othersRolloff;
        near = (R / (R + k * (Math.max(d, R) - R))) / (r0 / (r0 + k * (Math.max(d, r0) - r0)));
      }
      set(c.outGain, near, t, 0.05);
    } else {
      set(c.outGain, 1, t, 0.05);
      c.doppler = 1;
      c.dist = -1;
    }
    if (c.direct && c.spatial) {
      set(c.direct, snap.replay ? 0 : 1, t, 0.03);
      set(c.spatial, snap.replay ? 1 : 0, t, 0.03);
    }

    // ---- engine
    const load = alive ? (s.boosting ? 1 : Math.min(1, Math.abs(s.throttle))) : 0;
    const speedN = Math.min(1, s.speed / E.vmax);
    // one gear change, as the reference's engine does: up near the throttle's top speed, down again below `down`
    const G = E.gear;
    const reverse = s.throttle < -0.1;
    if (c.gear === 1 && s.speed > G.up && s.onGround && !s.frozen && !reverse) { c.gear = 2; if (!this.snapRevs) c.shiftAt = t; }
    else if (c.gear === 2 && (s.speed < G.down || reverse)) c.gear = 1;
    const rGround = c.gear === 1
      ? 1 + (G.r1 - 1) * Math.pow(Math.min(1, s.speed / G.up), E.revCurve) * (reverse ? E.reverseRev : 1)
      : G.r1 * (G.drop + (G.top - G.drop) * clamp((s.speed - G.up) / (E.vmax - G.up), 0, 1));
    // the launch flare: the throttle's rise, fading over launchTc, revs the engine ahead of a slow car
    c.loadSlow += (load - c.loadSlow) * (1 - Math.exp(-dt / E.launchTc));
    const kick = s.onGround && !s.frozen ? Math.max(0, load - c.loadSlow) * (1 - Math.min(1, s.speed / G.up)) : 0;
    let rT: number;
    if (s.frozen) rT = 1 + (E.rTop - 1) * E.frozenRev * Math.min(1, Math.abs(s.throttle));
    else if (s.onGround) rT = rGround * (1 + E.flare * load) + E.launch * kick;
    else rT = Math.max(1 + (rGround - 1) * E.airKeep, 1 + (E.rTop - 1) * E.airRev * load);
    const shifting = t - c.shiftAt < G.cut;
    if (this.snapRevs) c.rev = rT;
    else c.rev += (rT - c.rev) * (1 - Math.exp(-dt / (shifting ? G.shiftTc : rT > c.rev ? E.revUp : E.revDown)));
    const r = c.rev;
    const pitch = c.detune * this.worldRate * c.doppler;
    const L = E.layers;
    const idleMix = c.idle ? clamp((r - 1) / (E.idle.fadeEnd - 1), 0, 1) : 1;
    const up = Math.sin(idleMix * HALF_PI);
    for (let i = 0; i < L.length; i++) {
      let g = 0;
      if (i === 0 && r <= L[0].ratio) g = 1;
      else if (i === L.length - 1 && r >= L[i].ratio) g = 1;
      else if (i < L.length - 1 && r >= L[i].ratio && r < L[i + 1].ratio) g = Math.cos((Math.log(r / L[i].ratio) / Math.log(L[i + 1].ratio / L[i].ratio)) * HALF_PI);
      else if (i > 0 && r >= L[i - 1].ratio && r < L[i].ratio) g = Math.sin((Math.log(r / L[i - 1].ratio) / Math.log(L[i].ratio / L[i - 1].ratio)) * HALF_PI);
      set(c.layers[i].gain, g * up * db(L[i].db), t, tc);
      set(c.layers[i].rate, clamp((r / L[i].ratio) * pitch, 0.35, 2.4), t, tc);
    }
    if (c.idle) {
      set(c.idle.gain, Math.cos(idleMix * HALF_PI) * db(E.idle.db), t, tc);
      set(c.idle.rate, (1 + (r - 1) * E.idle.rateRise) * this.worldRate, t, tc);
    }
    const revN = clamp((r - 1) / (E.rTop - 1), 0, 1);
    // the change up lifts off the load for a moment: a short dip, darker
    const frozenLoad = s.frozen ? Math.min(1, Math.abs(s.throttle)) : shifting ? load * 0.3 : load;
    const engDb = (c.isPlayer ? E.playerDb : E.othersDb) + E.liftDb * (1 - frozenLoad) + E.speedDb * revN + (shifting ? G.cutDb : 0);
    const motor = alive && !s.onFoot;
    set(c.engGain, motor ? db(engDb) : 0, t, motor ? (shifting ? 0.03 : 0.07) : 0.03);
    const engF = Math.min(16000, (E.lpLift + (E.lpLoad - E.lpLift) * frozenLoad) * (1 + E.lpRev * revN));
    set(c.engF, engF, t, shifting ? 0.03 : 0.07);
    set(c.engF2, engF, t, shifting ? 0.03 : 0.07);
    set(c.hiss, motor ? frozenLoad * db(E.hissDb) : 0, t, 0.07);

    // ---- footfalls (a runner)
    if (s.onFoot && alive && s.onGround && !s.frozen && s.speed > MIX.move.stepFrom && !snap.paused) {
      const V = MIX.move;
      c.stride += dt * snap.timeScale * (V.stepSlow + (V.stepFast - V.stepSlow) * Math.min(1, s.speed / V.stepTop));
      if (c.stride >= 1) {
        c.stride %= 1;
        this.shot(V.step, 'step', t, { x: s.x, y: s.y, z: s.z, world: true, db: (c.isPlayer ? V.stepPlayerDb : V.stepOthersDb) - 5 * (1 - Math.min(1, s.speed / 6)) });
      }
    } else if (!s.onGround) c.stride = 0.85; // the first step lands just after he does

    // ---- boost flame
    const burning = alive && s.boosting && !s.frozen;
    const since = t - c.boostSince;
    const swell = B.swellDb * (since < B.swellPeak ? since / B.swellPeak : clamp(1 - (since - B.swellPeak) / (B.swellTime - B.swellPeak), 0, 1));
    set(c.boost.gain, burning ? db((c.isPlayer ? B.playerDb : B.othersDb) + swell + (s.onFoot ? MIX.move.gasFlameDb : 0)) : 0, t, burning ? B.attack : B.release);
    set(c.boost.rate, (0.96 + 0.1 * speedN) * pitch, t, 0.1);

    if (s.onFoot && burning && !snap.paused && t >= c.gasAt) {
      const V = MIX.move;
      c.gasAt = t + V.gasEvery * (0.8 + 0.5 * this.rand());
      this.shot(V.gas, 'gas', t, { x: s.x, y: s.y, z: s.z, world: true, db: c.isPlayer ? 0 : V.gasOthersDb, flat: c.isPlayer && !this.replay });
    } else if (!burning) c.gasAt = 0;

    // ---- tyres
    const grip = motor && s.onGround ? 1 : 0;
    const slip = smooth(T.skid.slipFrom, T.skid.slipFull, s.lat) * (1 - T.skid.handbrakeShare + T.skid.handbrakeShare * s.handbrake) * grip;
    set(c.skid.gain, slip * db(T.skid.db), t, slip > c.skid.gain.v ? 0.05 : 0.09);
    set(c.skid.rate, (T.skid.rate[0] + (T.skid.rate[1] - T.skid.rate[0]) * speedN) * pitch, t, 0.1);
    if (c.roll) {
      set(c.roll.gain, grip * Math.pow(speedN, 0.7) * db(T.roll.db), t, 0.08);
      set(c.roll.rate, (T.roll.rate[0] + (T.roll.rate[1] - T.roll.rate[0]) * speedN) * this.worldRate, t, 0.1);
    }
  }

  // ------------------------------------------------------------------ one-shots

  private pick(def: Shot): FileRef {
    const n = def.files.length;
    if (n === 1) return def.files[0];
    const last = this.lastPick.get(def) ?? -1;
    let i = Math.floor(this.rand() * (last < 0 ? n : n - 1));
    if (last >= 0 && i >= last) i++; // never the same file twice in a row
    this.lastPick.set(def, i);
    return def.files[i];
  }

  // Play one file of a set. Positional when x/y/z are given and `flat` is not set.
  private shot(def: Shot, group: string, t: number, o: { db?: number; rate?: number; x?: number; y?: number; z?: number; world?: boolean; flat?: boolean; bus?: 'sfx' | 'crowd' | 'ui'; delay?: number; replay?: boolean } = {}): Voice | null {
    const cat = def.cat;
    const st = this.stats;
    const world = !!o.world;
    const rp = world && (o.replay ?? this.replay);
    // caps
    let inCat = 0, total = 0;
    for (const v of this.voices) if (v.end > t) { total++; if (v.cat === cat) inCat++; }
    if (inCat >= MIX.caps[cat] || (total >= MIX.caps.total && cat !== 'goal' && cat !== 'match')) {
      st.dropped[group] = (st.dropped[group] ?? 0) + 1;
      return null;
    }
    const ref = this.pick(def);
    const name = typeof ref === 'string' ? ref : ref[0];
    const buf = this.buffers.get(name);
    if (!buf) return null;
    const ctx = this.ctx;
    const S = MIX.space;
    let gainDb = def.db + (typeof ref === 'string' ? 0 : ref[1]) + (o.db ?? 0) + (rp ? MIX.replay.db : 0);
    let rate = (def.rate ?? 1) * (o.rate ?? 1) * (def.jitter ? 1 + (this.rand() * 2 - 1) * def.jitter : 1);
    if (world) rate *= this.worldRate;
    rate = clamp(rate, 0.4, 2.2);
    const positional = o.x !== undefined && !o.flat;
    if (positional) gainDb += S.panComp;
    let dist = 0, delay = o.delay ?? 0;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = db(gainDb);
    let node: AudioNode = src.connect(g);
    let lp: BiquadFilterNode | null = null, pan: PannerNode | null = null, tone: BiquadFilterNode | null = null, shelf: BiquadFilterNode | null = null;
    if (def.air) {
      const sh = ctx.createBiquadFilter();
      sh.type = 'highshelf'; sh.frequency.value = def.airHz ?? 4000; sh.gain.value = def.air;
      node = node.connect(sh);
      shelf = sh;
    }
    if (def.body) {
      const pk = ctx.createBiquadFilter();
      pk.type = 'peaking'; pk.frequency.value = def.body[0]; pk.Q.value = 1; pk.gain.value = def.body[1];
      node = node.connect(pk);
      const prev = shelf; shelf = pk;
      if (prev) { const d = prev; src.addEventListener('ended', () => d.disconnect()); }
    }
    if (def.hp || def.lp) {
      // the sound's own tone (before the air and the replay's filter)
      tone = ctx.createBiquadFilter();
      tone.type = def.hp ? 'highpass' : 'lowpass'; tone.Q.value = 0.6; tone.frequency.value = (def.hp ?? def.lp)!;
      node = node.connect(tone);
      if (def.hp && def.lp) {
        const t2 = ctx.createBiquadFilter();
        t2.type = 'lowpass'; t2.Q.value = 0.6; t2.frequency.value = def.lp;
        node = node.connect(t2);
      }
    }
    let cutoff = rp ? MIX.replay.lowpass : 0;
    if (positional) {
      const L = this.last;
      const dx = o.x! - L.lx, dy = o.y! - L.ly, dz = o.z! - L.lz;
      dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      delay += Math.min(S.maxDelay, (dist / S.soundSpeed) * S.delayScale);
      if (dist > S.airFrom) { const a = airCutoff(dist); cutoff = cutoff ? Math.min(cutoff, a) : a; }
    }
    if (cutoff) {
      lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.Q.value = 0.5; lp.frequency.value = cutoff;
      node = node.connect(lp);
    }
    if (positional) {
      pan = ctx.createPanner();
      pan.panningModel = S.panning;
      pan.distanceModel = 'inverse';
      const rd = rp ? Math.max(def.ref ?? S.ref, MIX.replay.ref) : def.ref ?? S.ref, ro = def.rolloff ?? S.rolloff;
      pan.refDistance = rd; pan.rolloffFactor = ro; pan.maxDistance = S.maxDist;
      pan.positionX.value = o.x!; pan.positionY.value = o.y!; pan.positionZ.value = o.z!;
      node = node.connect(pan);
      gainDb += 20 * Math.log10(rd / (rd + ro * (Math.max(dist, rd) - rd))); // for the log: what the panner will do
    }
    node.connect(this.bus[o.bus ?? (cat === 'ui' ? 'ui' : cat === 'crowd' ? 'crowd' : 'sfx')].node);
    const at = t + delay;
    src.start(at);
    src.onended = () => { g.disconnect(); shelf?.disconnect(); tone?.disconnect(); lp?.disconnect(); pan?.disconnect(); };
    let end = at + buf.duration / rate;
    if (def.fadeAt && def.fadeTime && def.fadeAt < end - at) {
      g.gain.setValueAtTime(db(gainDb), at + def.fadeAt);
      g.gain.linearRampToValueAtTime(0, at + def.fadeAt + def.fadeTime);
      const stop = Math.min(end, at + def.fadeAt + def.fadeTime + 0.02);
      src.stop(stop);
      end = stop;
    }
    if (def.cut && def.cut < end - at) {
      // a short event cut from a longer recording
      g.gain.setValueAtTime(db(gainDb), at + def.cut);
      g.gain.linearRampToValueAtTime(0, at + def.cut + 0.03);
      src.stop(at + def.cut + 0.04);
      end = at + def.cut + 0.04;
    }
    const voice: Voice = { cat, end, src, g, world };
    this.voices.push(voice);
    st.started[group] = (st.started[group] ?? 0) + 1;
    inCat++; total++;
    if (inCat > (st.maxVoices[cat] ?? 0)) st.maxVoices[cat] = inCat;
    if (total > st.maxTotal) st.maxTotal = total;
    if (this.log) this.log.push({ t: at, name, group, cat, db: Math.round(gainDb * 10) / 10, dist: Math.round(dist * 10) / 10, rate: Math.round(rate * 1000) / 1000, replay: rp });
    return voice;
  }

  // Let a playing one-shot go quickly (the boost ignition when the button is let go).
  private release(v: Voice | null, t: number, tc: number): void {
    if (!v || v.end <= t) return;
    v.g.gain.cancelScheduledValues(t);
    v.g.gain.setTargetAtTime(0, t, tc / 3);
    v.src.stop(t + tc * 2);
    v.end = Math.min(v.end, t + tc * 2);
  }

  private note(t: number, note: string): void {
    if (this.log) this.log.push({ t, name: '', group: 'note', cat: '', db: 0, dist: 0, rate: 1, replay: this.replay, note });
  }

  // gain offset for a speed inside [lo, hi]: -range dB at lo, 0 at hi
  private scaleDb(speed: number, lo: number, hi: number, range: number): number {
    return -range * (1 - clamp((speed - lo) / (hi - lo), 0, 1));
  }

  private duck(t: number, d: { db: number; hold: number; release: number }): void {
    const p = this.duckGain.gain;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(db(d.db), t, 0.06);
    p.setTargetAtTime(1, t + d.hold, d.release);
  }

  private react(def: Shot, group: string, t: number, dbOff = 0): boolean {
    if (t - this.lastReact < MIX.crowd.reactGap) return false;
    this.lastReact = t;
    this.shot(def, group, t, { db: dbOff + (this.last.match ? 0 : MIX.crowd.freeplayReactDb), bus: 'crowd' });
    return true;
  }

  // A camera cut: shut the loops for a moment, let world one-shots go, start the engines from where they are.
  private cut(t: number): void {
    this.gateHold = t + MIX.cut.hold;
    this.snapRevs = true;
    this.stats.cuts++;
    for (const v of this.voices) {
      if (v.world && v.end > t && v.cat !== 'goal') {
        v.g.gain.setTargetAtTime(0, t, MIX.cut.fade);
        v.src.stop(t + 0.2);
        v.end = t + 0.2;
      }
    }
    for (const c of this.cars) { c.boostOn = false; c.boostShot = null; c.dist = -1; }
    this.pendingOoh = -1;
    this.note(t, 'cut');
  }

  event(e: AEvent, t: number): void {
    const s = this.last;
    const rp = !!e.rp;
    switch (e.k) {
      case 'ballHit': {
        const B = MIX.ball;
        if (e.speed < B.hitMin || t - this.lastBallHit < B.hitGap) return;
        this.lastBallHit = t;
        const o = { x: e.x, y: e.y, z: e.z, world: true, replay: rp, db: 0 };
        if (e.speed < B.mediumFrom) { o.db = this.scaleDb(e.speed, B.hitMin, B.mediumFrom, B.hitRange); this.shot(B.light, 'ballHitLight', t, o); }
        else if (e.speed < B.heavyFrom) { o.db = this.scaleDb(e.speed, B.mediumFrom, B.heavyFrom, B.hitRange); this.shot(B.medium, 'ballHitMedium', t, o); }
        else { o.db = this.scaleDb(e.speed, B.heavyFrom, B.hitMax, B.hitRange); this.shot(B.heavy, 'ballHitHeavy', t, o); }
        // a hard hit on a ball that was going in: a save (or a deflection); the crowd likes it
        if (!rp && s.match && t - this.shotOnTarget < 0.3 && e.speed > MIX.crowd.saveCheerSpeed) {
          this.excHold = Math.max(this.excHold, 0.8);
          this.react(MIX.crowd.cheer, 'crowdCheer', t + 0.15);
        }
        return;
      }
      case 'ballBounce': {
        const B = MIX.ball, A = this.opts.arena;
        if (e.speed < B.bounceMin || t - this.lastBounce < B.bounceGap) return;
        this.lastBounce = t;
        const o = { x: e.x, y: e.y, z: e.z, world: true, replay: rp, db: this.scaleDb(e.speed, B.bounceMin, B.bounceMax, B.bounceRange) };
        const ax = Math.abs(e.x), az = Math.abs(e.z);
        const atEnd = az > A.halfLen - 1.2 && Math.abs(e.nz) > 0.5;
        const onFrame = atEnd && ((Math.abs(ax - A.goalHalfW) < B.postBand && e.y < A.goalH + B.postBand) || (Math.abs(e.y - A.goalH) < B.postBand && ax < A.goalHalfW + B.postBand));
        if (onFrame) this.shot(B.post, 'ballPost', t, o);
        else if (Math.abs(e.ny) > 0.7) this.shot(B.bounce, 'ballBounce', t, o);
        else this.shot(B.wall, 'ballWall', t, o);
        const C = MIX.crowd;
        if (!rp && atEnd && e.speed > C.nearMissSpeed && ax < A.goalHalfW + C.nearMissSide && e.y < A.goalH + C.nearMissUp && s.phase === 'playing') {
          this.pendingOoh = t + C.oohDelay;
          this.excHold = Math.max(this.excHold, 0.75);
        }
        return;
      }
      case 'carImpact': {
        const C = MIX.car, c = this.cars[e.car];
        if (!c || e.speed < C.impactMin || t - c.lastImpact < C.impactGap || t - c.lastLand < 0.12) return;
        c.lastImpact = t;
        const o = { x: e.x, y: e.y, z: e.z, world: true, replay: rp, db: this.scaleDb(e.speed, C.impactMin, C.impactMax, C.impactRange) };
        if (Math.abs(e.ny) > 0.7) this.shot(C.floor, 'carFloor', t, o);
        else this.shot(C.wall, 'carWall', t, o);
        return;
      }
      case 'bump': {
        const C = MIX.car, c = this.cars[e.car];
        if (e.speed < C.bumpMin || (c && t - c.lastBump < C.bumpGap)) return;
        if (c) c.lastBump = t;
        this.shot(C.bump, 'bump', t, { x: e.x, y: e.y, z: e.z, world: true, replay: rp, db: this.scaleDb(e.speed, C.bumpMin, C.bumpMax, C.bumpRange) });
        return;
      }
      case 'demo':
        this.shot(MIX.car.demo, 'demo', t, { x: e.x, y: e.y, z: e.z, world: true, replay: rp });
        if (!rp) {
          this.duck(t, MIX.goal.demoDuck);
          this.excHold = Math.max(this.excHold, 0.7);
          if (s.match) this.react(MIX.crowd.cheer, 'crowdCheer', t + 0.3);
        }
        return;
      case 'pad': {
        const mine = e.car === s.player && !this.replay;
        const def = e.big ? MIX.pad.big : MIX.pad.small;
        const big = e.big ? 3 : 0;
        if (mine) {
          this.shot(def, e.big ? 'padBig' : 'padSmall', t, { world: true, replay: rp });
          this.shot(MIX.pad.thump, 'padThump', t, { world: true, replay: rp, db: big });
        } else {
          this.shot(def, e.big ? 'padBigOther' : 'padSmallOther', t, { x: e.x, y: e.y, z: e.z, world: true, replay: rp, db: MIX.pad.othersDb });
          this.shot(MIX.pad.thump, 'padThump', t, { x: e.x, y: e.y, z: e.z, world: true, replay: rp, db: MIX.pad.othersDb + big });
        }
        return;
      }
      case 'car': {
        const cs = s.cars[e.car], c = this.cars[e.car];
        if (!cs || !c) return;
        const o = { x: cs.x, y: cs.y, z: cs.z, world: true, replay: rp, db: 0, rate: 1 };
        const V = MIX.move;
        switch (e.type) {
          case 'jump':
            this.shot(V.jump, 'jump', t, o);
            return;
          case 'doubleJump':
            this.shot(V.doubleJump, 'doubleJump', t, o);
            return;
          case 'dodge':
            this.shot(V.whoosh, 'dodge', t, o);
            return;
          case 'pose': this.shot(V.pose, 'pose', t, o); return;
          case 'kick': this.shot(V.kick, 'kick', t, o); return;
          case 'kickHit': this.shot(V.kickHit, 'kickHit', t, o); return;
          case 'land': {
            const v = e.value;
            if (v < V.landMin || t - c.lastLand < 0.15) return;
            c.lastLand = t;
            if (v < V.landHeavyFrom) { o.db = this.scaleDb(v, V.landMin, V.landHeavyFrom, V.landLightRange); this.shot(V.landLight, 'landLight', t, o); }
            else { o.db = this.scaleDb(v, V.landHeavyFrom, V.landMax, V.landHeavyRange); this.shot(V.landHeavy, 'landHeavy', t, o); }
            return;
          }
          case 'boostStart':
            c.boostOn = true; c.boostSince = t;
            if (t - c.lastBoostShot < MIX.boost.minGap) return;
            c.lastBoostShot = t;
            if (cs.onFoot) return; // (his own sound: the gas, above)
            c.boostShot = this.shot(MIX.boost.start, 'boostStart', t, { ...o, flat: c.isPlayer && !this.replay });
            return;
          case 'boostEnd':
            if (!c.boostOn) return;
            c.boostOn = false;
            // the ignition stops with the button: a tap is a short burst
            this.release(c.boostShot, t, MIX.boost.startFade);
            c.boostShot = null;
            if (t - c.boostSince < MIX.boost.minBurn || t - c.lastBoostShot < MIX.boost.minGap) return;
            c.lastBoostShot = t;
            this.shot(MIX.boost.end, 'boostEnd', t, { ...o, flat: c.isPlayer && !this.replay });
            return;
          // 'supersonic': the reference sounds nothing (REFERENCE-BEHAVIOUR.md)
        }
        return;
      }
      case 'countdown':
        if (e.n > 0) this.shot(MIX.match.beep, 'countdownBeep', t);
        else {
          this.shot(MIX.match.go, 'countdownGo', t);
          this.shot(this.kickoffs === 0 ? MIX.match.whistleFirst : MIX.match.whistleRestart, 'whistle', t + 0.05, { bus: 'crowd' });
          this.kickoffs++;
        }
        return;
      case 'tick':
        this.shot(MIX.match.tick, 'clockTick', t);
        return;
      case 'goal': {
        const G = MIX.goal;
        const at = { x: e.x, y: e.y, z: e.z };
        if (rp) {
          // the replayed goal: the blast in full, unfiltered (as the reference replays it); the horn, the roar and the
          // duck belong to the real one
          this.shot(G.body, 'goalReplay', t, { ...at, db: G.replayDb });
          this.shot(G.crack, 'goalReplayCrack', t, { db: G.replayDb });
          this.shot(G.crackle, 'goalReplayCrackle', t, { db: G.replayDb });
          return;
        }
        const fp = s.match ? 0 : MIX.crowd.freeplayReactDb;
        this.shot(G.crack, 'goalCrack', t);
        this.shot(G.crackle, 'goalCrackle', t);
        this.shot(G.body, 'goalBody', t, at);
        this.shot(G.sub, 'goalSub', t);
        this.shot(G.horn, 'goalHorn', t + G.hornDelay);
        this.shot(MIX.ball.net, 'ballNet', t, at);
        this.shot(G.roar, 'crowdRoar', t + G.roarDelay, { bus: 'crowd', db: fp });
        this.duck(t, G.duck);
        this.excHold = 1;
        this.pendingOoh = -1;
        this.lastReact = t;
        return;
      }
      case 'overtime':
        this.shot(MIX.match.overtime, 'overtime', t);
        this.excHold = Math.max(this.excHold, 0.8);
        return;
      case 'ended':
        this.shot(MIX.match.whistleFinal, 'whistle', t, { bus: 'crowd' });
        this.shot(MIX.match.endHorn, 'endHorn', t + MIX.match.endHornDelay);
        this.lastReact = -100;
        this.react(MIX.crowd.cheer, 'crowdCheer', t + 0.6, 3);
        this.excHold = 1;
        return;
      case 'cut':
        this.cut(t);
        return;
      case 'reset':
        this.kickoffs = 0;
        this.excHold = 0;
        this.cut(t);
        return;
      case 'ui':
        this.shot(MIX.ui[e.name], 'ui:' + e.name, t);
        return;
    }
  }

  // ------------------------------------------------------------------ every frame

  frame(s: Snap, t: number): void {
    const dt = this.lastT < 0 ? 1 / 60 : clamp(t - this.lastT, 0.001, 0.1);
    this.lastT = t;
    const solo = this.opts.solo;
    const sfx = vol(s.vSfx);
    set(this.master, vol(s.vMaster), t, 0.03);
    set(this.bus.sfx.gain, !solo || solo === 'sfx' ? sfx * db(MIX.bus.sfx) : 0, t, 0.03);
    set(this.bus.engine.gain, !solo || solo === 'engine' ? sfx * db(MIX.bus.engine) : 0, t, 0.03);
    set(this.bus.ui.gain, !solo || solo === 'sfx' ? sfx * db(MIX.bus.ui) : 0, t, 0.03);
    set(this.bus.crowd.gain, !solo || solo === 'crowd' ? vol(s.vCrowd) * db(MIX.bus.crowd) : 0, t, 0.03);
    set(this.bus.music.gain, !solo || solo === 'music' ? vol(s.vMusic) * db(MIX.bus.music) : 0, t, 0.03);

    // listener
    const L = this.listener;
    if (L) {
      set(L[0], s.lx, t, 0.02); set(L[1], s.ly, t, 0.02); set(L[2], s.lz, t, 0.02);
      set(L[3], s.fx, t, 0.02); set(L[4], s.fy, t, 0.02); set(L[5], s.fz, t, 0.02);
      set(L[6], s.ux, t, 0.02); set(L[7], s.uy, t, 0.02); set(L[8], s.uz, t, 0.02);
    } else {
      const l = this.ctx.listener;
      l.setPosition(s.lx, s.ly, s.lz);
      l.setOrientation(s.fx, s.fy, s.fz, s.ux, s.uy, s.uz);
    }

    // slow motion and replays lower the pitch of the world a little
    this.replay = s.replay;
    const slow = s.replay ? 1 - (1 - clamp(s.replaySpeed, 0.1, 1)) * MIX.replay.pitch : 1 - (1 - clamp(s.timeScale, 0.1, 1)) * MIX.slowmo.pitch;
    this.worldRate += (slow - this.worldRate) * (1 - Math.exp(-dt / 0.08));

    // loops: shut while paused and for a moment over a camera cut; quieter and duller in a replay
    if (s.paused !== this.paused) {
      this.paused = s.paused;
      this.stats.pauses++;
      this.note(t, s.paused ? 'pause' : 'resume');
    }
    const open = !s.paused && t >= this.gateHold;
    set(this.gate, open ? 1 : 0, t, s.paused ? MIX.pause.fade : open ? 0.04 : MIX.cut.fade);
    set(this.loopTone, s.replay ? MIX.replay.lowpass : 20000, t, 0.05);
    set(this.loopLevel, s.replay ? db(MIX.replay.loopsDb) : 1, t, 0.05);

    this.ensureCars(s, t);
    for (let i = 0; i < this.cars.length; i++) this.updateCar(this.cars[i], s.cars[i], s, t, dt);
    this.snapRevs = false;

    this.updateCrowd(s, t, dt);

    set(this.musicLevel, db(s.menu || s.paused || s.phase === 'ended' ? MIX.music.menuDb : MIX.music.playDb), t, MIX.music.levelTc);

    // finished one-shots
    const vs = this.voices;
    for (let i = vs.length - 1; i >= 0; i--) {
      if (vs[i].end <= t) { vs[i] = vs[vs.length - 1]; vs.pop(); }
    }
    this.last = s;
  }

  private updateCrowd(s: Snap, t: number, dt: number): void {
    const C = MIX.crowd, A = this.opts.arena;
    if (!this.murmur) {
      this.murmur = this.loop(C.murmur.file, this.bus.crowd.node, t);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.Q.value = 0.5;
      this.chantF = P(lp.frequency, C.chant.lpCalm);
      lp.connect(this.bus.crowd.node);
      this.chant = this.loop(C.chant.file, lp, t);
    }
    // where the ball is going
    let target = C.base;
    if (s.replay) target = C.replay;
    else if (s.phase === 'countdown') target = C.countdown;
    else if (s.phase === 'playing' && !s.ballGone) {
      const side = Math.abs(s.bvz) > 1 ? Math.sign(s.bvz) : s.bz >= 0 ? 1 : -1;
      const dz = side * A.halfLen - s.bz;
      const dist = Math.sqrt(s.bx * s.bx + dz * dz);
      const prox = 1 - smooth(C.proxNear, C.proxFar, dist);
      const toward = Math.max(0, s.bvz * side);
      const spd = Math.min(1, toward / C.speedFull);
      let shot = 0;
      if (toward > C.shotSpeed) {
        const tt = Math.abs(dz) / toward;
        if (tt < C.shotTime) {
          const xAt = s.bx + s.bvx * tt;
          const yAt = s.by + s.bvy * tt - 0.5 * A.gravity * tt * tt;
          if (Math.abs(xAt) < A.goalHalfW + 0.5 && yAt < A.goalH + 0.5) { shot = 1; this.shotOnTarget = t; }
        }
      }
      target = clamp(C.base + 0.5 * prox + 0.45 * spd * prox + 0.2 * spd + 0.5 * shot, 0, 1);
    }
    this.excitement += (target - this.excitement) * (1 - Math.exp(-dt / (target > this.excitement ? C.up : C.down)));
    this.excHold *= Math.exp(-dt / C.goalHold);
    const exc = Math.max(this.excitement, this.excHold);

    if (this.pendingOoh > 0 && t >= this.pendingOoh) {
      this.pendingOoh = -1;
      if (s.phase === 'playing') this.react(C.ooh, 'crowdOoh', t);
    }

    const m = s.match;
    set(this.murmur.gain, db(m ? C.murmur.matchDb : C.murmur.freeplayDb), t, 0.5);
    const chantDb = C.chant.calmDb + (C.chant.excitedDb - C.chant.calmDb) * exc + (m ? 0 : C.chant.freeplayDb);
    set(this.chant!.gain, db(chantDb), t, 0.15);
    set(this.chantF!, C.chant.lpCalm * Math.pow(C.chant.lpExcited / C.chant.lpCalm, exc), t, 0.15);
  }

  playerRev(): number {
    return this.cars[this.last.player]?.rev ?? 0;
  }
  voiceCount(t: number): number {
    let n = 0;
    for (const v of this.voices) if (v.end > t) n++;
    return n;
  }
  loopCount(): number {
    let n = 2;
    for (const c of this.cars) n += c.layers.length + (c.idle ? 1 : 0) + 2 + (c.roll ? 1 : 0);
    return n;
  }
}

function airCutoff(dist: number): number {
  const S = MIX.space;
  return S.airFull / (1 + dist / S.airHalf);
}

// Transparent up to `knee`, then bends over so that nothing passes `ceiling`. Input is expected pre-scaled by 0.5.
function softClipCurve(knee: number, ceiling: number): Float32Array<ArrayBuffer> {
  const n = 8193;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 2; // the real level, -2..2
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee));
    c[i] = Math.sign(x) * y;
  }
  return c;
}

// The built-in compressor adds make-up gain that depends on its settings. Measure it once with a quiet signal
// (never heard: an OfflineAudioContext) so the master chain can undo it and stay at unity below the threshold.
export async function measureTrims(): Promise<Trims> {
  const one = async (c: { threshold: number; knee: number; ratio: number; attack: number; release: number }): Promise<number> => {
    const sr = 48000, n = sr / 2;
    const ctx = new OfflineAudioContext(1, n, sr);
    const buf = ctx.createBuffer(1, n, sr);
    const d = buf.getChannelData(0);
    const amp = 0.002;
    for (let i = 0; i < n; i++) d[i] = amp * Math.sin((2 * Math.PI * 1000 * i) / sr);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = c.threshold; comp.knee.value = c.knee; comp.ratio.value = c.ratio; comp.attack.value = c.attack; comp.release.value = c.release;
    src.connect(comp).connect(ctx.destination);
    src.start();
    const out = (await ctx.startRendering()).getChannelData(0);
    let a = 0;
    for (let i = n / 2; i < n; i++) a += out[i] * out[i];
    const g = Math.sqrt(a / (n / 2)) / (amp / Math.SQRT2);
    return g > 0.05 && g < 20 ? 1 / g : 1;
  };
  return { comp: await one(MIX.master.comp), limiter: await one(MIX.master.limiter) };
}
