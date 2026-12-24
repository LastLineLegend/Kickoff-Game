// Training's Maps: the lists (Game Maps, Your Maps, Community Maps), the map maker, and the panel shown while playing one.
// What a map is, and the rules for one, are in game/maps.ts; publishing goes to the server's shelf (server/maps.ts).

import './maps.css';
import type { Game } from '../game/game.ts';
import {
  BOOSTS, GAME_MAPS, type GameMap, LIMITS, MAP_FIRST, MAP_SECOND, MOST_OWN, MOST_PIECES, type OwnMap, PIECES, PIECE_KINDS, type Piece, type PieceKind, TIMES, type TrainingMap,
  bestOf, checkMap, deleteOwn, inside, mapKey, mapNameText, newMap, ownMaps, playProblem, readMapName, saveOwn, setBest, timeText,
} from '../game/maps.ts';
import { LESSONS, nextLesson } from '../game/lessons.ts';
import { SKY_COURSES } from '../game/skycourses.ts';
import { myName, nameText } from '../game/playername.ts';
import { type Action, live } from './glyphs.ts';
import type { Item, ScreenDef } from './menus.ts';

// what the interface (ui.ts) does for these screens
export type MapsHost = {
  open: (id: string) => void;
  back: () => void;
  render: (keep: boolean, focusId?: string) => void;
  screen: () => string;
  play: (m: GameMap, from: string[]) => void; // from: the screens to come back to
  askName: (stack: string[], then: () => void) => void;
  goTo: (stack: string[]) => void;
  leave: () => void; // out of the map being played, back to its list
};
type Shared = { id: string; by: string; map: TrainingMap };

const HOME = ['title', 'play', 'training', 'maps'];
const A_PAGE = 8;
const btn = (id: string, label: string, act: () => void, more: { primary?: boolean; foot?: boolean } = {}): Item => ({ kind: 'button', id, label, act, primary: more.primary, foot: more.foot });

// ---- the plan: a map seen from above. The orange goal is on the right, so what is left of the car is up the picture ----
const sx = (y: number): number => y, sy = (x: number): number => -x;
const place = (p: { x: number; y: number }, turn: number): string => `translate(${sx(p.y)} ${sy(p.x)}) rotate(${turn})`; // drawn pointing up the picture
const cut = 11.5;
const TURF = `M${-50 + cut} -40H${50 - cut}L50 ${-40 + cut}V${40 - cut}L${50 - cut} 40H${-50 + cut}L-50 ${40 - cut}V${-40 + cut}Z`;
type Pick = 'map' | 'car' | 'ball' | number;
function pieceSvg(p: Piece, i: number, picked: boolean): string {
  const [l, w] = PIECES[p.kind].sizes[p.size];
  const body = p.kind === 'ring'
    ? `<path class="mp-ring" d="M${-l} 0H${l}"/><path class="mp-ring" d="M0 0V-2.4M-1.1 -1.3L0 -2.4L1.1 -1.3" style="stroke-width:.6"/><rect x="${-l - 1}" y="-2" width="${l * 2 + 2}" height="4" fill="transparent"/>`
    : `<rect class="mp-body" x="${-w / 2}" y="${-l / 2}" width="${w}" height="${l}"/>${p.kind === 'ramp' ? `<path class="mp-arrow" d="M0 ${l * 0.3}V${-l * 0.3}M${-w * 0.2} ${-l * 0.3 + w * 0.2}L0 ${-l * 0.3}L${w * 0.2} ${-l * 0.3 + w * 0.2}"/>` : ''}${p.kind === 'wall' ? `<rect x="${-w / 2}" y="-2" width="${w}" height="4" fill="transparent"/>` : ''}`;
  return `<g class="mp-piece ${p.kind}${picked ? ' on' : ''}" data-pick="${i}" transform="${place(p, p.turn)}">${body}</g>`;
}
const turnOf = (m: TrainingMap, k: Pick): number => (k === 'map' ? 0 : k === 'car' ? m.car.turn : k === 'ball' ? m.ball.turn : m.pieces[k].turn);
const spotOf = (m: TrainingMap, k: Exclude<Pick, 'map'>): { x: number; y: number; z?: number } => (k === 'car' ? m.car : k === 'ball' ? m.ball : m.pieces[k]);
export function planSvg(m: TrainingMap, picked: Pick | null = null): string {
  const b = m.ball, go = b.speed * 0.5;
  let s = `<svg class="mp-plan" viewBox="-60 -41 120 82" aria-hidden="true"><rect class="mp-goal blue" x="-58.8" y="-9" width="8.8" height="18"/><rect class="mp-goal orange" x="50" y="-9" width="8.8" height="18"/>
    <path class="mp-turf" d="${TURF}"/><path class="mp-line" d="M0 -40V40"/><circle class="mp-line" r="9"/>`;
  m.pieces.forEach((p, i) => { if (picked !== i) s += pieceSvg(p, i, false); });
  if (m.goal === 'score') {
    s += `<g transform="${place(b, b.turn)}">${go ? `<path class="mp-move" d="M0 0V${-go - 2}M-1.2 ${-go - 0.7}L0 ${-go - 2}L1.2 ${-go - 0.7}"/>` : ''}<circle class="mp-ball${picked === 'ball' ? ' on' : ''}" data-pick="ball" r="1.8"/></g>`;
  }
  s += `<path class="mp-car${picked === 'car' ? ' on' : ''}" data-pick="car" transform="${place(m.car, m.car.turn)}" d="M0 -3L2.1 2.6L0 1.6L-2.1 2.6Z"/>`;
  if (typeof picked === 'number') s += pieceSvg(m.pieces[picked], picked, true); // on top of everything
  if (picked !== null && picked !== 'map') {
    // round what is picked: a ring, a handle to turn it with, and how high it is
    const at = spotOf(m, picked);
    const r = typeof picked === 'number' ? Math.max(...PIECES[m.pieces[picked].kind].sizes[m.pieces[picked].size].slice(0, 2)) * (m.pieces[picked].kind === 'ring' ? 1 : 0.6) + 2 : 4.4;
    s += `<g transform="${place(at, turnOf(m, picked))}"><circle class="me-halo" r="${r}" pointer-events="none"/><path class="me-stem" d="M0 ${-r}V${-r - 2}"/><circle class="me-hold" data-turn="1" cy="${-r - 3}" r="1.5"/></g>`;
    if (at.z) s += `<text class="me-high" x="${sx(at.y)}" y="${sy(at.x) + r + 3}">${at.z} m up</text>`;
  }
  return `${s}</svg>`;
}

