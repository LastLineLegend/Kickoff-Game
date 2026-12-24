// Sound. Reads the game each frame and on its events and drives the mixer (mixer.ts) with the levels in mix.ts.
//
// For the interface:
//   AudioSystem.ui('hover' | 'click' | 'select' | 'back')   menu sounds
//   AudioSystem.instance?.nowPlaying                         { title, author } of the music, or null
//   AudioSystem.instance?.next()                             skip to the next track
// Volumes are read from game.settings.audio every frame, so a settings screen only has to change them.
//
// Browsers keep sound shut until the first key, click, touch or pad button; everything is loaded and decoded
// before that, so it starts on that first press.

import type { Car } from '../sim/car.ts';
import * as K from '../sim/consts.ts';
import type { WorldEvent } from '../sim/world.ts';
import type { Game } from '../game/game.ts';
import type { MatchEvent } from '../game/match.ts';
import type { CarEvent, Subsystem } from '../game/systems.ts';
import { MIX, MUSIC, type Track, soundFiles } from './mix.ts';
import have from 'virtual:sfx-list';

const HAVE = new Set(have);
import { type AEvent, type LogEntry, Mixer, type MixerOptions, type Snap, type Trims, makeCarSnap, makeSnap, measureTrims } from './mixer.ts';

const M = 0.5; // simulation units -> metres
const CMS = K.TO_CM; // simulation units/s -> cm/s
export const ARENA = { halfLen: K.ARENA.halfY * M, goalHalfW: K.ARENA.goalHalfW * M, goalH: K.ARENA.goalH * M, gravity: -K.GRAVITY_Z * M };
const url = (path: string): string => new URL(path, document.baseURI).href;

export type Recording = { frames: { t: number; s: Snap }[]; events: { t: number; e: AEvent }[]; music: { t: number; file: string; at: number }[] };
type UiName = 'hover' | 'click' | 'select' | 'back' | 'chat' | 'ballcam';

export class AudioSystem implements Subsystem {
  static instance: AudioSystem | null = null;
  static ui(name: UiName): void {
    AudioSystem.instance?.ui(name);
  }

  ctx: AudioContext | null = null;
  mixer: Mixer | null = null;
  buffers = new Map<string, AudioBuffer>();
  trims: Trims = { comp: 1, limiter: 1 };
  loaded = false;
  failed: string[] = [];
  rec: Recording | null = null;
  private music: MusicPlayer | null = null;
  private snap: Snap = makeSnap();
  private analyser: AnalyserNode | null = null;
  private meterBuf: Float32Array<ArrayBuffer> | null = null;
  private hiddenPause = false;

  get nowPlaying(): { title: string; author: string } | null {
    const t = this.music?.track;
    return t ? { title: t.title, author: t.author } : null;
  }
  next(): void {
    if (this.ctx && this.music) this.music.next(this.ctx.currentTime);
  }
  ui(name: UiName): void {
    this.send({ k: 'ui', name });
  }
  get running(): boolean {
    return !!this.mixer && this.ctx?.state === 'running';
  }

  async init(): Promise<void> {
    AudioSystem.instance = this;
    (window as unknown as { __audio: AudioSystem }).__audio = this;
    const unlock = (): void => this.unlock();
    for (const type of ['keydown', 'pointerdown', 'touchend'] as const) window.addEventListener(type, unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => this.onVisibility());

    // decode everything now (an offline context needs no gesture), so the first press plays at once
    const dec = new OfflineAudioContext(2, 1, 48000);
    const [trims] = await Promise.all([
      measureTrims().catch(() => ({ comp: 1, limiter: 1 })),
      // (only the sounds this copy of the game has: vite.config.ts lists them)
      ...soundFiles().filter((n) => HAVE.has(n)).map(async (name) => {
        try {
          const r = await fetch(url(`audio/sfx/${name}.opus`));
          if (!r.ok) throw new Error(String(r.status));
          this.buffers.set(name, await dec.decodeAudioData(await r.arrayBuffer()));
        } catch {
          this.failed.push(name);
        }
      }),
    ]);
    this.trims = trims;
    this.loaded = true;
    if (this.failed.length) console.warn('audio: could not load', this.failed.join(', '));
    this.build();
  }

