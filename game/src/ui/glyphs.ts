// Button symbols drawn in code: the pad's face buttons, shoulders, sticks and small buttons, keyboard keycaps and
// the mouse. `prompt(action)` returns the symbol for whichever device was used last, so every prompt on screen
// can switch the moment the player picks up the other device.

import { type BindAction, type Binds, type PadStyle, keyName } from '../game/binds.ts';

export type Device = 'pad' | 'keys';

export type Action =
  | 'drive' | 'brake' | 'steer' | 'jump' | 'jumpShort' | 'boost' | 'powerslide' | 'ballCam'
  | 'airSteer' | 'airRoll' | 'airRollLeft' | 'airRollRight' | 'dodge' | 'doubleJump'
  | 'look' | 'rearView' | 'pause' | 'resetBall' | 'skip' | 'fullscreen'
  | 'accept' | 'back' | 'navigate' | 'adjust' | 'tabPrev' | 'tabNext' | 'erase' | 'confirm'
  | 'ballFront' | 'ballCar' | 'ballPass' | 'ballPop' | 'ballShot' | 'slowMo' | 'noseUp' | 'turnAir';

let device: Device = 'keys';
export const activeDevice = (): Device => device;
export function setDevice(d: Device): boolean {
  if (d === device) return false;
  device = d;
  return true;
}

const svg = (w: number, body: string, cls = ''): string =>
  `<svg class="g ${cls}" viewBox="0 0 ${w} 32" style="aspect-ratio:${w}/32" aria-hidden="true">${body}</svg>`;

const RING = '<circle cx="16" cy="16" r="13.6" fill="#0b0e16" stroke="#fff" stroke-width="1.9"/>';
const face = (shape: string): string => svg(32, RING + shape, 'g-face');
const STROKE = 'fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"';

const PAD = {
  cross: face(`<path d="M10.6 10.6 21.4 21.4M21.4 10.6 10.6 21.4" ${STROKE}/>`),
  circle: face(`<circle cx="16" cy="16" r="6.3" ${STROKE}/>`),
  square: face(`<rect x="10.2" y="10.2" width="11.6" height="11.6" rx="0.8" ${STROKE}/>`),
  triangle: face(`<path d="M16 8.9 22.9 20.9H9.1Z" ${STROKE}/>`),
  l1: shoulder('L1', false), r1: shoulder('R1', false),
  l2: shoulder('L2', true), r2: shoulder('R2', true),
  ls: stick('L', ''), rs: stick('R', ''),
  lsX: stick('L', 'x'), lsAll: stick('L', 'all'), rsAll: stick('R', 'all'),
  r3: stick('R', 'press'),
  options: '<span class="g g-small">OPTIONS</span>',
  share: '<span class="g g-small">SHARE</span>',
  dpad: dpad('y'), dpadX: dpad('x'),
  dUp: dpad('up'), dDown: dpad('down'), dLeft: dpad('left'), dRight: dpad('right'),
};

function shoulder(label: string, trigger: boolean): string {
  const shape = trigger
    ? '<path d="M5 25.5V14.5C5 8.4 9.9 3.5 16 3.5h8c6.1 0 11 4.9 11 11v11a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3Z" fill="#0b0e16" stroke="#fff" stroke-width="1.9"/>'
    : '<rect x="3" y="7.5" width="34" height="17" rx="6.5" fill="#0b0e16" stroke="#fff" stroke-width="1.9"/>';
  return svg(40, `${shape}<text x="20" y="${trigger ? 22.6 : 21}" text-anchor="middle" font-size="14" font-weight="700" fill="#fff">${label}</text>`, 'g-shoulder');
}

function stick(label: string, mode: '' | 'x' | 'all' | 'press'): string {
  const tri = (x: number, y: number, r: number): string => `<path d="M0-2.3 2.5 1.5H-2.5Z" transform="translate(${x} ${y}) rotate(${r})" fill="#fff"/>`;
  let extra = '';
  let w = 32, cx = 16;
  const small = mode === 'x' || mode === 'all';
  if (small) {
    w = 44;
    cx = 22;
    extra += tri(4.4, 16, -90) + tri(39.6, 16, 90);
  }
  if (mode === 'all') extra += tri(22, 2.3, 0) + tri(22, 29.7, 180);
  const r = small ? 11.6 : 13.6;
  const cap = small ? 8 : mode === 'press' ? 9.6 : 8.8;
  const ring = `<circle cx="${cx}" cy="16" r="${r}" fill="#0b0e16" stroke="#fff" stroke-width="${mode === 'press' ? 3.2 : 1.9}"/>`;
  const capEl = `<circle cx="${cx}" cy="16" r="${cap}" fill="#fff"/>`;
  const txt = `<text x="${cx}" y="${small ? 20.9 : 21}" text-anchor="middle" font-size="14" font-weight="700" fill="#0b0e16">${mode === 'press' ? label + '3' : label}</text>`;
  return svg(w, ring + capEl + txt + extra, 'g-stick');
}