// A Sky Course's plan: its rings joined up, seen from above, as large as fits.
function skySvg(m: TrainingMap): string {
  const at = m.pieces.filter((p) => p.kind !== 'ramp').map((p) => [sx(p.y), sy(p.x)]);
  const xs = at.map((p) => p[0]), ys = at.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
  const k = Math.min(108 / Math.max(w, 1), 70 / Math.max(h, 1));
  const to = at.map((p) => [((p[0] - x - w / 2) * k).toFixed(1), ((p[1] - y - h / 2) * k).toFixed(1)]);
  return `<svg class="mp-plan" viewBox="-60 -41 120 82" aria-hidden="true"><rect class="mp-space" x="-60" y="-41" width="120" height="82" rx="4"/><path class="mp-way" d="M${to.map((p) => p.join(' ')).join('L')}"/>${to.slice(1).map((p) => `<circle class="mp-hoop" cx="${p[0]}" cy="${p[1]}" r="1.7"/>`).join('')}<circle class="mp-from" cx="${to[0][0]}" cy="${to[0][1]}" r="2.6"/></svg>`;
}

const goalText = (m: TrainingMap): string => (m.goal === 'rings' ? 'Go through the rings' : 'Score a goal');
const bestText = (id: string): string => (bestOf(id) ? `Best ${timeText(bestOf(id))}` : '');

export class MapsUi {
  private game: Game;
  private host: MapsHost;
  private page = { own: 0, shared: 0 };
  private one: OwnMap | null = null; // the player's own map that is open
  private note = '';
  private sure = false; // Delete has been pressed once
  private busy = false;
  private picked: Pick = 'map';
  private shared: { maps: Shared[]; page: number; pages: number } | null = null;
  private sharedState: 'loading' | 'ready' | 'none' = 'loading';
  private plans = new Map<string, TrainingMap>(); // the map each box on the screen stands for
  private root: HTMLElement;
  private panel: { box: HTMLElement; name: HTMLElement; time: HTMLElement; what: HTMLElement; say: HTMLElement; key: HTMLElement; coach: HTMLElement };
  private said = '';
  private coached = '';

