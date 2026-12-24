// One menu screen at a time: a column of items driven by the pad, the keyboard or the mouse.
// Screens are plain data (ScreenDef); the flow between them lives in ui.ts.

import { type Action, ICON, live } from './glyphs.ts';
import type { NavState } from './nav.ts';

// head: this item starts a new group with that heading; foot: this item and those after it stand in a row at the bottom
export type Item = { head?: string; foot?: boolean } & (
  | { kind: 'button'; id: string; label: string; act: () => void; primary?: boolean; note?: string; sub?: string; art?: string; soon?: boolean; wide?: boolean; pic?: string } // on tiles: a small line under the label; a picture (ready-made markup); not made yet; two places wide; a picture above the label (public/modes/<pic>.webp)
  | { kind: 'choice'; id: string; label: string; options: string[]; get: () => number; set: (i: number) => void }
  | { kind: 'slider'; id: string; label: string; min: number; max: number; step: number; get: () => number; set: (v: number) => void; fmt: (v: number) => string }
  | { kind: 'tabs'; id: string; tabs: string[]; get: () => number; set: (i: number) => void }
  | { kind: 'bind'; id: string; label: string; glyphs: () => string; act: () => void }
);

export type ScreenDef = {
  id: string;
  title: string;
  // home and corner: buttons in the bottom left; the others are one blue box in the middle of the screen (class box)
  // tiles: a box of big buttons, four places to a row (the Play menu)
  layout: 'home' | 'corner' | 'settings' | 'wide' | 'center' | 'lobby' | 'tiles' | 'social';
  items: Item[];
  wordmark?: boolean; // the title screen shows the game's name instead of a heading
  kicker?: string; // small line above the heading
  body?: string; // extra markup between the heading and the items
  back?: () => void; // what Back does; absent on the root screen
  startOn?: string; // item focused when the screen opens fresh (default: the first that is not tabs)
  hints?: ('move' | 'select' | 'adjust' | 'tabs' | 'scroll' | 'back' | [Action, string])[]; // a pair: any button with its own word
};

export type Sfx = (name: 'hover' | 'click' | 'select' | 'back') => void;

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

export class MenuView {
  root: HTMLElement;
  def: ScreenDef | null = null;
  focus = 0;
  private padAnchor: { x: number; y: number } | null = null; // where the cursor rested when the keys or pad last moved
  private nodes: HTMLElement[] = [];
  private remembered = new Map<string, string>(); // screen id -> focused item id
  private sfx: Sfx;
  private sliderAcc = 0;
  private drag: { item: number; track: HTMLElement } | null = null;
  private lastPointer = { x: -1, y: -1 };
  // a screen whose body scrolls (credits): the view, what moves inside it, and where it is
  private scroll: { view: HTMLElement; inner: HTMLElement; bar: HTMLElement | null; y: number; max: number; grab: number } | null = null;
  onPointer: (() => void) | null = null; // the mouse was used

  constructor(parent: HTMLElement, sfx: Sfx) {
    this.sfx = sfx;
    const root = document.createElement('div');
    root.className = 'menu';
    parent.appendChild(root);
    this.root = root;
    root.addEventListener('pointermove', (e) => this.pointerMove(e));
    root.addEventListener('pointerdown', (e) => this.pointerDown(e));
    root.addEventListener('pointerup', (e) => {
      if (this.drag) this.dragTo(e.clientX);
      this.drag = null;
      if (this.scroll) this.scroll.grab = -1;
    });
    root.addEventListener('pointercancel', () => { this.drag = null; if (this.scroll) this.scroll.grab = -1; });
    root.addEventListener('wheel', (e) => { if (this.scroll) this.scrollBy(e.deltaY * (e.deltaMode === 1 ? 32 : 1)); }, { passive: true });
  }

  get visible(): boolean {
    return this.def !== null;
  }

  hide(): void {
    if (!this.def) return;
    this.remember();
    this.def = null;
    this.root.classList.remove('on');
    this.drag = null;
    this.scroll = null;
  }

  // The next showing of this screen starts on its first item again.
  forget(screenId: string): void {
    this.remembered.delete(screenId);
  }

  private remember(): void {
    if (this.def && this.def.items[this.focus]) this.remembered.set(this.def.id, this.def.items[this.focus].id);
  }

