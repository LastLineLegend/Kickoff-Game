// The controls on a touchscreen: draws the joystick and the buttons over a match and follows each thumb.
// What a touch means is in game/touch.ts; the car gets it through game/input.ts, like a key or a controller's button.
// Nothing here shows until the screen is touched, and a key, a mouse click or a controller hides it again.

import './touchpad.css';
import type { Game } from '../game/game.ts';
import { doubtPads } from '../game/pads.ts';
import { type ButtonId, DRIFT_SIZE, LOW_EDGE, NEUTRAL_CIRCLE, type Spot, TOP_EDGE, type TouchState, type Zone, drive, noTouch, pressedAt, zoneAt } from '../game/touch.ts';

// Where everything is, on a screen 844 wide and 390 high (a phone on its side); other screens scale it.
// left or right: from that side of the screen to the middle of the control. low or top: from the bottom or the top.
type Place = { left?: number; right?: number; low?: number; top?: number; size: number };
const WIDE = 844, HIGH = 390, BIGGEST = 1.5;
const STICK: Place = { left: 129, low: 119, size: 0.833 }; // (size: how many screen dots one of the joystick's own units is)
const BUTTONS: Record<ButtonId, Place & { icon: string; label?: string; under?: boolean }> = {
  ballCam: { left: 56, low: 264, size: 67, label: 'Ball cam', icon: '<circle cx="12" cy="12" r="4.5"/><path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4"/>' },
  boost: { right: 244, low: 90, size: 80, label: 'Boost', under: true, icon: '<path d="M12 2c1 4 6 6.500 6 12a6 6 0 0 1-12 0c0-2.500 1.500-4 2.500-5.500.5 1.500 1 2 1.800 2.500C10.500 8 10.800 5 12 2z"/>' },
  jump: { right: 154, low: 111, size: 86, label: 'Jump', under: true, icon: '<path d="M12 20V5M5 11.500 12 4.500l7 7"/>' },
  rollLeft: { right: 216, low: 168, size: 46, label: 'Left', icon: '<path d="M19 17a8 8 0 1 0-13-7M5 4v6.500h6.500"/>' },
  rollRight: { right: 156, low: 185, size: 46, label: 'Right', icon: '<path d="M5 17a8 8 0 1 1 13-7M19 4v6.500h-6.500"/>' },
  pause: { right: 38, top: 36, size: 44, icon: '<path stroke-width="3.200" d="M8 5v14M16 5v14"/>' },
};
const ROLL_LABEL = { right: 187, low: 229 };
const IDS = Object.keys(BUTTONS) as ButtonId[];

// ---- the joystick's picture, from the same curves the rules use ----
type Flip = 1 | -1;
const curve = (c: typeof TOP_EDGE, f: Flip): string => `C${c[0] * f} ${c[1]} ${c[2] * f} ${c[3]} ${c[4] * f} ${c[5]}`;
const back = (c: typeof TOP_EDGE, f: Flip): string => `C${c[2] * f} ${c[3]} ${c[0] * f} ${c[1]} 0 0`;
const topCap = (f: Flip): string => `C${85 * f}-98 ${62 * f}-105 ${36 * f}-108`; // from the drift side's top to the top of the joystick
const topDown = `C62-105 85-98 ${TOP_EDGE[4]} ${TOP_EDGE[5]}`; // ... and back down on the right
const lowCap = (f: Flip): string => `C${75 * f} 86 ${54 * f} 93 ${32 * f} 95`;
const lowUp = `C54 93 75 86 ${LOW_EDGE[4]} ${LOW_EDGE[5]}`;
const side = (f: Flip): string => `C${97 * f} ${-40 * DRIFT_SIZE} ${93 * f} ${28 * DRIFT_SIZE} ${LOW_EDGE[4] * f} ${LOW_EDGE[5]}`;
const ZONES: [Zone, string][] = [
  ['drive', `M0 0${curve(TOP_EDGE, -1)}${topCap(-1)}Q0-112 36-108${topDown}${back(TOP_EDGE, 1)}Z`],
  ['reverse', `M0 0${curve(LOW_EDGE, -1)}${lowCap(-1)}Q0 98 32 95${lowUp}${back(LOW_EDGE, 1)}Z`],
  ...([[-1, 'Left'], [1, 'Right']] as const).map(([f, n]): [Zone, string] =>
    [`drift${n}`, `M0 0${curve(TOP_EDGE, f)}${side(f)}${back(LOW_EDGE, f)}Z`]),
];
const BOX = [-100, -124, 200, 236]; // the picture's own left, top, width and height