  constructor(game: Game, root: HTMLElement, host: MapsHost) {
    this.game = game;
    this.host = host;
    this.root = root;
    const make = (cls: string, html = ''): HTMLElement => {
      const d = document.createElement('div');
      d.className = cls;
      d.innerHTML = html;
      root.insertBefore(d, root.querySelector('.menu'));
      return d;
    };
    const box = make('mr', '<div class="mr-name"></div><div class="mr-time"></div><div class="mr-what"></div>');
    const child = (c: string): HTMLElement => box.querySelector(`.${c}`) as HTMLElement;
    this.panel = { box, name: child('mr-name'), time: child('mr-time'), what: child('mr-what'), say: make('mr-say'), key: make('mr-key', `${live('resetBall')}<span>Start again</span><i>${live('slowMo')}<span>Slow motion</span></i>`), coach: make('mr-coach') };
    this.listen();
  }

  // ---- screens ----
  build(id: string): ScreenDef | null {
    const back = (): void => this.host.back();
    this.plans.clear();
    switch (id) {
      case 'maps':
        return {
          id, title: 'Maps', kicker: 'Training', layout: 'tiles', back,
          items: [
            { kind: 'button', id: 'gamemaps', label: 'Game Maps', sub: 'Made for this game', wide: true, act: () => this.host.open('gamemaps') },
            { kind: 'button', id: 'yourmaps', label: 'Your Maps', sub: 'Build your own', wide: true, act: () => { this.page.own = 0; this.host.open('yourmaps'); } },
            { kind: 'button', id: 'community', label: 'Community Maps', sub: 'Published by other players', wide: true, act: () => { this.page.shared = 0; this.host.open('community'); void this.fetchPage(); } },
            { kind: 'button', id: 'lessons', label: 'Aerial Lessons', sub: 'Learn to fly, step by step', wide: true, act: () => this.host.open('lessons') },
          ],
        };
      case 'gamemaps':
        return { id, title: 'Game Maps', kicker: 'Maps', layout: 'tiles', back, items: [...GAME_MAPS, ...SKY_COURSES].map((g) => this.box(g.id, g.title, bestText(g.id) || (g.sky?.about ?? goalText(g.map)), g.map, () => this.host.play(g, [...HOME, 'gamemaps']))) };
      case 'lessons':
        return { id, title: 'Aerial Lessons', kicker: 'Maps', layout: 'tiles', back, startOn: (LESSONS.find((g) => !bestOf(g.id)) ?? LESSONS[0]).id, items: LESSONS.map((g, i) => this.box(g.id, `${i + 1}. ${g.title}`, bestOf(g.id) ? `Done  ·  ${bestText(g.id)}` : g.lesson?.about ?? '', g.map, () => this.host.play(g, [...HOME, 'lessons']))) };
      case 'yourmaps': {
        const all = ownMaps(), room = A_PAGE - 1, pages = Math.max(1, Math.ceil(all.length / room));
        this.page.own = Math.min(this.page.own, pages - 1);
        const at = this.page.own * room;
        return {
          id, title: 'Your Maps', kicker: 'Saved on this device', layout: 'tiles', back,
          items: [
            { kind: 'button', id: 'new', label: 'Make a map', sub: all.length < MOST_OWN ? 'Start with an empty pitch' : `${MOST_OWN} is the most. Delete one first`, act: () => { if (all.length < MOST_OWN) { this.one = newMap(); this.picked = 'map'; this.host.open('mapedit'); } } },
            ...all.slice(at, at + room).map((o) => this.box(o.id, o.map.name, [o.shared ? 'Published' : '', bestText(o.id) || goalText(o.map)].filter(Boolean).join('  ·  '), o.map, () => { this.one = o; this.note = ''; this.sure = false; this.host.open('map'); })),
            ...this.turns(this.page.own, pages, (n) => { this.page.own = n; this.host.render(true); }),
          ],
        };
      }
      case 'community': {
        const s = this.shared, ready = this.sharedState === 'ready' && s;
        const note = this.sharedState === 'loading' ? 'Looking for maps' : !ready ? "The map server isn't answering. Start the game with Play Online at Home, then try again." : s.maps.length ? '' : 'Nobody has published a map yet. Make one in Your Maps and be the first!';
        return {
          id, title: 'Community Maps', kicker: 'Published by players', layout: 'tiles', back,
          body: note ? `<p class="mp-note">${note}</p>` : '',
          items: [
            ...(ready ? s.maps.map((m) => this.box(m.id, m.map.name, `by ${m.by}${bestOf(m.id) ? `  ·  ${bestText(m.id)}` : ''}`, m.map, () => this.host.play({ id: m.id, title: m.map.name, map: m.map }, [...HOME, 'community']))) : []),
            ...(ready ? this.turns(s.page, s.pages, (n) => { this.page.shared = n; void this.fetchPage(); }) : this.sharedState === 'none' ? [btn('again', 'Try again', () => { void this.fetchPage(); })] : []),
          ],
        };
      }
      case 'map': return this.oneScreen(back);
      case 'mapedit': return this.editScreen(back);
      default: return null;
    }
  }
  private box(id: string, label: string, sub: string, map: TrainingMap, act: () => void): Item {
    this.plans.set(id, map);
    return { kind: 'button', id, label, sub, act };
  }
  private turns(page: number, pages: number, go: (n: number) => void): Item[] {
    if (pages < 2) return [];
    return [btn('prev', 'Back a page', () => { if (page > 0) go(page - 1); }, { foot: true }), btn('next', `Next page  ·  ${page + 1} of ${pages}`, () => { if (page + 1 < pages) go(page + 1); }, { foot: true })];
  }
  // The screen has been written: draw each map's plan in its box.
  drawn(): void {
    for (const n of this.root.querySelectorAll<HTMLElement>('.menu .mi[data-id]')) {
      const m = this.plans.get(n.dataset.id as string);
      if (!m) continue;
      n.classList.add('has-plan');
      n.insertAdjacentHTML('afterbegin', SKY_COURSES.some((g) => g.map === m) ? skySvg(m) : planSvg(m));
    }
  }

