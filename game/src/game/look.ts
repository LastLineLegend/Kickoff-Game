// How a player looks to everyone else: a banner background, a logo, a title and a car. A look is only four short ids
// from the lists below, never typed text or a picture, so nothing rude can get in. It is kept on this device only.
// The server reads this file too (to check looks), so nothing here may touch the page when the file loads.
//
// To add a title: add a line to TITLES. To add a logo: add it here and draw it in ui/banner.ts. The id is what gets
// saved, so change a label whenever you like but leave the ids of old ones alone.

export type StyleId = 'pop' | 'trails' | 'retro';
type Entry = { readonly id: string; readonly label: string };

// each banner background belongs to one style, and the style also decides the player's name tag
export const STYLES: readonly { readonly id: StyleId; readonly label: string }[] = [
  { id: 'pop', label: 'Sticker pop' }, { id: 'trails', label: 'Light trails' }, { id: 'retro', label: 'Retro racer' },
];
export const BANNERS: readonly (Entry & { readonly style: StyleId })[] = [
  { id: 'pop-dots', label: 'Pink dots', style: 'pop' },
  { id: 'pop-burst', label: 'Teal burst', style: 'pop' },
  { id: 'pop-splat', label: 'Paint splat', style: 'pop' },
  { id: 'pop-lime', label: 'Lime dots', style: 'pop' },
  { id: 'trails-neon', label: 'Neon road', style: 'trails' },
  { id: 'trails-city', label: 'Night city', style: 'trails' },
  { id: 'trails-aurora', label: 'Aurora', style: 'trails' },
  { id: 'trails-ember', label: 'Ember road', style: 'trails' },
  { id: 'retro-sun', label: 'Sunset', style: 'retro' },
  { id: 'retro-pass', label: 'Mountains', style: 'retro' },
  { id: 'retro-flag', label: 'Checkers', style: 'retro' },
  { id: 'retro-dusk', label: 'Dusk', style: 'retro' },
];
export const LOGOS: readonly Entry[] = [
  { id: 'bolt', label: 'Bolt' }, { id: 'comet', label: 'Comet' }, { id: 'gear', label: 'Gear' },
  { id: 'fin', label: 'Shark fin' }, { id: 'cactus', label: 'Cactus' }, { id: 'owl', label: 'Owl' },
];
export const TITLES: readonly Entry[] = [
  { id: 'full-tank', label: 'Full tank' }, { id: 'night-shift', label: 'Night shift' }, { id: 'long-way-round', label: 'Long way round' },
  { id: 'cone-magnet', label: 'Cone magnet' }, { id: 'grass-stains', label: 'Grass stains' }, { id: 'wrong-goal', label: 'Wrong goal' },
  { id: 'ceiling-fan', label: 'Ceiling fan' }, { id: 'lost-my-keys', label: 'Lost my keys' }, { id: 'no-brakes', label: 'No brakes' },
  { id: 'warming-up', label: 'Still warming up' }, { id: 'snack-break', label: 'Snack break' }, { id: 'student-driver', label: 'Student driver' },
];
// the cars that have banner pictures (public/banners/<id>-blue.webp and -orange.webp)
export const LOOK_CARS: readonly string[] = ['box-hatch', 'cartoon-sports', 'rally-hatch', 'cartoon-suv', 'toon-muscle', 'offroad', 'wedge'];

export type Look = { banner: string; logo: string; title: string; car: string };
export const DEFAULT_LOOK: Readonly<Look> = { banner: 'pop-dots', logo: 'bolt', title: 'full-tank', car: 'box-hatch' };

const known = (list: readonly Entry[], v: unknown, other: string): string => list.find((e) => e.id === v)?.id ?? other;
// A look that is safe to use, whatever was handed in: anything not in the lists becomes the default.
export function checkLook(v: unknown): Look {
  const o = (v !== null && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    banner: known(BANNERS, o.banner, DEFAULT_LOOK.banner),
    logo: known(LOGOS, o.logo, DEFAULT_LOOK.logo),
    title: known(TITLES, o.title, DEFAULT_LOOK.title),
    car: LOOK_CARS.includes(o.car as string) ? o.car as string : DEFAULT_LOOK.car,
  };
}
export const styleOf = (look: Look): StyleId => BANNERS.find((b) => b.id === look.banner)?.style ?? 'pop';
export const titleText = (look: Look): string => TITLES.find((t) => t.id === look.title)?.label ?? '';

// The computer's cars each have a look of their own, always the same one for the same car.
export const botLook = (car: number): Look => ({
  banner: BANNERS[(car * 5 + 1) % BANNERS.length].id, logo: LOGOS[(car + 1) % LOGOS.length].id,
  title: TITLES[(car * 5 + 3) % TITLES.length].id, car: 'box-hatch',
});

// ---- saving, on this device only ----
const KEY = 'kickoff.look.1';
let kept: Look | null = null; // for a browser that stores nothing: at least until the page closes
export function myLook(car?: string): Look {
  let look = kept;
  if (!look) {
    try { look = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Look | null; } catch { /* nothing readable saved */ }
  }
  return checkLook({ ...look, ...(car ? { car } : {}) });
}
// Has this player picked a look yet? (The welcome screen shows until they have.)
export function hasLook(): boolean {
  try { return kept !== null || localStorage.getItem(KEY) !== null; } catch { return kept !== null; }
}
export function saveLook(look: Look): void {
  kept = checkLook(look);
  try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* private window: kept above */ }
}
