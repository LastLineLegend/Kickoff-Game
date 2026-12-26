// Ties the simulation, input, camera, match flow and renderer together.

import * as THREE from 'three';
import { type Car, type Controls, noControls } from '../sim/car.ts';
import { arenaDistance, setArenaExtra, setArenaCourt } from '../sim/arena.ts';
import { type BodyShape, bodyShape, makeFighter } from '../sim/fighter.ts';
import { botKick } from './kickbot.ts';
import { HAS_FANTASY, KICKS } from './binds.ts';
import * as K from '../sim/consts.ts';
import type { ModeId } from '../sim/modes.ts';
import { courtOf } from '../sim/play.ts';
import { type Mutators, rulesFor } from '../sim/rules.ts';
import { World, type WorldEvent } from '../sim/world.ts';
import { type M3, type Quat, type V3, add, len, m3Col, norm, quatToM3, scale, v3 } from '../sim/vec.ts';
import { ChaseCamera, type View } from './camera.ts';
import type { Showroom } from './showroom.ts';
import { Pacer } from './pacer.ts';
import { SecondPlayer, pairSettings } from './second.ts';
import { Input, type PlayerInput } from './input.ts';
import { levelOut } from './leveling.ts';
import { type GameMap, mapSolids } from './maps.ts';
import { MapRun } from './maprun.ts';
import { Match, type MatchEvent, type MatchMode } from './match.ts';
import { type Settings, loadSettings } from './settings.ts';
import type { Subsystem } from './systems.ts';
import { ReplayPlayer, ReplayRecorder, applyFrame } from './replay.ts';
import { SIM_TO_M, type SceneBundle, createScene, makePlaceholderCar } from '../render/scene.ts';
import { frameNearFade } from '../render/pitch/stadium.ts';
import type { ClientSession } from '../net/client.ts';
import type { Online } from '../net/online.ts';

type Snap = { pos: V3; quat: Quat };
export type CarVisual = {
  root: THREE.Group; // placed at the car's origin each frame; forward = +Z, up = +Y, left = +X
  body: THREE.Object3D;
  steer: THREE.Object3D[]; // one node per wheel (fl, fr, rl, rr), each with userData.spin
  prev: Snap; cur: Snap;
  // this frame's interpolated pose, in simulation axes
  pos: V3; rot: M3;
};

// How far a drawn wheel may hang below where it rests when the car leaves the ground (metres, model space).
const WHEEL_DROOP_M = 0.04;
export const toThree = (v: V3, s = SIM_TO_M): THREE.Vector3 => new THREE.Vector3(v.x * s, v.z * s, v.y * s);
// render()'s poses, written into objects that are kept: nothing is allocated per frame
const lerpVTo = (a: V3, b: V3, t: number, out: V3): V3 => {
  out.x = a.x + (b.x - a.x) * t; out.y = a.y + (b.y - a.y) * t; out.z = a.z + (b.z - a.z) * t;
  return out;
};
// between two orientations (normalised lerp), as a rotation matrix (quatNorm and quatToM3's arithmetic)
const poseRotTo = (a: Quat, b: Quat, t: number, out: M3): M3 => {
  const d = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  const s = d < 0 ? -1 : 1;
  const qx = a.x + (b.x * s - a.x) * t, qy = a.y + (b.y * s - a.y) * t, qz = a.z + (b.z * s - a.z) * t, qw = a.w + (b.w * s - a.w) * t;
  const l = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1;
  const x = qx / l, y = qy / l, z = qz / l, w = qw / l;
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  out[0] = 1 - 2 * (yy + zz); out[1] = 2 * (xy - wz); out[2] = 2 * (xz + wy);
  out[3] = 2 * (xy + wz); out[4] = 1 - 2 * (xx + zz); out[5] = 2 * (yz - wx);
  out[6] = 2 * (xz - wy); out[7] = 2 * (yz + wx); out[8] = 1 - 2 * (xx + yy);
  return out;
};
// a drawn body's orientation (its forward, right and up are the matrix's columns) onto a three.js object
const basisX = new THREE.Vector3(), basisY = new THREE.Vector3(), basisZ = new THREE.Vector3(), basis = new THREE.Matrix4();
const ballRot: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const screenSize = new THREE.Vector2();
const setTurn = (q: THREE.Quaternion, m: M3): void => {
  basis.makeBasis(basisX.set(-m[1], -m[7], -m[4]), basisY.set(m[2], m[8], m[5]), basisZ.set(m[0], m[6], m[3]));
  q.setFromRotationMatrix(basis);
};

export type GameOptions = { mode: MatchMode; teamSize: 1 | 2 | 3 | 4; botSkill: number; unlimitedBoost: boolean; mutators?: Mutators; kind?: ModeId; local2?: boolean; map?: GameMap }; // map: a training map (maps.ts); kind: soccer, or one of the other modes (sim/modes.ts); local2: two people on this keyboard (second.ts)

// Two halves side by side are narrow: each is given this much more height of view, so more fits in across it
const HALF_VIEW = 1.18;
// Slow motion in free play and Training: 1 is normal speed, 0.5 is half
const SLOW_MO = 0.5;

export class Game {
  settings: Settings = loadSettings();
  world = new World();
  match = new Match();
  input: Input;
  cam = new ChaseCamera();
  bundle: SceneBundle;
  player!: Car;
  bots = new Set<number>(); // car ids driven by the computer
  botSkill = 0.6;
  botFn: ((world: World, car: Car, skill: number, game: Game) => Partial<import('../sim/car.ts').Controls>) | null = null;
  visuals: CarVisual[] = [];
  ballPrev: Snap;
  ballCur: Snap;
  ballPos: V3 = v3(); // this frame's interpolated ball position (sim units)
  ballCam = true;
  ballCamSwitches = 0; // the player's own switches of the ball camera (the UI plays a sound on each)
  camInput = { swivelX: 0, swivelY: 0, rearView: false, ballCam: true };
  lastInput: PlayerInput | null = null;
  acc = 0;
  lastTime = 0;
  private pacer = new Pacer();
  paused = false;
  menuOpen = false; // set by the interface while a menu covers the game; input to the car is ignored
  timeScale = 1; // debug/free-play game speed
  view: View | null = null;
  showroom: Showroom | null = null; // set while the home screen shows the parked car: it places the camera
  fps = 0;
  systems: Subsystem[] = [];
  options: GameOptions = { mode: 'freeplay', teamSize: 1, botSkill: 0.6, unlimitedBoost: true };
  recorder = new ReplayRecorder();
  replay = new ReplayPlayer();
  replaying = false;
  // The match is over: everything stands still exactly as it was (cars, ball, camera, effects, crowd), under the result.
  // No more steps are played, and render() leaves what it last placed where it is.
  get over(): boolean { return this.match.phase === 'ended' && !this.replaying; }
  // Offline, two on one keyboard: player two, or null in every other mode. The screen is split down the middle while they play.
  second: SecondPlayer | null = null;
  private pairInput: Input | null = null; // made the first time it is needed
  private pair: [Settings, Settings] | null = null; // each side's settings (its own keys)
  split = false; // this frame is drawn as two halves
  run: MapRun | null = null; // the training map being played (maprun.ts), or null in every other mode
  private stillShown = false; // the still picture is already in place
  private frames = 0;
  private fpsTime = 0;
  hud: HTMLElement;
  carFactory: ((car: Car, game: Game) => { root: THREE.Group; body: THREE.Object3D; steer: THREE.Object3D[] }) | null = null;
  // Online play (src/net). Only there on Patch (window.patch.rooms) or with ?online; null is single player, exactly as it always was.
  net: Online | null = null;
  netReady: Promise<void> = Promise.resolve(); // settles once online play has loaded (or was never wanted)