  // Show a screen. `keep` redraws the same screen in place (tab change) without the entrance motion.
  show(def: ScreenDef, opts: { focusId?: string; keep?: boolean } = {}): void {
    if (!opts.keep) this.remember();
    // redrawn in place (keep) without a target: stay on the item in focus, not the one remembered from an earlier visit
    const current = opts.keep && this.def?.id === def.id ? this.def.items[this.focus]?.id : undefined;
    this.def = def;
    const want = opts.focusId ?? current ?? this.remembered.get(def.id);
    let f = def.items.findIndex((it) => it.id === want);
    if (f < 0 && def.startOn) f = def.items.findIndex((it) => it.id === def.startOn);
    if (f < 0) f = def.items.findIndex((it) => it.kind !== 'tabs');
    this.focus = Math.max(0, f);
    const head = def.wordmark
      ? `<div class="wordmark" aria-label="Kickoff"><i class="wm-mark"></i><span>KICKOFF</span></div>`
      : `<div class="m-head">${def.back ? `<div class="m-back" data-back="1">${ICON.chevron}<span>Back</span></div>` : ''}
          ${def.kicker ? `<div class="m-kicker">${esc(def.kicker)}</div>` : ''}<h1>${esc(def.title)}</h1></div>`;
    const hints = (def.hints ?? ['move', 'select', 'back']).filter((h) => h !== 'back' || def.back).map((h) => {
      if (Array.isArray(h)) return `<span class="hint">${live(h[0])}<b>${esc(h[1])}</b></span>`;
      switch (h) {
        case 'move': return `<span class="hint">${live('navigate')}<b>Move</b></span>`;
        case 'scroll': return `<span class="hint">${live('navigate')}<b>Scroll</b></span>`;
        case 'select': return `<span class="hint">${live('accept')}<b>Select</b></span>`;
        case 'adjust': return `<span class="hint">${live('adjust')}<b>Adjust</b></span>`;
        case 'tabs': return `<span class="hint">${live('tabPrev')}${live('tabNext')}<b>Tab</b></span>`;
        default: return `<span class="hint">${live('back')}<b>Back</b></span>`;
      }
    }).join('');
    this.root.innerHTML = `
      <div class="m-screen ${def.layout}${def.layout === 'home' || def.layout === 'corner' ? '' : ' box'}${opts.keep ? ' keep' : ''}" data-screen="${def.id}">
        ${head}
        ${def.body ?? ''}
        <div class="m-items${def.items.length > 6 ? ' many' : ''}">${this.itemsHtml(def.items)}</div>
      </div>
      <div class="m-hints ${def.layout}">${hints}</div>`;
    this.nodes = Array.from(this.root.querySelectorAll<HTMLElement>('.mi'));
    this.root.classList.add('on');
    // a title wider than its panel ("Connection lost" in the centred panel) shrinks until it fits
    const h1 = this.root.querySelector<HTMLElement>('.m-head h1');
    const box = h1?.parentElement;
    if (h1 && box && h1.scrollWidth > box.clientWidth + 1) {
      const size = parseFloat(getComputedStyle(h1).fontSize);
      h1.style.fontSize = `${Math.floor(size * (box.clientWidth / h1.scrollWidth) * 0.97)}px`;
    }
    this.setupScroll(opts.keep ? this.scroll?.y ?? 0 : 0);
    this.paintFocus();
    this.refresh();
  }

  // The items in order: plain ones, then the groups side by side in columns, then the row at the bottom.
  private itemsHtml(items: Item[]): string {
    let top = '', groups = '', foot = '';
    let part: 'top' | 'group' | 'foot' = 'top';
    for (const [i, it] of items.entries()) {
      if (it.head) {
        groups += `${part === 'group' ? '</section>' : ''}<section class="m-group"><h2>${esc(it.head)}</h2>`;
        part = 'group';
      }
      if (it.foot && part !== 'foot') {
        if (part === 'group') groups += '</section>';
        part = 'foot';
      }
      const html = this.itemHtml(it, i);
      if (part === 'top') top += html;
      else if (part === 'group') groups += html;
      else foot += html;
    }
    if (part === 'group') groups += '</section>';
    return top + (groups ? `<div class="m-cols">${groups}</div>` : '') + (foot ? `<div class="m-foot">${foot}</div>` : '');
  }