// the d-pad with the arms that matter lit: both vertical ('y'), both horizontal ('x') or one direction
function dpad(mode: 'y' | 'x' | 'up' | 'down' | 'left' | 'right'): string {
  const arm = (r: number, lit: boolean): string =>
    `<path d="M-4.2-13.2h8.4a1.6 1.6 0 0 1 1.6 1.6v6.4L0-1.2-5.8-5.2v-6.4a1.6 1.6 0 0 1 1.6-1.6Z" transform="translate(16 16) rotate(${r})" fill="${lit ? '#fff' : '#0b0e16'}" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/>`;
  const y = mode === 'y', x = mode === 'x';
  return svg(32, arm(0, y || mode === 'up') + arm(180, y || mode === 'down') + arm(90, x || mode === 'right') + arm(270, x || mode === 'left'), 'g-dpad');
}

const key = (label: string, wide = false): string => `<span class="g g-key${wide ? ' wide' : ''}">${label}</span>`;
const arrow = (r: number): string =>
  `<span class="g g-key"><svg viewBox="0 0 16 16" class="g-arrow" aria-hidden="true"><path d="M8 3.2 13 11H3Z" transform="rotate(${r} 8 8)" fill="currentColor"/></svg></span>`;
const mouse = (side: 'left' | 'right'): string => {
  const l = side === 'left';
  return svg(24, `<rect x="3" y="2.5" width="18" height="27" rx="9" fill="#0b0e16" stroke="#fff" stroke-width="1.9"/>
    <path d="${l ? 'M12 3.4V14H3.9v-2.5a8.1 8.1 0 0 1 8.1-8.1Z' : 'M12 3.4V14h8.1v-2.5A8.1 8.1 0 0 0 12 3.4Z'}" fill="#fff"/>
    <path d="M3.5 14h17" stroke="#fff" stroke-width="1.6"/>`, 'g-mouse');
};
const or = '<span class="g-or">/</span>';
const plus = '<span class="g-or">+</span>';

const KEYS: Record<Action, string> = {
  drive: key('W'), brake: key('S'), steer: key('A') + key('D'),
  jump: key('K') + or + mouse('right'), jumpShort: key('K'), boost: key('J') + or + mouse('left'),
  powerslide: key('Shift', true), ballCam: key('Space', true),
  airSteer: key('W') + key('A') + key('S') + key('D'), airRoll: key('Shift', true), airRollLeft: key('Q'), airRollRight: key('E'),
  dodge: key('W') + key('A') + key('S') + key('D') + plus + key('K'), doubleJump: key('K') + key('K'),
  look: arrow(-90) + arrow(90), rearView: key('C'), pause: key('Esc', true), resetBall: key('Backspace', true),
  skip: key('K') + or + mouse('right'), fullscreen: key('F'),
  accept: key('Enter', true), back: key('Esc', true), navigate: arrow(0) + arrow(180), adjust: arrow(-90) + arrow(90),
  tabPrev: key('Q'), tabNext: key('E'), erase: key('Backspace', true), confirm: key('Enter', true),
  ballFront: key('1'), ballCar: key('2'), ballPass: key('3'), ballPop: key('4'), ballShot: key('5'), slowMo: key('G'), noseUp: key('S'), turnAir: key('A') + key('D'),
};