  // ---- one of the player's own maps ----
  private oneScreen(back: () => void): ScreenDef {
    const o = this.one as OwnMap;
    const no = playProblem(o.map);
    return {
      id: 'map', title: o.map.name, kicker: this.note || [goalText(o.map), bestText(o.id), o.shared ? 'Published' : ''].filter(Boolean).join('  ·  '), layout: 'center', back, startOn: 'play',
      body: planSvg(o.map),
      items: [
        btn('play', 'Play', () => { if (no) this.say(no); else this.host.play({ id: o.id, title: o.map.name, map: o.map }, [...HOME, 'yourmaps', 'map']); }),
        btn('edit', 'Change it', () => { this.picked = 'map'; this.host.open('mapedit'); }),
        btn('publish', o.shared ? 'Publish it again' : 'Publish', () => { if (no) this.say(no); else this.publish(o); }),
        ...(o.shared ? [btn('down', 'Take it down', () => { void this.takeDown(o); })] : []),
        btn('delete', this.sure ? 'Really delete it?' : 'Delete', () => {
          if (!this.sure) { this.sure = true; this.host.render(true, 'delete'); return; }
          void this.remove(o);
        }),
      ],
    };
  }
  private say(note: string): void {
    this.note = note;
    this.sure = false;
    if (this.host.screen() === 'map') this.host.render(true);
  }
  private async send(path: string, body: object): Promise<{ id?: string; why?: string }> {
    try {
      const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const x = await r.json() as { id?: string; why?: string };
      return r.ok ? x : { why: x.why ?? 'failed' };
    } catch {
      return { why: 'none' };
    }
  }
  private static WHY: Record<string, string> = { none: 'Start Play Online at Home first', slow_down: 'Too many at once. Wait a minute', full: 'The server is full', too_many: 'Take one of yours down first' };
  private publish(o: OwnMap): void {
    const name = myName();
    // the maker's player name is shown with the map, so it is picked first
    if (!name) { this.host.askName([...HOME, 'yourmaps', 'map'], () => { this.host.goTo([...HOME, 'yourmaps', 'map']); this.publish(o); }); return; }
    if (this.busy) return;
    this.busy = true;
    void this.send('/maps', { key: mapKey(), by: nameText(name), id: o.shared, map: o.map }).then((r) => {
      this.busy = false;
      if (!r.id) { this.say(MapsUi.WHY[r.why ?? ''] ?? "That didn't work"); return; }
      o.shared = r.id;
      saveOwn();
      this.say('Published!');
    });
  }
  private async takeDown(o: OwnMap): Promise<boolean> {
    const r = await this.send('/maps/remove', { key: mapKey(), id: o.shared });
    if (r.why) { this.say(MapsUi.WHY[r.why] ?? "That didn't work"); return false; }
    delete o.shared;
    saveOwn();
    this.say('Taken down');
    return true;
  }
  private async remove(o: OwnMap): Promise<void> {
    if (o.shared && !await this.takeDown(o)) return; // still published, and only this device could take it down later
    deleteOwn(o.id);
    this.one = null;
    this.host.goTo([...HOME, 'yourmaps']);
  }
  private async fetchPage(): Promise<void> {
    this.sharedState = 'loading';
    if (this.host.screen() === 'community') this.host.render(true);
    try {
      const r = await fetch(`/maps?page=${this.page.shared}`, { cache: 'no-store' });
      const x = await r.json() as { maps: Shared[]; page: number; pages: number };
      // checked here too: whatever a server says, only a real map is shown
      const maps = x.maps.flatMap((m) => {
        const map = checkMap(m.map);
        return map && /^map-[0-9a-f]+$/.test(m.id) && typeof m.by === 'string' ? [{ id: m.id, by: m.by, map }] : [];
      });
      this.shared = { maps, page: Number(x.page) || 0, pages: Number(x.pages) || 1 };
      this.sharedState = 'ready';
    } catch {
      this.sharedState = 'none';
    }
    if (this.host.screen() === 'community') this.host.render(true);
  }