  // First press (and any later one while the context is not running).
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: 'interactive' });
    }
    if (this.ctx.state !== 'running' && !document.hidden) this.ctx.resume().then(() => this.build(), () => {});
    else this.build();
  }

  private build(): void {
    if (this.mixer || !this.ctx || !this.loaded || this.ctx.state !== 'running') return;
    this.mixer = new Mixer(this.ctx, this.buffers, this.mixerOptions());
    this.music = new MusicPlayer(this.ctx, this.mixer.musicIn);
  }
  mixerOptions(): MixerOptions {
    return { trims: this.trims, arena: ARENA, seed: (Math.random() * 1e9) | 0 };
  }

  private onVisibility(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (document.hidden) {
      // nothing calls frame() in a hidden tab: stop rather than drone on with stale levels
      if (ctx.state === 'running') {
        this.hiddenPause = true;
        ctx.suspend().catch(() => {});
        this.music?.hold(true);
      }
    } else if (this.hiddenPause) {
      this.hiddenPause = false;
      ctx.resume().catch(() => {});
      this.music?.hold(false);
    }
  }

  private send(e: AEvent): void {
    const m = this.mixer, ctx = this.ctx;
    if (!m || !ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    if (this.rec) this.rec.events.push({ t, e });
    m.event(e, t);
  }

  onReset(): void {
    this.send({ k: 'reset' });
  }

  onWorldEvent(e: WorldEvent, game: Game): void {
    if (!this.mixer) return;
    const rp = game.replaying;
    switch (e.type) {
      case 'ballHit':
        this.send({ k: 'ballHit', car: e.car, speed: e.speed * CMS, x: e.pos.x * M, y: e.pos.z * M, z: e.pos.y * M, rp });
        break;
      case 'ballBounce':
        this.send({ k: 'ballBounce', speed: e.speed * CMS, x: e.pos.x * M, y: e.pos.z * M, z: e.pos.y * M, ny: e.normal.z, nz: e.normal.y, rp });
        break;
      case 'carImpact': {
        // the surface: known live from the car's contact; a replay does not record it
        const n = rp ? null : game.world.cars[e.car]?.worldContact.normal;
        this.send({ k: 'carImpact', car: e.car, speed: e.speed * CMS, x: e.pos.x * M, y: e.pos.z * M, z: e.pos.y * M, ny: n ? n.z : 0, rp });
        break;
      }
      case 'bump':
        this.send({ k: 'bump', car: e.car, speed: e.speed * CMS, x: e.pos.x * M, y: e.pos.z * M, z: e.pos.y * M, rp });
        break;
      case 'demo':
        this.send({ k: 'demo', car: e.other, x: e.pos.x * M, y: e.pos.z * M, z: e.pos.y * M, rp });
        break;
      case 'pad': {
        const p = game.world.pads[e.pad];
        if (p) this.send({ k: 'pad', car: e.car, big: e.big, x: p.x * M, y: p.z * M, z: p.y * M, rp });
        break;
      }
    }
  }

  onCarEvent(car: Car, e: CarEvent, game: Game): void {
    if (!this.mixer) return;
    this.send({ k: 'car', car: car.id, type: e.type, value: (e.value ?? 0) * CMS, rp: game.replaying });
  }

  onMatchEvent(e: MatchEvent, game: Game): void {
    if (!this.mixer) return;
    switch (e.type) {
      case 'countdown': this.send({ k: 'countdown', n: e.n }); break;
      case 'goal': this.send({ k: 'goal', x: e.pos.x * M, y: e.pos.z * M, z: e.pos.y * M, rp: game.replaying }); break;
      case 'overtime': this.send({ k: 'overtime' }); break;
      case 'ended': this.send({ k: 'ended' }); break;
      case 'message': if (/^\d+$/.test(e.text)) this.send({ k: 'tick' }); break;
      case 'kickoffReset': case 'replayStart': case 'replayEnd': this.send({ k: 'cut' }); break;
    }
  }

  frame(game: Game): void {
    if (!this.running) {
      // a pad button is the first press for someone who never touches the keyboard
      if (this.ctx?.state !== 'running' && !document.hidden) {
        const pads = navigator.getGamepads ? navigator.getGamepads() : [];
        for (const p of pads) {
          if (!p) continue;
          for (const b of p.buttons) if (b.pressed) { this.unlock(); break; }
        }
      }
      return;
    }
    const ctx = this.ctx!, mixer = this.mixer!;
    const s = this.snap;
    const v = game.view;
    if (v) {
      s.lx = v.pos.x * 0.01; s.ly = v.pos.z * 0.01; s.lz = v.pos.y * 0.01;
      s.fx = v.forward.x; s.fy = v.forward.z; s.fz = v.forward.y;
      s.ux = v.up.x; s.uy = v.up.z; s.uz = v.up.y;
    }
    const cars = game.world.cars;
    const replay = game.replaying;
    const frozen = game.match.frozenCars && !replay;
    s.nCars = cars.length;
    s.player = game.player.id;
    while (s.cars.length < cars.length) s.cars.push(makeCarSnap());
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i], o = s.cars[i], vis = game.visuals[i];
      const p = vis ? vis.pos : c.body.pos;
      const vel = c.body.vel, r = c.right;
      o.x = p.x * M; o.y = p.z * M; o.z = p.y * M;
      // (at full time everything stands still: the engines fall back to idle)
      const move = game.over ? 0 : M;
      o.speed = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z) * move;
      o.lat = Math.abs(vel.x * r.x + vel.y * r.y + vel.z * r.z) * move;
      o.boosting = c.isBoosting && !game.over;
      o.onGround = c.isOnGround;
      o.handbrake = c.handbrakeVal;
      o.demoed = c.isDemoed;
      o.frozen = frozen;
      o.onFoot = !!vis?.root.userData.panda;
      // replays now carry the recorded pedal (written back into controls); while frozen on the kickoff the player's
      // own pedal still revs the engine
      if (replay) o.throttle = c.controls.throttle;
      else if (frozen) o.throttle = c === game.player && !game.menuOpen ? game.lastInput?.controls.throttle ?? 0 : 0;
      else o.throttle = c.controls.throttle;
    }
    const b = game.ballPos, bv = game.world.ball.vel;
    s.bx = b.x * M; s.by = b.z * M; s.bz = b.y * M;
    const bm = game.over ? 0 : M;
    s.bvx = bv.x * bm; s.bvy = bv.z * bm; s.bvz = bv.y * bm;
    s.ballGone = game.world.ballGone;
    s.match = game.match.mode === 'match';
    s.phase = game.match.phase;
    s.paused = game.paused;
    s.menu = game.menuOpen;
    s.timeScale = Math.min(1, game.match.timeScale * game.timeScale);
    s.replay = replay;
    s.replaySpeed = replay ? game.replay.speed : 1;
    const a = game.settings.audio;
    s.vMaster = a.master; s.vSfx = a.sfx; s.vMusic = a.music; s.vCrowd = game.run?.sky ? 0 : a.crowd; // (nobody is watching out in space)

    const t = ctx.currentTime;
    mixer.frame(s, t);
    const music = this.music!;
    music.update(game.menuOpen && !game.paused ? 'menu' : 'match', game.paused, t);
    if (this.rec) {
      this.rec.frames.push({ t, s: structuredClone(s) });
      const m = music.position();
      const last = this.rec.music[this.rec.music.length - 1];
      if (m && (!last || last.file !== m.file)) this.rec.music.push({ t, file: m.file, at: m.at });
    }
  }

  // ------------------------------------------------------------------ for tests and measuring

  record(on: boolean): Recording | null {
    const r = this.rec;
    this.rec = on ? { frames: [], events: [], music: [] } : null;
    if (this.mixer) this.mixer.log = on ? [] : null;
    return r;
  }
  soundLog(): LogEntry[] {
    return this.mixer?.log ?? [];
  }
  // peak and RMS of what is leaving the master right now
  meter(): { peak: number; rms: number } {
    if (!this.mixer || !this.ctx) return { peak: 0, rms: 0 };
    if (!this.analyser) {
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.mixer.output.connect(this.analyser);
      this.meterBuf = new Float32Array(2048);
    }
    this.analyser.getFloatTimeDomainData(this.meterBuf!);
    let peak = 0, sq = 0;
    for (const x of this.meterBuf!) {
      peak = Math.max(peak, Math.abs(x));
      sq += x * x;
    }
    return { peak, rms: Math.sqrt(sq / 2048) };
  }
  debug(): object {
    const m = this.mixer, ctx = this.ctx;
    return {
      state: ctx?.state ?? 'none', sampleRate: ctx?.sampleRate ?? 0, loaded: this.loaded, buffers: this.buffers.size, failed: this.failed, trims: this.trims,
      voices: m && ctx ? m.voiceCount(ctx.currentTime) : 0, loops: m ? m.loopCount() : 0, stats: m?.stats ?? null, excitement: m?.excitement ?? 0,
      music: this.music?.debug() ?? null, nowPlaying: this.nowPlaying,
    };
  }
  async offline(): Promise<typeof import('./offline.ts')> {
    return import('./offline.ts');
  }
}

