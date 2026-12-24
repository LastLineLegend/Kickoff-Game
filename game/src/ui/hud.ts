// The in-play display: score and clock, boost meter, ball-camera light, centre messages, ball arrow,
// nameplates, respawn ring, replay tag and the free-play strip.
// Everything moves with transforms and opacity; text nodes and styles are written only when their value changes,
// the ring instruments are redrawn only when what they show changes, and every motion runs on the frame's dt.

import type { Car } from '../sim/car.ts';
import type { WorldEvent } from '../sim/world.ts';
import type { Game } from '../game/game.ts';
import type { MatchEvent } from '../game/match.ts';
import { AWARD, type Award } from '../game/stats.ts';
import type { CarEvent } from '../game/systems.ts';
import { Ring, type RingDraw, type RingSpec } from './dial.ts';
import { BoostDial } from './boostdial.ts';
import { ICON, keyCap, live } from './glyphs.ts';
import { PAIR_KEYS, PAIR_NAMES, secondBody } from '../game/second.ts';
import { Style, approach, clamp01, easeOut } from './motion.ts';
import { type Look, botLook, checkLook, myLook } from '../game/look.ts';
import { myName, nameText } from '../game/playername.ts';
import { bannerHtml, tagClass } from './banner.ts';

// player two's banner on a shared keyboard (ids from game/look.ts)
const SECOND_LOOK = { banner: 'retro-sun', logo: 'comet', title: 'warming-up' };
const BOT_NAMES = ['Piston', 'Nova', 'Rivet', 'Comet', 'Axle', 'Dynamo', 'Sprocket', 'Volt'];
export const TEAM_NAME = ['Blue', 'Orange'];
const TEAM_CLASS = ['blue', 'orange'];
const escHtml = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

// Everyone's stats, a block per team (the scoreboard while held, and the end of a match). Your side first.
export function statsTable(game: Game, nameFor: (car: number) => string, mvp = -1, isBot: (car: number) => boolean = () => false): string {
  const m = game.match, st = m.stats.players;
  const block = (team: 0 | 1): string => {
    const rows = game.world.cars.filter((c) => c.team === team && !c.out).map((c) => ({ c, s: st[c.id] ?? { score: 0, goals: 0, assists: 0, saves: 0, shots: 0, demos: 0 } }))
      .sort((a, b) => b.s.score - a.s.score)
      .map(({ c, s }) => {
        const name = nameFor(c.id);
        const sub = c.id === mvp ? '<i class="st-mvp">MVP</i>' : isBot(c.id) ? '<i class="st-sub">Bot</i>' : '';
        return `<div class="st-r${c === game.player && !game.second ? ' you' : ''}"><span class="st-n"><i class="st-av">${escHtml(name.slice(0, 1))}</i><span class="st-nm"><span class="st-nn">${escHtml(name)}</span>${sub}</span></span><b>${s.score}</b><span>${s.goals}</span><span>${s.assists}</span><span>${s.saves}</span><span>${s.shots}</span></div>`;
      }).join('');
    return `<div class="st-t ${TEAM_CLASS[team]}"><div class="st-h"><span class="st-n"><em>${m.score[team]}</em>${TEAM_NAME[team]}</span><b>Points</b><span>Goals</span><span>Assists</span><span>Saves</span><span>Shots</span></div><div class="st-rows">${rows}</div></div>`;
  };
  const me = game.player.team;
  return `<div class="stats">${block(me)}${block((1 - me) as 0 | 1)}</div>`;
}
export const botName = (id: number): string => BOT_NAMES[id % BOT_NAMES.length];

const el = <T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string): T => root.querySelector(sel) as T;

// a class that is switched only when the wanted state differs from the last one written
class Flag {
  private on: boolean | null = null;
  private node: Element;
  private name: string;
  constructor(node: Element, name = 'on') {
    this.node = node;
    this.name = name;
  }
  set(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.node.classList.toggle(this.name, on);
  }
  get value(): boolean {
    return this.on === true;
  }
}
// a text node written only on change
class Text {
  private last = '\u0000';
  private node: Element;
  constructor(node: Element) {
    this.node = node;
  }
  set(s: string): void {
    if (s === this.last) return;
    this.last = s;
    this.node.textContent = s;
  }
}

// Track the ball arrow slides along, in fractions of the screen: it keeps clear of the score (top centre),
// the gauge (bottom right), the ball-camera light (bottom left) and the car (bottom centre).
const TRACK: [number, number][] = [
  [0.05, 0.19], [0.95, 0.19], [0.95, 0.54], [0.69, 0.955], [0.31, 0.955], [0.05, 0.54], // (top row clear of free play's ball list)
];

type Plate = { car: number; node: HTMLElement; shown: Flag; x: number; y: number; s: number; w: number; h: number; tx: number; ty: number; dist: number; ok: boolean };

// The boost meter's colours (its form is our old game's: ui/boostdial.ts).
const BOOST_RING: RingSpec = {
  segs: 50, start: 225, sweep: 270, r0: 70, r1: 84, gap: 2.5, disc: 88, back: 1, scale: 63.5, ticks: 20, major: 5,
  palettes: [
    { from: [26, 104, 255], to: [176, 224, 255], glow: [36, 122, 255] },
    { from: [255, 70, 46], to: [255, 178, 76], glow: [255, 84, 40] }, // nearly out
  ],
};
// The kickoff count and the respawn timer: a closed ring of fine marks.
const COUNT_RING: RingSpec = {
  segs: 48, start: 0, sweep: 360, r0: 73, r1: 80, gap: 3.6, disc: 68, back: 0.86, scale: 0, ticks: 0, major: 1,
  palettes: [
    { from: [222, 234, 255], to: [255, 255, 255], glow: [110, 165, 255] },
    { from: [255, 255, 255], to: [255, 255, 255], glow: [190, 220, 255] }, // go
  ],
};