  private itemHtml(it: Item, i: number): string {
    switch (it.kind) {
      case 'button':
        return `<div class="mi btn${it.primary ? ' primary' : ''}${it.soon ? ' soon' : ''}${it.wide ? ' two' : ''}${it.pic ? ' pic' : ''}" data-i="${i}" data-id="${it.id}">${it.pic ? `<img class="mi-pic" src="./modes/${it.pic}.webp" alt="">` : ''}${it.art ?? ''}<span class="mi-l">${esc(it.label)}</span>${it.sub || it.soon ? `<span class="mi-sub">${esc(it.sub ?? 'Coming soon')}</span>` : ''}${it.note ? `<span class="mi-note">${esc(it.note)}</span>` : ''}</div>`;
      case 'choice':
        return `<div class="mi row" data-i="${i}" data-id="${it.id}"><span class="mi-l">${esc(it.label)}</span><span class="seg n${it.options.length}">${it.options.map((o, k) => `<span class="seg-o" data-o="${k}">${esc(o)}</span>`).join('')}</span></div>`;
      case 'slider':
        return `<div class="mi row" data-i="${i}" data-id="${it.id}"><span class="mi-l">${esc(it.label)}</span><span class="sl"><span class="sl-track" data-track="1"><i class="sl-fill"></i><i class="sl-thumb"></i></span><span class="sl-v"></span></span></div>`;
      case 'bind':
        return `<div class="mi row bind" data-i="${i}" data-id="${it.id}"><span class="mi-l">${esc(it.label)}</span><span class="bind-g">${it.glyphs() || '<span class="bind-none">None</span>'}</span></div>`;
      case 'tabs':
        return `<div class="mi tabs" data-i="${i}" data-id="${it.id}">${live('tabPrev', 'tab-g')}${it.tabs.map((t, k) => `<span class="tab" data-o="${k}">${esc(t)}</span>`).join('')}${live('tabNext', 'tab-g')}</div>`;
    }
  }

  // Re-read every value from its source.
  refresh(): void {
    const def = this.def;
    if (!def) return;
    for (let i = 0; i < def.items.length; i++) {
      const it = def.items[i];
      const node = this.nodes[i];
      if (!node) continue;
      if (it.kind === 'choice' || it.kind === 'tabs') {
        const v = it.get();
        node.querySelectorAll<HTMLElement>('[data-o]').forEach((o) => o.classList.toggle('on', Number(o.dataset.o) === v));
      } else if (it.kind === 'slider') {
        const v = it.get();
        const f = clamp((v - it.min) / (it.max - it.min), 0, 1);
        (node.querySelector('.sl-fill') as HTMLElement).style.transform = `scaleX(${f.toFixed(4)})`;
        (node.querySelector('.sl-thumb') as HTMLElement).style.left = `${(f * 100).toFixed(2)}%`;
        const txt = it.fmt(v);
        const vn = node.querySelector('.sl-v') as HTMLElement;
        if (vn.textContent !== txt) vn.textContent = txt;
      }
    }
  }

  private paintFocus(): void {
    for (let i = 0; i < this.nodes.length; i++) this.nodes[i].classList.toggle('focus', i === this.focus);
  }

  private setFocus(i: number, sound = true): void {
    if (!this.def || i === this.focus || i < 0 || i >= this.def.items.length) return;
    this.focus = i;
    this.sliderAcc = 0;
    this.paintFocus();
    this.nodes[i]?.scrollIntoView?.({ block: 'nearest' }); // long lists (the controls) scroll with the focus
    if (sound) this.sfx('hover');
  }