// ---------------------------------------------------------------------- music

// Streams the tracks (they are minutes long; decoding them all would cost hundreds of megabytes) through two
// <audio> elements so one can fade in under the other.
type Slot = { el: HTMLAudioElement; gain: GainNode; track: Track | null; stopAt: number };

class MusicPlayer {
  private slots: Slot[];
  private cur = -1;
  private mismatch = 0;
  private lastT = 0;
  private retryAt = 0;
  private changedAt = -100;
  private held = false;
  private want: 'menu' | 'match' = 'match';

  constructor(ctx: AudioContext, dest: AudioNode) {
    this.slots = [0, 1].map(() => {
      const el = new Audio();
      el.preload = 'auto';
      const gain = ctx.createGain();
      gain.gain.value = 0;
      ctx.createMediaElementSource(el).connect(gain).connect(dest);
      return { el, gain, track: null, stopAt: -1 };
    });
  }

  get track(): Track | null {
    return this.cur < 0 ? null : this.slots[this.cur].track;
  }
  position(): { file: string; at: number } | null {
    const s = this.cur < 0 ? null : this.slots[this.cur];
    return s?.track ? { file: s.track.file, at: s.el.currentTime } : null;
  }
  debug(): object {
    const s = this.cur < 0 ? null : this.slots[this.cur];
    return { track: s?.track?.file ?? null, time: s?.el.currentTime ?? 0, paused: s?.el.paused ?? true, want: this.want, error: s?.el.error?.message ?? null };
  }