// One side of the score: its number, the number it replaces while they change over, and the flash of a goal.
type Side = { text: Text; prev: Text; val: number; age: number; scoreTf: Style; scoreOp: Style; prevTf: Style; prevOp: Style; flashOp: Style };

// Two players on one screen need three of these: 'shared' over the whole screen (score, count, goals, replays) and one
// for each half ('left', 'right') with what belongs to one player (boost, ball camera, arrow, name tags, own points).
// Every other mode has one that shows everything ('all').
export type HudPart = 'all' | 'shared' | 'left' | 'right';

export class Hud {
  root: HTMLElement;
  private part: HudPart = 'all';
  private get shared(): boolean { return this.part === 'all' || this.part === 'shared'; }
  private get own(): boolean { return this.part !== 'shared'; }
  setPart(p: HudPart): void {
    if (p === this.part) return;
    this.part = p;
    for (const c of ['shared', 'left', 'right'] as const) this.root.classList.toggle(`of-${c}`, c === p);
    this.resize();
  }
  private game!: Game;
  // score
  private sb: Flag;
  private sbOt: Flag;
  private sbQuiet: Flag; // the overtime tag steps aside while the centre banner is up
  private sbLate: Flag; private sbFinal: Flag; // the last minute, the last ten seconds
  private clock: Text;
  private sideL: HTMLElement; private sideR: HTMLElement;
  private sides: Side[] = [];
  private mins: HTMLElement[] = []; private minQ = [-1, -1, -1, -1, -1];
  private lastSec = -999;
  private leftTeam = 0;
  // boost
  private boost: Flag; private boostLow: Flag; private boostEmpty: Flag; private boostHigh: Flag;
  private boostRing: BoostDial; private boostNum: Text;
  private boostShown = -1;
  private lowMix = 0; private fullMix = 0; private burnMix = 0; private highMix = 0; private pulse = 0; private pulseRate = 2;
  private boostDraw: RingDraw = { mix: 0, needle: 1, rail: 0, pulse: 0, burn: 0 };
  private boostDrawn = [-1, -1, -1, -1, -1, -1];
  // ball camera
  private bc: Flag; private bcLit: Flag;
  // centre
  private count: Flag; private countEl: HTMLElement; private countText: Text; private countTime = 0;
  private countRing: Ring; private countN = 3; private countLeft = 0; private countAge = 9; private countDrawn = -1;
  private countTf: Style; private countOp: Style;
  private countDraw: RingDraw = { mix: 0, needle: 0, rail: 0, pulse: 0, burn: 0 };
  private banner: Flag; private bannerEl: HTMLElement; private bannerT: Text; private bannerWho: Text; private bannerX: Text; private bannerSolo: Flag;
  private bannerTime = 0; private bannerAge = 9;
  private bannerTeam = '';
  private bannerWTf: Style; private bannerWOp: Style; private bannerLTf: Style; private bannerRTf: Style; private bannerSOp: Style;
  private toast: Flag; private toastT: Text; private toastTime = 0; private toastBig: Flag;
  // arrow and marker
  private arrow: Flag; private arrowEl: HTMLElement;
  private marker: Flag; private markerEl: HTMLElement; private markerT: Text;
  // plates
  private platesEl: HTMLElement; private plates: Plate[] = [];
  // respawn
  private respawn: Flag; private respawnN: Text; private respawnRing: Ring; private respawnDrawn = -1;
  private respawnDraw: RingDraw = { mix: 0, needle: 0, rail: 0, pulse: 0, burn: 0 };
  // replay
  private replay: Flag; private replayLine: Text; private replaySpeed: Text; private replayTeam = '';
  private replayEl: HTMLElement;
  private replayBlack: Style; private replayAge = 9; private replayFade = 0.32; private wasReplaying = false;
  // free play
  private strip: Flag; private stripInf: Flag; private stripSlow: Flag;
  private W = 1280; private H = 720;
  suppressStrip = false; // the tutorial hides the free-play strip
  // Online: the name of the person driving a car, or null for the computer's (set by ui.ts).
  nameOf: ((car: number) => string | null) | null = null;
  // Online: the look that person picked (set by ui.ts); checked here, so anything unknown shows as the default.
  lookOf: ((car: number) => unknown) | null = null;
  // everyone's banner while a match counts down
  private introEl: HTMLElement; private intro: Flag; private introFor = '';
  // stats: awards popping up for this player, a line for everyone's goals, saves and demolitions, the held scoreboard
  private awEl!: HTMLElement; private feedEl!: HTMLElement; private boardEl!: HTMLElement;
  private awSeq = -1; // the newest award already shown (-1: take the match's newest without showing it)
  private boardAt = 0;
  resultShown = false;

