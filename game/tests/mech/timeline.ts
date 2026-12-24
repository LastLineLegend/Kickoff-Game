// Key timelines as written next to the reference captures (reference/capture/night/*.txt): "800:k+;900:k-".
// Keys: ctrl drive, shift boost, alt powerslide / free air roll, k jump, w/s pitch (s = nose up), a/d steer and yaw,
// q/e air roll left/right. In the night captures s also drove backwards and w did nothing (t_pitch_w).
import type { Controls } from '../../src/sim/car.ts';

export type Timeline = { t: number; key: string; down: boolean }[];

export function parseTimeline(s: string): Timeline {
  return s.split(';').filter(Boolean).map((e) => {
    const [t, k] = e.split(':');
    return { t: Number(t), key: k.slice(0, -1), down: k.endsWith('+') };
  }).sort((a, b) => a.t - b.t);
}

// altPitch: alt is air pitch nose-down (how the reference was bound for the r_*_alt and t_pitch_alt captures) and
// powerslide on the ground, instead of free air roll.
export function keysToControls(tl: Timeline, ms: number, inAir: boolean, altPitch = false): Controls {
  const held = new Set<string>();
  for (const e of tl) {
    if (e.t > ms) break;
    if (e.down) held.add(e.key);
    else held.delete(e.key);
  }
  const h = (k: string): boolean => held.has(k);
  const x = (h('d') ? 1 : 0) - (h('a') ? 1 : 0);
  const c: Controls = {
    throttle: (h('ctrl') ? 1 : 0) - (h('s') ? 1 : 0), steer: x, pitch: (h('s') ? 1 : 0) - (h('w') ? 1 : 0), yaw: x,
    roll: (h('e') ? 1 : 0) - (h('q') ? 1 : 0), jump: h('k'), boost: h('shift'), handbrake: h('alt'),
  };
  if (altPitch) {
    if (h('alt')) c.pitch = -1;
    if (inAir) c.handbrake = false;
  } else if (h('alt') && inAir) {
    c.roll = x;
    c.yaw = 0;
  }
  return c;
}