const PADS: Record<Action, string> = {
  drive: PAD.r2, brake: PAD.l2, steer: PAD.lsX, jump: PAD.cross, jumpShort: PAD.cross, boost: PAD.circle,
  powerslide: PAD.square, ballCam: PAD.triangle,
  airSteer: PAD.lsAll, airRoll: PAD.l2, airRollLeft: PAD.l1, airRollRight: PAD.r1,
  dodge: PAD.lsAll + plus + PAD.cross, doubleJump: PAD.cross + PAD.cross,
  look: PAD.rsAll, rearView: PAD.r3, pause: PAD.options, resetBall: PAD.dLeft,
  skip: PAD.cross, fullscreen: '',
  accept: PAD.cross, back: PAD.circle, navigate: PAD.dpad, adjust: PAD.dpadX,
  tabPrev: PAD.l1, tabNext: PAD.r1, erase: PAD.square, confirm: PAD.triangle,
  // free play's ball (no pad button for the shot: L1 and R1 are air roll)
  ballFront: PAD.dDown, ballCar: PAD.dUp, ballPass: PAD.dLeft, ballPop: PAD.dRight, ballShot: '', slowMo: PAD.share, noseUp: stick('L', ''), turnAir: PAD.lsX,
};

// ---- symbols that follow the player's bindings (binds.ts) and the pad's make ----
let binds: Binds | null = null;
let padStyle: PadStyle = 'ps';
export function setBinds(b: Binds): void { binds = b; }
export function setPadStyle(s: PadStyle): boolean {
  if (s === padStyle) return false;
  padStyle = s;
  return true;
}
export const currentPadStyle = (): PadStyle => padStyle;

const xface = (letter: string, colour: string): string =>
  svg(32, `<circle cx="16" cy="16" r="13.6" fill="#0b0e16" stroke="${colour}" stroke-width="1.9"/><text x="16" y="21.4" text-anchor="middle" font-size="15" font-weight="700" fill="${colour}">${letter}</text>`, 'g-face');
const XBOX: Record<number, string> = {
  0: xface('A', '#5ecf5e'), 1: xface('B', '#f0524f'), 2: xface('X', '#4f9df0'), 3: xface('Y', '#f2c43c'),
  4: shoulder('LB', false), 5: shoulder('RB', false), 6: shoulder('LT', true), 7: shoulder('RT', true),
  8: '<span class="g g-small">VIEW</span>', 9: '<span class="g g-small">MENU</span>', 10: stick('L', 'press'), 11: stick('R', 'press'),
};
const PSB: Record<number, string> = {
  0: PAD.cross, 1: PAD.circle, 2: PAD.square, 3: PAD.triangle, 4: PAD.l1, 5: PAD.r1, 6: PAD.l2, 7: PAD.r2,
  8: PAD.share, 9: PAD.options, 10: stick('L', 'press'), 11: PAD.r3,
};
const DPAD: Record<number, string> = { 12: PAD.dUp, 13: PAD.dDown, 14: PAD.dLeft, 15: PAD.dRight };
// one controller button, in the pad's own symbols
export function padButton(i: number, style: PadStyle = padStyle): string {
  return DPAD[i] ?? (style === 'xbox' ? XBOX : PSB)[i] ?? `<span class="g g-small">B${i}</span>`;
}
// one key or mouse button
export function keyCap(code: string): string {
  if (code === 'Mouse0') return mouse('left');
  if (code === 'Mouse2') return mouse('right');
  const n = keyName(code);
  if (code === 'ArrowUp') return arrow(0);
  if (code === 'ArrowDown') return arrow(180);
  if (code === 'ArrowLeft') return arrow(-90);
  if (code === 'ArrowRight') return arrow(90);
  return key(n, n.length > 1);
}
// everything bound to an action on a device ('' when nothing is)
export function bound(a: BindAction, d: Device): string {
  if (!binds) return '';
  return d === 'pad' ? binds.pad[a].map((i) => padButton(i)).join(or) : binds.keys[a].map(keyCap).join(or);
}
const first = (a: BindAction, d: Device): string => {
  if (!binds) return '';
  return d === 'pad' ? (binds.pad[a][0] !== undefined ? padButton(binds.pad[a][0]) : '') : binds.keys[a][0] ? keyCap(binds.keys[a][0]) : '';
};
// game prompts that come from a binding
const FROM_BINDS: Partial<Record<Action, (d: Device) => string>> = {
  drive: (d) => first('forward', d), brake: (d) => first('reverse', d),
  jump: (d) => bound('jump', d), jumpShort: (d) => first('jump', d), skip: (d) => bound('jump', d), boost: (d) => bound('boost', d),
  powerslide: (d) => first('powerslide', d), ballCam: (d) => first('ballCam', d),
  airRoll: (d) => first('airRoll', d), airRollLeft: (d) => first('airRollLeft', d), airRollRight: (d) => first('airRollRight', d),
  doubleJump: (d) => first('jump', d) + first('jump', d), rearView: (d) => first('rearView', d), resetBall: (d) => first('reset', d),
  ballFront: (d) => first('fpFront', d), ballCar: (d) => first('fpCar', d), ballPop: (d) => first('fpPop', d), ballShot: (d) => first('fpShot', d), slowMo: (d) => first('slowMo', d),
};
const FROM_BINDS_KEYS: Partial<Record<Action, () => string>> = {
  steer: () => first('steerLeft', 'keys') + first('steerRight', 'keys'), turnAir: () => first('steerLeft', 'keys') + first('steerRight', 'keys'), noseUp: () => first('pitchUp', 'keys'),
  airSteer: () => first('pitchDown', 'keys') + first('steerLeft', 'keys') + first('pitchUp', 'keys') + first('steerRight', 'keys'),
  dodge: () => first('pitchDown', 'keys') + first('steerLeft', 'keys') + first('pitchUp', 'keys') + first('steerRight', 'keys') + plus + first('jump', 'keys'),
  look: () => first('lookLeft', 'keys') + first('lookRight', 'keys'),
};

