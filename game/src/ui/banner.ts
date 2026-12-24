// Player banners: background, logo, name, title and a picture of the car. All of it is drawn here in code except the
// car pictures (public/banners). A banner is plain markup that never changes once shown, so it costs nothing per frame.
// Its size comes from the font size of whatever holds it: 1em is a hundredth of the banner's width (banner.css).

import './banner.css';
import { type Look, styleOf, titleText } from '../game/look.ts';

const LOGO: Record<string, string> = {
  bolt: '<path d="M58 4 18 56h26l-6 40 44-56H54z"/>',
  comet: '<circle cx="66" cy="66" r="24"/><path d="M4 8 60 36 38 58zM34 4l40 30-10 2zM6 38l28 38 4-12z"/>',
  gear: '<path fill-rule="evenodd" d="M42 4h16l3 13 9 4 12-7 11 11-7 12 4 9 6 3v16l-13 3-4 9 7 12-11 11-12-7-9 4-3 10H42l-3-10-9-4-12 7L7 89l7-12-4-9-7-3V49l7-3 4-9-7-12L18 14l12 7 9-4zM50 34a17 17 0 1 0 .1 0z"/>',
  fin: '<path d="M12 70C26 30 52 10 84 6 70 26 72 50 82 70z"/><path d="M4 80q12-9 23 0t23 0 23 0 23 0v12q-12 9-23 0t-23 0-23 0-23 0z"/>',
  cactus: '<path d="M40 96V66H28Q12 66 12 50V34a7 7 0 0 1 14 0v14q0 4 4 4h10V16a11 11 0 0 1 22 0v26h8q4 0 4-4V26a7 7 0 0 1 14 0v14q0 16-16 16H62v40z"/>',
  owl: '<path fill-rule="evenodd" d="M10 6 34 18h32L90 6v50Q90 94 50 96 10 94 10 56zM32 34a15 15 0 1 0 .1 0zM68 34a15 15 0 1 0 .1 0zM50 58l-8 10 8 12 8-12z"/><circle cx="32" cy="49" r="6"/><circle cx="68" cy="49" r="6"/>',
};