function stickHtml(): string {
  const [x, y, w, h] = BOX;
  return `<div class="tp-stick"><svg viewBox="${x} ${y} ${w} ${h}">
    <mask id="tp-hole" maskUnits="userSpaceOnUse" x="${x}" y="${y}" width="${w}" height="${h}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/><circle r="${NEUTRAL_CIRCLE}" fill="#000"/></mask>
    <g class="tp-zones"><g mask="url(#tp-hole)">${ZONES.map(([z, d]) => `<path class="tp-zone" data-zone="${z}" d="${d}"/>`).join('')}<g class="tp-lines">${ZONES.map(([, d]) => `<path d="${d}"/>`).join('')}</g></g>
      <circle class="tp-mid" r="${NEUTRAL_CIRCLE}"/></g>
    <g class="tp-air"><circle class="tp-ring" r="86"/></g>
    <circle class="tp-thumb" r="24"/>
  </svg></div>`;
}

type Finger = { stick: boolean; x: number; y: number; ids: ButtonId[]; boosting: boolean };

export class TouchPad {
  readonly state: TouchState = noTouch();
  root: HTMLElement;
  private game: Game;
  private ui: HTMLElement;
  private live = false; // a match (or free play) is on the screen, with no menu over it
  private replay = false;
  private fingers = new Map<number, Finger>();
  private fresh = new Map<ButtonId, number>(); // buttons just pressed, and for how many more frames they count as down: a quick tap can start and end between two frames
  private skipFor = 0;
  private wantPause = false;
  private spots: Spot[] = [];
  private stick = { x: 0, y: 0, k: 1 };
  private unit = 1;
  private nodes = new Map<string, Element>();
  private shown = '';

