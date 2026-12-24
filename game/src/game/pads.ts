// Which controller is in hand, and which of its buttons and sticks can be believed.
// A flight joystick that stays plugged in can have a throttle that rests at one end or a switch that is always on. Read
// as a pad, that looks like someone pressing it for ever, and the keyboard and mouse never got a turn. So a button or
// an axis counts only once it has been seen at rest (let go, or near its middle). A key or a click also makes such a device prove itself again. The input code (input.ts) and the menus
// (ui/nav.ts) both read the pad through here.

const REST = 0.25; // an axis this close to its middle is at rest

export type PadView = {
  pad: Gamepad;
  pressed: (i: number) => boolean;
  value: (i: number) => number; // 0 to 1, for the triggers
  axis: (i: number) => number;
};

type Seen = { id: string; buttons: boolean[]; axes: boolean[]; moved: boolean[] };
const seen = new Map<number, Seen>();
let chosen = -1;

const standard = (p: Gamepad): boolean => p.mapping === 'standard';

function look(p: Gamepad, at: number): PadView {
  let s = seen.get(at);
  if (!s || s.id !== p.id) seen.set(at, s = { id: p.id, buttons: [], axes: [], moved: [] });
  p.buttons.forEach((b, i) => {
    // (browsers show a controller at its first button press, and that press counts: only its triggers have to prove themselves)
    if ((!b.pressed && !((b.value ?? 0) > 0.1)) || (standard(p) && i !== 6 && i !== 7)) s.buttons[i] = true;
  });
  p.axes.forEach((v, i) => {
    if (Math.abs(v) > REST) s.moved[i] = true;
    // (an unknown device can say exactly 0 for everything before its first real report: that isn't proof of rest)
    else if (standard(p) || v !== 0 || s.moved[i]) s.axes[i] = true;
  });
  return {
    pad: p,
    pressed: (i) => !!s.buttons[i] && !!p.buttons[i]?.pressed,
    value: (i) => (s.buttons[i] ? p.buttons[i]?.value ?? 0 : 0),
    axis: (i) => (s.axes[i] ? p.axes[i] ?? 0 : 0),
  };
}

// The pad in hand: the last one with a button pressed, so a joystick lying on the desk can't hide a real controller.
export function currentPad(): PadView | null {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const views = new Map<number, PadView>();
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (p?.connected) views.set(i, look(p, i));
    else seen.delete(i);
  }
  const busy = (v: PadView | undefined): boolean => !!v && v.pad.buttons.some((_, i) => v.pressed(i));
  if (!views.has(chosen)) {
    chosen = -1;
    for (const [i, v] of views) if (chosen < 0 || (standard(v.pad) && !standard(views.get(chosen)!.pad))) chosen = i;
  }
  if (!busy(views.get(chosen))) for (const [i, v] of views) if (busy(v)) { chosen = i; break; }
  return views.get(chosen) ?? null;
}

// The keyboard or mouse was used: whatever an unknown device is holding right now has to be let go before it counts again.
export function doubtPads(): void {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i], s = seen.get(i);
    if (!p || !s || standard(p)) continue;
    p.buttons.forEach((b, j) => { if (b.pressed) s.buttons[j] = false; });
    p.axes.forEach((v, j) => { if (Math.abs(v) > REST) s.axes[j] = false; });
  }
}