  constructor(canvas: HTMLCanvasElement, hud: HTMLElement) {
    this.bundle = createScene(canvas);
    this.input = new Input(canvas);
    this.hud = hud;
    this.ballPrev = { pos: { ...this.world.ball.pos }, quat: { ...this.world.ball.quat } };
    this.ballCur = { ...this.ballPrev };
    window.addEventListener('resize', () => this.bundle.resize());
    this.bundle.resize();
    this.start({ mode: 'freeplay', teamSize: 1, botSkill: 0.6, unlimitedBoost: true });
    // on Patch (window.patch.rooms is there before the game loads), or with ?online for the local stand-in
    const onPatch = !!(globalThis as { patch?: { rooms?: unknown } }).patch?.rooms;
    if (!onPatch && new URLSearchParams(location.search).has('localrooms')) {
      // rooms between tabs on this PC, to try online play by hand (net/local-rooms.ts)
      this.netReady = import('../net/local-rooms.ts').then((l) => { l.installLocalRooms(); return import('../net/online.ts'); })
        .then((m) => { this.net = new m.Online(this); }).catch((e) => console.warn('online play failed to load', e));
    } else if (!onPatch && !new URLSearchParams(location.search).has('online') && location.protocol.startsWith('http')) {
      // our own server's rooms (net/server-rooms.ts and server/rooms.ts); asked for only when someone goes online
      this.netReady = import('../net/server-rooms.ts').then((l) => { l.installServerRooms(() => this.playerCar); return import('../net/online.ts'); })
        .then((m) => { this.net = new m.Online(this); }).catch((e) => console.warn('online play failed to load', e));
    } else if (onPatch || new URLSearchParams(location.search).has('online')) {
      this.netReady = import('../net/online.ts').then((m) => { this.net = new m.Online(this); }).catch((e) => console.warn('online play failed to load', e));
    }
  }

  addSystem(s: Subsystem): void {
    this.systems.push(s);
    try {
      const r = s.init?.(this);
      if (r instanceof Promise) r.catch((e) => console.warn('system init failed', e));
    } catch (e) {
      console.warn('system init failed', e);
    }
  }

  // Start a session: free play (alone, optional unlimited boost) or a match against bots.
  start(opts: Partial<GameOptions>): void {
    if (this.net !== null && this.net.active) this.net.stop(); // a menu started something else: out of the room
    // (mutators, map, kind and local2 are for this one start: whoever leaves them out gets the normal game)
    this.options = { ...this.options, mutators: undefined, kind: undefined, local2: false, map: undefined, ...opts };
    const o = this.options;
    this.timeScale = 1;
    this.assistAllowed = true;
    for (const v of this.visuals) this.bundle.scene.remove(v.root);
    this.visuals = [];
    this.world = new World(rulesFor(o.mutators, o.kind));
    this.bots.clear();
    this.botSkill = o.botSkill;
    const cfg = { ...K.CAR_HATCH, dodgeDeadzone: this.settings.controls.dodgeDeadzone };
    this.player = this.world.addCar(0, cfg);
    this.endPair();
    if (o.mode === 'match' && o.local2) this.beginPair(this.world.addCar(1, { ...cfg }));
    else if (o.mode === 'match') {
      for (let i = 1; i < o.teamSize; i++) this.bots.add(this.world.addCar(0, { ...K.CAR_HATCH }).id);
      for (let i = 0; i < o.teamSize; i++) this.bots.add(this.world.addCar(1, { ...K.CAR_HATCH }).id);
    }
    if (o.mode === 'freeplay') this.player.unlimitedBoost = o.unlimitedBoost; // (in a match the rules say)
    this.match = new Match();
    this.recorder.clear();
    this.replaying = false;
    this.match.start(this.world, o.mode);
    // a training map: its ramps and walls stand on the pitch, and it says where everything starts
    setArenaCourt(courtOf(this.world.rules.mode));
    setArenaExtra(o.map ? mapSolids(o.map.map) : null, !!o.map?.sky); // (a Sky Course has nothing else: no pitch at all)
    this.run = o.map ? new MapRun(o.map.map, o.map.id, o.map.title, o.map.lesson, o.map.sky) : null;
    if (this.run) {
      this.match.replaysEnabled = false; // straight to the next try
      this.run.place(this.world, this.player);
      this.ballCam = o.map?.map.goal === 'score' || !!o.map?.sky;
    }
    for (const car of this.world.cars) this.visuals.push(this.makeVisual(car));
    this.snapAll();
    this.cam.reset();
    this.acc = 0;
    for (const s of this.systems) s.onReset?.(this);
    this.drainEvents();
  }

  // ---- two on one keyboard ----
  private beginPair(car: Car): void {
    this.pairInput ??= new Input(this.bundle.renderer.domElement);
    this.second = new SecondPlayer(car, this.pairInput);
    this.pair = [pairSettings(this.settings, 0), pairSettings(this.settings, 1)];
    this.input.pair = this.pairInput.pair = true;
    this.ballCam = true;
  }
  private endPair(): void {
    this.second = null;
    this.pair = null;
    this.input.pair = false;
  }
  // Player two takes player one's place, or gives it back: everything that shows or steers "the player" then works for them.
  private swap(s: SecondPlayer): void {
    [this.player, s.car] = [s.car, this.player];
    [this.cam, s.cam] = [s.cam, this.cam];
    [this.ballCam, s.ballCam] = [s.ballCam, this.ballCam];
    [this.camInput, s.camInput] = [s.camInput, this.camInput];
    [this.view, s.view] = [s.view, this.view];
    [this.demoFrom, s.demoFrom] = [s.demoFrom, this.demoFrom];
    [this.demoTime, s.demoTime] = [s.demoTime, this.demoTime];
  }
  // Run something as player two sees it (their half of the display, the effects that face their camera).
  asSecond(f: () => void): void {
    const s = this.second;
    if (!s) return;
    this.swap(s);
    try {
      if (this.split && this.view) this.aim(this.view);
      f();
    } finally {
      this.swap(s);
      if (this.split && this.view) this.aim(this.view);
    }
  }
  // the settings player one's keys are read with
  private get mySettings(): Settings { return this.pair ? this.pair[0] : this.settings; }

