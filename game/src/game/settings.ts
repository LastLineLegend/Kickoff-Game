// Player settings. Defaults are blendi's own (reference/blendi-settings.md), except the camera distance: theirs is 270.
import { type Binds, defaultBinds, mergeBinds } from './binds.ts';

export type Settings = {
  camera: {
    fov: number; // horizontal, at 16:9
    distance: number; // cm
    height: number; // cm
    angle: number; // degrees, negative looks down
    stiffness: number; // 0..1
    swivelSpeed: number;
    transitionSpeed: number; // 1..2
    shake: boolean;
    ballCamToggle: boolean;
    invertSwivel: boolean;
  };
  controls: {
    steeringSensitivity: number;
    aerialSensitivity: number;
    deadzone: number;
    dodgeDeadzone: number;
    vibration: boolean;
    levelAssist: boolean; // turn the wheels towards the ground on the way down (leveling.ts)
    oneThumb: boolean; // on a touchscreen, one thumb can press two buttons, and Boost stays on when it slides off (touch.ts)
  };
  audio: { master: number; sfx: number; music: number; crowd: number };
  // resolutionScale: 0.5..1, the share of the display's pixels the game draws (the renderer multiplies its pixel ratio by it)
  // awards: the points pop-ups and the feed at the side, on ('default') or 'off'
  // readout: show how smoothly the game is running (render/readout.ts)
  // quality: 'auto' picks a tier for the PC and draws fewer pixels when frames run slow (render/autoquality.ts);
  // qualityPicked: the player chose a tier themselves (until then a stored 'high' was only the old default)
  video: { quality: 'auto' | 'low' | 'medium' | 'high'; pixelRatioCap: number; resolutionScale: number; awards: 'off' | 'default'; readout: boolean; qualityPicked?: boolean };
  binds: Binds; // rebindable controls (binds.ts)
};

export const defaultSettings = (): Settings => ({
  camera: {
    fov: 110, distance: 320, height: 100, angle: -3, stiffness: 0.5,
    swivelSpeed: 10, transitionSpeed: 1.5, shake: false, ballCamToggle: true, invertSwivel: true,
  },
  controls: { steeringSensitivity: 1.6, aerialSensitivity: 2.34, deadzone: 0.2, dodgeDeadzone: 0.6, vibration: true, levelAssist: false, oneThumb: true },
  audio: { master: 0.8, sfx: 1, music: 0.5, crowd: 0.7 },
  video: { quality: 'auto', pixelRatioCap: 2, resolutionScale: 1, awards: 'default', readout: false },
  binds: defaultBinds(),
});

const KEY = 'carball.settings.v1';

// What Auto learned on this computer (render/autoquality.ts, render/autoctl.ts): the tier, resolution rung and frame
// rate divider the last visit settled on, whether that tier was a step up still to prove, and the tiers it failed on
// lately, all for one graphics chip (another chip, as on a laptop that switches, starts afresh). The next visit starts
// from it, and it moves up as well as down.
export type Tier = 'low' | 'medium' | 'high';
export type AutoState = { gpu: string; tier: Tier; idx: number; divider: number; failed: { tier: Tier; at: number }[]; up: boolean; at: number };
const AUTO_KEY = 'carball.auto.v3';
const OLD_TIER_KEY = 'carball.autoTier'; // what the first Auto kept: one-way, and fooled by a page held back, so dropped
const isTier = (v: unknown): v is Tier => v === 'low' || v === 'medium' || v === 'high';
export function readAutoState(gpu: string): AutoState | null {
  try {
    const o = JSON.parse(localStorage.getItem(AUTO_KEY) ?? 'null');
    if (!o || o.gpu !== gpu || !isTier(o.tier)) return null;
    const failed = Array.isArray(o.failed) ? o.failed.filter((f: { tier?: unknown; at?: unknown }) => f && isTier(f.tier) && Number.isFinite(f.at)) : [];
    return { gpu, tier: o.tier, idx: Number(o.idx) || 0, divider: Number(o.divider) || 1, failed, up: o.up === true, at: Number(o.at) || 0 };
  } catch {
    return null;
  }
}
export function writeAutoState(s: AutoState): void {
  try {
    localStorage.setItem(AUTO_KEY, JSON.stringify(s));
    localStorage.removeItem(OLD_TIER_KEY);
  } catch {
    // storage unavailable
  }
}
// the graphics chip's name, as the browser gives it ('' when it won't)
export function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch {
    return '';
  }
}
// Auto's first tier on a computer: what it learned on an earlier visit with this graphics chip (up or down: see
// render/autoctl.ts), else a guess from the chip's name (software drawing gets 'low', a chip built into the processor
// 'medium', a separate card 'high')
export function guessTier(name: string): Tier {
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) return 'low';
  if (/\barc(\(tm\))? (a\d{3}|b5\d\d|pro [ab]\d\d)/i.test(name)) return 'high'; // Intel's separate cards (A770, B580, Pro B60), not the Arc built into its processors (140V, B390)
  if (/intel|uhd|iris|mali|adreno|powervr|videocore|apple gpu|apple m\d/i.test(name)) return 'medium';
  return 'high';
}
// the tier the scene started on (the cars read it as they load)
export const liveTier: { value: Tier } = { value: 'high' };
export function loadSettings(): Settings {
  const s = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const o = JSON.parse(raw);
      Object.assign(s.camera, o.camera ?? {});
      Object.assign(s.controls, o.controls ?? {});
      Object.assign(s.audio, o.audio ?? {});
      Object.assign(s.video, o.video ?? {});
      if (s.video.awards !== 'off') s.video.awards = 'default'; // an older version also had 'all'
      if (!o.video?.qualityPicked) s.video.quality = 'auto';
      s.binds = mergeBinds(o.binds);
    }
  } catch {
    // storage unavailable: defaults
  }
  return s;
}
export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}