  constructor(parent: HTMLElement) {
    const root = document.createElement('div');
    root.className = 'hud';
    root.innerHTML = `
      <i class="rp-black"></i>
      <div class="plates"></div>
      <div class="marker"><span class="marker-t"></span><i></i></div>
      <div class="arrow"><svg viewBox="0 0 48 48" aria-hidden="true">
        <path d="M24 2.500 33.500 15h-19Z" fill="#fff"/>
        <circle cx="24" cy="28" r="11.500" fill="#0b0e16" stroke="#fff" stroke-width="2.400"/>
        <circle cx="24" cy="28" r="4.600" fill="#fff"/></svg></div>
      <div class="sb">
        <div class="sb-row">
          <div class="sb-side l"><i class="sb-flash"></i><b class="sb-prev"></b><span class="sb-score">0</span><i class="sb-you"></i></div>
          <div class="sb-clock"><span class="sb-time">5:00</span><span class="sb-mins"><i></i><i></i><i></i><i></i><i></i></span></div>
          <div class="sb-side r"><i class="sb-flash"></i><b class="sb-prev"></b><span class="sb-score">0</span></div>
        </div>
        <div class="sb-ot">Overtime</div>
      </div>
      <div class="toast"><span class="toast-t"></span></div>
      <div class="aw"></div>
      <div class="feed"></div>
      <div class="board"></div>
      <div class="intro"></div>
      <div class="stage">
        <div class="count"><canvas></canvas><span></span></div>
        <div class="banner">
          <div class="banner-t"><i class="banner-l"></i><span class="banner-w"></span><i class="banner-r"></i></div>
          <div class="banner-s"><span class="banner-who"></span><i></i><span class="banner-x"></span></div>
        </div>
      </div>
      <div class="respawn">
        <canvas></canvas>
        <div class="rs-n">3</div><div class="rs-l">Respawn</div>
      </div>
      <div class="replay">
        <div class="rp-tag"><i></i>Replay</div>
        <div class="rp-line"><span class="rp-who"></span><i></i><span class="rp-speed"></span></div>
        <div class="rp-skip">${live('skip', 'live-key')}<span class="gp two-keys">${keyCap(PAIR_KEYS[0].jump)}${keyCap(PAIR_KEYS[1].jump)}</span><span>Skip</span></div>
      </div>
      <div class="strip">
        <div class="fp-grid">
          <div class="chip fp">${live('ballFront')}<span>Ball front</span></div>
          <div class="chip fp">${live('ballCar')}<span>Ball on car</span></div>
          <div class="chip fp">${live('ballPop')}<span>Pop up</span></div>
          <div class="chip fp keys-only">${live('ballShot')}<span>Shot</span></div>
          <div class="chip fp">${live('resetBall')}<span>Reset</span></div>
          <div class="chip fp slow">${live('slowMo')}<span>Slow motion</span></div>
        </div>
        <div class="chip inf">${ICON.infinity}<span>Unlimited boost</span></div>
      </div>
      <div class="bc"><span class="bc-ic">${ICON.ballCam}</span><span class="bc-t">Ball cam</span>${live('ballCam', 'live-key')}<span class="gp two-keys left">${keyCap(PAIR_KEYS[0].ballCam)}</span><span class="gp two-keys right">${keyCap(PAIR_KEYS[1].ballCam)}</span></div>
      <div class="half-line"></div>
      <div class="boost"><canvas></canvas><div class="b-num">100</div><div class="b-lab">Boost</div></div>`;
    parent.appendChild(root);
    this.root = root;
    this.awEl = el(root, '.aw');
    this.feedEl = el(root, '.feed');
    this.boardEl = el(root, '.board');
    this.sb = new Flag(el(root, '.sb'));
    this.sbOt = new Flag(el(root, '.sb'), 'ot');
    this.sbQuiet = new Flag(el(root, '.sb'), 'quiet');
    this.sbLate = new Flag(el(root, '.sb'), 'late');
    this.sbFinal = new Flag(el(root, '.sb'), 'final');
    this.sideL = el(root, '.sb-side.l');
    this.sideR = el(root, '.sb-side.r');
    for (const side of [this.sideL, this.sideR]) {
      const score = el(side, '.sb-score'), prev = el(side, '.sb-prev');
      this.sides.push({
        text: new Text(score), prev: new Text(prev), val: -1, age: -1,
        scoreTf: new Style(score, 'transform'), scoreOp: new Style(score, 'opacity'),
        prevTf: new Style(prev, 'transform'), prevOp: new Style(prev, 'opacity'), flashOp: new Style(el(side, '.sb-flash'), 'opacity'),
      });
    }
    this.mins = Array.from(root.querySelectorAll<HTMLElement>('.sb-mins i'));
    this.clock = new Text(el(root, '.sb-time'));
    this.boost = new Flag(el(root, '.boost'));
    this.boostLow = new Flag(el(root, '.boost'), 'low');
    this.boostEmpty = new Flag(el(root, '.boost'), 'empty');
    this.boostHigh = new Flag(el(root, '.boost'), 'high');
    this.boostRing = new BoostDial(el<HTMLCanvasElement>(root, '.boost canvas'), BOOST_RING.palettes);
    this.boostNum = new Text(el(root, '.b-num'));
    this.bc = new Flag(el(root, '.bc'));
    this.bcLit = new Flag(el(root, '.bc'), 'lit');
    this.countEl = el(root, '.count');
    this.count = new Flag(this.countEl);
    this.countText = new Text(el(this.countEl, 'span'));
    this.countRing = new Ring(el<HTMLCanvasElement>(this.countEl, 'canvas'), COUNT_RING);
    this.countTf = new Style(el(this.countEl, 'span'), 'transform');
    this.countOp = new Style(el(this.countEl, 'span'), 'opacity');
    this.bannerEl = el(root, '.banner');
    this.banner = new Flag(this.bannerEl);
    this.bannerT = new Text(el(root, '.banner-w'));
    this.bannerWho = new Text(el(root, '.banner-who'));
    this.bannerX = new Text(el(root, '.banner-x'));
    this.bannerSolo = new Flag(el(root, '.banner-s'), 'solo');
    this.bannerWTf = new Style(el(root, '.banner-w'), 'transform');
    this.bannerWOp = new Style(el(root, '.banner-w'), 'opacity');
    this.bannerLTf = new Style(el(root, '.banner-l'), 'transform');
    this.bannerRTf = new Style(el(root, '.banner-r'), 'transform');
    this.bannerSOp = new Style(el(root, '.banner-s'), 'opacity');
    this.toast = new Flag(el(root, '.toast'));
    this.toastBig = new Flag(el(root, '.toast'), 'big');
    this.toastT = new Text(el(root, '.toast-t'));
    this.arrowEl = el(root, '.arrow');
    this.arrow = new Flag(this.arrowEl);
    this.markerEl = el(root, '.marker');
    this.marker = new Flag(this.markerEl);
    this.markerT = new Text(el(root, '.marker-t'));
    this.platesEl = el(root, '.plates');
    this.introEl = el(root, '.intro');
    this.intro = new Flag(this.introEl);
    this.respawn = new Flag(el(root, '.respawn'));
    this.respawnN = new Text(el(root, '.rs-n'));
    this.respawnRing = new Ring(el<HTMLCanvasElement>(root, '.respawn canvas'), COUNT_RING);
    this.replayEl = el(root, '.replay');
    this.replay = new Flag(this.replayEl);
    this.replayLine = new Text(el(root, '.rp-who'));
    this.replaySpeed = new Text(el(root, '.rp-speed'));
    this.replayBlack = new Style(el(root, '.rp-black'), 'opacity');
    this.strip = new Flag(el(root, '.strip'));
    this.stripInf = new Flag(el(root, '.chip.inf'));
    this.stripSlow = new Flag(el(root, '.chip.slow'));
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private resize(): void {
    this.W = window.innerWidth * (this.part === 'left' || this.part === 'right' ? 0.5 : 1);
    this.H = window.innerHeight;
    // the instruments are sized in rem: paint them again at the new size
    this.boostRing.invalidate();
    this.countRing.invalidate();
    this.respawnRing.invalidate();
    this.boostDrawn[0] = this.countDrawn = this.respawnDrawn = -1;
  }

  // A session started (or the car models were swapped): rebuild what depends on the cars.
  reset(game: Game, fresh: boolean): void {
    this.game = game;
    this.awSeq = -1;
    this.awEl.textContent = '';
    this.feedEl.textContent = '';
    this.leftTeam = game.player.team;
    const lt = this.leftTeam, rt = 1 - lt;
    this.sideL.className = `sb-side l ${TEAM_CLASS[lt]}`;
    this.sideR.className = `sb-side r ${TEAM_CLASS[rt]}`;
    this.platesEl.textContent = '';
    this.plates = [];
    for (const car of game.world.cars) {
      if (car === game.player) continue;
      const node = document.createElement('div');
      node.className = `plate ${TEAM_CLASS[car.team]}`;
      this.platesEl.appendChild(node);
      this.plates.push({ car: car.id, node, shown: new Flag(node), x: -1, y: -1, s: -1, w: 0, h: 0, tx: 0, ty: 0, dist: 0, ok: false });
    }
    this.relabel();
    if (fresh) {
      this.lastSec = -999;
      this.minQ.fill(-1);
      this.boostShown = -1;
      this.pulse = 0;
      this.countTime = this.bannerTime = this.toastTime = 0;
      for (const sd of this.sides) {
        sd.val = -1;
        this.settle(sd);
      }
      this.count.set(false);
      this.banner.set(false);
      this.toast.set(false);
      this.resultShown = false;
    }
  }

  // ---- events ----
  // Write each plate's name again (online, when someone takes or leaves a car).
  relabel(): void {
    this.introFor = ''; // the banners at kickoff are made again too
    for (const pl of this.plates) {
      const style = tagClass(this.lookFor(this.game, pl.car));
      if (!pl.node.classList.contains(style)) {
        pl.node.classList.remove('tag-pop', 'tag-trails', 'tag-retro');
        pl.node.classList.add(style);
      }
      const person = this.personOf(this.game, pl.car);
      const html = person !== null
        ? `<span class="plate-name">${person.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)}</span>`
        : `<span class="plate-name">${botName(pl.car)}</span>`;
      if (pl.node.innerHTML === html) continue;
      pl.node.innerHTML = html;
      pl.w = pl.node.offsetWidth;
      pl.h = pl.node.offsetHeight;
    }
  }
  onWorldEvent(e: WorldEvent, game: Game): void {
    if (game.replaying) return;
    if (e.type === 'pad' && e.car === game.player.id) {
      this.pulse = 1;
      this.pulseRate = e.big ? 1 / 0.6 : 1 / 0.36;
    }
  }
  onCarEvent(_car: Car, _e: CarEvent, _game: Game): void {
    // nothing yet: the respawn ring follows the car's own timer
  }
  onMatchEvent(e: MatchEvent, game: Game): void {
    if (game.replaying && e.type !== 'replayEnd' && e.type !== 'kickoffReset') return;
    switch (e.type) {
      case 'countdown':
        this.bannerTime = 0;
        this.countText.set(e.n === 0 ? 'GO' : String(e.n));
        this.countEl.classList.toggle('go', e.n === 0);
        this.countN = e.n;
        this.countTime = e.n === 0 ? 0.75 : 1.04; // each number holds until the next one lands
        this.countLeft = 1;
        this.countAge = 0;
        break;
      case 'goal': {
        this.toastTime = 0;
        // the goal banner takes the top: awards from before the goal leave at once, the goal's own go under the banner
        for (const old of Array.from(this.awEl.children)) if (!old.classList.contains('of-goal')) old.remove();
        this.awEl.classList.toggle('low', game.match.mode !== 'freeplay');
        const ownGoal = e.scorer < 0 || game.world.cars[e.scorer]?.team !== e.team;
        const speed = `${Math.round(e.speedKph)} km/h`;
        const scorer = game.world.cars[e.scorer];
        const name = scorer && scorer.team === e.team ? this.nameFor(game, e.scorer) : TEAM_NAME[e.team];
        // the scorer by name, as the reference names them
        const who = ownGoal ? 'Own goal' : `${name} scored`;
        // (free play shows no banner, as the reference's does not: the blast and the board answer the goal)
        if (game.match.mode !== 'freeplay') this.showBanner('Goal', who, speed, TEAM_CLASS[e.team], 2.7);
        this.replayLine.set(who);
        this.replaySpeed.set(speed);
        this.replayTeam = TEAM_CLASS[e.team];
        break;
      }
      case 'kickoffReset':
        this.bannerTime = Math.min(this.bannerTime, 0);
        break;
      case 'replayStart':
        this.bannerTime = 0;
        break;
      case 'message': {
        const n = Number(e.text);
        if (Number.isFinite(n) && e.text.trim() !== '') {
          this.toastT.set(e.text);
          this.toastBig.set(true);
          this.toastTime = 0.95;
        } else {
          this.toastT.set(e.text.replace(/\s+remaining$/i, ''));
          this.toastBig.set(false);
          this.toastTime = 3;
        }
        break;
      }
      case 'overtime':
        this.toastTime = 0;
        this.showBanner('Overtime', 'Next goal wins', '', 'neutral', 2.6);
        break;
      case 'ended':
        this.toastTime = 0;
        this.showBanner(`${TEAM_NAME[e.winner]} wins`, game.second ? PAIR_NAMES[e.winner] : e.winner === game.player.team ? 'Victory' : 'Defeat', '', TEAM_CLASS[e.winner], 3.2);
        this.resultShown = true;
        break;
      default:
        break;
    }
  }

  // Awards: new ones since the last frame (the match keeps the newest few, numbered).
  private stats(game: Game, isMatch: boolean, board: boolean): void {
    const st = game.match.stats;
    if (!isMatch) { this.awSeq = -1; } else if (this.awSeq < 0) this.awSeq = st.seq;
    else if (st.seq !== this.awSeq) {
      for (const a of st.awards) {
        const d = (a.seq - this.awSeq) & 0xffff;
        if (d > 0 && d < 0x8000) this.award(a, game);
      }
      this.awSeq = st.seq;
    }
    this.boardEl.classList.toggle('on', board);
    if (board && performance.now() - this.boardAt > 200) {
      this.boardAt = performance.now();
      this.boardEl.innerHTML = statsTable(game, (c) => this.nameFor(game, c), -1, (c) => this.isBot(game, c));
    }
  }
  isBot(game: Game, car: number): boolean {
    return car !== game.player.id && this.personOf(game, car) === null;
  }
  // the name of the person driving a car; null for the computer's cars, and for the player of this page on their own
  private personOf(game: Game, car: number): string | null {
    return game.second ? PAIR_NAMES[car] ?? null : this.nameOf?.(car) ?? null;
  }
  nameFor(game: Game, car: number): string {
    if (car === game.player.id && !game.second) return 'You';
    return this.personOf(game, car) ?? botName(car);
  }
  lookFor(game: Game, car: number): Look {
    if (game.second) return car === 0 ? myLook(game.playerCar) : checkLook({ ...SECOND_LOOK, car: secondBody() });
    if (car === game.player.id) return myLook(game.playerCar);
    return this.nameOf?.(car) ? checkLook(this.lookOf?.(car)) : botLook(car);
  }
  // A car's banner. Your own shows the name others see, once you have picked one.
  bannerFor(game: Game, car: number): string {
    const mine = car === game.player.id && !game.second ? (this.nameOf?.(car) ?? (myName() ? nameText(myName()!) : 'You')) : this.nameFor(game, car);
    return bannerHtml(this.lookFor(game, car), mine, game.world.cars[car]?.team ?? 0, !game.fantasy);
  }
  // The banners come up with the first countdown of a match and go when it says go. They are made once a match.
  private introFrame(game: Game, on: boolean): void {
    const m = game.match;
    const first = m.phase === 'warmup' || (m.phase === 'countdown' && m.score[0] + m.score[1] === 0 && !m.overtime);
    const show = on && first;
    if (show) {
      const key = game.world.cars.map((c) => `${c.id}${c.team}${c.out}`).join();
      if (key !== this.introFor) {
        this.introFor = key;
        const side = (team: number, cls: string): string => `<div class="intro-side ${cls}">${game.world.cars.filter((c) => c.team === team && !c.out).map((c) => this.bannerFor(game, c.id)).join('')}</div>`;
        this.introEl.innerHTML = side(this.leftTeam, 'l') + side(1 - this.leftTeam, 'r');
      }
    }
    this.intro.set(show);
  }
  private award(a: Award, game: Game): void {
    const car = game.world.cars[a.car];
    if (!car) return;
    const def = AWARD[a.kind];
    const show = game.settings.video.awards ?? 'default';
    // this player's own: every award that earns points pops up in yellow, its name and "+" its points, the newest on
    // top. They sit under the scoreboard, or under the goal banner while that is up (class 'low').
    if (this.own && a.car === game.player.id && show !== 'off' && def.points > 0) {
      if (this.awEl.childElementCount === 0 || a.kind === 'goal' || a.kind === 'assist') this.awEl.classList.toggle('low', this.bannerTime > 0);
      const n = document.createElement('div');
      n.className = `aw-i${a.kind === 'goal' || a.kind === 'epicSave' ? ' big' : ''}${a.kind === 'goal' || a.kind === 'assist' ? ' of-goal' : ''}`;
      n.innerHTML = `<span>${def.label}</span><span class="aw-p">+${def.points}</span>`;
      this.awEl.prepend(n);
      while (this.awEl.childElementCount > 3) this.awEl.lastElementChild?.remove();
      setTimeout(() => n.classList.add('out'), 1900);
      setTimeout(() => n.remove(), 2300);
    }
    // everyone's goals, assists, saves and demolitions, in a feed at the side
    if (this.shared && show !== 'off' && (a.kind === 'goal' || a.kind === 'assist' || a.kind === 'save' || a.kind === 'epicSave')) {
      const f = document.createElement('div');
      f.className = `fd-i ${TEAM_CLASS[car.team]}`;
      f.innerHTML = `<span class="fd-n">${escHtml(this.nameFor(game, a.car))}</span><span class="fd-k">${def.label} +${def.points}</span>`;
      this.feedEl.prepend(f);
      while (this.feedEl.children.length > 5) this.feedEl.lastElementChild?.remove();
      setTimeout(() => f.classList.add('out'), 4500);
      setTimeout(() => f.remove(), 4900);
    }
  }

  private showBanner(title: string, who: string, extra: string, team: string, time: number): void {
    this.countTime = 0;
    this.bannerT.set(title);
    this.bannerWho.set(who);
    this.bannerX.set(extra);
    this.bannerSolo.set(extra === '');
    if (team !== this.bannerTeam) {
      this.bannerEl.className = `banner ${team}${this.banner.value ? ' on' : ''}`;
      this.bannerTeam = team;
    }
    this.bannerTime = time;
    this.bannerAge = 0;
  }

  // a score at rest: the new number in place, the old one and the flash gone
  private settle(sd: Side): void {
    sd.age = -1;
    sd.scoreTf.set('');
    sd.scoreOp.set('');
    sd.prevTf.set('');
    sd.prevOp.set('0');
    sd.flashOp.set('0');
  }

  // ---- once per drawn frame ----
  frame(game: Game, dt: number, inPlay: boolean): void {
    const m = game.match;
    const p = game.player;
    const isMatch = m.mode === 'match';
    const replaying = game.replaying;
    this.stats(game, isMatch, this.shared && inPlay && isMatch && !replaying && !!game.lastInput?.scoreboardHeld && m.phase !== 'ended');
    if (this.part === 'shared') this.root.classList.toggle('halves', game.split);
    this.root.classList.toggle('calm', replaying || m.phase === 'ended' || !inPlay); // no awards or feed over a replay, full time or a menu

    // score and clock
    this.sb.set(this.shared && inPlay && isMatch);
    if (isMatch) {
      for (let i = 0; i < 2; i++) {
        const sd = this.sides[i];
        const val = m.score[i === 0 ? this.leftTeam : 1 - this.leftTeam];
        if (val !== sd.val) {
          // a goal: the old number leaves upwards as the new one arrives, under a flash of the side's block
          if (sd.val >= 0 && val > sd.val) {
            sd.prev.set(String(sd.val));
            sd.age = 0;
          }
          sd.val = val;
          sd.text.set(String(val));
        }
        if (sd.age >= 0) {
          sd.age += dt;
          const e = easeOut(clamp01(sd.age / 0.36));
          sd.scoreTf.set(`translateY(${((1 - e) * 0.4).toFixed(3)}rem)`);
          sd.scoreOp.set(e.toFixed(2));
          sd.prevTf.set(`translateY(${(-e * 0.4).toFixed(3)}rem)`);
          sd.prevOp.set((1 - e).toFixed(2));
          const f = sd.age < 0.14 ? 1 : clamp01(1 - (sd.age - 0.14) / 1.2);
          sd.flashOp.set((f * f * 0.92).toFixed(2));
          if (sd.age > 1.4) this.settle(sd);
        }
      }
      const sec = (m.overtime ? Math.floor(m.clock) : Math.ceil(m.clock - 1e-6)) + (m.overtime ? 100000 : 0);
      if (sec !== this.lastSec) {
        this.lastSec = sec;
        this.clock.set(m.clockText());
        const left = m.overtime ? 0 : Math.max(0, sec);
        this.sbLate.set(!m.overtime && left <= 60);
        this.sbFinal.set(!m.overtime && left <= 10);
        // a mark for each minute left; the one being played runs down
        for (let k = 0; k < 5; k++) {
          const q = Math.round(clamp01(left / 60 - k) * 60);
          if (q !== this.minQ[k]) {
            this.minQ[k] = q;
            this.mins[k].style.setProperty('--f', (q / 60).toFixed(3));
          }
        }
      }
      this.sbOt.set(m.overtime);
    }

    // boost meter
    const boostOn = this.own && inPlay && !p.isDemoed && !replaying && m.phase !== 'ended';
    this.boost.set(boostOn);
    const target = p.boost;
    if (this.boostShown < 0) this.boostShown = target;
    else {
      const d = target - this.boostShown;
      this.boostShown = Math.abs(d) < 0.05 ? target : this.boostShown + d * (1 - Math.exp(-dt * 16));
    }
    this.lowMix = approach(this.lowMix, this.boostShown <= 20.4 ? 1 : 0, dt, 12);
    this.fullMix = approach(this.fullMix, this.boostShown >= 99.6 ? 1 : 0, dt, 9);
    // a nearly full tank (81 and over, as our old game): the middle glows, the number lifts, BOOST blinks under it
    this.highMix = approach(this.highMix, this.boostShown >= 80.5 ? 1 : 0, dt, 10);
    this.burnMix = approach(this.burnMix, p.isBoosting && target > 0 ? 1 : 0, dt, 14);
    if (this.pulse > 0) this.pulse = Math.max(0, this.pulse - dt * this.pulseRate);
    if (boostOn) {
      const bd = this.boostDrawn;
      if (Math.abs(this.boostShown - bd[0]) > 0.04 || this.lowMix !== bd[1] || this.fullMix !== bd[2] || this.burnMix !== bd[3] || this.pulse !== bd[4] || this.highMix !== bd[5]) {
        const o = this.boostDraw;
        o.mix = this.lowMix;
        o.needle = 1 - this.fullMix;
        o.rail = this.fullMix;
        o.burn = this.burnMix;
        o.pulse = this.pulse * this.pulse;
        o.high = this.highMix;
        if (this.boostRing.draw(this.boostShown / 100, o)) {
          bd[0] = this.boostShown;
          bd[1] = this.lowMix;
          bd[2] = this.fullMix;
          bd[3] = this.burnMix;
          bd[4] = this.pulse;
          bd[5] = this.highMix;
        }
      }
    }
    this.boostNum.set(target <= 0 ? '0' : String(Math.max(1, Math.floor(this.boostShown + 1e-3))));
    this.boostLow.set(this.boostShown <= 20.4);
    this.boostEmpty.set(target <= 0 && this.boostShown < 0.5);
    this.boostHigh.set(this.boostShown >= 80.5);

    // ball camera light
    this.bc.set(this.own && inPlay && !replaying && m.phase !== 'ended');
    this.bcLit.set(game.ballCam);

    // centre messages
    if (this.countTime > 0) {
      this.countTime -= dt;
      this.countLeft = Math.max(0, this.countLeft - dt);
      this.countAge += dt;
    }
    const counting = this.shared && inPlay && this.countTime > 0;
    this.count.set(counting);
    if (counting) {
      // the ring runs down through each second and stands whole on GO; the number lands with a short settle
      const go = this.countN === 0;
      const v = go ? 1 : this.countLeft;
      if (v !== this.countDrawn) {
        const o = this.countDraw;
        o.mix = go ? 1 : 0;
        o.rail = go ? 1 : 0;
        if (this.countRing.draw(v, o)) this.countDrawn = v;
      }
      const e = easeOut(clamp01(this.countAge / 0.2));
      this.countTf.set(e >= 1 ? '' : `scale(${(1.3 - 0.3 * e).toFixed(3)})`);
      this.countOp.set(e >= 1 ? '' : e.toFixed(2));
    }
    if (this.bannerTime > 0) this.bannerTime -= dt;
    this.banner.set(this.shared && inPlay && this.bannerTime > 0 && !replaying);
    if (this.bannerAge < 0.5) {
      // the word settles into place, its two rows of marks run outwards, then the line under it
      this.bannerAge += dt;
      const a = easeOut(clamp01(this.bannerAge / 0.26));
      this.bannerWOp.set(a >= 1 ? '' : a.toFixed(2));
      this.bannerWTf.set(a >= 1 ? '' : `translateY(${((1 - a) * 0.9).toFixed(3)}rem)`);
      const b = easeOut(clamp01((this.bannerAge - 0.04) / 0.4)).toFixed(3);
      this.bannerLTf.set(`skewX(-12deg) scaleX(${b})`);
      this.bannerRTf.set(`skewX(-12deg) scaleX(${b})`);
      const c = easeOut(clamp01((this.bannerAge - 0.12) / 0.26));
      this.bannerSOp.set(c >= 1 ? '' : c.toFixed(2));
    }
    this.sbQuiet.set(this.banner.value);
    if (this.toastTime > 0) this.toastTime -= dt;
    this.toast.set(this.shared && inPlay && this.toastTime > 0 && !replaying);

    // respawn ring
    const demo = this.own && inPlay && p.isDemoed && !replaying;
    this.respawn.set(demo);
    if (demo) {
      this.respawnN.set(String(Math.max(1, Math.ceil(p.demoRespawnTimer))));
      const v = Math.round(clamp01(1 - p.demoRespawnTimer / 3) * 500) / 500;
      if (v !== this.respawnDrawn && this.respawnRing.draw(v, this.respawnDraw)) this.respawnDrawn = v;
    }

    // replay tag; a replay opens from black, the tag already up, and comes up out of it in a third of a second; at its
    // end the picture cuts to black and the match comes back out of it in half a second (reference g_full3)
    if (replaying !== this.wasReplaying) {
      this.replayAge = 0;
      this.replayFade = replaying ? 0.32 : 0.5;
    }
    this.wasReplaying = replaying;
    if (this.replayAge < 1) {
      this.replayAge += dt;
      const k = Math.min(1, Math.max(0, (this.replayAge - 0.06) / this.replayFade));
      if (this.shared) this.replayBlack.set(k >= 1 ? '0' : (1 - k * k * (3 - 2 * k)).toFixed(3));
    }
    this.replay.set(this.shared && inPlay && replaying);
    if (replaying && this.replayEl.dataset.team !== this.replayTeam) this.replayEl.dataset.team = this.replayTeam;

    // free-play strip
    this.strip.set(inPlay && !isMatch && !this.suppressStrip && !game.run); // (a training map has a panel of its own: ui/maps.ts)
    this.stripInf.set(p.unlimitedBoost);
    this.stripSlow.set(game.slowMo);

    this.ballPointer(game, this.own && inPlay && !replaying && !game.ballCam && !game.world.ballGone && m.phase !== 'ended');
    this.placePlates(game, this.own && inPlay && !replaying);
    this.introFrame(game, this.shared && inPlay && isMatch && !replaying);
  }

  // ---- projection (simulation point to screen pixels), no allocation ----
  private px = 0; private py = 0; private pw = 0; private pcx = 0; private pcy = 0;
  private project(game: Game, x: number, y: number, z: number): void {
    const cam = game.bundle.camera;
    const e = cam.matrixWorldInverse.elements, q = cam.projectionMatrix.elements;
    const wx = x * 0.5, wy = z * 0.5, wz = y * 0.5;
    const vx = e[0] * wx + e[4] * wy + e[8] * wz + e[12];
    const vy = e[1] * wx + e[5] * wy + e[9] * wz + e[13];
    const vz = e[2] * wx + e[6] * wy + e[10] * wz + e[14];
    const cx = q[0] * vx + q[8] * vz, cy = q[5] * vy + q[9] * vz, cw = -vz;
    // direction on screen for a point that is off it: a point behind the camera is pushed towards the bottom edge
    this.pcx = q[0] * vx;
    this.pcy = q[5] * (vy - Math.max(0, vz) * 1.4);
    this.pw = cw;
    const iw = 1 / (Math.abs(cw) < 1e-6 ? 1e-6 : cw);
    this.px = (cx * iw * 0.5 + 0.5) * this.W;
    this.py = (0.5 - cy * iw * 0.5) * this.H;
  }

  private arrowX = -1; private arrowY = -1; private arrowA = 0;
  private markX = -1; private markY = -1;
  private ballPointer(game: Game, on: boolean): void {
    if (!on || !game.view) {
      this.arrow.set(false);
      this.marker.set(false);
      return;
    }
    const b = game.ballPos;
    const W = this.W, H = this.H;
    this.project(game, b.x, b.y, b.z);
    const inFront = this.pw > 0.2;
    const onScreen = inFront && this.px > W * 0.03 && this.px < W * 0.97 && this.py > H * 0.04 && this.py < H * 0.96;
    if (onScreen) {
      this.arrow.set(false);
      const v = game.view.pos; // cm
      const dx = b.x * 50 - v.x, dy = b.y * 50 - v.y, dz = b.z * 50 - v.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) * 0.01;
      const far = dist > (this.marker.value ? 30 : 34);
      this.marker.set(far);
      if (far) {
        // sit just above the ball's top edge
        const sx = this.px;
        this.project(game, b.x, b.y, b.z + 2.6);
        const x = Math.round(sx * 2) / 2, y = Math.round(Math.max(H * 0.2, this.py) * 2) / 2;
        if (x !== this.markX || y !== this.markY) {
          this.markX = x;
          this.markY = y;
          this.markerEl.style.transform = `translate3d(${x}px,${y}px,0)`;
        }
        this.markerT.set(`${Math.round(dist)} m`);
      }
      return;
    }
    this.marker.set(false);
    // direction from the middle of the screen to the ball, right way round even when it is behind the camera
    let dx = this.pcx * W, dy = -this.pcy * H;
    if (!inFront && Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) dy = 1;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    // where that ray leaves the track
    let t = Infinity;
    const ox = 0.5 * W, oy = 0.5 * H;
    for (let i = 0; i < TRACK.length; i++) {
      const a = TRACK[i], c = TRACK[(i + 1) % TRACK.length];
      // the top edge drops while the tutorial card is up
      const ya = a[1] < 0.2 && this.suppressStrip ? 0.27 : a[1], yc = c[1] < 0.2 && this.suppressStrip ? 0.27 : c[1];
      const ax = a[0] * W - ox, ay = ya * H - oy, ex = (c[0] - a[0]) * W, ey = (yc - ya) * H;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const s = (ax * ey - ay * ex) / den;
      const u = (ax * dy - ay * dx) / den;
      if (s > 0 && u >= -1e-6 && u <= 1 + 1e-6 && s < t) t = s;
    }
    if (!Number.isFinite(t)) t = Math.min(W, H) * 0.4;
    const x = Math.round((ox + dx * t) * 2) / 2, y = Math.round((oy + dy * t) * 2) / 2;
    const ang = Math.round((Math.atan2(dx, -dy) * 180) / Math.PI);
    if (x !== this.arrowX || y !== this.arrowY || ang !== this.arrowA) {
      this.arrowX = x;
      this.arrowY = y;
      this.arrowA = ang;
      this.arrowEl.style.transform = `translate3d(${x}px,${y}px,0) rotate(${ang}deg)`;
    }
    this.arrow.set(true);
  }

  private plateOrder: number[] = [];
  private placePlates(game: Game, on: boolean): void {
    const view = game.view;
    for (let i = 0; i < this.plates.length; i++) {
      const pl = this.plates[i];
      const car = game.world.cars[pl.car];
      const vis = game.visuals[pl.car];
      if (!on || !car || !vis || !view || car.isDemoed) {
        pl.ok = false;
        pl.shown.set(false);
        continue;
      }
      const c = vis.pos;
      // always the same spot just above the car, at the same size (blendi, 2026-11-24: a plate that moves to keep clear
      // of another reads as that car jumping); plates may overlap, as the reference's do
      this.project(game, c.x, c.y, c.z + 2.1);
      const ok = this.pw > 0.5 && this.px > -80 && this.px < this.W + 80 && this.py > -40 && this.py < this.H + 40;
      pl.ok = ok;
      pl.shown.set(ok);
      if (!ok) continue;
      const x = Math.round(this.px * 2) / 2, y = Math.round(this.py * 2) / 2;
      if (x !== pl.x || y !== pl.y) {
        pl.x = x;
        pl.y = y;
        pl.node.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-100%)`;
      }
    }
  }
}
