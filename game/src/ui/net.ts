// Online play's own interface pieces: the lobby's two teams, the room code entry, the connection bars, the line of
// news and the marks that run while a room is being found. ui.ts owns the flow between screens; this file draws.
// Everything here writes to the page only when what it shows changes, and moves on the frame's dt.

import type { Game } from '../game/game.ts';
import type { RoomsState } from '../net/rooms.ts';
import { live } from './glyphs.ts';
import { botName } from './hud.ts';
import { Style } from './motion.ts';
import type { NavState } from './nav.ts';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
const TEAM = ['Blue', 'Orange'];

// ---- the lobby's teams ----
// Two columns, blue and orange, four rows each (unused rows keep their place, so nothing below moves when the
// size changes). A player's Patch name; an empty seat shows the computer player who will
// take it, or that nobody will.
export function rosterHtml(s: RoomsState): string {
  const size = s.size;
  const col = (t: 0 | 1): string => {
    const mine = s.players.filter((p) => p.team === t);
    let rows = '';
    for (let k = 0; k < 4; k++) {
      if (k >= size) {
        rows += '<div class="lob-seat off"></div>';
        continue;
      }
      const p = mine[k];
      if (p) {
        rows += `<div class="lob-seat${p.me ? ' you' : ''}" data-player="${esc(p.id)}"><i class="lob-you"></i><span class="lob-name${p.name.length > 12 ? ' long' : ''}">${esc(p.name)}</span>${p.host ? '<span class="lob-tag">Host</span>' : ''}</div>`;
      } else if (!s.fill) rows += '<div class="lob-seat bot"><span class="lob-name">Empty</span></div>';
      else {
        rows += `<div class="lob-seat bot"><span class="lob-name">${botName(t * size + k)}</span><span class="lob-tag">Bot</span></div>`;
      }
    }
    return `<div class="lob-team ${t ? 'orange r' : 'blue l'}"><div class="lob-head"><span class="lob-tn">${TEAM[t]}</span><span class="lob-count">${Math.min(mine.length, size)}/${size}</span></div>${rows}</div>`;
  };
  return `<div class="lob-teams">${col(0)}<i class="lob-mid"></i>${col(1)}</div>`;
}

// ---- the room code entry ----
// Six places for the code and a grid of every letter and digit, driven by the stick or the d-pad and Cross (Square
// deletes, Triangle joins), by the arrows and Enter, by typing, by pasting a code or an invite link, or by the mouse.
export const CODE_LEN = 6;
type Cell = { key: string; col: number; span: number };
// (the last row leaves four places for Delete and the button that sends)
const grid = (rows: string[]): Cell[][] => {
  const g: Cell[][] = rows.map((r) => r.split('').map((key, col) => ({ key, col, span: 1 })));
  g[g.length - 1].push({ key: 'del', col: 6, span: 2 }, { key: 'join', col: 8, span: 2 });
  return g;
};
const ROOM_KEYS = ['1234567890', 'ABCDEFGHIJ', 'KLMNOPQRST', 'UVWXYZ'];

export class CodePad {
  code = '';
  private keys: Cell[][];
  private go: string;
  private r = 1;
  private c = 0;
  private col = 0; // the column kept while moving up and down
  private slots: HTMLElement[] = [];
  private cells: HTMLElement[][] = [];
  private joinEl: HTMLElement | null = null;
  private painted = '';

  // `rows`: the letters it offers (six at most in the last row); `go`: what its last button says
  constructor(rows = ROOM_KEYS, go = 'Join') {
    this.keys = grid(rows);
    this.go = go;
    this.clear();
  }

