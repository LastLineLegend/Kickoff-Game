// THE MIX TABLE. Every level, distance, time constant and file choice of the game's sound lives here.
//
// Nobody has listened to these sounds yet: the numbers below were set by measurement (the manifest's
// LUFS and peaks, then offline renders measured with ffmpeg; see scripts/audio-test.mjs and shots/audio/).
// Change a number here, run `node scripts/audio-test.mjs`, read shots/audio/measurements.txt.
//
// Since 2026-11-23 the levels, lengths and scaling rules follow how the genre's reference game's sound BEHAVES,
// measured from captures of it (assets-src/audio/REFERENCE-BEHAVIOUR.md; nothing of its audio is used): a dark engine
// that climbs through a gear, short boost bursts that follow the button, hits and the goal only a little above the
// engine, no tyre squeal, a deep goal horn and no supersonic sound. `node scripts/audio-behaviour.mjs` renders ours for the same inputs.
//
// Conventions
// - `db` is gain applied to the file as shipped (every sound file peaks at about -3 dBFS, music sits at -16 LUFS).
// - A file can carry its own trim: ['name', trimDb], used to even out loudness inside a set.
// - Distances are metres (the pitch is 80 m x 100 m), speeds are cm/s unless a name says otherwise.
// - Player settings (master, sfx, music, crowd; 0..1) multiply on top: gain = value ** volumeCurve.
//   The targets in the comments are at the default settings (master 0.8, sfx 1, music 0.5, crowd 0.7).

export type Cat = 'ball' | 'car' | 'move' | 'step' | 'boost' | 'pad' | 'goal' | 'crowd' | 'ui' | 'match';
export type FileRef = string | [string, number];
export type Shot = {
  files: FileRef[];
  db: number;
  cat: Cat;
  jitter?: number; // random pitch, +/- this fraction
  rate?: number; // fixed pitch multiplier
  ref?: number; // distance (m) inside which the sound is at full level; default space.ref
  rolloff?: number; // default space.rolloff
  hp?: number; // Hz: highpass (takes the boom out of a recording whose low end is bigger than the event's)
  lp?: number; // Hz: lowpass
  cut?: number; // s: fade out from here (a short event from a longer recording)
  air?: number; // dB: high shelf above 4 kHz (a recording duller than the event)
  airHz?: number; // Hz: where that shelf starts, if not 4 kHz
  body?: [number, number]; // a bell: Hz, dB (Q 1)
  fadeAt?: number; fadeTime?: number; // s: a long fade out from fadeAt, over fadeTime
};

export const db = (d: number): number => Math.pow(10, d / 20);

