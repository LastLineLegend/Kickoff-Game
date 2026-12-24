// Short entrance motions. Turned off under the test harness (?manual) so captures are never mid-fade.
export const motion = { on: true };
export function animate(el: Element | null | undefined, frames: Keyframe[], opts: KeyframeAnimationOptions): void {
  if (!motion.on || !el) return;
  el.animate(frames, opts);
}

// Motion driven by the frame loop's own dt (so it also runs, step by step, under ?manual).
export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const easeOut = (k: number): number => 1 - (1 - k) * (1 - k) * (1 - k);
// v moves towards t, covering most of the distance in about 3 / rate seconds, and lands exactly
export const approach = (v: number, t: number, dt: number, rate: number): number => {
  const d = t - v;
  return Math.abs(d) < 0.004 ? t : v + d * (1 - Math.exp(-dt * rate));
};

// One inline style property of one node, written only when its value changes.
export class Style {
  private last = '';
  private node: HTMLElement;
  private prop: 'transform' | 'opacity';
  constructor(node: HTMLElement, prop: 'transform' | 'opacity') {
    this.node = node;
    this.prop = prop;
  }
  set(v: string): void {
    if (v === this.last) return;
    this.last = v;
    this.node.style[this.prop] = v;
  }
}