// ---- backgrounds, 1000 x 270 ----
const W = 1000, H = 270;
const rect = (fill: string): string => `<rect width="${W}" height="${H}" fill="${fill}"/>`;
let grads = 0;
// a gradient: its definition, and the fill that uses it
const grad = (stops: [number, string, number?][], down = false): [string, string] => {
  const id = `g${grads++}`;
  return [`<linearGradient id="${id}" x2="${down ? 0 : 1}" y2="${down ? 1 : 0}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient>`, `url(#${id})`];
};
// "random" numbers that come out the same every time, so a background always looks the same
const dice = (seed: number) => (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

function dots(a: string, b: string, c: string): string {
  let s = `${rect(a)}<path d="M560 0H1000V270H440z" fill="${b}"/>`;
  for (let y = 0; y < 12; y++) for (let x = 0; x < 46; x++) {
    const r = ((x - 14) / 32) * 11; // the dots grow to the right
    if (r > 0.8) s += `<circle cx="${x * 22 + (y % 2) * 11}" cy="${y * 24 + 3}" r="${r.toFixed(1)}" fill="${c}"/>`;
  }
  return s;
}
function burst(a: string, b: string): string {
  let s = rect(a);
  const at = (i: number): string => { const t = (i / 26) * Math.PI * 2; return `${(740 + 1200 * Math.cos(t)).toFixed(0)} ${(150 + 1200 * Math.sin(t)).toFixed(0)}`; };
  for (let i = 0; i < 26; i += 2) s += `<path d="M740 150L${at(i)}L${at(i + 1)}z" fill="${b}"/>`;
  return s;
}
function splat(a: string, b: string, c: string): string {
  const r = dice(21);
  let s = rect(a);
  for (let i = 0; i < 9; i++) {
    const x = r() * W, y = r() * H, big = 30 + r() * 60, fill = i % 2 ? b : c;
    s += `<circle cx="${x}" cy="${y}" r="${big}" fill="${fill}"/>`;
    for (let k = 0; k < 9; k++) {
      const t = r() * 6.28, d = big * (1 + r() * 0.7);
      s += `<circle cx="${x + Math.cos(t) * d}" cy="${y + Math.sin(t) * d}" r="${4 + r() * 15}" fill="${fill}"/>`;
    }
  }
  return s;
}
function road(colors: string[]): string {
  const r = dice(11);
  const [def, fill] = grad([[0, '#070a18'], [0.6, '#141b3f'], [1, '#25184a']]);
  let s = def + rect(fill);
  for (let i = 0; i < 34; i++) {
    const [d, f] = grad([[0, colors[i % colors.length], 0], [0.55, colors[i % colors.length], 0.9], [1, '#fff', 0.95]]);
    const y = 290 - i * 4 - r() * 30, wide = 1 + r() * 5, end = 20 + i * 7 + r() * 20;
    s += `${d}<path d="M-40 ${y} C380 ${y - 6} 640 ${y - 40} 1040 ${end}" fill="none" stroke="${f}" stroke-width="${wide}" opacity="${0.3 + r() * 0.6}"/>`;
  }
  return s;
}
function city(): string {
  const r = dice(5);
  const [def, fill] = grad([[0, '#0a0d22'], [0.6, '#3b1b5c'], [1, '#d4467a']], true);
  let s = def + rect(fill);
  for (let row = 0; row < 2; row++) for (let x = -10; x < W;) {
    const w = 38 + r() * 60, h = 60 + r() * (row ? 90 : 170);
    s += `<rect x="${x}" y="${H - h}" width="${w}" height="${h}" fill="${row ? '#0b0a1c' : '#1e1440'}"/>`;
    for (let a = x + 7; a < x + w - 9; a += 13) for (let b = H + 8 - h; b < H - 8; b += 17) {
      if (r() > 0.55) s += `<rect x="${a}" y="${b}" width="6" height="8" fill="${r() > 0.5 ? '#ffd27a' : '#7fe9ff'}" opacity="${a < 560 ? 0.16 : 0.75}"/>`; // dim behind the name
    }
    x += w + 3;
  }
  return s;
}
function aurora(): string {
  const r = dice(3);
  const [def, fill] = grad([[0, '#04121c'], [1, '#0c3440']], true);
  let s = def + rect(fill);
  for (let i = 0; i < 60; i++) s += `<circle cx="${r() * W}" cy="${r() * 170}" r="${0.8 + r() * 1.6}" fill="#fff" opacity=".8"/>`;
  ['#3dffb0', '#35c8ff', '#9b6bff'].forEach((c, i) => {
    const [d, f] = grad([[0, c, 0], [0.7, c, 0.6], [1, c, 0]], true);
    s += `${d}<path d="M-20 ${20 + i * 20}C250 ${-40 + i * 30} 420 ${120 + i * 10} 1020 ${i * 25 - 10}V${170 + i * 12}C700 260 300 ${90 + i * 20} -20 ${210 + i * 8}z" fill="${f}"/>`;
  });
  return `${s}<path d="M0 270V215L120 168 220 214 360 150 520 226 660 172 800 222 910 170 1000 210V270z" fill="#03101a"/>`;
}
function sunset(sky: string, sun: string, bands: string[]): string {
  return `${rect(sky)}<circle cx="730" cy="190" r="150" fill="${sun}"/>${bands.map((c, i) => {
    const l = 174 + i * 24, r = 134 + i * 24;
    return `<path d="M0 ${l}H420C560 ${l} 600 ${r} 740 ${r}H1000" fill="none" stroke="${c}" stroke-width="24.5"/>`;
  }).join('')}`;
}
const mountains = (): string => `${rect('#e08a3c')}<circle cx="640" cy="96" r="62" fill="#f3e6c8"/><path d="M0 200L190 70 330 170 520 50 700 180 860 80 1000 170V270H0z" fill="#a8402c"/><path d="M0 230L240 140 420 220 640 130 1000 230V270H0z" fill="#5b2a35"/><path d="M0 270Q500 200 1000 262V270z" fill="#2b2430"/>`;
function checkers(): string {
  let s = rect('#8f2230');
  for (let y = 0; y < 6; y++) for (let x = 0; x < 12; x++) s += `<path d="M${600 + x * 46 - y * 14} ${y * 46}h46l-14 46h-46z" fill="${(x + y) % 2 ? '#2b2430' : '#f3e6c8'}"/>`;
  return s;
}
const BACK: Record<string, () => string> = {
  'pop-dots': () => dots('#ff3f7f', '#ffb81f', '#ff7a3c'),
  'pop-burst': () => burst('#18b7a6', '#0f9488'),
  'pop-splat': () => splat('#6a3df0', '#ff5fb0', '#ffe14a'),
  'pop-lime': () => dots('#5fae1c', '#25b85c', '#c8f23c'),
  'trails-neon': () => road(['#25d7ff', '#ff4fa3', '#7a6bff']),
  'trails-city': city,
  'trails-aurora': aurora,
  'trails-ember': () => road(['#ffb02e', '#ff5a2e', '#ffe08a']),
  'retro-sun': () => sunset('#1f4a56', '#f2b33d', ['#c8452d', '#e5732e', '#f2b33d', '#f3e6c8']),
  'retro-pass': mountains,
  'retro-flag': checkers,
  'retro-dusk': () => sunset('#3a2350', '#e5732e', ['#8f2f5c', '#c8452d', '#e5732e', '#f2b33d']),
};
// each background is made the first time it is needed, as a picture the browser draws once and keeps
const made = new Map<string, string>();
function background(id: string): string {
  let url = made.get(id);
  if (!url) {
    url = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${(BACK[id] ?? BACK['pop-dots'])()}</svg>`)}`;
    made.set(id, url);
  }
  return url;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
export const logoHtml = (id: string): string => `<i class="pb-logo"><svg viewBox="0 0 100 100" fill="currentColor">${LOGO[id] ?? LOGO.bolt}</svg></i>`;

// team 0 is blue, 1 is orange. car: false leaves the car out (Fantasy mode has none).
export function bannerHtml(look: Look, name: string, team: number, car = true): string {
  const side = team === 1 ? 'orange' : 'blue';
  // a long name is set smaller, so it stays clear of the car
  const small = Math.min(1, 9 / Math.max(1, name.length));
  return `<div class="pb pb-${styleOf(look)} pb-${side}"><img class="pb-bg" src="${background(look.banner)}" alt="">${car ? `<img class="pb-car" src="./banners/${look.car}-${side}.webp" alt="">` : ''}<i class="pb-team"></i>${logoHtml(look.logo)}<div class="pb-text"><div class="pb-name" style="font-size:${(7.6 * small).toFixed(2)}em">${esc(name)}</div><div class="pb-title">${esc(titleText(look))}</div></div></div>`;
}
export const tagClass = (look: Look): string => `tag-${styleOf(look)}`;