  html(): string {
    let slots = '';
    for (let i = 0; i < CODE_LEN; i++) slots += `<span class="cp-slot${i === 3 ? ' gap' : ''}"><b></b><i></i></span>`;
    const rows = this.keys.map((row, r) => `<div class="cp-row">${row.map((cell, c) => {
      const label = cell.key === 'del' ? `${live('erase', 'cp-g')}<span>Delete</span>` : cell.key === 'join' ? `${live('confirm', 'cp-g')}<span>${this.go}</span>` : cell.key;
      return `<span class="cp-key${cell.span > 1 ? ' wide' : ''}${cell.key === 'join' ? ' go' : ''}" data-key="${cell.key}" data-r="${r}" data-c="${c}">${label}</span>`;
    }).join('')}</div>`).join('');
    return `<div class="cp"><div class="cp-slots">${slots}</div><div class="cp-grid">${rows}</div></div>`;
  }
  // after the screen is drawn: find its nodes and show the code and focus
  attach(root: ParentNode): void {
    this.slots = Array.from(root.querySelectorAll<HTMLElement>('.cp-slot'));
    this.cells = this.keys.map((row, r) => row.map((_, c) => root.querySelector(`.cp-key[data-r="${r}"][data-c="${c}"]`) as HTMLElement));
    this.joinEl = root.querySelector('.cp-key.go');
    this.painted = '';
    this.paint();
  }
  get full(): boolean {
    return this.code.length === CODE_LEN;
  }
  private paint(): void {
    const key = `${this.code}|${this.r},${this.c}`;
    if (key === this.painted || !this.slots.length) return;
    this.painted = key;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      const ch = this.code[i] ?? '';
      const b = s.firstElementChild as HTMLElement;
      if (b.textContent !== ch) b.textContent = ch;
      s.classList.toggle('on', ch !== '');
      s.classList.toggle('cur', i === this.code.length);
    }
    for (let r = 0; r < this.cells.length; r++) for (let c = 0; c < this.cells[r].length; c++) this.cells[r][c]?.classList.toggle('focus', r === this.r && c === this.c);
    this.joinEl?.classList.toggle('ready', this.full);
  }
  clear(): void {
    this.code = '';
    this.r = Math.min(1, this.keys.length - 1);
    this.c = 0;
    this.col = 0;
    this.paint();
  }
  type(ch: string): void {
    if (this.code.length >= CODE_LEN || !this.has(ch)) return;
    this.code += ch;
    if (this.full) this.focusKey('join');
    this.paint();
  }
  private has(ch: string): boolean { return ch.length === 1 && this.keys.some((row) => row.some((x) => x.key === ch)); }
  erase(): void {
    this.code = this.code.slice(0, -1);
    this.paint();
  }
  // a pasted code, or an invite link that ends with one
  paste(text: string): void {
    const t = [...text.toUpperCase()].filter((c) => this.has(c)).join('');
    if (!t) return;
    this.code = t.slice(-CODE_LEN);
    if (this.full) this.focusKey('join');
    this.paint();
  }
  focusKey(key: string): void {
    for (let r = 0; r < this.keys.length; r++) {
      const c = this.keys[r].findIndex((x) => x.key === key);
      if (c >= 0) {
        this.r = r;
        this.c = c;
        this.col = this.keys[r][c].col;
      }
    }
    this.paint();
  }
  // what a press on a key does; 'join' asks for the room
  press(key: string): 'join' | null {
    if (key === 'del') this.erase();
    else if (key === 'join') return this.full ? 'join' : null;
    else this.type(key);
    return null;
  }
  nav(n: NavState): 'join' | null {
    let out: 'join' | null = null;
    if (n.up || n.down) {
      this.r = (this.r + (n.down ? 1 : -1) + this.keys.length) % this.keys.length;
      const row = this.keys[this.r];
      const c = row.findIndex((x) => this.col >= x.col && this.col < x.col + x.span);
      this.c = c >= 0 ? c : row.length - 1;
    }
    if (n.left || n.right) {
      const row = this.keys[this.r];
      this.c = (this.c + (n.right ? 1 : -1) + row.length) % row.length;
      this.col = row[this.c].col;
    }
    if (n.accept) out = this.press(this.keys[this.r][this.c].key);
    if (n.erase) this.erase();
    if (n.alt && this.full) out = 'join';
    this.paint();
    return out;
  }
  get focusedKey(): string {
    return this.keys[this.r][this.c].key;
  }
}

