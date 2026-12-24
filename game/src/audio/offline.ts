// Measuring without ears: play a recorded stretch of the game (or a made-up engine run) through the same
// mixer in an OfflineAudioContext and hand back a WAV. Used by scripts/audio-test.mjs; loaded only on request.

import type { Recording } from './audio.ts';
import { type LogEntry, Mixer, type MixerOptions, type Snap, makeCarSnap, makeSnap } from './mixer.ts';
import { MIX } from './mix.ts';

export type RenderOptions = {
  t0: number; t1: number; // the stretch of the recording, in its own clock
  sampleRate?: number;
  solo?: MixerOptions['solo'];
  playerOnly?: boolean;
  bypassMaster?: boolean;
  music?: { buffer: AudioBuffer; offset: number } | null;
  volumes?: Partial<Pick<Snap, 'vMaster' | 'vSfx' | 'vMusic' | 'vCrowd'>>;
};

export async function renderRecording(buffers: Map<string, AudioBuffer>, base: MixerOptions, rec: Recording, o: RenderOptions): Promise<{ buffer: AudioBuffer; log: LogEntry[] }> {
  const sr = o.sampleRate ?? 48000;
  const ctx = new OfflineAudioContext(2, Math.ceil((o.t1 - o.t0) * sr), sr);
  const mixer = new Mixer(ctx, buffers, { ...base, seed: 4242, solo: o.solo ?? null, playerOnly: !!o.playerOnly, bypassMaster: !!o.bypassMaster });
  const log: LogEntry[] = [];
  mixer.log = log;
  if (o.music) {
    const src = ctx.createBufferSource();
    src.buffer = o.music.buffer;
    src.loop = true;
    src.connect(mixer.musicIn);
    src.start(0, o.music.offset % o.music.buffer.duration);
  }
  // frames and events in the order they happened
  let ei = 0;
  const ev = rec.events;
  while (ei < ev.length && ev[ei].t < o.t0) ei++;
  for (const f of rec.frames) {
    if (f.t < o.t0) continue;
    if (f.t >= o.t1) break;
    const s = o.volumes ? { ...f.s, ...o.volumes } : f.s;
    mixer.frame(s, f.t - o.t0);
    while (ei < ev.length && ev[ei].t <= f.t) {
      mixer.event(ev[ei].e, Math.max(0, ev[ei].t - o.t0));
      ei++;
    }
  }
  return { buffer: await ctx.startRendering(), log };
}

export async function decodeMusic(file: string): Promise<AudioBuffer> {
  const r = await fetch(new URL(`audio/music/${file}.opus`, document.baseURI).href);
  return new OfflineAudioContext(2, 1, 48000).decodeAudioData(await r.arrayBuffer());
}