export const MIX = {
  volumeCurve: 1,
  // bus trims, dB
  bus: { sfx: 0, engine: 0, crowd: 0, music: 0, ui: 0 },

  // master: gentle glue, then a fast limiter, then a soft clip that nothing passes
  master: {
    comp: { threshold: -10, knee: 6, ratio: 2, attack: 0.03, release: 0.25 },
    limiter: { threshold: -4, knee: 0, ratio: 20, attack: 0.001, release: 0.07 },
    clipKneeDb: -4.5, // the soft clip is transparent below this
    ceilingDb: -2.2, // and never passes this (true peak lands a little above the sample peak)
  },

  // how many one-shots of a kind may sound at once; a new one over the cap is dropped
  caps: { total: 52, ball: 8, car: 6, move: 12, step: 8, boost: 12, pad: 8, goal: 10, crowd: 4, ui: 6, match: 5 } as Record<Cat | 'total', number>,

  space: {
    panning: 'equalpower' as PanningModelType,
    panComp: 3, // dB added to placed one-shots: equal-power panning takes 3 dB off a sound straight ahead
    ref: 10, // m: full level inside this distance
    rolloff: 1.4, // inverse law beyond it: 40 m away is about -14 dB, 80 m about -21 dB
    maxDist: 400,
    airFull: 18000, // Hz: lowpass of a sound right beside the listener
    airHalf: 40, // m: distance at which that cutoff has halved
    airFrom: 14, // m: closer sounds get no filter at all
    soundSpeed: 343,
    delayScale: 0.6, // 1 = physical delay; 80 m then arrives 0.14 s late
    maxDelay: 0.2,
  },

  // post-goal slow motion and replays: world sounds drop in pitch by this share of the slowdown
  slowmo: { pitch: 0.35 },
  // goal replays: a little quieter and duller, pitched with the replay speed, and heard from nearer than the
  // touchline camera stands (ref: full level inside this many metres)
  // (the reference's replay is muffled: about -2 dB in the mids, -10 in the top, -20 above 8 kHz)
  replay: { db: -2, lowpass: 2500, pitch: 0.45, loopsDb: -2, ref: 25 },
  pause: { fade: 0.05 },
  cut: { hold: 0.14, fade: 0.025 }, // camera cuts (replay start/end, kickoff reset): loops dip shut this long

  engine: {
    // Set C of the manifest: a flat-six's exhaust, deep and low-heavy like the reference's drone (set A, the
    // engine bay, is mostly 1-4 kHz mechanism and could not be made that dark). `ratio` is the measured RPM relative
    // to engine_exhaust_low. The sub-bass of the exhaust takes a highpass (`hp`): the reference's running engine
    // sits in the 150-600 Hz band, while its idle is a deep 60-70 Hz pulse.
    layers: [
      { file: 'engine_exhaust_low', ratio: 1, db: -3 },
      { file: 'engine_exhaust_mid', ratio: 1.318, db: -4 },
      { file: 'engine_exhaust_high', ratio: 2.016, db: -2 },
    ],
    hp: 280,
    // idle (set A, darkened by the lowpass below) has no measured ratio: it fades out as the revs leave 1.0
    idle: { file: 'engine_idle', db: -2, fadeEnd: 1.22, rateRise: 0.3 },
    vmax: 23, // m/s, the car's top speed
    // The reference's engine climbs through one gear to about the throttle's top speed (14 m/s), drops about 16% in
    // pitch on the change up with a short dip in level, then climbs only slowly to supersonic: a boosted car is
    // hardly higher pitched than a throttled one. Changes down again below `down`.
    gear: { up: 12.8, down: 10.8, r1: 2.45, drop: 0.8, top: 1.0, cut: 0.14, cutDb: -4, shiftTc: 0.05 },
    rTop: 2.45, // highest revs (for brightness and level by revs)
    revCurve: 0.85, // first gear: revs = 1 + (r1 - 1) * (speed / up) ** revCurve
    flare: 0.12, // revs rise this much under full throttle (lifting drops them at once, as the reference's do)
    reverseRev: 0.75, // in reverse the reference's engine stays lower and never changes up
    // pressing the throttle from low speed revs the engine ahead of the car (about 1.5x in half a second) and it
    // settles back as the car catches up, forwards and in reverse
    launch: 0.75, launchTc: 0.55,
    airKeep: 0.55, // wheels off the ground, throttle lifted: revs fall to this share of the way from idle
    airRev: 0.7, // wheels off the ground, throttle held: revs climb to this share of the top
    frozenRev: 0.5, // revving on the kickoff countdown
    revUp: 0.14, revDown: 0.24, // seconds
    playerDb: -19.5, // player's engine under load, slow
    othersDb: -16, // other cars at the reference distance (panning takes another 3 dB off straight ahead)
    liftDb: 0, // off the throttle: the low end hardly drops, the top does (lpLift)
    speedDb: 2, // extra at top revs
    // Hz: the reference's engine is a dark drone (its harmonics stop near 1 kHz; little above 2 kHz)
    lpLift: 220, lpLoad: 520, lpRev: 0.4,
    // the reference's engine carries a faint hiss above 6 kHz under load (gone off the throttle): the exhaust's own
    // top end, highpassed, by load
    hissHp: 6000, hissDb: -11,
    othersRef: 6, othersRolloff: 1.2,
    detune: 0.05, // each other car's engine is tuned up to this far from the player's
    doppler: 0.7,
    tc: 0.05,
  },

  boost: {
    // the held flame sits well under the ignition (the reference's sustain is ~12 dB under its first 0.4 s in the top
    // end) and follows the button within ~40 ms; the highpass keeps the roar out of the engine's low end
    // rebuilt 2026-11-24 in layers to the reference's measured structure (assets-src/audio/tools/boost-build.md): a
    // churning low rumble with a hiss ~15 dB under it, full range now (no highpass); the ignition carries the swell
    loop: { file: 'boost_roar_loop', playerDb: -21.5, othersDb: -18.5, attack: 0.02, release: 0.035, hp: 30, sub: 0, swellDb: 0, swellPeak: 0.42, swellTime: 0.62 },
    // sub: dB of a low shelf (~90 Hz) after the highpass: the reference's held boost keeps a rumble under the hiss
    // swell: a held burn opens to ~12 dB over its sustain in the top end by swellPeak and settles by swellTime
    // (the reference's ignition grows for ~0.4 s; a tap only gets the start of it)
    // ignition: cut short when the button is let go, so a tap is a short burst
    // pitched low thump, ignition burst at 60 ms, a full roar whose top falls away first (~1.4 s)
    start: { files: ['boost_ignition'], db: -16, cat: 'boost', jitter: 0.04 } as Shot,
    thump: { files: ['land_light_1', ['land_light_2', -2], 'land_light_3'], db: -17, cat: 'boost', jitter: 0.05, rate: 0.8, lp: 180 } as Shot, // the ignition's whump
    startFade: 0.04, // s: the ignition fades this fast on release
    end: { files: ['boost_release'], db: -28.4, cat: 'boost', jitter: 0.04 } as Shot, // a 65 Hz whump and a low rumble fading (no click: blendi)
    minGap: 0.12, // s between ignition (or tail) sounds of one car
    minBurn: 0.08, // a burn shorter than this gets no tail
    // supersonic: the reference sounds nothing on reaching it, so neither do we
  },

  tyre: {
    // powerslide on turf: a soft scrub (+3 dB in the mids, +7 in the top over the engine), no screech
    skid: { file: 'tyre_skid_loop', db: -21, slipFrom: 1.5, slipFull: 8, handbrakeShare: 0.65, rate: [0.8, 0.95], lp: 5000 },
    roll: { file: 'tyre_roll_loop', db: -24, rate: [0.6, 1.3] }, // player only
  },

  move: {
    // jump and dodge: built to the reference's measured structure (2026-11-24, blendi: "as physically close as possible";
    // assets-src/audio/tools/jumpdodge.md): 27-band level curves, its stepping-down tones line by line, its clicks, over our
    // own burner roar, compressed-air hiss and broom swing. Four jump takes (two tone patterns at two pitches each, as
    // the reference's are), three dodge takes. The double jump is the jump a little lower and ~2 dB louder (reference
    // m06_dj_*: +2.3 mean). The dodge carries its own thump, so there is no separate one.
    // In play the reference is darker than its files (night captures m06_dj_*, d01-d04): the jump ~5 dB from ~1.2 kHz
    // up, the dodge from ~2.5 kHz, -5 at 3 kHz to -9 at 8-10 kHz. The shelves below do the same, and the jump
    // gets the ~3.5 dB more body at 250-315 Hz it has in play (blendi: "lost something, like a bass").
    jump: { files: ['jump_air_1', 'jump_air_2', 'jump_air_3', 'jump_air_4'], db: -18, cat: 'move', jitter: 0.03, hp: 40, air: -5.5, airHz: 1200, body: [280, 3.5] } as Shot,
    doubleJump: { files: ['jump_air_1', 'jump_air_2', 'jump_air_3', 'jump_air_4'], db: -17, cat: 'move', jitter: 0.03, rate: 0.93, hp: 40, air: -5.5, airHz: 1200, body: [280, 3.5] } as Shot,
    whoosh: { files: ['dodge_air_1', 'dodge_air_2', 'dodge_air_3'], db: -18, cat: 'move', jitter: 0.03, hp: 30, air: -8, airHz: 3200 } as Shot,
    // the reference's landing is a full thud with some top (mids ~6 dB, high ~14 dB under the low band): the two
    // landings of ours with that balance (land_light_2 and _3 are only low end)
    landLight: { files: ['land_light_1', ['land_heavy_2', -4]], db: -9, cat: 'move', jitter: 0.07 } as Shot,
    // a hard landing (off the ceiling) is a broadband crash, bright as well as deep
    landHeavy: { files: ['land_heavy_1', 'land_heavy_2', 'land_heavy_3'], db: -11, cat: 'move', jitter: 0.06, air: 6 } as Shot,
    // a runner's footfalls on the turf (the panda: render/panda.ts), in place of an engine. Steps a second rise with speed
    // from stepSlow to stepFast (at stepTop m/s); the player's own are stepPlayerDb, everyone else's stepOthersDb
    step: { files: ['panda_step_1', 'panda_step_2', 'panda_step_3', 'panda_step_4'], db: -15, cat: 'step', jitter: 0.09, hp: 70 } as Shot,
    // a character's air kicks (sim/fighter.ts): a small swish as he strikes the pose, a big one with the kick, a punch on the ball
    pose: { files: ['dodge_air_1', 'dodge_air_2', 'dodge_air_3'], db: -27, cat: 'move', jitter: 0.05, rate: 1.5, hp: 200 } as Shot,
    kick: { files: ['dodge_air_1', 'dodge_air_2', 'dodge_air_3'], db: -17, cat: 'move', jitter: 0.05, rate: 1.22, hp: 60 } as Shot,
    kickHit: { files: ['panda_kick_1', 'panda_kick_2'], db: -8, cat: 'move', jitter: 0.05 } as Shot,
    // his boost: one after another for as long as he holds it, over a much quieter flame
    gas: { files: ['panda_gas_1', 'panda_gas_2', 'panda_gas_3', 'panda_gas_4'], db: -15, cat: 'boost', jitter: 0.12 } as Shot,
    gasEvery: 0.3, gasFlameDb: -14, gasOthersDb: -4,
    stepFrom: 0.6, stepSlow: 2.7, stepFast: 6.4, stepTop: 16, stepPlayerDb: 0, stepOthersDb: -4,
    landMin: 120, landHeavyFrom: 600, landMax: 2000, // cm/s
    landLightRange: 11, landHeavyRange: 6, // dB below `db` at the bottom of each range
  },

  ball: {
    // a football struck hard with a deep punch under it (blendi's pick of four, 2026-11-24: the old rubber-ball
    // recordings sounded like a balloon); one set of four takes, darker and quieter for softer touches. Levels match
    // the old sets' loudness, which was measured against the reference (hard hit ~13 dB over the driving engine).
    light: { files: ['ball_kick_1', 'ball_kick_2', 'ball_kick_3', 'ball_kick_4'], db: -18.5, cat: 'ball', jitter: 0.06, ref: 14, lp: 2000, cut: 0.12 } as Shot,
    medium: { files: ['ball_kick_1', 'ball_kick_2', 'ball_kick_3', 'ball_kick_4'], db: -14.5, cat: 'ball', jitter: 0.06, ref: 14, hp: 150 } as Shot,
    heavy: { files: ['ball_kick_1', 'ball_kick_2', 'ball_kick_3', 'ball_kick_4'], db: -11, cat: 'ball', jitter: 0.06, ref: 14 } as Shot,
    hitMin: 60, mediumFrom: 700, heavyFrom: 1700, hitMax: 3500, // cm/s, car against ball
    hitRange: 7, // dB below `db` at the bottom of each set's range
    hitGap: 0.07,
    // a bounce 35-45 m away is barely over the crowd
    bounce: { files: ['ball_bounce_1', 'ball_bounce_2', 'ball_bounce_3', 'ball_bounce_4'], db: -11, cat: 'ball', jitter: 0.07 } as Shot,
    wall: { files: ['ball_wall_1', 'ball_wall_2', ['ball_wall_3', 2], 'ball_wall_4'], db: -12, cat: 'ball', jitter: 0.07 } as Shot,
    // the ball on a post or the crossbar: a metal pole's clang and ring over our ball hit (blendi's pick, 2026-11-24),
    // ~3 dB over the old knock so the woodwork is heard
    post: { files: ['post_ding_1', 'post_ding_2', 'post_ding_3'], db: -13, cat: 'ball', jitter: 0.04 } as Shot,
    net: { files: ['ball_net_1'], db: -18, cat: 'ball', ref: 25 } as Shot,
    bounceMin: 110, bounceMax: 1800, bounceRange: 15, // cm/s into the surface
    bounceGap: 0.09, // s: a ball settling or rolling does not machine-gun
    postBand: 0.9, // m around the goal frame that rings as metal
  },

  car: {
    wall: { files: [['car_wall_1', -4], 'car_wall_2', ['car_wall_3', 2]], db: -13, cat: 'car', jitter: 0.07 } as Shot,
    floor: { files: ['land_heavy_1', 'land_heavy_2', 'land_heavy_3'], db: -10, cat: 'car', jitter: 0.07, rate: 0.92, air: 6 } as Shot, // a fall onto the floor (off the ceiling)
    impactMin: 250, impactMax: 1800, impactRange: 12, impactGap: 0.25,
    bump: { files: ['car_bump_1', 'car_bump_2', ['car_bump_3', 3], ['car_bump_4', -5]], db: -10, cat: 'car', jitter: 0.07 } as Shot,
    bumpMin: 150, bumpMax: 1800, bumpRange: 11, bumpGap: 0.15,
    demo: { files: ['demo_explosion_1', 'demo_explosion_2'], db: -10, cat: 'car', jitter: 0.04, ref: 20 } as Shot,
  },

  pad: {
    // a pickup is a deep whump under a short airy whoosh, swelling for ~0.25 s, about as loud as a hard hit
    small: { files: ['pad_small_1'], db: -13, cat: 'pad', jitter: 0.06, hp: 2000, air: 4 } as Shot,
    big: { files: ['pad_big_1', 'pad_big_2'], db: -13, cat: 'pad', jitter: 0.03, hp: 1500 } as Shot,
    thump: { files: ['land_light_1', ['land_light_2', -2], 'land_light_3'], db: -14, cat: 'pad', jitter: 0.05, rate: 0.8, lp: 180 } as Shot,
    othersDb: -14, // another car's pickup, at its place on the pitch
  },

  match: {
    beep: { files: ['countdown_beep'], db: -8, cat: 'match' } as Shot,
    go: { files: ['countdown_go'], db: -6, cat: 'match' } as Shot,
    tick: { files: ['countdown_beep'], db: -16, cat: 'match' } as Shot, // the last ten seconds
    whistleFirst: { files: ['whistle_long'], db: -21, cat: 'match' } as Shot,
    whistleRestart: { files: ['whistle_short'], db: -22, cat: 'match' } as Shot,
    whistleFinal: { files: ['whistle_final'], db: -19, cat: 'match' } as Shot,
    endHorn: { files: ['match_end_horn'], db: -8, cat: 'match' } as Shot,
    endHornDelay: 0.9,
    overtime: { files: ['overtime_horn'], db: -10, cat: 'match' } as Shot,
  },

  goal: {
    // The reference's goal (REFERENCE-BEHAVIOUR.md): a blast only a few dB over a hard hit, its bright crackle heard as
    // strongly from the far end of the pitch as near it and decaying over ~3 s, then ~0.5 s in a deep steady horn
    // (~180 Hz) for ~4 s that carries on into the replay, and the crowd. The replay replays the blast in full, no horn.
    crack: { files: ['goal_explosion_crack'], db: -14, cat: 'goal', hp: 300, air: 8 } as Shot, // everywhere
    crackle: { files: ['goal_explosion_crackle'], db: -9, cat: 'goal', air: 12 } as Shot, // everywhere, ~3 s tail
    body: { files: ['goal_explosion_body'], db: -27, cat: 'goal', ref: 30 } as Shot, // at the goal
    sub: { files: ['goal_explosion_sub'], db: -25, cat: 'goal' } as Shot, // everywhere
    // the boat horn an octave down (~181 Hz, 5.5 s): deep and steady like the reference's
    // held ~3.3 s, then fading over 1.5 s: the reference's carries ~1.5 s into the replay and is gone
    horn: { files: ['match_end_horn'], db: -15, cat: 'goal', rate: 0.5, lp: 380, fadeAt: 3.3, fadeTime: 1.5 } as Shot,
    hornDelay: 0.5,
    // the basketball recording's roar is gone too (blendi, 2026-11-24: a court's squeaks and buzzer in it)
    roar: { files: ['crowd_goal_roar_1', ['crowd_goal_roar_3', -1]], db: -13, cat: 'goal' } as Shot,
    roarDelay: 0.12,
    duck: { db: -12, hold: 3.5, release: 1.2 }, // music under a goal
    demoDuck: { db: -5, hold: 0.8, release: 0.6 },
    replayDb: 0, // the replayed goal: crack, crackle and body as loud as the live one, unfiltered; no horn, no roar
  },

  crowd: {
    murmur: { file: 'crowd_murmur_loop', matchDb: -15, freeplayDb: -23 },
    // the chanting bed rises with excitement (0..1) and opens up; kept dark when calm
    chant: { file: 'crowd_ambience_loop', calmDb: -24, excitedDb: -6, freeplayDb: -14, lpCalm: 1500, lpExcited: 9000 },
    // the basketball recording's ooh is gone: it carried sneaker squeaks off the court (blendi, 2026-11-24)
    ooh: { files: ['crowd_ooh_1'], db: -5, cat: 'crowd' } as Shot,
    cheer: { files: ['crowd_cheer_1', 'crowd_cheer_2', ['crowd_cheer_3', 2]], db: -7, cat: 'crowd' } as Shot,
    freeplayReactDb: -8, // reactions and roars in free play
    reactGap: 7, // s between reactions
    oohDelay: 0.25, // an "ooh" waits this long, and is dropped if the ball went in after all
    nearMissSpeed: 500, // cm/s into the end wall
    nearMissSide: 6, nearMissUp: 4, // m outside the goal mouth that still counts
    saveCheerSpeed: 1100, // cm/s: a hit this hard on a ball that was on target
    up: 0.4, down: 2.6, // s: excitement rises fast, settles slowly
    base: 0.1, countdown: 0.35, goalHold: 5, replay: 0.3,
    proxNear: 8, proxFar: 45, // m from the goal the ball is heading for
    speedFull: 30, // m/s towards that goal
    shotSpeed: 10, shotTime: 1.6, // a ball that will cross the goal line inside the posts within this many seconds
  },

  music: {
    menuDb: 0, // about -24 LUFS at the output
    playDb: -9, // about -33 LUFS at the output: the game's sounds came down to the reference's balance (2026-11-23), the music with them
    levelTc: 0.5,
    crossfade: 2.5, // s between tracks
    switchAfter: 2, // s a different kind of screen must last before the playlist changes
  },

  ui: {
    hover: { files: ['ui_hover'], db: -6, cat: 'ui' } as Shot,
    click: { files: ['ui_click'], db: -8, cat: 'ui' } as Shot,
    select: { files: ['ui_select'], db: -8, cat: 'ui' } as Shot,
    back: { files: ['ui_back'], db: -8, cat: 'ui' } as Shot,
    // someone else's chat message (blendi's pick of ten, 2026-11-24): Freesound 495650 by MATRIXXX_, CC0
    chat: { files: ['chat_ping'], db: -12, cat: 'ui' } as Shot,
    // the ball camera switched (blendi's pick of seven, 2026-11-24): a camera mechanism's click, Sonniss 2015
    // Eiravaein Works - Start Select (set57, camera mechanics)
    ballcam: { files: ['ballcam_click'], db: -14, cat: 'ui' } as Shot,
  },
};