// The symbol(s) for an action on the given device (default: the one used last), as HTML.
export function prompt(action: Action, d: Device = device): string {
  if (binds) {
    if (d === 'keys' && FROM_BINDS_KEYS[action]) return FROM_BINDS_KEYS[action]();
    if (d === 'pad' && action === 'dodge') return PAD.lsAll + plus + first('jump', 'pad');
    const f = FROM_BINDS[action];
    if (f) return f(d);
  }
  if (d === 'pad' && padStyle === 'xbox') {
    const x: Partial<Record<Action, string>> = { accept: XBOX[0], back: XBOX[1], erase: XBOX[2], confirm: XBOX[3], tabPrev: XBOX[4], tabNext: XBOX[5], pause: XBOX[9] };
    if (x[action]) return x[action];
  }
  return (d === 'pad' ? PADS : KEYS)[action];
}

// A prompt that keeps itself current: <span data-act="jump"> filled now and again by refreshPrompts().
export function live(action: Action, cls = ''): string {
  return `<span class="gp ${cls}" data-act="${action}">${prompt(action)}</span>`;
}
export function refreshPrompts(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-act]').forEach((el) => {
    const d = el.dataset.dev as Device | undefined;
    el.innerHTML = prompt(el.dataset.act as Action, d ?? device);
  });
}

// ---- small interface icons ----
export const ICON = {
  chevron: '<svg viewBox="0 0 16 16" class="ic" aria-hidden="true"><path d="M10.2 3 5.2 8l5 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg viewBox="0 0 16 16" class="ic" aria-hidden="true"><path d="M3 8.6 6.6 12 13 4.6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // a ball inside viewfinder corners
  ballCam: '<svg viewBox="0 0 32 32" class="ic" aria-hidden="true"><path d="M4 11V7a3 3 0 0 1 3-3h4M21 4h4a3 3 0 0 1 3 3v4M28 21v4a3 3 0 0 1-3 3h-4M11 28H7a3 3 0 0 1-3-3v-4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="16" cy="16" r="5.6" fill="currentColor"/></svg>',
  infinity: '<svg viewBox="0 0 32 16" class="ic" aria-hidden="true"><path d="M16 8c-2.4-3.2-4.4-5-7-5a5 5 0 0 0 0 10c2.6 0 4.6-1.800 7-5Zm0 0c2.400 3.200 4.400 5 7 5a5 5 0 0 0 0-10c-2.600 0-4.600 1.800-7 5Z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/></svg>',
  note: '<svg viewBox="0 0 16 16" class="ic" aria-hidden="true"><path d="M6 12.200V3.400l7-1.400v8.600" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="4.200" cy="12.200" r="2" fill="currentColor"/><circle cx="11.200" cy="10.600" r="2" fill="currentColor"/></svg>',
  next: '<svg viewBox="0 0 16 16" class="ic" aria-hidden="true"><path d="M3 3.200 10 8l-7 4.800Z" fill="currentColor"/><path d="M12.200 3v10" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/></svg>',
};