// A made-up run of the player's car alone: idle, flat out to top speed with a boost, lift, on again, a jump with
// the throttle held, a powerslide, a pause, and back down to a stop. For hunting clicks and steps in the engine.
export type SweepMark = { t: number; what: string };
export async function renderSweep(buffers: Map<string, AudioBuffer>, base: MixerOptions, sampleRate = 48000): Promise<{ buffer: AudioBuffer; marks: SweepMark[]; revs: number[] }> {
  const dur = 30, fps = 60;
  const ctx = new OfflineAudioContext(2, dur * sampleRate, sampleRate);
  const mixer = new Mixer(ctx, buffers, { ...base, seed: 7, solo: 'engine', playerOnly: true });
  const vmax = MIX.engine.vmax;
  const marks: SweepMark[] = [];
  const revs: number[] = [];
  let speed = 0, prev = '';
  for (let i = 0; i < dur * fps; i++) {
    const t = i / fps;
    const s = makeSnap();
    const c = makeCarSnap();
    s.cars = [c];
    s.nCars = 1;
    let what = 'idle';
    if (t < 2) { /* idle */ }
    else if (t < 9) { what = t >= 5 ? 'throttle+boost' : 'throttle'; c.throttle = 1; c.boosting = t >= 5; speed = Math.min(vmax, speed + (t >= 5 ? 9 : 5) / fps); }
    else if (t < 11) { what = 'lift'; speed = Math.max(0, speed - 2.5 / fps); }
    else if (t < 13) { what = 'throttle again'; c.throttle = 1; speed = Math.min(vmax, speed + 5 / fps); }
    else if (t < 14.5) { what = 'in the air, throttle'; c.throttle = 1; c.onGround = false; }
    else if (t < 15.5) { what = 'in the air, lifted'; c.onGround = false; }
    else if (t < 17.5) { what = 'powerslide'; c.throttle = 1; c.handbrake = 1; c.lat = 7; speed = Math.max(8, speed - 4 / fps); }
    else if (t < 18.5) { what = 'paused'; c.throttle = 1; s.paused = true; }
    else if (t < 20.5) { what = 'boost taps'; c.throttle = 1; c.boosting = Math.floor(t * 5) % 2 === 0; speed = Math.min(vmax, speed + 6 / fps); }
    else if (t < 21) { what = 'slow motion'; c.throttle = 1; s.timeScale = 0.19; }
    else if (t < 28) { what = 'braking to a stop'; c.throttle = speed > 0.2 ? -1 : 0; speed = Math.max(0, speed - 3.4 / fps); }
    else what = 'idle again';
    c.speed = speed;
    if (what !== prev) { marks.push({ t, what }); prev = what; }
    mixer.frame(s, t);
    revs.push(mixer.playerRev());
  }
  return { buffer: await ctx.startRendering(), marks, revs };
}

// A fixed scene for comparing levels: the player's car cruising flat out (no boost), camera in its usual place,
// and the ball hit just ahead: lightly at 2 s, firmly at 4 s, hard at 6 s. No music, no crowd reaction.
export async function renderHits(buffers: Map<string, AudioBuffer>, base: MixerOptions, sampleRate = 48000): Promise<{ buffer: AudioBuffer; marks: SweepMark[] }> {
  const dur = 8, fps = 60;
  const ctx = new OfflineAudioContext(2, dur * sampleRate, sampleRate);
  const mixer = new Mixer(ctx, buffers, { ...base, seed: 11, solo: null, playerOnly: true });
  const hits = [{ t: 2, speed: 400, what: 'light hit, 400 cm/s' }, { t: 4, speed: 1200, what: 'medium hit, 1200 cm/s' }, { t: 6, speed: 2600, what: 'heavy hit, 2600 cm/s' }];
  let hi = 0;
  for (let i = 0; i < dur * fps; i++) {
    const t = i / fps;
    const s = makeSnap();
    const c = makeCarSnap();
    s.cars = [c];
    s.nCars = 1;
    s.lx = 0; s.ly = 1.3; s.lz = -2.7;
    c.y = 0.3; c.speed = 15; c.throttle = 1;
    s.bx = 0; s.by = 1; s.bz = 3.5;
    s.vCrowd = 0;
    mixer.frame(s, t);
    if (hi < hits.length && t >= hits[hi].t) {
      mixer.event({ k: 'ballHit', car: 0, speed: hits[hi].speed, x: 0, y: 1, z: 3.5 }, hits[hi].t);
      hi++;
    }
  }
  return { buffer: await ctx.startRendering(), marks: hits.map((h) => ({ t: h.t, what: h.what })) };
}

// 24-bit PCM WAV, as base64 (the test script writes it to disk)
export function wavBase64(buf: AudioBuffer): string {
  const ch = buf.numberOfChannels, n = buf.length;
  const bytes = new Uint8Array(44 + n * ch * 3);
  const dv = new DataView(bytes.buffer);
  const str = (o: number, s: string): void => { for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * ch * 3, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true); dv.setUint32(24, buf.sampleRate, true);
  dv.setUint32(28, buf.sampleRate * ch * 3, true); dv.setUint16(32, ch * 3, true); dv.setUint16(34, 24, true);
  str(36, 'data'); dv.setUint32(40, n * ch * 3, true);
  const data = [];
  for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]));
      const q = Math.round(v * 8388607);
      bytes[o++] = q & 255; bytes[o++] = (q >> 8) & 255; bytes[o++] = (q >> 16) & 255;
    }
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
