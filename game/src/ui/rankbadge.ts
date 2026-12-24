// The rank badges: a car's wheel for each rank, with one spoke more every time. Drawn here as line art (SVG), so there
// are no picture files. To recolour a rank, change its line in PAINT.

import { RANKS } from '../game/rank.ts';

// light, middle and dark of the metal, and the glow round it ('' for none), lowest rank first
const PAINT: readonly (readonly [string, string, string, string])[] = [
  ['#e59a68', '#a94f27', '#4a1d0d', ''],
  ['#b9c5d6', '#66758c', '#252d3b', ''],
  ['#ffffff', '#b9c8da', '#4c5a6e', ''],
  ['#8fb4ff', '#2a5bd0', '#0c1f57', ''],
  ['#ffd08a', '#f2601c', '#6b1605', '#ff6a1f'],
  ['#d2ffe9', '#1fd890', '#064a38', '#2bffae'],
  ['#fff3c4', '#c65cf0', '#3a0f73', '#d98bff'],
];
const INK = '#0b0e16';
const at = (r: number, deg: number): string => { const a = ((deg - 90) * Math.PI) / 180; return `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`; };

export function rankBadge(index: number): string {
  const i = Math.min(PAINT.length - 1, Math.max(0, index));
  const [light, middle, dark, glow] = PAINT[i];
  const spokes = i + 3;
  const w = spokes > 7 ? 5.2 : spokes > 5 ? 6.4 : 8; // half a spoke's width
  const fade = (id: string, up: boolean): string => `<linearGradient id="${id}" x1="0" x2="0" y1="${up ? 1 : 0}" y2="${up ? 0 : 1}"><stop offset="0" stop-color="${light}"/><stop offset=".5" stop-color="${middle}"/><stop offset="1" stop-color="${dark}"/></linearGradient>`;
  const down = `url(#rk${i})`, up = `url(#rku${i})`;
  let tread = '', arms = '';
  for (let d = 0; d < 360; d += 10) tread += `M${at(49.5, d)}L${at(54, d + 3)}`;
  for (let k = 0; k < spokes; k++) {
    arms += `<g transform="rotate(${((k * 360) / spokes).toFixed(2)})"><path d="M${-w * 0.75} -8L${-w} -39H${w}L${w * 0.75} -8Z" fill="${down}" stroke="${INK}" stroke-width="1.4"/>`
      + `<path d="M0 -14V-35" stroke="${dark}" stroke-width="${(w * 0.45).toFixed(1)}" stroke-linecap="round" opacity=".8"/></g>`;
  }
  return `<svg class="rk" viewBox="-60 -60 120 120" role="img" aria-label="${RANKS[i]}"${glow ? ` style="filter:drop-shadow(0 0 0.4rem ${glow}aa)"` : ''}><defs>${fade(`rk${i}`, false)}${fade(`rku${i}`, true)}</defs>`
    + `<circle r="54" fill="${INK}" stroke="#2a3040" stroke-width="2"/><path d="${tread}" stroke="#343c4e" stroke-width="2.2"/>`
    + `<circle r="43" fill="${dark}" opacity=".55"/><circle r="42" fill="none" stroke="${down}" stroke-width="7"/><circle r="38.2" fill="none" stroke="${up}" stroke-width="1.6"/>${arms}`
    + `<circle r="13" fill="${up}" stroke="${INK}" stroke-width="1.6"/><circle r="8" fill="${down}"/>${i === PAINT.length - 1 ? '<path d="M0 -8L2 -2 8 0 2 2 0 8-2 2-8 0-2-2Z" fill="#fff"/>' : ''}</svg>`;
}