  // The closest item to the focused one in a direction (dx: -1 left, 1 right; dy: -1 up, 1 down), or -1 for none.
  private nearest(dx: number, dy: number): number {
    const from = this.nodes[this.focus]?.getBoundingClientRect();
    if (!from) return -1;
    let best = -1, bestScore = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      if (i === this.focus) continue;
      const r = this.nodes[i].getBoundingClientRect();
      const x = r.left + r.width / 2 - (from.left + from.width / 2), y = r.top + r.height / 2 - (from.top + from.height / 2);
      const ahead = dx !== 0 ? x * dx : y * dy; // how far it is the way we are going
      const aside = Math.abs(dx !== 0 ? y : x); // how far off to the side
      if (ahead < from.height / 2 || (dx !== 0 && aside > from.height)) continue; // past this row or column; left and right stay in the row
      const score = ahead + aside;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  focusedId(): string {
    return this.def?.items[this.focus]?.id ?? '';
  }

  // ---- pad and keyboard ----
  nav(s: NavState, dt: number): void {
    const def = this.def;
    if (!def) return;
    const n = def.items.length;
    if (n === 0) {
      if (this.scroll && s.holdY !== 0) {
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10;
        this.scrollBy(s.holdY * rem * (34 + 50 * clamp(s.holdYTime / 1.2, 0, 1)) * dt);
      }
      if (s.back && def.back) {
        this.sfx('back');
        def.back();
      }
      return;
    }
    if (s.up || s.down || s.left || s.right || s.accept) this.padAnchor = { x: this.lastPointer.x, y: this.lastPointer.y };
    if (def.layout === 'tiles') {
      if (s.up || s.down) this.setFocus(this.nearest(0, s.down ? 1 : -1));
    } else {
      if (s.up) this.setFocus((this.focus - 1 + n) % n);
      if (s.down) this.setFocus((this.focus + 1) % n);
    }
    const it = def.items[this.focus];
    // in the big box, left and right also cross to the next column or button (sliders and choices use them themselves)
    if ((def.layout === 'settings' || def.layout === 'tiles') && it && (it.kind === 'button' || it.kind === 'bind') && (s.left || s.right)) this.setFocus(this.nearest(s.right ? 1 : -1, 0));
    const tabs = def.items.find((x) => x.kind === 'tabs');
    if (tabs && tabs.kind === 'tabs' && (s.tabPrev || s.tabNext)) {
      const k = clamp(tabs.get() + (s.tabNext ? 1 : -1), 0, tabs.tabs.length - 1);
      if (k !== tabs.get()) {
        this.sfx('select');
        tabs.set(k);
      }
      return;
    }
    if (!it) return;
    if (it.kind === 'button' || it.kind === 'bind') {
      if (s.accept && !(it.kind === 'button' && it.soon)) {
        this.sfx('click');
        it.act();
        return;
      }
    } else if (it.kind === 'choice' || it.kind === 'tabs') {
      const count = it.kind === 'choice' ? it.options.length : it.tabs.length;
      let v = it.get();
      if (s.left) v = Math.max(0, v - 1);
      if (s.right) v = Math.min(count - 1, v + 1);
      if (s.accept && it.kind === 'choice') v = (v + 1) % count;
      if (v !== it.get()) {
        this.sfx('select');
        it.set(v);
        if (this.def === def) this.refresh();
        return;
      }
    } else if (it.kind === 'slider') {
      const steps = Math.round((it.max - it.min) / it.step);
      let move = 0;
      if (s.holdX !== 0) {
        if (s.holdTime === 0) {
          move = s.holdX;
          this.sliderAcc = 0;
        } else if (s.holdTime > 0.3) {
          const ramp = clamp((s.holdTime - 0.3) / 1.5, 0, 1);
          const rate = 8 + Math.max(0, steps * 0.6 - 8) * ramp * ramp; // steps a second
          this.sliderAcc += rate * dt;
          const whole = Math.floor(this.sliderAcc);
          this.sliderAcc -= whole;
          move = whole * s.holdX;
        }
      } else {
        this.sliderAcc = 0;
      }
      if (move !== 0) this.setSlider(it, it.get() + move * it.step, s.holdTime === 0);
    }
    if (s.back && def.back) {
      this.sfx('back');
      def.back();
    }
  }

  private setSlider(it: Extract<Item, { kind: 'slider' }>, raw: number, sound: boolean): void {
    const k = Math.round((clamp(raw, it.min, it.max) - it.min) / it.step);
    const v = Number((it.min + k * it.step).toFixed(4));
    if (v === it.get()) return;
    it.set(v);
    if (sound) this.sfx('select');
    this.refresh();
  }

  // ---- scrolling body ----
  private setupScroll(y: number): void {
    const view = this.root.querySelector<HTMLElement>('.m-scroll');
    const inner = view?.firstElementChild as HTMLElement | null;
    if (!view || !inner) {
      this.scroll = null;
      return;
    }
    this.scroll = { view, inner, bar: this.root.querySelector<HTMLElement>('.m-scrollbar i'), y: 0, max: 0, grab: -1 };
    this.scrollBy(y);
  }
  scrollBy(d: number): void {
    const sc = this.scroll;
    if (!sc) return;
    const vh = sc.view.clientHeight, ih = sc.inner.scrollHeight;
    sc.max = Math.max(0, ih - vh);
    sc.y = clamp(sc.y + d, 0, sc.max);
    sc.inner.style.transform = `translate3d(0,${(-sc.y).toFixed(1)}px,0)`;
    sc.view.classList.toggle('more', sc.y < sc.max - 1);
    sc.view.classList.toggle('less', sc.y > 1);
    if (sc.bar) {
      const frac = ih > 0 ? Math.min(1, vh / ih) : 1;
      sc.bar.style.height = `${(frac * 100).toFixed(2)}%`;
      sc.bar.style.transform = `translate3d(0,${((sc.max > 0 ? sc.y / sc.max : 0) * (1 / frac - 1) * 100).toFixed(2)}%,0)`;
      (sc.bar.parentElement as HTMLElement).style.visibility = sc.max > 0 ? 'visible' : 'hidden';
    }
  }
  get scrollPos(): { y: number; max: number } {
    return { y: this.scroll?.y ?? 0, max: this.scroll?.max ?? 0 };
  }

  // ---- mouse ----
  private itemAt(target: EventTarget | null): number {
    const node = (target as HTMLElement | null)?.closest?.('.mi') as HTMLElement | null;
    return node ? Number(node.dataset.i) : -1;
  }
  private pointerMove(e: PointerEvent): void {
    if (e.clientX === this.lastPointer.x && e.clientY === this.lastPointer.y) return;
    this.lastPointer.x = e.clientX;
    this.lastPointer.y = e.clientY;
    if (!this.def) return;
    if (this.drag) {
      this.dragTo(e.clientX);
      return;
    }
    if (this.scroll && this.scroll.grab >= 0) {
      this.scrollBy(this.scroll.grab - e.clientY);
      this.scroll.grab = e.clientY;
      return;
    }
    // after the keys or the pad moved the focus, a resting cursor's twitch (a streamed mouse sends them) must not
    // take it back: the pointer leads again once it has moved a few pixels
    if (this.padAnchor) {
      if (Math.hypot(e.clientX - this.padAnchor.x, e.clientY - this.padAnchor.y) < 8) return;
      this.padAnchor = null;
    }
    const i = this.itemAt(e.target);
    if (i >= 0) this.setFocus(i);
  }
  private dragTo(x: number): void {
    const d = this.drag;
    const def = this.def;
    if (!d || !def) return;
    const it = def.items[d.item];
    if (it.kind !== 'slider') return;
    const r = d.track.getBoundingClientRect();
    const f = clamp((x - r.left) / r.width, 0, 1);
    this.setSlider(it, it.min + f * (it.max - it.min), false);
  }
  private pointerDown(e: PointerEvent): void {
    const def = this.def;
    if (!def || e.button !== 0) return;
    this.onPointer?.();
    const t = e.target as HTMLElement;
    if (t.closest('[data-back]') && def.back) {
      this.sfx('back');
      def.back();
      return;
    }
    if (this.scroll && t.closest('.m-scroll') && !t.closest('a')) {
      this.scroll.grab = e.clientY; // drag the list
      return;
    }
    const i = this.itemAt(t);
    if (i < 0) return;
    this.setFocus(i, false);
    const it = def.items[i];
    if (it.kind === 'button' && it.soon) return; // not made yet: nothing to start
    if (it.kind === 'button' || it.kind === 'bind') {
      this.sfx('click');
      it.act();
    } else if (it.kind === 'choice' || it.kind === 'tabs') {
      const o = t.closest('[data-o]') as HTMLElement | null;
      if (!o) return;
      const k = Number(o.dataset.o);
      if (k !== it.get()) {
        this.sfx('select');
        it.set(k);
        if (this.def === def) this.refresh();
      }
    } else if (it.kind === 'slider') {
      const track = this.nodes[i].querySelector('.sl-track') as HTMLElement;
      if (!t.closest('.sl')) return;
      this.drag = { item: i, track };
      try {
        this.root.setPointerCapture(e.pointerId);
      } catch {
        // no capture: dragging still works while the pointer stays over the menu
      }
      this.dragTo(e.clientX);
    }
  }
}