  // ---- the map maker ----
  private editScreen(back: () => void): ScreenDef {
    const o = this.one as OwnMap, m = o.map, k = this.picked;
    const slider = (id: string, label: string, max: number, step: number, get: () => number, set: (v: number) => void, fmt: (v: number) => string, min = 0): Item => ({ kind: 'slider', id, label, min, max, step, get, set: (v) => { set(v); this.changed(); }, fmt });
    const choice = (id: string, label: string, options: string[], get: () => number, set: (i: number) => void): Item => ({ kind: 'choice', id, label, options, get, set: (i) => { set(i); this.changed(); this.host.render(true); } });
    const metres = (v: number): string => `${v} m`;
    const dir = (at: { turn: number }): Item => slider('turn', 'Direction', 345, LIMITS.turn, () => at.turn, (v) => { at.turn = v; }, (v) => `${v}°`);
    let items: Item[], title: string;
    if (k === 'map') {
      const n = readMapName(m.name) ?? { first: 0, second: 0, number: 0 };
      const rename = (): void => { m.name = mapNameText(n); const h = this.root.querySelector('.menu h1'); if (h) h.textContent = m.name; };
      title = m.name;
      items = [
        slider('first', 'Name', MAP_FIRST.length - 1, 1, () => n.first, (v) => { n.first = v; rename(); }, (v) => MAP_FIRST[v]),
        slider('second', '', MAP_SECOND.length - 1, 1, () => n.second, (v) => { n.second = v; rename(); }, (v) => MAP_SECOND[v]),
        slider('number', 'Number', 99, 1, () => n.number, (v) => { n.number = v; rename(); }, (v) => (v ? String(v) : 'None')),
        choice('goal', 'Goal', ['Score', 'Rings'], () => (m.goal === 'rings' ? 1 : 0), (i) => { m.goal = i ? 'rings' : 'score'; }),
        choice('time', 'Seconds', TIMES.map((t) => (t ? String(t) : 'Off')), () => TIMES.indexOf(m.time), (i) => { m.time = TIMES[i]; }),
        choice('boost', 'Boost', ['None', 'Pads', 'Endless'], () => BOOSTS.indexOf(m.boost), (i) => { m.boost = BOOSTS[i]; }),
      ];
    } else if (k === 'car') {
      title = 'Car';
      items = [dir(m.car)];
    } else if (k === 'ball') {
      title = 'Ball';
      const b = m.ball;
      items = [
        slider('z', 'Height', LIMITS.z, 0.5, () => b.z, (v) => { b.z = v; }, metres), dir(b),
        slider('speed', 'Speed', LIMITS.speed, 1, () => b.speed, (v) => { b.speed = v; }, (v) => (v ? String(v) : 'Still')),
        slider('lift', 'Upwards', LIMITS.lift, 1, () => b.lift, (v) => { b.lift = v; }, (v) => (v ? String(v) : 'None')),
      ];
    } else {
      const p = m.pieces[k];
      title = PIECES[p.kind].label;
      items = [
        choice('size', 'Size', ['Small', 'Medium', 'Large'], () => p.size, (i) => { p.size = i as 0 | 1 | 2; }),
        slider('z', 'Height', LIMITS.z, 0.5, () => p.z, (v) => { p.z = v; }, metres, p.kind === 'ring' ? 1 : 0), dir(p),
        btn('copy', 'Copy it', () => this.add(p.kind, p)),
        btn('remove', 'Remove it', () => this.drop()),
      ];
    }
    if (k !== 'map') items.push(btn('whole', 'Map settings', () => this.pick('map')));
    items.push(btn('test', 'Test it', () => { if (!playProblem(m)) this.host.play({ id: o.id, title: m.name, map: m }, [...HOME, 'yourmaps', 'map', 'mapedit']); }, { primary: true }));
    for (const kind of PIECE_KINDS) items.push(btn(`add-${kind}`, `+ ${PIECES[kind].label}`, () => this.add(kind), { foot: true }));
    const tip = playProblem(m) || (m.pieces.length >= MOST_PIECES ? `${MOST_PIECES} pieces is the most a map can hold` : k === 'map' ? 'Drag things to move them. Click one to change it.' : 'Drag the white dot to turn it.');
    return {
      id: 'mapedit', title, kicker: '', layout: 'center', back: () => { this.note = ''; back(); }, startOn: 'test',
      body: `<div class="me-left"><div class="me-plan">${planSvg(m, k)}</div><div class="me-tip">${tip}</div></div>`, items,
    };
  }
  // Something about the map is different: keep it, forget its best time, and draw the plan again.
  private changed(): void {
    const o = this.one;
    if (!o) return;
    saveOwn();
    if (bestOf(o.id)) setBest(o.id, 0);
    const plan = this.root.querySelector('.me-plan');
    if (plan) plan.innerHTML = planSvg(o.map, this.picked);
  }
  private pick(k: Pick): void {
    this.picked = k;
    this.host.render(true, 'test');
  }
  private add(kind: PieceKind, like?: Piece): void {
    const m = this.one?.map;
    if (!m || m.pieces.length >= MOST_PIECES) return;
    const p: Piece = like ? { ...like } : { kind, x: 0, y: 0, z: kind === 'ring' ? 2.5 : 0, turn: 90, size: 1 };
    // beside anything that is already there
    for (let i = 0; i < 16 && [...m.pieces, m.car, ...(m.goal === 'score' ? [m.ball] : [])].some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 6); i++) Object.assign(p, inside(p.x + (i % 4 === 3 ? 8 : 0), p.y + (i % 4 === 3 ? -24 : 8), 1));
    m.pieces.push(p);
    if (kind === 'ring') m.goal = 'rings'; // a ring is for going through
    this.changed();
    this.pick(m.pieces.length - 1);
  }
  private drop(): void {
    if (typeof this.picked !== 'number') return;
    this.one?.map.pieces.splice(this.picked, 1);
    this.picked = 'map';
    this.changed();
    this.pick('map');
  }

  // The mouse on the plan: press on something to pick it, keep holding to move it, or hold its dot to turn it.
  private listen(): void {
    let drag: { turn: boolean; dx: number; dy: number } | null = null;
    // where the mouse is on the pitch, in metres
    const at = (e: PointerEvent): { x: number; y: number } | null => {
      const svg = this.root.querySelector<SVGSVGElement>('.me-plan svg'), to = svg?.getScreenCTM();
      if (!to) return null;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(to.inverse());
      return { x: -p.y, y: p.x };
    };
    this.root.addEventListener('pointerdown', (e) => {
      const m = this.one?.map;
      if (this.host.screen() !== 'mapedit' || e.button !== 0 || !m) return;
      const t = e.target as Element, p = at(e);
      if (!p || !t.closest('.me-plan')) return;
      e.preventDefault();
      if (t.closest('[data-turn]')) { drag = { turn: true, dx: 0, dy: 0 }; return; }
      const id = t.closest('[data-pick]')?.getAttribute('data-pick');
      const k: Pick = id == null ? 'map' : id === 'car' || id === 'ball' ? id : Number(id);
      if (k !== 'map') { const s = spotOf(m, k); drag = { turn: false, dx: s.x - p.x, dy: s.y - p.y }; }
      if (k !== this.picked) this.pick(k);
    });
    window.addEventListener('pointermove', (e) => {
      const m = this.one?.map, k = this.picked;
      if (!drag || !m || k === 'map' || this.host.screen() !== 'mapedit') return;
      const p = at(e);
      if (!p) return;
      const s = spotOf(m, k) as { x: number; y: number; turn: number };
      if (drag.turn) {
        const deg = (Math.atan2(p.y - s.y, p.x - s.x) * 180) / Math.PI;
        s.turn = ((Math.round(deg / LIMITS.turn) * LIMITS.turn) % 360 + 360) % 360;
      } else Object.assign(s, inside(p.x + drag.dx, p.y + drag.dy, typeof k === 'number' ? 1 : 3));
      this.changed();
    });
    window.addEventListener('pointerup', () => {
      if (drag && this.host.screen() === 'mapedit') this.host.render(true);
      drag = null;
    });
    // Delete takes the picked piece away (ahead of the menu's own keys)
    window.addEventListener('keydown', (e) => {
      if (this.host.screen() !== 'mapedit' || typeof this.picked !== 'number' || (e.code !== 'Delete' && e.code !== 'Backspace')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.drop();
    }, true);
  }

  // ---- lessons ----
  // The coach's line for the ring that is next, with the player's own keys drawn in it.
  private coach(on: boolean): void {
    const run = this.game.run, el = this.panel.coach;
    const line = on && run?.lesson && (run.state === 'ready' || run.state === 'going') ? run.lesson.coach[Math.min(run.lesson.coach.length - 1, Math.max(0, run.next))] : '';
    el.classList.toggle('on', line !== '');
    if (line === '' || line === this.coached) return;
    this.coached = line;
    el.innerHTML = line.replace(/\{(\w+)\}/g, (_, a: string) => live(a as Action));
  }
  // A lesson is done: on to the next one (still in slow motion, if it was on), or back to the list after the last.
  private onward(id: string): void {
    const next = nextLesson(id), slow = this.game.slowMo;
    if (!next) { this.host.leave(); return; }
    this.host.play(next, [...HOME, 'lessons']);
    this.game.setSlowMo(slow);
  }

  // ---- while playing one ----
  frame(inPlay: boolean): void {
    const run = this.game.run, p = this.panel;
    const on = inPlay && run !== null;
    p.box.classList.toggle('on', on);
    p.key.classList.toggle('on', on);
    p.key.classList.toggle('slow', this.game.slowMo);
    this.coach(on);
    if (!run || !on) { p.say.classList.remove('on'); return; }
    if (run.lesson && run.state === 'done' && run.since > 2) { this.onward(run.id); return; }
    const set = (el: HTMLElement, text: string): void => { if (el.textContent !== text) el.textContent = text; };
    set(p.name, run.title);
    set(p.time, timeText(run.map.time ? Math.max(0, run.map.time - run.time) : run.time));
    const spun = Math.min(1, Math.abs(run.rolled));
    const what = run.lesson?.roll && run.next === run.rings.length - 1 ? (spun >= 1 ? 'Rolled! Now the ring' : `Roll ${Math.round(spun * 100)}%`) : run.map.goal === 'rings' ? `Rings ${run.passed.filter(Boolean).length} of ${run.rings.length}` : 'Score in the orange goal';
    const line = `<span>${what}</span>${run.best ? `<span>Best ${timeText(run.best)}</span>` : ''}`;
    if (p.what.innerHTML !== line) p.what.innerHTML = line;
    const say = {
      ready: [run.sky ? 'Boost up the ramp, jump off and fly' : 'Start driving when you are ready', ''], going: ['', ''], timeUp: ["Time's up", 'Try again'], ownGoal: ['Wrong goal', 'Aim for the orange one'],
      fell: ['You fell', 'Have another go'],
      missed: ['Missed it', run.lesson?.roll && run.next === run.rings.length - 1 && spun < 1 ? 'Roll all the way round first' : 'Have another go'],
      done: ['Done!', `${timeText(run.time)} seconds${run.newBest ? '  ·  New best' : ''}`],
    }[run.state];
    p.say.classList.toggle('on', say[0] !== '');
    const key = run.state + say[1];
    if (say[0] && key !== this.said) {
      this.said = key;
      p.say.classList.toggle('small', run.state === 'ready');
      p.say.innerHTML = `<b>${say[0]}</b>${say[1] ? `<span>${say[1]}</span>` : ''}`;
    }
  }
}
