// The phone controls' rules: which part of the joystick a thumb is on and what the car does there, and which buttons a
// thumb presses. No drawing here (ui/touchpad.ts draws the controls and follows the thumbs), so tests/touch.test.ts can
// try every rule without a phone.
//
// The joystick, as its designer drew it. Its middle is 0, 0; x grows to the right and y grows downwards.
//
//      drive left | drive | drive right
//      drift left (  circle  ) drift right
//    reverse left | reverse | reverse right

// ---- numbers to change ----
export const NEUTRAL_CIRCLE = 27; // how big the circle in the middle is, where nothing is pressed. The joystick is about 90 wide on each side
const AIR_FULL = 78; // in the air: how far from the middle the thumb is when the car tilts as hard as it can
const AIR_REST = 0.12; // ... and the share of that around the middle that does nothing
const THUMB_REACH = 12; // the one-thumb setting: how far past a button's edge a thumb still presses it

export type Zone = 'neutral' | 'driveLeft' | 'drive' | 'driveRight' | 'reverseLeft' | 'reverse' | 'reverseRight' | 'driftLeft' | 'driftRight';

// What the joystick asks of the car on the ground. gas: 1 forwards, -1 reverse, 0 neither. steer: -1 left, 1 right.
export type Drive = { gas: number; steer: number; drift: boolean };

export function drive(zone: Zone, gas: number): Drive {
  let steer = 0;
  let drift = false;

  if (zone === 'drive') { gas = 1; }
  else if (zone === 'driveLeft') { gas = 1; steer = -1; }
  else if (zone === 'driveRight') { gas = 1; steer = 1; }
  else if (zone === 'reverse') { gas = -1; }
  else if (zone === 'reverseLeft') { gas = -1; steer = -1; }
  else if (zone === 'reverseRight') { gas = -1; steer = 1; }
  // the drift sides have no gas of their own, so gas keeps its old value: forwards after driving, reverse after reversing
  else if (zone === 'driftLeft') { steer = -1; drift = true; }
  else if (zone === 'driftRight') { steer = 1; drift = true; }
  else { gas = 0; } // the circle: nothing is pressed

  if (drift && gas === 0) gas = 1; // straight from the circle, or the first touch: there is no old gas to keep, so drive
  return { gas, steer, drift };
}

// ---- the joystick's shape (ui/touchpad.ts draws these same curves) ----
// The edge between the driving part and a drift side, and between a drift side and the reversing part: two curves out
// from the middle, each given by its end and the two points that bend it.
type Curve = readonly [number, number, number, number, number, number];
export const TOP_EDGE: Curve = [26, -12, 85, -34, 85, -74];
export const LOW_EDGE: Curve = [24, 8, 75, 26, 75, 62];
export const TOP_SPLIT = [36, -108] as const; // the line between drive and drive right ends here
export const LOW_SPLIT = [32, 95] as const;

// how far down a curve is, x to the side of the middle (straight on past its end)
function edgeAt([x1, y1, x2, y2, x3, y3]: Curve, x: number): number {
  if (x >= x3) return (y3 / x3) * x;
  let lo = 0, hi = 1;
  const at = (t: number, a: number, b: number, c: number): number => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3 * c;
  for (let i = 0; i < 20; i++) { const t = (lo + hi) / 2; if (at(t, x1, x2, x3) < x) lo = t; else hi = t; }
  return at(lo, y1, y2, y3);
}

export function zoneAt(x: number, y: number): Zone {
  if (Math.hypot(x, y) < NEUTRAL_CIRCLE) return 'neutral';
  const right = x > 0, side = Math.abs(x);
  if (y < edgeAt(TOP_EDGE, side)) {
    if (side < (-y * TOP_SPLIT[0]) / -TOP_SPLIT[1]) return 'drive';
    return right ? 'driveRight' : 'driveLeft';
  }
  if (y > edgeAt(LOW_EDGE, side)) {
    if (side < (y * LOW_SPLIT[0]) / LOW_SPLIT[1]) return 'reverse';
    return right ? 'reverseRight' : 'reverseLeft';
  }
  return right ? 'driftRight' : 'driftLeft';
}

// In the air it is a smooth joystick: the further from the middle, the harder the car tilts, up to 1 each way.
export function tilt(x: number, y: number): { x: number; y: number } {
  const d = Math.hypot(x, y) / AIR_FULL;
  if (d <= AIR_REST) return { x: 0, y: 0 };
  const hard = Math.min(1, (d - AIR_REST) / (1 - AIR_REST));
  return { x: (x / (d * AIR_FULL)) * hard, y: (y / (d * AIR_FULL)) * hard };
}

// ---- the buttons ----
export type ButtonId = 'ballCam' | 'boost' | 'jump' | 'rollLeft' | 'rollRight' | 'pause';
export type Spot = { id: ButtonId; x: number; y: number; r: number }; // a button's middle and how far it reaches

// Which buttons a thumb at x, y presses. With the one-thumb setting on, a thumb between two buttons presses both. Off, it
// is always one button: the nearest.
export function pressedAt(spots: readonly Spot[], x: number, y: number, oneThumb: boolean, scale = 1): ButtonId[] {
  const near = spots
    .map((s) => ({ id: s.id, gap: Math.hypot(x - s.x, y - s.y) - s.r }))
    .filter((s) => s.gap < THUMB_REACH * scale)
    .sort((a, b) => a.gap - b.gap);
  if (!near.length) return [];
  // (pause is never pressed along with something else)
  if (!oneThumb || near[0].id === 'pause') return [near[0].id];
  return near.filter((s) => s.id !== 'pause').map((s) => s.id);
}

// What the thumbs ask for right now; input.ts reads it like a third kind of controller, beside the keys and the pad.
export type TouchState = {
  zone: Zone; gas: number; // the joystick on the ground, and the gas it had last
  x: number; y: number; // the thumb on the joystick, from its middle (both 0 when no thumb is on it)
  held: Set<ButtonId>;
  skip: boolean; // a tap on a goal replay
};
export const noTouch = (): TouchState => ({ zone: 'neutral', gas: 0, x: 0, y: 0, held: new Set(), skip: false });