export type Track = { file: string; title: string; author: string; use: ('menu' | 'match')[] };
// CC0 tracks from OpenGameArt (music.json). Order is the playlist order; the first track is picked at random.
export const MUSIC: Track[] = [
  { file: 'black_diamond', title: 'Black Diamond', author: 'Joth', use: ['match'] },
  { file: 'elevate', title: 'Elevate', author: 'Fupi', use: ['match'] },
  { file: 'liquid_flame', title: 'Liquid Flame', author: 'Of Far Different Nature', use: ['match', 'menu'] },
  { file: 'lost_in_the_snow_wave', title: 'Lost in the Snow Wave', author: 'hatmix', use: ['menu'] },
  { file: 'hypnotic_chill', title: 'Hypnotic Chill', author: 'cynicmusic', use: ['menu'] },
];

const names = (o: unknown, out: Set<string>): void => {
  if (!o || typeof o !== 'object') return;
  const r = o as Record<string, unknown>;
  if (typeof r.file === 'string') out.add(r.file);
  if (Array.isArray(r.files)) for (const f of r.files as FileRef[]) out.add(typeof f === 'string' ? f : f[0]);
  for (const k of Object.keys(r)) if (k !== 'files') names(r[k], out);
};
// every sound file the table uses (scripts/audio-copy.mjs ships exactly these)
export function soundFiles(): string[] {
  const s = new Set<string>();
  names(MIX, s);
  return [...s].sort();
}