  // Begin an online match on this page, on the session's own world and match (src/net/online.ts calls this).
  startOnline(world: World, match: Match, seat: number, size: 1 | 2 | 3 | 4, bots: number[]): void {
    this.options = { ...this.options, mode: 'match', teamSize: size, unlimitedBoost: false };
    this.timeScale = 1;
    this.assistAllowed = true; // (a ranked match sets it to false after this)
    for (const v of this.visuals) this.bundle.scene.remove(v.root);
    this.visuals = [];
    this.endPair();
    this.run = null;
    setArenaExtra(null);
    setArenaCourt(courtOf(world.rules.mode));
    this.world = world;
    this.match = match;
    this.bots.clear();
    for (const id of bots) this.bots.add(id);
    this.player = world.cars[seat] ?? world.cars[0];
    this.recorder.clear();
    this.replaying = false;
    this.paused = false;
    for (const car of world.cars) this.visuals.push(this.makeVisual(car));
    this.netSnaps = [];
    for (let i = 0; i < (world.cars.length + 1) * 2; i++) this.netSnaps.push({ pos: v3(), quat: { x: 0, y: 0, z: 0, w: 1 } });
    this.snapAll();
    this.cam.reset();
    this.acc = 0;
    for (const s of this.systems) s.onReset?.(this);
    this.drainEvents();
  }

  private snapAll(): void {
    for (let i = 0; i < this.world.cars.length; i++) {
      const b = this.world.cars[i].body;
      const snap = { pos: { ...b.pos }, quat: { ...b.quat } };
      this.visuals[i].prev = snap;
      this.visuals[i].cur = { ...snap };
    }
    this.ballPrev = { pos: { ...this.world.ball.pos }, quat: { ...this.world.ball.quat } };
    this.ballCur = { ...this.ballPrev };
  }