// ---- marks that run while a room is being found or joined ----
const OPACITY = Array.from({ length: 41 }, (_, i) => (0.2 + i * 0.02).toFixed(2)); // written as these, never made per frame
export class Marks {
  private styles: Style[] = [];
  private t = 0;
  bind(root: ParentNode): void {
    this.styles = Array.from(root.querySelectorAll<HTMLElement>('.net-marks i')).map((n) => new Style(n, 'opacity'));
  }
  frame(dt: number): void {
    const n = this.styles.length;
    if (!n || !this.styles[0]) return;
    this.t = (this.t + dt * 0.8) % 1;
    const p = this.t * (n + 2) - 1;
    for (let i = 0; i < n; i++) {
      const k = Math.max(0, 1 - Math.abs(i - p) / 1.4);
      this.styles[i].set(OPACITY[Math.round(k * k * 40)]);
    }
  }
}
export const MARKS = '<span class="net-marks"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>';

// ---- connection: four small bars and how the link runs, top right, only while a match is in play ----
// The bars come from how far ahead of the host this page has to run (its lead, which grows with the round trip)
// and fall to none when the host's word stops coming. The host's own page shows that it hosts.
export class Signal {
  private el: HTMLElement;
  private label: HTMLElement;
  private on = false;
  private level = -1;
  private text = '';
  private heard = -1;
  private quiet = 0;
  constructor(parent: HTMLElement) {
    const el = document.createElement('div');
    el.className = 'net-sig';
    el.innerHTML = '<span class="ns-bars"><i></i><i></i><i></i><i></i></span><span class="ns-t"></span>';
    parent.appendChild(el);
    this.el = el;
    this.label = el.querySelector('.ns-t') as HTMLElement;
  }
  frame(game: Game, show: boolean, dt: number): void {
    const net = game.net;
    let level = 0;
    let text = '';
    if (show && net && net.active) {
      if (net.host) {
        level = 4;
        text = 'Host';
      } else if (net.client) {
        const c = net.client;
        if (c.stats.states !== this.heard) {
          this.heard = c.stats.states;
          this.quiet = 0;
        } else this.quiet += dt;
        const ms = c.started && Number.isFinite(c.lead) ? (c.lead / 120) * 1000 : 999;
        level = !c.started || this.quiet > 1.2 ? 0 : ms < 70 ? 4 : ms < 120 ? 3 : ms < 200 ? 2 : 1;
        text = net.state.direct ? 'Direct' : 'Relay';
      }
    }
    const on = show && !!net && net.active;
    if (on !== this.on || level !== this.level) {
      this.on = on;
      this.level = level;
      this.el.className = `net-sig${on ? ' on' : ''} lv${level}`;
    }
    if (text && text !== this.text) {
      this.text = text;
      this.label.textContent = text;
    }
  }
}

// ---- a line of news: who hosts now, who came, who went ----
export class NetToast {
  private el: HTMLElement;
  private span: HTMLElement;
  private t = 0;
  private shown = false;
  private up = false;
  constructor(parent: HTMLElement) {
    const el = document.createElement('div');
    el.className = 'toast net-toast';
    el.innerHTML = '<span></span>';
    parent.appendChild(el);
    this.el = el;
    this.span = el.firstElementChild as HTMLElement;
  }
  say(text: string): void {
    this.span.textContent = text;
    this.t = 2.6;
  }
  get text(): string {
    return this.t > 0 ? this.span.textContent ?? '' : '';
  }
  frame(dt: number, menuOpen: boolean): void {
    if (this.t > 0) this.t = Math.max(0, this.t - dt);
    const shown = this.t > 0;
    if (shown !== this.shown || menuOpen !== this.up) {
      this.shown = shown;
      this.up = menuOpen;
      this.el.className = `toast net-toast${shown ? ' on' : ''}${menuOpen ? ' up' : ''}`;
    }
  }
}