  private nextIn(kind: 'menu' | 'match'): Track {
    const list = MUSIC.filter((m) => m.use.includes(kind));
    const i = this.track ? list.indexOf(this.track) : -1;
    return i < 0 ? list[Math.floor(Math.random() * list.length)] : list[(i + 1) % list.length];
  }

  private go(track: Track, t: number): void {
    const X = MIX.music.crossfade;
    const old = this.cur < 0 ? null : this.slots[this.cur];
    this.cur = this.cur === 0 ? 1 : 0;
    const s = this.slots[this.cur];
    s.track = track;
    s.stopAt = -1;
    s.el.src = url(`audio/music/${track.file}.opus`);
    s.gain.gain.cancelScheduledValues(t);
    s.gain.gain.setTargetAtTime(1, t, old ? X / 4 : 0.4);
    s.el.play().catch(() => {
      this.retryAt = t + 2;
    });
    if (old) {
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setTargetAtTime(0, t, X / 4);
      old.stopAt = t + X * 1.5;
    }
    this.changedAt = t;
    this.mismatch = 0;
  }

  next(t: number): void {
    this.go(this.nextIn(this.want), t);
  }
  hold(on: boolean): void {
    this.held = on;
    const s = this.cur < 0 ? null : this.slots[this.cur];
    if (!s) return;
    if (on) s.el.pause();
    else s.el.play().catch(() => {});
  }

  // kind: what the screen is; keep: do not change the playlist now (paused)
  update(kind: 'menu' | 'match', keep: boolean, t: number): void {
    const dt = Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    this.want = kind;
    if (this.held) return;
    for (const s of this.slots) {
      if (s.stopAt > 0 && t >= s.stopAt) {
        s.stopAt = -1;
        s.el.pause();
      }
    }
    if (this.cur < 0) {
      this.go(this.nextIn(kind), t);
      return;
    }
    const s = this.slots[this.cur];
    const el = s.el;
    if (t - this.changedAt < MIX.music.crossfade) return;
    // a track that would not start, or stopped on an error: try again, or move on
    if ((el.error || (el.paused && !el.ended)) && t >= this.retryAt) {
      this.retryAt = t + 2;
      if (el.error) this.go(this.nextIn(kind), t);
      else el.play().catch(() => {});
      return;
    }
    // the playlist follows the screen, but not for a short visit, and a track that fits both screens plays on
    if (!keep && s.track && !s.track.use.includes(kind)) {
      this.mismatch += dt;
      if (this.mismatch > MIX.music.switchAfter) {
        this.go(this.nextIn(kind), t);
        return;
      }
    } else this.mismatch = 0;
    // near the end: fade the next one in under it
    if (el.ended || (el.duration > 0 && el.currentTime > el.duration - MIX.music.crossfade - 0.3)) {
      this.go(this.nextIn(s.track?.use.includes(kind) ? kind : s.track?.use[0] ?? kind), t);
    }
  }
}