  constructor(game: Game, ui: HTMLElement) {
    this.game = game;
    this.ui = ui;
    const root = document.createElement('div');
    root.className = 'tp';
    root.innerHTML = stickHtml()
      + IDS.map((id) => `<div class="tp-b" data-b="${id}"><svg viewBox="0 0 24 24">${BUTTONS[id].icon}</svg></div>${BUTTONS[id].label ? `<div class="tp-l" data-l="${id}">${BUTTONS[id].label}</div>` : ''}`).join('')
      + '<div class="tp-l big" data-l="roll">Air roll</div>';
    ui.appendChild(root);
    this.root = root;
    for (const n of root.querySelectorAll('[data-b], [data-zone]')) this.nodes.set((n as HTMLElement).dataset.b ?? (n as HTMLElement).dataset.zone ?? '', n);
    game.input.touch = this.state;

    window.addEventListener('pointerdown', (e) => this.down(e), { capture: true });
    window.addEventListener('pointermove', (e) => { if (this.fingers.has(e.pointerId)) this.move(e); else if (e.pointerType === 'touch') this.again(e); }, { capture: true });
    for (const t of ['pointerup', 'pointercancel'] as const) window.addEventListener(t, (e) => this.up(e), { capture: true });
    window.addEventListener('blur', () => this.letGo());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.letGo(); });
    window.addEventListener('resize', () => this.place());
    this.place();
  }

  // True once after the pause button was pressed.
  takePause(): boolean {
    const p = this.wantPause;
    this.wantPause = false;
    return p;
  }

  // ---- where things are ----
  private place(): void {
    const w = window.innerWidth, h = window.innerHeight;
    const u = this.unit = Math.min(w / WIDE, h / HIGH, BIGGEST);
    // the boost meter keeps its own size (ui.css, in rem): on a squarer screen it is wide, and the buttons move over for it
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || h / 72;
    const over = Math.max(0, 21 * rem - 114 * u);
    const at = (p: Omit<Place, 'size'>, move = 0): { x: number; y: number } => ({
      x: p.left !== undefined ? p.left * u : w - (p.right ?? 0) * u - move,
      y: p.top !== undefined ? p.top * u : h - (p.low ?? 0) * u,
    });
    const put = (n: HTMLElement | null, x: number, y: number, ww?: number, hh?: number): void => {
      if (!n) return;
      n.style.left = `${x}px`; n.style.top = `${y}px`;
      if (ww !== undefined) n.style.width = `${ww}px`;
      if (hh !== undefined) n.style.height = `${hh}px`;
    };
    this.ui.style.setProperty('--u', `${u}px`);
    const s = at(STICK), k = STICK.size * u;
    this.stick = { ...s, k };
    put(this.root.querySelector('.tp-stick'), s.x + BOX[0] * k, s.y + BOX[1] * k, BOX[2] * k, BOX[3] * k);
    this.spots = IDS.map((id) => {
      const b = BUTTONS[id], c = at(b, id === 'pause' ? 0 : over), r = (b.size * u) / 2;
      put(this.root.querySelector(`[data-b="${id}"]`), c.x - r, c.y - r, r * 2, r * 2);
      put(this.root.querySelector(`[data-l="${id}"]`), c.x, b.under ? c.y + r + 12 * u : c.y - r - 11 * u);
      return { id, ...c, r };
    });
    const l = at(ROLL_LABEL, over);
    put(this.root.querySelector('[data-l="roll"]'), l.x, l.y - 9 * u);
    this.letGo();
  }

  // ---- thumbs ----
  private get pair(): boolean { return this.game.second !== null && this.game.second !== undefined; }

  private down(e: PointerEvent): void {
    const input = this.game.input;
    if (e.pointerType !== 'touch') { input.usingTouch = false; return; }
    doubtPads();
    input.usingTouch = true;
    input.usingPad = false;
    if (!this.live) return; // (a menu has this touch)
    e.preventDefault(); // no made-up mouse click after it
    const x = e.clientX, y = e.clientY;
    const hit = pressedAt(this.spots, x, y, false, this.unit)[0];
    if (hit === 'pause') { this.wantPause = true; this.letGo(); return; }
    if (this.replay) { this.skipFor = 2; return; } // anywhere on a goal replay: skip it
    if (this.pair) return; // two players share the keyboard: only pause is on the screen
    if (!hit && !this.onStick(x, y)) return;
    const f: Finger = { stick: !hit, x, y, ids: [], boosting: false };
    if (f.stick) this.state.gas = 0; // a new touch has no old gas to keep
    this.fingers.set(e.pointerId, f);
    this.move(e);
  }

  private onStick(x: number, y: number): boolean {
    const s = this.stick, sx = (x - s.x) / s.k, sy = (y - s.y) / s.k;
    return Math.abs(sx) < 104 && sy > -122 && sy < 110 && ![...this.fingers.values()].some((f) => f.stick);
  }
  // a thumb that rested on the joystick through a goal replay has it back as soon as it moves
  private again(e: PointerEvent): void {
    if (!this.live || this.replay || this.pair || !this.game.input.usingTouch || !this.onStick(e.clientX, e.clientY)) return;
    this.fingers.set(e.pointerId, { stick: true, x: 0, y: 0, ids: [], boosting: false });
    this.move(e);
  }

  private move(e: PointerEvent): void {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    f.x = e.clientX; f.y = e.clientY;
    if (f.stick) {
      const s = this.stick, t = this.state;
      t.x = (f.x - s.x) / s.k; t.y = (f.y - s.y) / s.k;
      t.zone = zoneAt(t.x, t.y);
      t.gas = drive(t.zone, t.x, t.y, t.gas).gas;
    } else {
      const one = this.game.settings.controls.oneThumb;
      const was = f.ids;
      f.ids = pressedAt(this.spots, f.x, f.y, one, this.unit).filter((id) => id !== 'pause');
      if (f.ids.includes('boost')) f.boosting = true;
      else if (f.boosting && one) f.ids.push('boost'); // slid off Boost: it stays on until the thumb lifts
      for (const id of f.ids) if (!was.includes(id)) this.fresh.set(id, 2);
      this.hold();
    }
  }

  private up(e: PointerEvent): void {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    this.fingers.delete(e.pointerId);
    if (f.stick) this.restStick(); else this.hold();
  }

  private restStick(): void {
    Object.assign(this.state, { zone: 'neutral', gas: 0, x: 0, y: 0 });
  }
  private hold(): void {
    const h = this.state.held;
    h.clear();
    for (const f of this.fingers.values()) for (const id of f.ids) h.add(id);
    for (const id of this.fresh.keys()) h.add(id);
  }
  private letGo(): void {
    this.fingers.clear();
    this.fresh.clear();
    this.skipFor = 0;
    this.state.skip = false;
    this.restStick();
    this.hold();
  }

  // Once a drawn frame, after the car has had its controls. live: in play, with no menu open.
  frame(live: boolean): void {
    const g = this.game, touch = g.input.usingTouch;
    const replay = live && g.replaying;
    if (live !== this.live || replay !== this.replay || (!touch && this.fingers.size)) this.letGo();
    this.live = live;
    this.replay = replay;
    for (const [id, n] of this.fresh) if (n <= 1) this.fresh.delete(id); else this.fresh.set(id, n - 1);
    this.state.skip = this.skipFor > 0;
    if (this.skipFor > 0) this.skipFor--;
    this.hold();

    const on = live && touch, drives = on && !replay && !this.pair && g.match.phase !== 'warmup';
    const air = drives && !g.player.isOnGround && this.fingers.size > 0;
    const t = this.state;
    const look = [touch, on, drives, air, t.zone, t.x, t.y, g.ballCam, ...t.held].join();
    if (look === this.shown) return;
    this.shown = look;
    this.ui.classList.toggle('dev-touch', touch);
    this.root.classList.toggle('on', on);
    this.root.classList.toggle('drives', drives);
    this.root.classList.toggle('air', air);
    for (const id of IDS) this.nodes.get(id)?.classList.toggle('down', t.held.has(id));
    this.nodes.get('ballCam')?.classList.toggle('lit', g.ballCam);
    for (const [z] of ZONES) this.nodes.get(z)?.classList.toggle('down', t.zone === z);
    const far = Math.max(1, Math.hypot(t.x, t.y) / (air ? 80 : 95)); // the knob stays on the joystick;
    this.root.querySelector('.tp-thumb')?.setAttribute('transform', `translate(${t.x / far} ${t.y / far})`);
  }
}
