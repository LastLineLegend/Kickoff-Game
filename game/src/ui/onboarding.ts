// First-run tutorial: a short list of actions in free play, each ticked off when the simulation sees it done.

import type { Car } from '../sim/car.ts';
import type { WorldEvent } from '../sim/world.ts';
import type { Game } from '../game/game.ts';
import type { CarEvent } from '../game/systems.ts';
import { ICON, live, refreshPrompts } from './glyphs.ts';
import { animate } from './motion.ts';

type Step = { id: string; label: string; glyphs: string };

const then = '<span class="ob-then">then</span>';
const STEPS: Step[] = [
  { id: 'drive', label: 'Drive', glyphs: live('drive') },
  { id: 'boost', label: 'Boost', glyphs: live('boost') },
  { id: 'jump', label: 'Jump', glyphs: live('jump') },
  { id: 'doubleJump', label: 'Double jump', glyphs: live('doubleJump') },
  { id: 'dodge', label: 'Dodge', glyphs: live('jumpShort') + then + live('dodge') },
  { id: 'powerslide', label: 'Powerslide', glyphs: live('powerslide') },
  { id: 'ballCam', label: 'Ball camera', glyphs: live('ballCam') },
  { id: 'hit', label: 'Hit the ball', glyphs: '<span class="ob-ic ball"></span>' },
  { id: 'pad', label: 'Grab boost', glyphs: '<span class="ob-ic pad"></span>' },
];

export class Onboarding {
  active = false;
  step = 0;
  onDone: (() => void) | null = null;
  private root: HTMLElement;
  private stepEl: HTMLElement; private glyphEl: HTMLElement; private labelEl: HTMLElement; private pips: HTMLElement[] = [];
  private hold = 0; // seconds the current action has been held
  private doneTime = 0; // counts down after a tick, then the next step shows
  private camAtStart = true;
  private finished = false;

  constructor(parent: HTMLElement) {
    const root = document.createElement('div');
    root.className = 'ob';
    root.innerHTML = `
      <div class="ob-card">
        <div class="ob-step"></div>
        <div class="ob-main"><span class="ob-g"></span><span class="ob-l"></span><span class="ob-ok">${ICON.check}</span></div>
        <div class="ob-pips">${STEPS.map(() => '<i></i>').join('')}</div>
      </div>
      <div class="ob-skip">${live('pause')}<span>Skip</span></div>`;
    parent.appendChild(root);
    this.root = root;
    this.stepEl = root.querySelector('.ob-step') as HTMLElement;
    this.glyphEl = root.querySelector('.ob-g') as HTMLElement;
    this.labelEl = root.querySelector('.ob-l') as HTMLElement;
    this.pips = Array.from(root.querySelectorAll<HTMLElement>('.ob-pips i'));
  }

  get total(): number {
    return STEPS.length;
  }

  begin(game: Game): void {
    this.active = true;
    this.finished = false;
    this.step = 0;
    this.doneTime = 0;
    this.show(game);
  }
  stop(): void {
    this.active = false;
    this.root.classList.remove('on');
  }

  private show(game: Game): void {
    const s = STEPS[this.step];
    this.hold = 0;
    this.camAtStart = game.ballCam;
    this.stepEl.textContent = `${this.step + 1} / ${STEPS.length}`;
    this.glyphEl.innerHTML = s.glyphs;
    refreshPrompts(this.glyphEl);
    this.labelEl.textContent = s.label;
    this.root.classList.remove('ok', 'end');
    for (let i = 0; i < this.pips.length; i++) {
      this.pips[i].className = i < this.step ? 'done' : i === this.step ? 'cur' : '';
    }
    animate(this.root.querySelector('.ob-card'),
      [{ transform: 'translateY(-0.6rem)', opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: 'ease-out' });
  }

  private complete(): void {
    if (this.doneTime > 0 || this.finished) return;
    this.doneTime = 0.55;
    this.root.classList.add('ok');
    this.pips[this.step].className = 'done';
  }

  private is(id: string): boolean {
    return this.active && this.doneTime <= 0 && !this.finished && STEPS[this.step].id === id;
  }

  onCarEvent(car: Car, e: CarEvent, game: Game): void {
    if (!this.active || car !== game.player) return;
    if (e.type === 'jump' && this.is('jump')) this.complete();
    else if ((e.type === 'doubleJump' || e.type === 'dodge') && this.is('doubleJump')) this.complete();
    else if (e.type === 'dodge' && this.is('dodge')) this.complete();
  }
  onWorldEvent(e: WorldEvent, game: Game): void {
    if (!this.active) return;
    if (e.type === 'ballHit' && e.car === game.player.id && this.is('hit')) this.complete();
    else if (e.type === 'pad' && e.car === game.player.id && this.is('pad')) this.complete();
  }

  frame(game: Game, dt: number, inPlay: boolean): void {
    this.root.classList.toggle('on', this.active && inPlay);
    if (!this.active || !inPlay) return;
    if (this.doneTime > 0) {
      this.doneTime -= dt;
      if (this.doneTime <= 0) {
        if (this.finished) {
          this.active = false;
          this.root.classList.remove('on');
          this.onDone?.();
          return;
        }
        if (this.step + 1 >= STEPS.length) {
          this.finished = true;
          this.doneTime = 1.3;
          this.root.classList.remove('ok');
          this.root.classList.add('end');
          this.stepEl.textContent = 'Done';
          this.glyphEl.innerHTML = '';
          this.labelEl.textContent = 'Ready to play';
        } else {
          this.step++;
          this.show(game);
        }
      }
      return;
    }
    const p = game.player;
    const v = p.body.vel;
    const speed = Math.hypot(v.x, v.y, v.z) * 0.5; // metres a second
    let holding = false;
    if (this.is('drive')) holding = p.isOnGround && speed > 5 && Math.abs(p.controls.throttle) > 0.3;
    else if (this.is('boost')) holding = p.isBoosting;
    else if (this.is('powerslide')) holding = p.isOnGround && p.handbrakeVal > 0.6 && speed > 3;
    else if (this.is('ballCam') && game.ballCam !== this.camAtStart) this.complete();
    if (holding) {
      this.hold += dt;
      if (this.hold >= 0.3) this.complete();
    } else {
      this.hold = 0;
    }
  }
}