  private makeVisual(car: Car): CarVisual {
    const cfg = car.config;
    let v: { root: THREE.Group; body: THREE.Object3D; steer: THREE.Object3D[] } | null = null;
    if (this.carFactory) {
      try {
        v = this.carFactory(car, this);
      } catch (e) {
        console.warn('car model failed, using the stand-in', e);
      }
    }
    if (!v) {
      const fw = cfg.frontWheel, bw = cfg.backWheel;
      const wheels = [
        { r: fw.radius, x: fw.offset[0], y: fw.offset[1], z: 0 },
        { r: fw.radius, x: fw.offset[0], y: -fw.offset[1], z: 0 },
        { r: bw.radius, x: bw.offset[0], y: bw.offset[1], z: 0 },
        { r: bw.radius, x: bw.offset[0], y: -bw.offset[1], z: 0 },
      ];
      const p = makePlaceholderCar(car.team === 0 ? '#2f7bff' : '#ff8a1f', cfg.hitboxSize, cfg.hitboxOffset, wheels);
      v = { root: p.root, body: p.body, steer: p.wheels };
    }
    this.bundle.scene.add(v.root);
    // A character meets the ball with his own body and can kick (sim/fighter.ts). Offline only: online every page has to
    // play the same match, and a page may be showing cars.
    const online = this.net !== null && this.net.active;
    car.fighter = v.root.userData.panda && !online ? makeFighter(this.ballShape) : null;
    if (new URLSearchParams(location.search).has('hitbox')) {
      const [L, W, Hh] = cfg.hitboxSize.map((x) => x * 0.01);
      const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, Hh, L)), new THREE.LineBasicMaterial({ color: '#ff00ff', depthTest: false }));
      box.position.set(-cfg.hitboxOffset[1] * 0.01, cfg.hitboxOffset[2] * 0.01, cfg.hitboxOffset[0] * 0.01);
      box.renderOrder = 99;
      v.root.add(box);
    }
    const snap = { pos: { ...car.body.pos }, quat: { ...car.body.quat } };
    return { root: v.root, body: v.body, steer: v.steer, prev: snap, cur: { ...snap }, pos: { ...car.body.pos }, rot: quatToM3(car.body.quat) };
  }

  // the shape the ball meets on a character: ?shape=car|round|tall to compare them
  ballShape: BodyShape = (['car', 'round', 'tall'] as const).find((x) => x === new URLSearchParams(location.search).get('shape')) ?? 'round';
  playerCar = ''; // model name of the player's car ('' = the first one loaded)
  carChoices: string[] = [];
  // Fantasy mode: on, the players are characters on foot (render/panda.ts); off, the plain game with its cars. Each keeps
  // its own "Play as" pick, and the characters load the first time it is switched on (main.ts sets both hooks).
  fantasy = false;
  hasFantasy = HAS_FANTASY;
  bodyChoices: (() => string[]) | null = null;
  // this page's player's car, whatever Fantasy mode is (for the other pages online)
  ownCar(): string {
    if (!this.fantasy) return this.playerCar;
    try {
      return localStorage.getItem('carball.car.2') ?? '';
    } catch {
      return '';
    }
  }
  // online, someone else's pick has come or changed: a character needs his files first, then everyone is drawn again
  bodiesChanged(characters: boolean): void {
    if (characters && this.hasFantasy && this.loadCharacters) void this.loadCharacters().then(() => this.rebuildVisuals());
    else this.rebuildVisuals();
  }
  loadCharacters: (() => Promise<void>) | null = null;
  storedBody(): string {
    try {
      return localStorage.getItem(this.fantasy ? 'carball.character.1' : 'carball.car.2') ?? '';
    } catch {
      return '';
    }
  }
  async setFantasy(on: boolean): Promise<void> {
    this.fantasy = on;
    try {
      localStorage.setItem('carball.fantasy.1', on ? '1' : '0');
    } catch {
      // storage unavailable
    }
    if (on) await this.loadCharacters?.();
    if (this.fantasy !== on) return; // switched back while they loaded
    this.playerCar = this.storedBody();
    if (this.bodyChoices) this.carChoices = this.bodyChoices();
    this.rebuildVisuals();
    this.net?.tellBody();
  }
  // added to the camera's height, distance (cm) and angle (degrees) for the body the player has (the panda stands tall)
  camAdjust = { height: 0, distance: 0, angle: 0 };
  setPlayerCar(slug: string): void {
    this.playerCar = slug;
    try {
      localStorage.setItem(this.fantasy ? 'carball.character.1' : 'carball.car.2', slug);
    } catch {
      // storage unavailable
    }
    this.rebuildVisuals();
    this.net?.tellBody();
  }

  // Swap every car's model, e.g. once the real models have loaded.
  rebuildVisuals(): void {
    for (const v of this.visuals) this.bundle.scene.remove(v.root);
    this.visuals = this.world.cars.map((c) => this.makeVisual(c));
    this.stillShown = false; // new models: put them in place even at full time
    for (const s of this.systems) s.onReset?.(this);
  }

  // Free play's ball controls, on the reference's own default buttons (d-pad down, up, left, right; keys 1 to 5):
  // 1 the ball in front of the car, 2 on its roof, 3 a pass to the car, 4 popped straight up, 5 a shot at the nearest goal.
  freeplayBall(action: number): void {
    const w = this.world, b = w.ball, car = this.player;
    const cp = car.body.pos, cv = car.body.vel, f = car.forward, r = car.right, u = car.up;
    const R = K.BALL.radius, A = K.ARENA, cm = K.CM, g = -K.GRAVITY_Z;
    let fx = f.x, fy = f.y;
    const fl = Math.hypot(fx, fy) || 1;
    fx /= fl;
    fy /= fl;
    // never inside a wall, the floor or the roof
    const keep = (x: number, y: number, z: number): V3 => v3(
      Math.max(-A.halfX + 3 * R, Math.min(A.halfX - 3 * R, x)),
      Math.max(-A.halfY + 3 * R, Math.min(A.halfY - 3 * R, y)),
      Math.max(R + 2 * cm, Math.min(A.height - 2 * R, z)),
    );
    let pos: V3 = { ...b.pos };
    let vel: V3 = v3();
    if (action === 1) {
      // just ahead of the nose, dropped from a little above the turf, moving with the car
      // (measured in the reference, still car: centre 233 cm ahead of the car's origin, let go about 21 cm up, bounces once)
      pos = keep(cp.x + fx * 233 * cm, cp.y + fy * 233 * cm, R + 21 * cm);
      vel = v3(cv.x, cv.y, 0);
    } else if (action === 2) {
      // let go just above the roof, a little ahead of the car's origin, moving with the car; it drops onto the roof
      // (measured in the reference: centre about 30 cm ahead of the origin and 21 cm above where it rests on the roof,
      // landing a quarter of a second later; a still car then carries it forward off the nose, a driving one off the back)
      const cfg = car.config;
      const fwd = 31 * cm;
      const s = car.fighter ? bodyShape(car) : null; // a character: onto the top of him
      const up = R + (s ? s.c.z + s.he.z + s.r + 21 * cm : (cfg.hitboxOffset[2] + cfg.hitboxSize[2] / 2 + 21) * cm);
      pos = keep(cp.x + f.x * fwd + u.x * up, cp.y + f.y * fwd + u.y * up, cp.z + f.z * fwd + u.z * up);
      vel = { ...cv };
    } else if (action === 3) {
      // from well ahead and a little to one side, to where the car will be when it arrives
      const side = (Math.random() < 0.5 ? -1 : 1) * (400 + Math.random() * 500) * cm;
      pos = keep(cp.x + fx * 2400 * cm + r.x * side, cp.y + fy * 2400 * cm + r.y * side, R + 2 * cm);
      const t = 1.3;
      const tx = cp.x + fx * 150 * cm + cv.x * t, ty = cp.y + fy * 150 * cm + cv.y * t;
      vel = v3((tx - pos.x) / t, (ty - pos.y) / t, 0);
    } else if (action === 4) {
      // straight up from where it is
      pos = keep(pos.x, pos.y, pos.z);
      vel = v3(0, 0, 1100 * cm);
    } else if (action === 5) {
      // at the goal nearest the ball, somewhere inside its mouth
      pos = keep(pos.x, pos.y, Math.max(pos.z, R + 2 * cm));
      const gy = pos.y >= 0 ? A.halfY : -A.halfY;
      const tx = (Math.random() * 2 - 1) * 600 * cm, tz = R + Math.random() * 380 * cm;
      const dx = tx - pos.x, dy = gy - pos.y, dzz = tz - pos.z;
      const t = Math.max(0.6, Math.hypot(dx, dy, dzz) / (2600 * cm));
      vel = v3(dx / t, dy / t, dzz / t + 0.5 * g * t);
    } else return;
    b.pos = pos;
    b.vel = vel;
    b.angVel = v3();
    w.ballVelocityCache = v3(); // (a pending push from a hit, added on the next step: none now)
    w.ballGone = false;
    // drawn where it now is, with no streak from where it was
    this.ballPrev = { pos: { ...pos }, quat: { ...b.quat } };
    this.ballCur = { ...this.ballPrev };
  }

  // Free play's reset, as the genre's reference does it: the ball back on the centre spot and the car at one of the
  // five kickoff spots (picked at random), standing still, with the camera behind it.
  // free play's unlimited boost, switched from the pause menu: on fills the tank at once (even paused)
  setUnlimitedBoost(on: boolean): void {
    this.player.unlimitedBoost = on;
    if (on) this.player.boost = K.BOOST_MAX;
    this.options = { ...this.options, unlimitedBoost: on };
  }

  // Slow motion: the game's clock runs slower, and nothing about the car or the ball changes. Alone on the pitch only.
  get slowMo(): boolean { return this.timeScale < 1; }
  setSlowMo(on: boolean): void {
    this.timeScale = on && this.match.mode === 'freeplay' ? SLOW_MO : 1;
  }

  // The leveling assist (leveling.ts) is the player's own choice everywhere but in ranked matches.
  assistAllowed = true;

  freeplayReset(): void {
    this.match.cancelGoal();
    if (this.run) {
      this.run.place(this.world, this.player);
      this.snapAll();
      this.cam.reset();
      for (const sys of this.systems) sys.onTeleport?.(this);
      return;
    }
    const car = this.player;
    const spot = K.KICKOFF_SPOTS[Math.floor(Math.random() * K.KICKOFF_SPOTS.length)];
    const flip = car.team === 0 ? 1 : -1;
    const boost = car.boost;
    car.place(spot[0] * flip, spot[1] * flip, K.CAR_SPAWN_REST_Z * K.TO_CM, spot[2] + (car.team === 0 ? 0 : Math.PI));
    car.boost = boost;
    car.isDemoed = false;
    car.body.active = true;
    this.world.resetPads();
    this.resetBall();
    this.snapAll();
    this.cam.reset();
    for (const sys of this.systems) sys.onTeleport?.(this); // the boost trail must not streak from where the car was
  }

  resetBall(): void {
    this.world.resetBall();
    this.ballPrev = { pos: { ...this.world.ball.pos }, quat: { ...this.world.ball.quat } };
    this.ballCur = { ...this.ballPrev };
  }

  private stepDemos: { car: number; other: number }[] = []; // demolitions this step, for the match's stats
  private drainEvents(): WorldEvent[] {
    const goals: WorldEvent[] = [];
    this.stepDemos.length = 0;
    for (const e of this.world.events) {
      if (e.type === 'goal') goals.push(e);
      if (e.type === 'demo') this.stepDemos.push({ car: e.car, other: e.other });
      this.recorder.noteWorld(e);
      for (const s of this.systems) s.onWorldEvent?.(e, this);
    }
    this.world.events.length = 0;
    for (const car of this.world.cars) {
      for (const e of car.events) {
        this.recorder.noteCar(car.id, e);
        for (const s of this.systems) s.onCarEvent?.(car, e, this);
      }
      car.events.length = 0;
    }
    return goals;
  }
  private drainMatchEvents(): void {
    for (const e of this.match.events) {
      if (e.type === 'kickoffReset') {
        this.run?.place(this.world, this.player);
        this.snapAll();
        this.cam.reset();
        this.second?.cam.reset();
        this.recorder.clear();
      }
      if (e.type === 'replayStart') {
        this.replaying = this.match.lastGoal !== null && this.replay.start(this.recorder, this.match.lastGoal.tick);
        this.skipReplay = false;
      }
      this.recorder.noteMatch(e);
      for (const s of this.systems) s.onMatchEvent?.(e, this);
    }
    this.match.events.length = 0;
  }

  // Several steps can run inside one drawn frame; a press seen by any of them stays visible in lastInput for that frame.
  private edges: PlayerInput | null = null;
  private noteInput(inp: PlayerInput): void {
    // a separate copy for lastInput: the step itself must only see its own presses
    const e = this.edges;
    const m: PlayerInput = { ...inp, menu: { ...inp.menu } };
    if (e) {
      m.pausePressed = m.pausePressed || e.pausePressed;
      m.resetPressed = m.resetPressed || e.resetPressed;
      m.slowMoPressed = m.slowMoPressed || e.slowMoPressed;
      m.freeplayAction = m.freeplayAction || e.freeplayAction;
      m.skipPressed = m.skipPressed || e.skipPressed;
      m.ballCamPressed = m.ballCamPressed || e.ballCamPressed;
      for (const k of ['up', 'down', 'left', 'right', 'accept', 'back'] as const) m.menu[k] = m.menu[k] || e.menu[k];
    }
    this.edges = m;
    this.lastInput = m;
  }

  // What the player asks of the car and the camera on one step.
  private takeInput(inp: PlayerInput, c: Controls): void {
    if (this.menuOpen) {
      Object.assign(c, noControls());
    } else {
      Object.assign(c, inp.controls);
      c.dodgeMag = Math.abs(inp.dodgeX) + Math.abs(inp.dodgeY) + Math.abs(inp.dodgeRoll); // (the direction itself is worked out in sim/car.ts)
      if (this.settings.controls.levelAssist && this.assistAllowed) levelOut(this.player, c);
      const wasBallCam = this.ballCam;
      if (this.settings.camera.ballCamToggle) {
        if (inp.ballCamPressed) this.ballCam = !this.ballCam;
      } else {
        this.ballCam = inp.ballCamHeld;
      }
      if (this.ballCam !== wasBallCam) this.ballCamSwitches++;
      this.camInput = { swivelX: inp.swivelX, swivelY: inp.swivelY, rearView: inp.rearView, ballCam: this.ballCam };
      if (inp.resetPressed && this.match.mode === 'freeplay') this.freeplayReset();
      if (inp.slowMoPressed && this.match.mode === 'freeplay' && !this.paused) this.setSlowMo(!this.slowMo);
      if (inp.freeplayAction && this.match.mode === 'freeplay' && !this.run && !this.paused) this.freeplayBall(inp.freeplayAction);
      if (inp.skipPressed && this.match.phase === 'replay') this.skipReplay = true;
    }
  }

  // one fixed simulation step, reading input
  tick(): void {
    const inAir = !this.player.isOnGround;
    this.input.kicksLive = inAir && this.player.fighter !== null;
    const inp = this.input.read(this.mySettings, inAir, this.world.tick);
    this.noteInput(inp);
    const c = this.player.controls;
    this.takeInput(inp, c);
    const two = this.second;
    if (two && this.pair) {
      const inp2 = two.input.read(this.pair[1], !two.car.isOnGround, this.world.tick);
      this.swap(two);
      this.takeInput(inp2, this.player.controls);
      this.swap(two);
    }
    // online, when this page is the room's host: its session takes everyone's inputs, drives the computer players and runs the match
    const host = this.net !== null && this.net.active ? this.net.host : null;
    if (host) {
      host.setLocal(c, this.settings.controls.dodgeDeadzone);
    } else {
      for (const id of this.bots) {
        const car = this.world.cars[id];
        Object.assign(car.controls, noControls(), this.botFn ? this.botFn(this.world, car, this.botSkill, this) : {});
        if (car.fighter) car.controls.kick = botKick(this.world, car, KICKS);
      }
      this.match.pre(this.world);
    }

    for (let i = 0; i < this.world.cars.length; i++) {
      const b = this.world.cars[i].body;
      this.visuals[i].prev = { pos: { ...b.pos }, quat: { ...b.quat } };
    }
    this.ballPrev = { pos: { ...this.world.ball.pos }, quat: { ...this.world.ball.quat } };
    if (host) host.step();
    else this.world.step();
    const goals = this.drainEvents() as { type: 'goal'; team: 0 | 1; pos: V3; speed: number }[];
    if (!host) this.match.post(this.world, goals, this.stepDemos);
    // (a goal starts the next try by itself, through the match's own reset)
    const again = this.run !== null && this.run.step(this.world, this.player, goals) && this.match.phase === 'playing';
    for (let i = 0; i < this.world.cars.length; i++) {
      const b = this.world.cars[i].body;
      this.visuals[i].cur = { pos: { ...b.pos }, quat: { ...b.quat } };
    }
    this.ballCur = { pos: { ...this.world.ball.pos }, quat: { ...this.world.ball.quat } };
    if (again) this.freeplayReset();
    // (free play keeps a recording too: the genre's reference replays a goal scored in free play)
    if (this.match.phase === 'playing' || this.match.phase === 'goal') this.recorder.capture(this.world);
    this.drainMatchEvents();
    if (this.match.phase === 'replay' && !this.replaying) {
      this.match.endReplay(this.world);
      this.drainMatchEvents();
    }
  }

  // One drawn frame of a goal replay: move the world through the recording instead of simulating.
  private stepReplay(dtReal: number): void {
    const inp = this.input.read(this.mySettings, false, this.world.tick);
    this.noteInput(inp);
    if (inp.skipPressed && !this.menuOpen) this.skipReplay = true;
    if (this.second && this.pair && this.second.input.read(this.pair[1], false, this.world.tick).skipPressed && !this.menuOpen) this.skipReplay = true;
    this.playReplay(dtReal);
    // online, the host skips only once everyone on another page has asked to as well
    const net = this.net;
    const skip = this.skipReplay && (net === null || !net.active || net.skipAgreed());
    if (this.replay.done || skip) {
      this.replaying = false;
      this.match.endReplay(this.world);
      this.drainMatchEvents();
    }
  }
  private playReplay(dtReal: number): void {
    const passed = this.replay.advance(dtReal);
    for (const f of passed) {
      applyFrame(this.world, f);
      for (const e of f.world) for (const s of this.systems) s.onWorldEvent?.(e, this);
      for (const ce of f.car) for (const s of this.systems) s.onCarEvent?.(this.world.cars[ce.id], ce.e, this);
      for (const e of f.match) for (const s of this.systems) s.onMatchEvent?.(e, this);
    }
    const { a, b } = this.replay.current();
    for (let i = 0; i < this.visuals.length && i < a.cars.length; i++) {
      this.visuals[i].prev = { pos: a.cars[i].pos, quat: a.cars[i].quat };
      this.visuals[i].cur = { pos: b.cars[i].pos, quat: b.cars[i].quat };
    }
    this.ballPrev = { pos: a.ball.pos, quat: a.ball.quat };
    this.ballCur = { pos: b.ball.pos, quat: b.ball.quat };
  }

  // ---- online, on a page that is not the host: its session plays ahead and is corrected; this draws it ----
  private netSnaps: Snap[] = [];
  private netSample = (tick: number, c: Controls): void => {
    const inp = this.input.read(this.settings, !this.player.isOnGround, tick);
    this.noteInput(inp);
    this.takeInput(inp, c);
  };
  private netStepped = (): void => {
    if (this.match.phase === 'playing' || this.match.phase === 'goal') this.recorder.capture(this.world);
  };
  private clientFrame(net: Online, client: ClientSession, dtReal: number): void {
    if (this.replaying) {
      const inp = this.input.read(this.settings, false, this.world.tick);
      this.noteInput(inp);
      if (inp.skipPressed && !this.menuOpen) client.skip = true;
      this.playReplay(dtReal);
      if (!this.replay.done && !client.replayOver) {
        this.render(this.replay.current().t, dtReal, this.replay.view(dtReal, this.match.lastGoal?.scorer ?? 0));
        net.pump();
        return;
      }
      this.replaying = false; // the host has moved on, or this page's recording ran out: back to the match
    }
    if (this.match.phase !== 'replay') client.skip = false;
    else if (this.skipReplay) client.skip = true;
    client.dodgeDeadzone = this.settings.controls.dodgeDeadzone;
    const steps = client.frame(dtReal, this.netSample, this.netStepped);
    if (steps === 0) this.noteInput(this.input.read(this.settings, false, this.world.tick)); // menus still need reading
    // what the session says has happened
    const book = client.book;
    for (const e of book.world) {
      // a goal is the host's word and arrives a moment after the step it happened on: the replay keeps it on that step
      if (e.type !== 'goal' || !this.noteGoalAt(e, null)) this.recorder.noteWorld(e);
      for (const s of this.systems) s.onWorldEvent?.(e, this);
    }
    for (const ce of book.car) {
      this.recorder.noteCar(ce.car, ce.e);
      for (const s of this.systems) s.onCarEvent?.(this.world.cars[ce.car], ce.e, this);
    }
    for (const e of book.match) {
      if (e.type === 'goal' && this.noteGoalAt(null, e)) {
        this.drainMatchEvents(); // what came before it, in order
        for (const s of this.systems) s.onMatchEvent?.(e, this);
      } else this.match.events.push(e);
    }
    book.clear();
    const wasReplaying = this.replaying;
    this.drainMatchEvents();
    if (this.replaying && !wasReplaying) client.replayBegan();
    // where the session draws each body: predicted, plus what is left of the last correction
    const snaps = this.netSnaps;
    for (let i = 0; i < this.visuals.length; i++) {
      const v = this.visuals[i];
      v.prev = snaps[i * 2 + 2];
      v.cur = snaps[i * 2 + 3];
      client.drawn(i + 1, 0, v.prev.pos, v.prev.quat);
      client.drawn(i + 1, 1, v.cur.pos, v.cur.quat);
    }
    this.ballPrev = snaps[0];
    this.ballCur = snaps[1];
    client.drawn(0, 0, snaps[0].pos, snaps[0].quat);
    client.drawn(0, 1, snaps[1].pos, snaps[1].quat);
    this.render(client.started ? client.alpha : 1, dtReal);
    this.frames++;
    this.fpsTime += dtReal;
    if (this.fpsTime >= 0.5) {
      this.fps = this.frames / this.fpsTime;
      this.frames = 0;
      this.fpsTime = 0;
    }
    net.pump();
  }
  // Online, not the host: put the host's goal into the recording on the step it was scored, and the ball out of play
  // from then on (this page's own picture flew it on into the net until the host's word came). False if there is no
  // recorded step for it.
  private noteGoalAt(we: WorldEvent | null, me: MatchEvent | null): boolean {
    const g = this.match.lastGoal;
    const frames = this.recorder.frames;
    if (!g || !frames.length || frames[0].tick > g.tick) return false;
    let at = -1;
    for (let i = frames.length - 1; i >= 0 && frames[i].tick >= g.tick; i--) at = i;
    if (at < 0) return false;
    if (we) frames[at].world.push(we);
    if (me) frames[at].match.push(me);
    for (let i = at; i < frames.length; i++) frames[i].ball.gone = true;
    return true;
  }
  skipReplay = false;
  private demoFrom: View | null = null;
  private demoTime = 0;

  frame(now: number): void {
    const gap = (now - this.lastTime) / 1000 || 0;
    const dtRaw = Math.min(0.1, gap);
    this.lastTime = now;
    this.edges = null;
    const net = this.net;
    if (net !== null && net.active) {
      this.pacer.reset();
      this.onlineFrame(net, dtRaw);
      return;
    }
    const dtReal = this.pacer.step(gap); // a late frame is made up over the next few, not all at once
    if (this.replaying && this.paused) {
      this.lastInput = this.input.read(this.mySettings, false, this.world.tick);
      this.render(this.replay.current().t, dtReal, this.replay.view(0, this.match.lastGoal?.scorer ?? 0));
      return;
    }
    if (this.replaying && !this.paused) {
      this.stepReplay(dtReal);
      if (this.replaying) {
        this.render(this.replay.current().t, dtReal, this.replay.view(dtReal, this.match.lastGoal?.scorer ?? 0));
        return;
      }
    }
    if (!this.paused) {
      this.acc += dtReal * this.timeScale * this.match.timeScale;
      let n = 0;
      while (this.acc >= K.DT && n < 12 && !this.over) {
        this.tick();
        this.acc -= K.DT;
        n++;
      }
      if (n === 12) this.acc = 0;
      if (this.over) this.standStill(n);
    } else {
      // keep reading menu input while paused
      this.lastInput = this.input.read(this.mySettings, false, this.world.tick);
    }
    this.render(this.paused ? 1 : this.acc / K.DT, dtReal);
    this.frames++;
    this.fpsTime += dtRaw;
    if (this.fpsTime >= 0.5) {
      this.fps = this.frames / this.fpsTime;
      this.frames = 0;
      this.fpsTime = 0;
    }
  }

  // A frame of an online match. Nobody's menu stops it: `paused` only means a menu is open on this page.
  private onlineFrame(net: Online, dtReal: number): void {
    if (net.client) {
      this.clientFrame(net, net.client, dtReal);
      return;
    }
    // this page is the host: the same loop as single player, with its session inside tick()
    if (this.replaying) {
      this.stepReplay(dtReal);
      if (this.replaying) {
        this.render(this.replay.current().t, dtReal, this.replay.view(dtReal, this.match.lastGoal?.scorer ?? 0));
        net.pump();
        return;
      }
    }
    this.acc += dtReal;
    let n = 0;
    while (this.acc >= K.DT && n < 12 && !this.replaying && !this.over) {
      this.tick();
      this.acc -= K.DT;
      n++;
    }
    if (n === 12) this.acc = 0;
    if (this.over) this.standStill(n);
    this.render(this.acc / K.DT, dtReal);
    this.frames++;
    this.fpsTime += dtReal;
    if (this.fpsTime >= 0.5) {
      this.fps = this.frames / this.fpsTime;
      this.frames = 0;
      this.fpsTime = 0;
    }
    net.pump();
  }

  // a frame after the last step: no time is saved up, and the menus still hear the buttons
  private standStill(steps: number): void {
    this.acc = Math.min(this.acc, K.DT);
    if (steps === 0) this.noteInput(this.input.read(this.mySettings, false, this.world.tick));
  }

  render(alpha: number, dt: number, viewOverride?: View): void {
    if (!this.over || !this.stillShown) this.place(alpha, dt, viewOverride);
    this.stillShown = this.over;
    const B = this.bundle;
    for (const s of this.systems) s.frame?.(this, dt);
    if (this.drawHeld) return; // loading: everything moves into place, nothing is drawn (render/warm.ts)
    B.renderer.info.reset(); // counted per frame here, so the numbers cover every pass of the frame
    if (this.split) this.drawHalves();
    else this.draw(1);
  }
  private draw(share: number): void {
    const B = this.bundle;
    if (!this.postDraw || !this.postDraw(B.renderer, B.scene, B.camera, share)) B.renderer.render(B.scene, B.camera);
  }
  // Two on one keyboard: the same scene drawn twice, each time from behind one player's car into their half of the screen.
  private drawHalves(): void {
    const r = this.bundle.renderer;
    r.getSize(screenSize);
    const w = screenSize.x / 2, h = screenSize.y;
    const half = (x: number): void => {
      r.setViewport(x, 0, w, h);
      r.setScissor(x, 0, w, h);
      this.draw(0.5);
    };
    r.setScissorTest(true);
    half(0);
    this.asSecond(() => {
      for (const s of this.systems) s.secondView?.(this);
      half(w);
    });
    r.setScissorTest(false);
    r.setViewport(0, 0, screenSize.x, h);
  }
  // put the cars, the ball and the camera where they are on this frame
  private place(alpha: number, dt: number, viewOverride?: View): void {
    const B = this.bundle;
    // cars
    for (let i = 0; i < this.world.cars.length; i++) {
      const car = this.world.cars[i];
      const vis = this.visuals[i];
      vis.root.visible = !car.isDemoed && this.showroom?.showCar !== false;
      // (vis.pos and vis.rot are this visual's own, rewritten in place: what reads them reads them in this frame)
      const pos = lerpVTo(vis.prev.pos, vis.cur.pos, alpha, vis.pos);
      const m = poseRotTo(vis.prev.quat, vis.cur.quat, alpha, vis.rot);
      setTurn(vis.root.quaternion, m);
      vis.root.position.set(pos.x * SIM_TO_M, pos.z * SIM_TO_M, pos.y * SIM_TO_M);
      for (let w = 0; w < 4; w++) {
        const wh = car.wheels[w];
        const node = vis.steer[w];
        if (!node) continue;
        if (node.userData.model) {
          // a model's own wheel: keep its place, move it with the suspension, steer and spin it
          const base = node.userData.base as THREE.Vector3;
          let travel = ((wh.suspensionLength - (node.userData.rest as number)) * SIM_TO_M) / (node.userData.modelScaleY as number);
          // In the air the simulated spring hangs at full length, which drops the wheels out of the arches; drawn, they
          // hang a few centimetres at most and ease into that limit (compression is drawn as simulated).
          if (travel > 0) travel = WHEEL_DROOP_M * Math.tanh(travel / WHEEL_DROOP_M);
          node.position.set(base.x, base.y - travel, base.z);
          node.rotation.y = wh.front ? -wh.steerAngle : 0;
          node.rotation.x = (wh.spin * wh.radius * SIM_TO_M) / (node.userData.radius as number);
          continue;
        }
        const c = wh.connection;
        node.position.set(-c.y * SIM_TO_M, (c.z - wh.suspensionLength) * SIM_TO_M, c.x * SIM_TO_M);
        node.rotation.y = wh.front ? -wh.steerAngle : 0;
        const spin = node.userData.spin as THREE.Object3D | undefined;
        if (spin) spin.rotation.x = wh.spin;
      }
    }
    // ball
    const bp = lerpVTo(this.ballPrev.pos, this.ballCur.pos, alpha, this.ballPos);
    B.ball.visible = !this.world.ballGone;
    B.ballShadow.visible = !this.world.ballGone;
    const chaser = this.world.play.chaser;
    const homing = this.world.rules.mode === 'homing'; // Homing Ball: it glows all over in the colour of the team it flies for, white until it is hit (render/ball.ts)
    B.ball.userData.homing = homing;
    B.ball.userData.side = !homing ? null : chaser < 0 ? 0 : chaser === 0 ? -1 : 1;
    B.ball.scale.setScalar(this.world.rules.ballRadius / K.BALL.radius); // as big as this match's rules make it
    B.ball.position.set(bp.x * SIM_TO_M, bp.z * SIM_TO_M, bp.y * SIM_TO_M);
    setTurn(B.ball.quaternion, poseRotTo(this.ballPrev.quat, this.ballCur.quat, alpha, ballRot));
    B.ballShadow.position.set(bp.x * SIM_TO_M, 0.03, bp.y * SIM_TO_M);

    // camera: one, or one for each half
    this.split = this.second !== null && !viewOverride;
    // (with rings to fly through there is no ball: the ball camera looks at the closest ring that is left)
    this.view = this.look(dt, this.run?.lookAt ?? bp, viewOverride);
    if (this.second && this.split) {
      this.swap(this.second);
      this.view = this.look(dt, bp);
      this.swap(this.second);
    }
    this.aim(this.view);
  }
  // where the player's camera is on this frame
  private look(dt: number, bp: V3, viewOverride?: View): View {
    const car = this.player;
    const pv = this.visuals[car.id];
    let n = v3();
    let contacts = 0;
    for (const w of car.wheels) if (w.inContact) { n = add(n, w.contactNormal); contacts++; }
    // demolished: hold the view on the wreck and pull back, then cut behind the car when it returns
    let held: View | undefined;
    if (!viewOverride && car.isDemoed && this.view) {
      this.demoTime += dt;
      const k = Math.min(1, this.demoTime / 0.25);
      const ease = 1 - (1 - k) * (1 - k);
      if (!this.demoFrom) this.demoFrom = { ...this.view, pos: { ...this.view.pos } };
      const f = this.demoFrom;
      const back = 130 * ease;
      held = { pos: { x: f.pos.x - f.forward.x * back, y: f.pos.y - f.forward.y * back, z: Math.max(10, f.pos.z - f.forward.z * back) }, forward: f.forward, up: f.up, fov: f.fov + (120 - f.fov) * ease * 0.5 };
    } else if (this.demoFrom) {
      this.demoFrom = null;
      this.demoTime = 0;
      this.cam.reset();
    }
    return viewOverride ?? this.showroom?.view(dt) ?? held ?? this.cam.update(dt > 0 ? dt : 1 / 60, {
      pos: scale(pv.pos, K.TO_CM), forward: m3Col(pv.rot, 0), right: m3Col(pv.rot, 1), up: m3Col(pv.rot, 2), vel: scale(car.body.vel, K.TO_CM),
      grounded: car.isOnGround && !car.isJumping, contactNormal: contacts ? norm(n) : m3Col(pv.rot, 2), supersonic: car.isSupersonic,
    }, scale(bp, K.TO_CM), this.camSettings(), this.camInput);
  }
  // the one camera everything is drawn with, put at a view
  private aim(view: View): void {
    const cam = this.bundle.camera;
    cam.position.set(view.pos.x * 0.01, view.pos.z * 0.01, view.pos.y * 0.01);
    cam.up.set(view.up.x, view.up.z, view.up.y);
    cam.lookAt(cam.position.x + view.forward.x, cam.position.y + view.forward.z, cam.position.z + view.forward.y);
    const vfov = 2 * Math.atan(Math.tan((view.fov * Math.PI) / 360) * (9 / 16) * (this.split ? HALF_VIEW : 1)) * (180 / Math.PI);
    this.bundle.renderer.getSize(screenSize);
    const aspect = (screenSize.x * (this.split ? 0.5 : 1)) / Math.max(1, screenSize.y);
    if (Math.abs(cam.fov - vfov) > 1e-3 || Math.abs(cam.aspect - aspect) > 1e-4) {
      cam.fov = vfov;
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();

    // when the view ends up outside the glass, the ribs and rail right beside the camera dissolve (render/pitch/stadium.ts)
    {
      const p = view.pos;
      frameNearFade.value = arenaDistance(p.x * K.CM, p.y * K.CM, p.z * K.CM) > 0 ? 0 : 1;
    }
  }
  // the player's camera settings, moved by camAdjust
  private camSettings(): Settings {
    const a = this.camAdjust;
    if (!a.height && !a.distance && !a.angle) return this.settings;
    const c = this.settings.camera;
    return { ...this.settings, camera: { ...c, height: c.height + a.height, distance: c.distance + a.distance, angle: c.angle + a.angle } };
  }
  // Set by the picture's finishing pass (render/post.ts): draws the frame itself and returns true, or false to leave it to the plain draw.
  postDraw: ((renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, share?: number) => boolean) | null = null; // share: of the screen's width
  // also set by it, for the warm-up behind the loading cover (render/warm.ts): build the pass and say what the scene is
  // drawn into (null: the screen), and compile the pass's own steps
  postPrepare: ((renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) => THREE.WebGLRenderTarget | null) | null = null;
  postWarm: ((renderer: THREE.WebGLRenderer) => Promise<void>) | null = null;
  // true while loading: frames move everything into place but draw nothing, so no shader is linked mid-frame
  drawHeld = false;

  // ---- hooks for tests and captures ----
  state(): object {
    const c = this.player;
    const cm = (v: V3): number[] => [v.x * K.TO_CM, v.y * K.TO_CM, v.z * K.TO_CM].map((x) => Math.round(x * 100) / 100);
    return {
      tick: this.world.tick, fps: Math.round(this.fps),
      car: { pos: cm(c.body.pos), vel: cm(c.body.vel), speed: Math.round(len(c.body.vel) * K.TO_CM), onGround: c.isOnGround, boost: c.boost, up: [c.up.x, c.up.y, c.up.z] },
      ball: { pos: cm(this.world.ball.pos), vel: cm(this.world.ball.vel) },
      view: this.view, ballCam: this.ballCam,
      match: { mode: this.match.mode, phase: this.match.phase, score: this.match.score, clock: this.match.clockText() },
    };
  }
  // advance exactly n steps and draw one frame, with no real-time clock
  stepFrames(n: number, frameDt = 1 / 60): void {
    if (this.net !== null && this.net.active) {
      this.onlineFrame(this.net, frameDt);
      return;
    }
    if (this.replaying) {
      this.stepReplay((n * K.DT));
      if (this.replaying) {
        this.render(this.replay.current().t, frameDt, this.replay.view(frameDt, this.match.lastGoal?.scorer ?? 0));
        return;
      }
    }
    for (let i = 0; i < n && !this.over; i++) this.tick();
    this.render(1, frameDt);
  }
}
