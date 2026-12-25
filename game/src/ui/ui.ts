// The interface: in-play display, menus, settings, controls and the first-run tutorial.
// It only reads the game, except for the switches the contract gives it (menuOpen, paused, start, settings).
//
// Query flags: by default the title menu opens on load, except under ?manual (test harness) or ?mode=...;
// &ui=title forces it there too. window.__ui is this object, for tests.
// Online play (game.net, on Patch or with ?online): the Online entry on the title, its menus, the room code entry, the
// lobby and the online pause and full time; the flow follows the room (syncNet), whoever started it.

import './ui.css';
import type { Car } from '../sim/car.ts';
import type { WorldEvent } from '../sim/world.ts';
import type { Game } from '../game/game.ts';
import type { MatchEvent } from '../game/match.ts';
import { type Settings, defaultSettings, saveSettings } from '../game/settings.ts';
import type { CarEvent, Subsystem } from '../game/systems.ts';
import { ICON, type Action, type Device, bound, prompt, refreshPrompts, setBinds, setDevice, setPadStyle } from './glyphs.ts';
import { BIND_GROUPS, BIND_LABEL, type BindAction, PAD_FIXED, defaultBinds, padStyleOf } from '../game/binds.ts';
import { Hud, TEAM_NAME, statsTable } from './hud.ts';
import { Chat } from './chat.ts';
import { offlineScreen } from './offline.ts';
import { MapsUi } from './maps.ts';
import type { GameMap } from '../game/maps.ts';
import { PAIR_NAMES } from '../game/second.ts';
import { type Item, MenuView, type ScreenDef } from './menus.ts';
import { sizePic } from './modepics.ts';
import { motion } from './motion.ts';
import { MenuInput } from './nav.ts';
import { MouseLock } from './mouselock.ts';
import { TouchPad } from './touchpad.ts';
import { Onboarding } from './onboarding.ts';
import { PARK, Showroom } from '../game/showroom.ts';
import * as K from '../sim/consts.ts';
import { MODES, MODE_IDS, type ModeId, checkMode } from '../sim/modes.ts';
import { MUTATORS, MUTATOR_IDS, type Mutators, checkMutators, mutatorWords } from '../sim/rules.ts';
import type { Online } from '../net/online.ts';
import { FIRST, MOST, type PlayerName, SECOND, firstVisit, myName, nameText, needsName, saveName, surprise } from '../game/playername.ts';
import { BANNERS, LOGOS, type Look, STYLES, TITLES, myLook, saveLook, styleOf } from '../game/look.ts';
import { bannerHtml } from './banner.ts';
import { RANKED, type RankedGame } from '../game/rank.ts';
import { RANKED_NOTE, RankedPlay, rankTile, resultHtml } from './ranked.ts';
import { ID_LETTERS, type Social } from '../net/social.ts';
import type { Size } from '../net/rooms.ts';
import { blockedScreen, partyStrip, playersScreen, removeScreen, socialScreen } from './social.ts';
import { CodePad, MARKS, Marks, NetToast, Signal, rosterHtml } from './net.ts';

// the modes that are finished, in the order Exhibition offers them (sim/modes.ts)
const PLAYABLE: ModeId[] = [...MODE_IDS];
type Prefs = { onboarded: boolean; teamSize: 1 | 2 | 3 | 4; bot: number; unlimited: boolean; mutators: Mutators; special: Partial<Record<ModeId, Mutators>>; kind: ModeId }; // mutators: Soccer's; special: each of the other modes' own
const PREFS_KEY = 'carball.ui.v1';
const loadPrefs = (): Prefs => {
  const p: Prefs = { onboarded: false, teamSize: 1, bot: 1, unlimited: true, mutators: {}, special: {}, kind: 'soccer' };
  try {
    Object.assign(p, JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}'));
  } catch {
    // storage unavailable: defaults
  }
  p.mutators = checkMutators(p.mutators);
  p.special = Object.fromEntries(MODE_IDS.map((k) => [k, checkMutators(p.special?.[k])]));
  p.kind = PLAYABLE.includes(checkMode(p.kind)) ? checkMode(p.kind) : 'soccer';
  return p;
};

const BOT_LEVELS: [string, number][] = [['Rookie', 0.3], ['Pro', 0.6], ['All-Star', 0.9]];
const CAR_NAMES: Record<string, string> = { panda: 'Panda', 'box-hatch': 'Hatch', wedge: 'Wedge', 'cartoon-sports': 'Sports', 'rally-hatch': 'Rally', 'cartoon-suv': 'SUV', 'toon-muscle': 'Muscle', offroad: 'Offroad', 'cyber-muscle': 'Cyber' };
// a menu box with a mode's picture on it: public/modes/<name>.webp (drawn by assets-src/modes/draw.js)
const withPic = (pic: string, item: Item): Item => ({ ...item, pic } as Item);
const carName = (slug: string): string => CAR_NAMES[slug] ?? (slug.split('-').pop() ?? slug);

// hooks other systems may offer; every use is optional
type SoundHooks = { ui?: (name: string) => void; nowPlaying?: unknown; next?: () => void; applySettings?: (s: Settings) => void };
type GameHooks = { setPlayerCar?: (slug: string) => void; playerCar?: string; carChoices?: string[]; fantasy?: boolean; hasFantasy?: boolean; setFantasy?: (on: boolean) => void | Promise<void> };
type Credits = { sections: { title?: string; items?: { name?: string; by?: string; licence?: string; url?: string }[] }[] };
type BundleHooks = { applyVideo?: (v: Settings['video']) => void; setQuality?: (q: string) => void };

const int = (v: number): string => String(Math.round(v));
const dec = (n: number) => (v: number): string => v.toFixed(n);
const pct = (v: number): string => `${Math.round(v * 100)}%`;

export class Ui implements Subsystem {
  private game!: Game;
  private root!: HTMLElement;
  hud!: Hud;
  private halves: [Hud, Hud] | null = null; // two on one keyboard: what belongs to each player, in their half
  private chat!: Chat;
  menu!: MenuView;
  private maps!: MapsUi; // training maps (maps.ts)
  private mapFrom: string[] = []; // the screens a training map was started from, to go back to
  private nav = new MenuInput();
  private ob!: Onboarding;
  private mouse!: MouseLock;
  private escQuiet = 0; // just paused by the mouse coming back: the same Esc must not also close the menu
  private prefs = loadPrefs();
  private stack: string[] = [];
  private ctlTab = 0; // controls: 0 controller, 1 keyboard
  private binding: { device: Device; action: BindAction } | null = null;
  private bindBox: HTMLElement | null = null;
  private closing = false; // menus are shut but the button that shut them is still down
  private attract = false; // the home screen's parked car is showing (no session of the player's own is running)
  readonly room = new Showroom();
  private tutorial = false;
  private afterTutorial: (() => void) | null = null;
  private endTimer = 0;
  private endInfo = { winner: 0, overtime: false };
  private saveIn = 0;
  private basePixelRatio = 1;
  private nowPlayingShown = '';
  private ready = false;
  private credits: Credits | null = null;
  private creditsFailed = false;
  // online
  private net: Online | null = null;
  private netDirty = false;
  private ranked = new RankedPlay();
  private netSeen = { phase: '', active: false, hostId: '', code: '', sig: '' };
  private netNames = new Map<string, string>();
  private lastCode = ''; // the room this page was last in (for Rejoin)
  private tryCode = ''; // the code last typed
  private retry: (() => Promise<void>) | null = null;
  private joinWait = 0;
  private inviteText = '';
  private inviteCopied = false;
  private code = new CodePad();
  // friends and parties (ui/social.ts)
  private social: Social | null = null;
  private friendPad = new CodePad([ID_LETTERS.slice(0, 10), ID_LETTERS.slice(10)], 'Send');
  private idCopied = false;
  private unfriend = ''; // the friend whose Remove was pressed once
  private blockSure = ''; // the same for a player in this match
  private marks = new Marks();
  private touch!: TouchPad;
  private signal!: Signal;
  private netToast!: NetToast;

  // ---- for tests ----
  get screen(): string {
    return this.stack[this.stack.length - 1] ?? '';
  }
  get focusId(): string {
    return this.menu.visible ? this.menu.focusedId() : '';
  }

  init(game: Game): void {
    this.game = game;
    setBinds(game.settings.binds);
    const root = document.createElement('div');
    root.className = 'kui dev-keys';
    const q = new URLSearchParams(location.search);
    if (q.has('manual') && q.get('uianim') !== '1') {
      motion.on = false;
      root.classList.add('instant');
    }
    game.hud.querySelector('.kui')?.remove();
    game.hud.appendChild(root);
    this.root = root;
    this.hud = new Hud(root);
    this.chat = new Chat(root);
    this.ob = new Onboarding(root);
    this.touch = new TouchPad(game, root);
    this.mouse = new MouseLock(game.bundle.renderer.domElement);
    this.menu = new MenuView(root, (n) => this.sfx(n));
    this.menu.onPointer = () => { game.input.usingPad = false; };
    this.maps = new MapsUi(game, root, {
      open: (id) => this.open(id), back: () => this.back(), screen: () => this.screen,
      render: (keep, focusId) => this.render(keep, focusId),
      play: (m, from) => this.startMap(m, from),
      askName: (stack, then) => this.askName(stack, then),
      goTo: (stack) => { this.stack = stack; this.render(); }, leave: () => this.leaveMap(),
    });
    this.ob.onDone = () => this.finishTutorial();
    this.signal = new Signal(root);
    this.netToast = new NetToast(root);
    this.listenCodeEntry();
    this.hud.reset(game, true);
    this.basePixelRatio = game.bundle.renderer.getPixelRatio();
    if (game.settings.video.resolutionScale !== 1) this.applyVideo();
    (window as unknown as { __ui: Ui }).__ui = this;
    document.addEventListener('fullscreenchange', () => { if (this.screen === 'settings') this.menu.refresh(); });
    this.ready = true;
    const wantTitle = q.get('ui') === 'title' || q.get('ui') === 'welcome' || (!q.has('manual') && !q.has('mode') && q.get('ui') !== 'play');
    if (wantTitle) this.goTitle();
    // the very first visit: make a player, then the home screen (?ui=welcome shows it again, for trying it out)
    if (q.get('ui') === 'welcome' || (wantTitle && !q.has('manual') && firstVisit())) this.askName([], () => { this.stack = ['title']; this.render(); });
  }

  private ballCamSeen = 0;
  private sound(): SoundHooks | null {
    return (this.game.systems.find((s) => 'ui' in s) as SoundHooks | undefined) ?? null;
  }
  private sfx(name: string): void {
    try {
      this.sound()?.ui?.(name);
    } catch {
      // the sound system is optional
    }
  }
  private savePrefs(): void {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch {
      // ignore
    }
  }

  // ---- flow ----
  private open(id: string): void {
    if (id === 'controls') this.ctlTab = this.game.input.usingPad ? 0 : 1; // opens on the device in hand
    this.stack.push(id);
    this.render();
  }
  private back(): void {
    this.flushSettings();
    this.stack.pop();
    if (this.stack.length) this.render();
    else this.closeMenus();
  }
  private render(keep = false, focusId?: string): void {
    const id = this.screen;
    if (!id) return;
    this.game.menuOpen = true;
    this.closing = false;
    this.room.showCar = !this.stack.includes('play'); // the Play menu and all it opens have no car behind them
    this.menu.show(this.build(id), { keep, focusId });
    if (id === 'join' || id === 'addfriend') this.pad.attach(this.root);
    this.maps.drawn();
    this.marks.bind(this.root);
  }
  private closeMenus(): void {
    this.flushSettings();
    this.stack = [];
    this.menu.hide();
    this.closing = true; // the game takes input again once accept/back are let go
  }

  private goTitle(): void {
    this.tutorial = false;
    this.ob.stop();
    this.hud.suppressStrip = false;
    this.endTimer = 0;
    this.startAttract();
    this.game.paused = false;
    this.stack = ['title'];
    this.render();
  }
  private startAttract(): void {
    const g = this.game;
    this.attract = true;
    g.start({ mode: 'freeplay', unlimitedBoost: false });
    g.player.place(PARK.x, PARK.y, K.CAR_SPAWN_REST_Z * K.TO_CM, PARK.yaw);
    g.showroom = this.room;
    // the party's cars beside it; the camera pulls back for them (game/showroom.ts)
    this.room.onParty = () => { if (this.attract) this.startAttract(); };
    this.room.friends.forEach((_, i) => {
      const at = this.room.spot(i + 1);
      g.world.addCar(0, { ...K.CAR_HATCH }).place(at.x, at.y, K.CAR_SPAWN_REST_Z * K.TO_CM, at.yaw);
    });
    g.rebuildVisuals(); // drawn where they are parked from the first frame
    g.ballCam = true;
    g.camInput.ballCam = true;
  }
  // A session of the player's own begins: the camera goes back behind the car.
  private stopAttract(): void {
    this.attract = false;
    this.game.showroom = null;
  }
  private pause(): void {
    this.game.paused = true;
    this.stack = ['pause'];
    this.render(false, 'resume');
    this.sfx('select');
  }
  private resume(): void {
    this.closeMenus();
  }

  // Every mode starts at once (blendi, 2026-11-25: "let them get straight in"); How to play is among the modes
  // for whoever wants it, and nobody is asked first.
  private begin(run: () => void): void {
    run();
  }
  private startMatch(): void {
    const g = this.game;
    this.stopAttract();
    this.tutorial = false;
    g.paused = false;
    g.start({ mode: 'match', teamSize: this.prefs.teamSize, botSkill: BOT_LEVELS[this.prefs.bot][1], unlimitedBoost: false, mutators: this.muts, kind: this.prefs.kind });
    g.ballCam = true;
    this.closeMenus();
  }
  // Offline: two people on this keyboard, one against one
  private startOffline(): void {
    const g = this.game;
    this.stopAttract();
    this.tutorial = false;
    g.paused = false;
    if (!this.halves) {
      this.halves = [new Hud(this.root), new Hud(this.root)];
      this.halves.forEach((h, i) => {
        h.setPart(i ? 'right' : 'left');
        this.root.insertBefore(h.root, this.hud.root); // under the shared display and the menus
      });
    }
    g.start({ mode: 'match', teamSize: 1, unlimitedBoost: false, local2: true });
    this.closeMenus();
  }
  // Which kind of match Exhibition and a room of this player's own play.
  private kindRow(): Item {
    const p = this.prefs;
    return { kind: 'choice', id: 'kind', label: 'Game', options: PLAYABLE.map((k) => MODES[k].name), get: () => PLAYABLE.indexOf(p.kind), set: (i) => { p.kind = PLAYABLE[i]; this.savePrefs(); this.net?.setMode(p.kind); this.net?.setMutators(this.muts); this.render(true, 'kind'); } };
  }
  // Exhibition's mutators, kept for next time (choices that are normal are left out). Each game has its own, so what is
  // changed for Soccer never reaches the special ones, nor the other way round.
  private get muts(): Mutators { return this.prefs.kind === 'soccer' ? this.prefs.mutators : this.prefs.special[this.prefs.kind] ?? {}; }
  private setMutators(m: Mutators): void {
    if (this.prefs.kind === 'soccer') this.prefs.mutators = checkMutators(m);
    else this.prefs.special[this.prefs.kind] = checkMutators(m);
    this.savePrefs();
    this.net?.setMutators(this.muts); // (in a room of this player's own: for everyone in it)
  }
  private startFreeplay(): void {
    const g = this.game;
    this.stopAttract();
    this.tutorial = false;
    g.paused = false;
    g.start({ mode: 'freeplay', unlimitedBoost: this.prefs.unlimited });
    this.closeMenus();
  }
  // A training map (maps.ts): free play with the map's own pieces, start and goal
  private startMap(m: GameMap, from: string[]): void {
    const g = this.game;
    this.stopAttract();
    this.tutorial = false;
    this.mapFrom = from;
    g.paused = false;
    g.start({ mode: 'freeplay', unlimitedBoost: m.map.boost === 'unlimited', mutators: m.map.boost === 'normal' ? {} : { boost: m.map.boost }, map: m });
    this.closeMenus();
  }
  private leaveMap(): void {
    const back = this.mapFrom;
    this.goTitle();
    this.stack = [...back];
    this.render();
  }
  private startTutorial(): void {
    const g = this.game;
    this.stopAttract();
    this.tutorial = true;
    g.paused = false;
    g.start({ mode: 'freeplay', unlimitedBoost: false });
    this.hud.suppressStrip = true;
    this.ob.begin(g);
    this.closeMenus();
  }
  private finishTutorial(): void {
    this.tutorial = false;
    this.ob.stop();
    this.hud.suppressStrip = false;
    this.prefs.onboarded = true;
    this.savePrefs();
    const next = this.afterTutorial;
    this.afterTutorial = null;
    if (next) next();
    else this.goTitle();
  }
  private restart(): void {
    if (this.tutorial) this.startTutorial();
    else if (this.game.options.map) this.startMap(this.game.options.map, this.mapFrom);
    else if (this.game.options.local2) this.startOffline();
    else if (this.game.options.mode === 'match') this.startMatch();
    else this.startFreeplay();
  }

  // ---- screens ----
  private build(id: string): ScreenDef {
    const g = this.game;
    const p = this.prefs;
    const btn = (bid: string, label: string, act: () => void, primary = false): Item => ({ kind: 'button', id: bid, label, act, primary });
    const tile = (bid: string, label: string, sub: string, act: () => void, wide = false): Item => ({ kind: 'button', id: bid, label, sub, act, wide });
    const soon = (bid: string, label: string): Item => ({ kind: 'button', id: bid, label, soon: true, act: () => {} }); // not made yet
    const back = (): void => this.back();
    const hooks = g as unknown as GameHooks;
    // the car models the game has loaded (it remembers the pick itself)
    const cars = hooks.carChoices ?? [];
    const picked = cars.includes(hooks.playerCar ?? '') ? hooks.playerCar as string : cars[0] ?? '';
    // Fantasy mode: the players as characters, or the plain game with its cars (game.ts setFantasy)
    const fantasyItem: Item[] = hooks.hasFantasy ? [{
      kind: 'choice', id: 'fantasy', label: 'Fantasy mode', options: ['Off', 'On'],
      get: () => (hooks.fantasy ? 1 : 0),
      set: (i) => { void Promise.resolve(hooks.setFantasy?.(i === 1)).then(() => { if (this.screen === 'garage') this.render(true); }); },
    }] : [];
    switch (id) {
      // home: the buttons in the bottom left corner, the car in the middle
      case 'title':
        return {
          id, title: 'Kickoff', layout: 'home', wordmark: true, startOn: 'play', hints: ['move', 'select'],
          items: [
            btn('play', 'Play', () => this.open('play')),
            btn('garage', 'Garage', () => this.open('garage')),
            btn('settings', 'Settings', () => this.open('settings')),
            btn('controls', 'Controls', () => this.open('controls')),
            btn('credits', 'Credits', () => this.open('credits')),
            // bottom right (social.css), with the number of requests and invites that wait for an answer
            ...(this.social ? [{ ...btn('social', 'Social', () => this.openSocial()), note: String(this.social.asks.length + this.social.invites.length || '') } as Item] : []),
          ],
          body: this.social ? partyStrip(this.social) : '',
        };
      case 'social': return socialScreen(this.social as Social, {
        back, blocked: () => this.open('blocked'), addFriend: () => { this.friendPad.clear(); this.open('addfriend'); }, edit: () => { this.unfriend = ''; this.open('unfriend'); }, copy: () => { void this.copyId(); }, copied: this.idCopied,
      });
      case 'addfriend':
        return { id, title: 'Add a friend', kicker: 'Type their friend ID', layout: 'center', back, items: [], body: this.friendPad.html(), hints: ['move', 'select', ['erase', 'Delete'], ['confirm', 'Send'], 'back'] };
      case 'unfriend':
        return removeScreen(this.social as Social, this.unfriend, (f) => {
          if (this.unfriend === f) { this.unfriend = ''; this.social?.remove(f); if (!this.social?.friends.length) { this.back(); return; } } else this.unfriend = f;
          this.render(true);
        }, back);
      case 'players':
        return playersScreen(this.net?.met ?? [], this.blockSure, (who) => {
          const m = this.net?.met.find((x) => x.id === who);
          if (m?.tag) { this.net?.unblock(m.tag); return; }
          if (this.blockSure === who) { this.blockSure = ''; this.net?.block(who); } else this.blockSure = who; // (drawn again when the server has noted it)
          this.render(true);
        }, back);
      case 'blocked': return blockedScreen((tag) => this.net?.unblock(tag), back);
      // the Play menu: a box for each kind of game. A new mode starts here: take `soon` off its button (or add one)
      // and give it what it runs. Nothing happens on a button that is `soon`.
      case 'play':
        return {
          id, title: 'Play', layout: 'tiles', back, startOn: 'casual',
          items: [
            withPic('casual', tile('casual', 'Casual', 'Online, just for fun', () => this.goOnline('casual'), true)),
            withPic('ranked', tile('ranked', 'Ranked', 'Online, win to rank up', () => this.goOnline('ranked'), true)),
            withPic('training', tile('training', 'Training', 'Practice on your own', () => this.open('training'))),
            withPic('exhibition', tile('exhibition', 'Exhibition', 'Bots or your party', () => this.open('exhibition'))),
            ...(this.net ? [withPic('private', tile('online', 'Private match', 'Join with a code', () => this.goOnline('online')))] : []),
            withPic('offline', tile('offline', 'Offline', '2 players, 1 keyboard', () => this.open('offline'))),
          ],
        };
      // against other people online: a size starts the search at once (net.queue; netScreen shows it), and the party comes along
      case 'casual': {
        const party = this.social?.party.length ?? 1, leads = this.social?.leads ?? true;
        return {
          id, title: 'Casual', kicker: 'Online', layout: 'tiles', back,
          items: [
            ...([1, 2, 3, 4] as const).map((n) => withPic(`${n}v${n}`, party > n ? { ...soon(`s${n}`, `${n}v${n}`), sub: n === 1 ? 'Not with a party' : 'Party too big' } as Item
              : tile(`s${n}`, `${n}v${n}`, party < 2 ? 'Find a match' : leads ? 'With your party' : 'Your leader starts', () => this.netGo(() => (this.net as Online).queue(n))))),
            // the other kinds of match: open once PLAYABLE (at the top) has them
            ...(['floor', 'hoops', 'volleyball', 'homing'] as const).map((k) => withPic(k, !PLAYABLE.includes(k) ? soon(k, MODES[k].name) : party > MODES[k].size ? { ...soon(k, MODES[k].name), sub: 'Party too big' } as Item
              : tile(k, MODES[k].name, party > 1 && !leads ? 'Your leader starts' : 'Find a 2v2 match', () => this.netGo(() => (this.net as Online).queue(MODES[k].size, { mode: k }))))),
          ],
        };
      }
      // the same games with points and ranks (game/rank.ts has the list). A party has to fit on one team, and 1v1 is for
      // a player alone.
      case 'ranked': {
        const party = this.social?.party.length ?? 1, leads = this.social?.leads ?? true;
        return {
          id, title: 'Ranked', kicker: 'Online', layout: 'tiles', back, body: RANKED_NOTE,
          items: RANKED.map((r): Item => {
            const pic = r.mode === 'soccer' ? `${r.size}v${r.size}` : r.id;
            if (r.soon) return withPic(pic, soon(r.id, r.label));
            if (party > r.size) return withPic(pic, { kind: 'button', id: r.id, label: r.label, soon: true, sub: r.size === 1 ? 'Not with a party' : 'Party too big', act: () => {} });
            return withPic(pic, { kind: 'button', id: r.id, label: r.label, ...rankTile(r), ...(leads ? {} : { sub: 'Your leader starts' }), act: () => this.queueRanked(r) });
          }),
        };
      }
      // a ranked match that ended early: the player left it, or everyone on the other side did
      case 'rankresult': {
        const r = this.ranked.last;
        return {
          id, title: r?.won ? 'Victory' : 'Match left', kicker: r?.alone ? 'The other team left' : 'Counts as a loss', layout: 'center', back, hints: ['select', 'back'],
          body: r ? resultHtml(r) : '', items: [btn('ok', 'OK', back, true)],
        };
      }
      case 'training':
        return {
          id, title: 'Training', layout: 'tiles', back,
          items: [
            // straight in: unlimited boost is switched inside free play (pause)
            withPic('freeplay', tile('freeplay', 'Free play', 'Just you and the ball', () => this.begin(() => this.startFreeplay()))),
            withPic('howto', tile('howto', 'How to play', 'Learn the controls', () => { this.afterTutorial = null; this.startTutorial(); })),
            withPic('maps', tile('maps', 'Maps', 'Play, build and share', () => this.open('maps'))),
          ],
        };
      case 'exhibition': {
        const party = (this.social?.party.length ?? 1) > 1;
        return {
          id, title: 'Exhibition', kicker: [party ? 'With your party' : 'Against bots', ...(mutatorWords(this.muts).length > 3 ? [`${mutatorWords(this.muts).length} mutators on`] : mutatorWords(this.muts))].join('  ·  '), layout: 'tiles', back, startOn: `s${p.teamSize}`,
          items: [
            ...([1, 2, 3, 4] as const).map((n) => withPic(sizePic(p.kind, n), party ? tile(`s${n}`, `${n}v${n}`, 'With your party', () => this.startWithParty(n)) : tile(`s${n}`, `${n}v${n}`, n === 1 ? 'You and 1 bot' : `You and ${n * 2 - 1} bots`, () => { p.teamSize = n; this.savePrefs(); this.begin(() => this.startMatch()); }))),
            { ...this.kindRow(), foot: true } as Item,
            { foot: true, kind: 'choice', id: 'bot', label: 'Bot level', options: BOT_LEVELS.map((b) => b[0]), get: () => p.bot, set: (i) => { p.bot = i; this.savePrefs(); } },
            btn('mutators', p.kind === 'soccer' ? 'Match settings' : `${MODES[p.kind].name} settings`, () => this.open('mutators')),
          ],
        };
      }
      // Exhibition's own settings: a row for each mutator in the list in sim/rules.ts
      case 'mutators':
        return {
          id, title: p.kind === 'soccer' ? 'Match settings' : `${MODES[p.kind].name} settings`, kicker: p.kind === 'soccer' ? 'Exhibition' : `Exhibition  ·  only for ${MODES[p.kind].name}`, layout: 'center', back, hints: ['move', 'adjust', 'back'],
          items: [
            // in a room with others: bots only if the host wants them (alone there are always bots)
            ...(this.net && this.stack.includes('lobby') && this.net.state.players.length > 1 ? [{
              kind: 'choice', id: 'bots', label: 'Bots', options: ['Off', 'On'], get: () => (this.net?.state.bots ? 1 : 0), set: (i: number) => this.net?.setBots(i === 1),
            } as Item] : []),
            ...(this.stack.includes('lobby') ? [this.kindRow()] : []), // (Exhibition has it on its own screen)
            ...MUTATOR_IDS.map((mid): Item => {
              const { label, normal, choices } = MUTATORS[mid] as { label: string; normal: string; choices: Record<string, { name: string }> };
              const keys = Object.keys(choices);
              return {
                kind: 'choice', id: mid, label, options: keys.map((c) => choices[c].name), get: () => keys.indexOf(this.muts[mid] ?? normal),
                set: (i) => this.setMutators({ ...this.muts, [mid]: keys[i] }),
              };
            }),
            { foot: true, ...btn('normal', 'Back to normal', () => { this.setMutators({}); this.menu.refresh(); }) },
          ],
        };
      // two people on one keyboard (offline.ts)
      case 'offline': return offlineScreen(g, carName, () => this.startOffline(), back);
      case 'maps': case 'lessons': case 'gamemaps': case 'yourmaps': case 'community': case 'map': case 'mapedit': return this.maps.build(id) as ScreenDef;
      case 'name': return this.nameScreen();
      case 'garage':
        return {
          id, title: 'Garage', kicker: `Your car: ${carName(picked)}`, layout: 'corner', back, hints: ['move', 'select', 'back'],
          items: [
            ...fantasyItem,
            btn('player', 'Your player', () => this.askName(['title', 'garage'], () => this.back())),
            // one button a car: choosing it puts it on the pitch at once
            ...cars.map((slug) => btn(`car-${slug}`, carName(slug), () => { hooks.setPlayerCar?.(slug); this.render(true); })),
          ],
          startOn: `car-${picked}`,
        };
      case 'pause': {
        const m = g.match;
        const net = this.net;
        if (net && net.active) {
          // online the match goes on behind the menu, and nothing here starts anything else
          return {
            id, title: 'Match live', kicker: `${TEAM_NAME[0]} ${m.score[0]} – ${m.score[1]} ${TEAM_NAME[1]}`, layout: 'center', back: () => this.resume(),
            items: [
              btn('resume', 'Resume', () => this.resume()),
              btn('settings', 'Settings', () => this.open('settings')),
              btn('controls', 'Controls', () => this.open('controls')),
              ...this.playersButton(),
              btn('leave', this.ranked.leaveCost ? `Leave (−${this.ranked.leaveCost} points)` : 'Leave match', () => net.leave()),
            ],
          };
        }
        const kicker = this.tutorial ? 'How to play' : m.mode === 'match' ? `${TEAM_NAME[0]} ${m.score[0]} – ${m.score[1]} ${TEAM_NAME[1]}` : g.run ? g.run.title : 'Free play';
        const snd = this.sound();
        const track = this.trackName();
        this.nowPlayingShown = track;
        return {
          id, title: 'Paused', kicker, layout: 'center', back: () => this.resume(), hints: m.mode === 'freeplay' ? ['move', 'adjust', 'select', 'back'] : undefined,
          body: track ? `<div class="np-chip">${ICON.note}<span class="np-t">${track.replace(/[<&]/g, '')}</span></div>` : '',
          items: [
            btn('resume', 'Resume', () => this.resume()),
            btn('restart', 'Restart', () => this.restart()),
            ...(g.run ? [btn('leavemap', this.mapFrom.includes('mapedit') ? 'Back to the map maker' : this.mapFrom.includes('lessons') ? 'Back to the lessons' : 'Back to the maps', () => this.leaveMap())] : []),
            // free play: unlimited boost switches here, at once (blendi, 2026-11-24: not a choice made before going in)
            ...(m.mode === 'freeplay' && !this.tutorial && !g.run ? [{
              kind: 'choice', id: 'unlimited', label: 'Unlimited boost', options: ['On', 'Off'], get: () => (g.player.unlimitedBoost ? 0 : 1),
              set: (i: number) => { const on = i === 0; g.setUnlimitedBoost(on); p.unlimited = on; this.savePrefs(); },
            } as Item] : []),
            ...(m.mode === 'freeplay' ? [{
              kind: 'choice', id: 'slowmo', label: 'Slow motion', options: ['On', 'Off'], get: () => (g.slowMo ? 0 : 1), set: (i: number) => g.setSlowMo(i === 0),
            } as Item] : []),
            ...(this.tutorial ? [btn('skipTutorial', 'Skip tutorial', () => this.finishTutorial())] : []),
            btn('settings', 'Settings', () => this.open('settings')),
            btn('controls', 'Controls', () => this.open('controls')),
            ...(track && typeof snd?.next === 'function' ? [btn('nextTrack', 'Next track', () => { try { snd.next?.(); } catch { /* optional */ } })] : []),
            btn('credits', 'Credits', () => this.open('credits')),
            btn('menu', 'Main menu', () => this.goTitle()),
          ],
        };
      }
      case 'end': {
        const m = g.match;
        const won = this.endInfo.winner === g.player.team;
        const l = g.player.team, r = 1 - l;
        const cls = ['blue', 'orange'];
        const def: ScreenDef = {
          id, title: g.second ? `${PAIR_NAMES[this.endInfo.winner]} wins` : won ? 'Victory' : 'Defeat', kicker: this.endInfo.overtime ? 'Overtime' : 'Full time', layout: 'center', hints: ['move', 'select'],
          body: `<div class="end-top"><div class="end-score"><div class="es-side ${cls[l]}"><span class="es-team">${TEAM_NAME[l]}</span><span class="es-n">${m.score[l]}</span></div>
            <i class="es-dash"></i><div class="es-side ${cls[r]}"><span class="es-n">${m.score[r]}</span><span class="es-team">${TEAM_NAME[r]}</span></div></div>`
            + (m.mvp >= 0 ? `<div class="end-banner"><b>MVP<small>${m.stats.players[m.mvp]?.score ?? 0} points</small></b><div>${this.hud.bannerFor(g, m.mvp)}</div></div>` : '') + '</div>'
            + (this.net?.active && this.net.state.ranked && this.ranked.last ? resultHtml(this.ranked.last) : '')
            + statsTable(g, (c) => this.hud.nameFor(g, c), m.mvp, (c) => this.hud.isBot(g, c)),
          items: this.net && this.net.active && this.net.state.ranked
            ? this.rankedNext(this.net)
            : this.net && this.net.active
            ? (this.net.state.host ? [btn('rematch', 'Rematch', () => this.net?.start(), true), btn('lobby', 'Lobby', () => this.net?.toLobby())] : [btn('leave', 'Leave', () => this.net?.leave())])
            : [btn('again', 'Play again', () => (g.options.local2 ? this.startOffline() : this.startMatch()), true), btn('menu', 'Menu', () => this.goTitle())],
        };
        if (this.net?.active) def.items.push(...this.playersButton());
        if (this.net && this.net.active && !this.net.state.host && !this.net.state.ranked) {
          def.body += `<div class="net-line">${MARKS}<span>Waiting for host</span></div>`;
          def.hints = ['select'];
        }
        return def;
      }
      case 'online': case 'join': case 'joining': case 'lobby': case 'quick': case 'neterr':
        return this.netScreen(id);
      case 'credits':
        this.loadCredits();
        return { id, title: 'Credits', layout: 'wide', back, hints: ['scroll', 'back'], items: [], body: this.creditsBody() };
      case 'controls':
        return this.controlsScreen();
      default:
        return this.settingsScreen();
    }
  }

  // ---- controls: rebinding, one list per device ----
  private controlsScreen(): ScreenDef {
    const dev: Device = this.ctlTab === 0 ? 'pad' : 'keys';
    const items: Item[] = [
      { kind: 'tabs', id: 'tabs', tabs: ['Controller', 'Keyboard'], get: () => this.ctlTab, set: (i) => { this.ctlTab = i; this.render(true, this.menu.focusedId() === 'tabs' ? 'tabs' : undefined); } },
    ];
    for (const g of BIND_GROUPS) {
      let head: string | undefined = g.title; // on the group's first row
      for (const a of g.actions) {
        if (dev === 'pad' && PAD_FIXED.includes(a)) continue;
        items.push({ kind: 'bind', id: a, label: BIND_LABEL[a], glyphs: () => bound(a, dev), act: () => this.startBind(dev, a), head });
        head = undefined;
      }
    }
    items.push({ kind: 'button', id: 'defaults', label: 'Reset to default', foot: true, act: () => {
      const d = defaultBinds();
      if (dev === 'pad') this.game.settings.binds.pad = d.pad;
      else this.game.settings.binds.keys = d.keys;
      this.bindsChanged();
    } });
    return { id: 'controls', title: 'Controls', layout: 'settings', back: () => this.back(), hints: ['move', 'select', 'tabs', 'back'], items, startOn: 'forward' };
  }

  private startBind(device: Device, action: BindAction): void {
    this.binding = { device, action };
    if (!this.bindBox) {
      const box = document.createElement('div');
      box.className = 'bind-box';
      this.root.appendChild(box);
      this.bindBox = box;
    }
    const cancel = device === 'pad' ? prompt('pause', 'pad') : prompt('back', 'keys');
    this.bindBox.innerHTML = `<div class="bind-card"><div class="bind-t">${BIND_LABEL[action]}</div><div class="bind-q">${device === 'pad' ? 'Press a button' : 'Press a key'}</div><div class="bind-c">${cancel}<span>Cancel</span></div></div>`;
    this.bindBox.classList.add('on');
    this.game.input.listen(device, (code) => {
      this.bindBox?.classList.remove('on');
      this.binding = null;
      if (code === null) return;
      const b = this.game.settings.binds;
      const list = (device === 'pad' ? b.pad[action] : b.keys[action]) as (string | number)[];
      // the new button takes the first place; a second one stays unless it is the same
      const next = [code, ...list.slice(1).filter((x) => x !== code)];
      if (device === 'pad') b.pad[action] = next as number[];
      else b.keys[action] = next as string[];
      this.bindsChanged();
    });
  }

  private bindsChanged(): void {
    setBinds(this.game.settings.binds);
    saveSettings(this.game.settings);
    refreshPrompts(this.root);
    if (this.screen === 'controls') this.render(true, this.menu.focusedId());
  }

  private trackName(): string {
    const np = this.sound()?.nowPlaying;
    if (!np) return '';
    if (typeof np === 'string') return np;
    const o = np as { title?: string; name?: string; artist?: string };
    const t = o.title ?? o.name ?? '';
    return o.artist && t ? `${t} · ${o.artist}` : t;
  }

  private settingsScreen(): ScreenDef {
    const s = this.game.settings;
    const slider = <G extends keyof Settings>(group: G, key: keyof Settings[G] & string, label: string, min: number, max: number, step: number, fmt: (v: number) => string): Item => ({
      kind: 'slider', id: key, label, min, max, step, fmt,
      get: () => s[group][key] as unknown as number,
      set: (v) => { (s[group] as Record<string, unknown>)[key] = v; this.changed(group, key); },
    });
    const choice = <G extends keyof Settings>(group: G, key: keyof Settings[G] & string, label: string, options: string[], values: unknown[]): Item => ({
      kind: 'choice', id: key, label, options,
      get: () => Math.max(0, values.indexOf(s[group][key])),
      set: (i) => { (s[group] as Record<string, unknown>)[key] = values[i]; this.changed(group, key); },
    });
    const onOff = <G extends keyof Settings>(group: G, key: keyof Settings[G] & string, label: string): Item => choice(group, key, label, ['Off', 'On'], [false, true]);
    // every option at once: each group with its heading (menus.ts sets the groups side by side)
    const group = (head: string, items: Item[]): Item[] => { items[0].head = head; return items; };
    const reset = (id: 'camera' | 'controls' | 'audio' | 'video', label: string): Item => ({ kind: 'button', id: `reset-${id}`, label, foot: true, act: () => {
      Object.assign(s[id], defaultSettings()[id]);
      for (const k of Object.keys(s[id])) this.changed(id, k);
      this.menu.refresh();
    } });
    const camera = group('Camera', [
      slider('camera', 'fov', 'Field of view', 60, 110, 1, int),
      slider('camera', 'distance', 'Distance', 100, 400, 10, int),
      slider('camera', 'height', 'Height', 40, 200, 10, int),
      slider('camera', 'angle', 'Angle', -15, 0, 1, int),
      slider('camera', 'stiffness', 'Stiffness', 0, 1, 0.05, dec(2)),
      slider('camera', 'swivelSpeed', 'Swivel speed', 1, 10, 0.1, dec(1)),
      slider('camera', 'transitionSpeed', 'Transition speed', 1, 2, 0.05, dec(2)),
      onOff('camera', 'shake', 'Camera shake'),
      choice('camera', 'ballCamToggle', 'Ball camera', ['Toggle', 'Hold'], [true, false]),
      onOff('camera', 'invertSwivel', 'Invert swivel'),
    ]);
    const controls = group('Controls', [
      slider('controls', 'steeringSensitivity', 'Steering sensitivity', 1, 10, 0.01, dec(2)),
      slider('controls', 'aerialSensitivity', 'Aerial sensitivity', 1, 10, 0.01, dec(2)),
      slider('controls', 'deadzone', 'Controller deadzone', 0, 0.75, 0.01, dec(2)),
      slider('controls', 'dodgeDeadzone', 'Dodge deadzone', 0.1, 1, 0.01, dec(2)),
      onOff('controls', 'levelAssist', 'Leveling assist'),
      onOff('controls', 'vibration', 'Vibration'),
    ]);
    const audio = group('Audio', [
      slider('audio', 'master', 'Master', 0, 1, 0.05, pct),
      slider('audio', 'sfx', 'Effects', 0, 1, 0.05, pct),
      slider('audio', 'music', 'Music', 0, 1, 0.05, pct),
      slider('audio', 'crowd', 'Crowd', 0, 1, 0.05, pct),
    ]);
    const video = group('Video', [
      (() => {
        // choosing a tier (or Auto again) is remembered as the player's own pick
        const q = choice('video', 'quality', 'Quality', ['Auto', 'Low', 'Medium', 'High'], ['auto', 'low', 'medium', 'high']);
        const set = (q as { set: (i: number) => void }).set;
        (q as { set: (i: number) => void }).set = (i) => { s.video.qualityPicked = true; set(i); };
        return q;
      })(),
      slider('video', 'resolutionScale', 'Resolution scale', 0.5, 1, 0.05, pct),
      choice('video', 'awards', 'Awards', ['Off', 'On'], ['off', 'default']),
      onOff('video', 'readout', 'Smoothness readout'),
      // not a stored setting: the row shows what the browser says, and a refused request leaves it as it was
      { kind: 'choice', id: 'fullscreen', label: 'Fullscreen', options: ['Off', 'On'], get: () => (document.fullscreenElement ? 1 : 0), set: (i) => this.setFullscreen(i === 1) },
    ]);
    // only on a touchscreen, so a computer's settings stay as they are
    const touch = this.game.input.usingTouch ? group('Touch', [onOff('controls', 'oneThumb', 'One-thumb buttons')]) : [];
    // to tell a friend, who types it in under Social
    const social = this.social, friend = social ? group('Friends', [
      { kind: 'button', id: 'friendid', label: 'Your friend ID', note: social.id || 'Not connected', act: () => { if (social.id) void this.copyId(); } },
    ]) : [];
    return {
      id: 'settings', title: 'Settings', layout: 'settings', back: () => this.back(), hints: ['move', 'adjust', 'select', 'back'],
      items: [
        ...camera, ...controls, ...friend, ...audio, ...video, ...touch,
        reset('camera', 'Reset camera'), reset('controls', 'Reset controls'), reset('audio', 'Reset audio'), reset('video', 'Reset video'),
      ],
    };
  }

  // A setting changed: it is already in game.settings (the camera and input read it every frame); apply the rest.
  private changed(group: keyof Settings, key: string): void {
    const g = this.game;
    const s = g.settings;
    this.saveIn = 0.25;
    if (group === 'controls' && key === 'dodgeDeadzone') for (const c of [g.player, g.second?.car]) if (c) (c.config as { dodgeDeadzone: number }).dodgeDeadzone = s.controls.dodgeDeadzone;
    if (group === 'controls' && key === 'vibration' && s.controls.vibration) g.input.rumble(0.5, 0.5, 140);
    if (group === 'video') this.applyVideo();
    if (group === 'audio') {
      try {
        this.sound()?.applySettings?.(s);
      } catch {
        // optional
      }
    }
    window.dispatchEvent(new CustomEvent('carball:settings', { detail: { group, key } }));
  }
  // Browsers only enter fullscreen from a key or a click; a pad press may be refused, which is caught here.
  private setFullscreen(on: boolean): void {
    if (on === !!document.fullscreenElement) return;
    try {
      const r = (window as unknown as { __toggleFullscreen?: () => unknown }).__toggleFullscreen?.();
      if (r instanceof Promise) r.catch(() => {});
    } catch {
      // refused: the row keeps showing the true state
    }
  }
  private applyVideo(): void {
    const g = this.game;
    const v = g.settings.video;
    const b = g.bundle as unknown as BundleHooks;
    try {
      if (typeof b.applyVideo === 'function') {
        b.applyVideo(v);
        return;
      }
      b.setQuality?.(v.quality);
      const r = g.bundle.renderer;
      const pr = this.basePixelRatio * v.resolutionScale;
      if (Math.abs(r.getPixelRatio() - pr) > 1e-3) {
        r.setPixelRatio(pr);
        g.bundle.resize();
        window.dispatchEvent(new Event('resize'));
      }
    } catch (e) {
      console.warn('video settings not applied', e);
    }
  }
  private flushSettings(): void {
    if (this.saveIn > 0) {
      this.saveIn = 0;
      saveSettings(this.game.settings);
    }
  }

  // ---- credits (public/credits.json; whatever sections it holds are shown) ----
  private loadCredits(): void {
    fetch('./credits.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Credits) => {
        const changed = JSON.stringify(d) !== JSON.stringify(this.credits);
        this.credits = d;
        this.creditsFailed = false;
        if (changed && this.screen === 'credits') this.render(true);
      })
      .catch(() => {
        if (this.credits) return;
        this.creditsFailed = true;
        if (this.screen === 'credits') this.render(true);
      });
  }
  private creditsBody(): string {
    const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
    const sections = Array.isArray(this.credits?.sections) ? this.credits.sections : [];
    let inner: string;
    if (!sections.length) {
      inner = `<p class="cr-note">${this.creditsFailed ? 'Credits unavailable' : 'Loading'}</p>`;
    } else {
      inner = sections.map((sec) => {
        const items = (Array.isArray(sec.items) ? sec.items : []).map((it) => {
          const url = typeof it.url === 'string' && /^https?:\/\//i.test(it.url) ? it.url : '';
          const shown = url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
          return `<div class="cr-item"><div class="cr-top"><b>${esc(it.name)}</b>${it.licence ? `<span class="cr-lic">${esc(it.licence)}</span>` : ''}</div>
            ${it.by ? `<div class="cr-by">${esc(it.by)}</div>` : ''}
            ${url ? `<a class="cr-url" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(shown)}</a>` : ''}</div>`;
        }).join('');
        return `<section><h2>${esc(sec.title)}</h2><div class="cr-grid">${items}</div></section>`;
      }).join('');
    }
    return `<div class="cr"><div class="m-scroll"><div class="cr-inner">${inner}</div></div><div class="m-scrollbar"><i></i></div></div>`;
  }

  // The pad drawn as line art (our own generic shape) with a labelled line to each control.
  private padDiagram(): string {
    const T = (x: number, y: number, anchor: string, name: string, label: string, sub = ''): string =>
      `<text x="${x}" y="${y}" text-anchor="${anchor}" class="pd-l">${name ? `<tspan class="pd-n">${name}</tspan><tspan dx="12">${label}</tspan>` : label}</text>`
      + (sub ? `<text x="${x}" y="${y + 25}" text-anchor="${anchor}" class="pd-s">${sub}</text>` : '');
    const L = (pts: string, cx: number, cy: number): string => `<polyline points="${pts}" class="pd-line"/><circle cx="${cx}" cy="${cy}" r="3.6" class="pd-dot"/>`;
    const face = (x: number, y: number, shape: string): string => `<circle cx="${x}" cy="${y}" r="15.5" class="pd-btn"/><g transform="translate(${x} ${y})" class="pd-sym">${shape}</g>`;
    const stickAt = (x: number, y: number): string => `<circle cx="${x}" cy="${y}" r="30" class="pd-btn"/><circle cx="${x}" cy="${y}" r="19" class="pd-cap"/>`;
    return `<svg class="pd" viewBox="0 0 1120 440" aria-hidden="true">
      <path class="pd-trig" d="M378 118v-14a10 10 0 0 1 10-10h38a10 10 0 0 1 10 10v14Z"/><path class="pd-trig" d="M684 118v-14a10 10 0 0 1 10-10h38a10 10 0 0 1 10 10v14Z"/>
      <rect class="pd-btn" x="366" y="122" width="84" height="15" rx="7"/><rect class="pd-btn" x="670" y="122" width="84" height="15" rx="7"/>
      <path class="pd-body" d="M560 142H680C720 142 752 150 766 180C790 230 806 300 800 360C797 392 782 408 762 408C742 408 730 394 718 370C708 350 696 322 660 322H460C424 322 412 350 402 370C390 394 378 408 358 408C338 408 323 392 320 360C314 300 330 230 354 180C368 150 400 142 440 142Z"/>
      <rect class="pd-mid" x="522" y="158" width="76" height="52" rx="10"/>
      <path class="pd-btn" d="M406 181h16v26h26v16h-26v26h-16v-26h-26v-16h26Z"/>
      <rect class="pd-btn" x="492" y="170" width="13" height="24" rx="6.5"/><rect class="pd-btn" x="615" y="170" width="13" height="24" rx="6.5"/>
      ${stickAt(490, 282)}${stickAt(630, 282)}
      ${face(706, 179, '<path d="M0-7.5 6.8 4.6H-6.8Z"/>')}${face(742, 215, '<circle r="6.2"/>')}${face(706, 251, '<path d="M-5.4-5.4 5.4 5.4M5.4-5.4-5.4 5.4"/>')}${face(670, 215, '<rect x="-5.6" y="-5.6" width="11.2" height="11.2" rx="0.8"/>')}
      ${L('262,84 378,104', 378, 104)}${T(250, 92, 'end', 'L2', 'Brake / reverse', 'Air roll in the air')}
      ${L('262,160 366,131', 366, 131)}${T(250, 168, 'end', 'L1', 'Roll left')}
      ${L('262,222 380,215', 380, 215)}${T(250, 230, 'end', 'D-pad', 'Menus')}
      ${L('262,296 461,286', 461, 286)}${T(250, 304, 'end', 'Left stick', 'Steer', 'Pitch and yaw in the air')}
      ${T(250, 392, 'end', '', 'Dodge', 'Direction + jump in the air')}
      ${L('858,84 742,104', 742, 104)}${T(870, 92, 'start', 'R2', 'Drive')}
      ${L('858,136 754,131', 754, 131)}${T(870, 144, 'start', 'R1', 'Roll right')}
      ${L('858,186 806,186 721,180', 721, 180)}${T(870, 194, 'start', '', 'Ball camera')}
      ${L('858,236 816,236 757,217', 757, 217)}${T(870, 244, 'start', '', 'Boost')}
      ${L('858,286 816,286 720,256', 720, 256)}${T(870, 294, 'start', '', 'Jump', 'Skips a replay')}
      ${L('858,350 670,350 670,231', 670, 231)}${T(870, 358, 'start', '', 'Powerslide')}
      ${L('858,400 630,400 630,312', 630, 312)}${T(870, 408, 'start', 'Right stick', 'Look', 'Press for rear view')}
      ${L('498,62 498,170', 498, 170)}${T(512, 50, 'end', 'Share', 'Slow motion')}
      ${L('622,62 622,170', 622, 170)}${T(608, 50, 'start', 'Options', 'Pause')}
    </svg>`;
  }

  private controlsBody(): string {
    const P = (a: Action, d: Device): string => prompt(a, d);
    const set = (d: Device): string => {
      const row = (label: string, glyphs: string, note = ''): string =>
        `<div class="ctl-row"><span class="ctl-l">${label}${note ? `<em>${note}</em>` : ''}</span><span class="ctl-g">${glyphs}</span></div>`;
      const card = (title: string, rows: string): string => `<div class="ctl-card"><h2>${title}</h2>${rows}</div>`;
      return `<div class="ctl-set ${d}">
        ${card('On the ground', row('Drive', P('drive', d)) + row('Brake / reverse', P('brake', d)) + row('Steer', P('steer', d)) + row('Jump', P('jump', d)) + row('Boost', P('boost', d)) + row('Powerslide', P('powerslide', d)))}
        ${card('In the air', row('Pitch / yaw', P('airSteer', d)) + row('Air roll', P('airRoll', d), 'Hold') + row('Roll left', P('airRollLeft', d)) + row('Roll right', P('airRollRight', d)) + row('Dodge', P('dodge', d)) + row('Double jump', P('doubleJump', d)))}
        ${card('Camera and match', row('Ball camera', P('ballCam', d)) + row('Look', P('look', d)) + row('Rear view', P('rearView', d)) + row('Pause', P('pause', d)) + row('Reset ball', P('resetBall', d), 'Free play') + row('Skip replay', P('skip', d)) + (d === 'keys' ? row('Fullscreen', P('fullscreen', d)) : ''))}
      </div>`;
    };
    return `<div class="ctl-dev"><span class="pad">Controller</span><span class="keys">Keyboard</span></div><div class="ctl-set pad diagram">${this.padDiagram()}</div>${set('keys')}`;
  }

  // ---- the player's name and banner ----
  private nameDraft: PlayerName = surprise();
  private lookDraft: Look = myLook();
  private nameThen: () => void = () => {};
  private onlineHome: 'casual' | 'ranked' | 'exhibition' | 'online' = 'casual'; // the box that online play was opened from, and goes back to
  private nameAsked = false; // an invite link's player has been shown the name screen
  // Pick a name and a banner, then go on to `then`. With nothing under it in the stack it is the welcome screen.
  private askName(stack: string[], then: () => void): void {
    this.nameDraft = { ...(myName() ?? surprise()) };
    this.lookDraft = myLook(this.game.playerCar);
    this.nameThen = then;
    this.menu.forget('name');
    this.stack = [...stack, 'name'];
    this.render();
  }
  private nameScreen(): ScreenDef {
    const welcome = this.stack.length === 1;
    const n = this.nameDraft;
    const look = this.lookDraft;
    const banner = (): string => bannerHtml(look, nameText(n), 0, !this.game.fantasy);
    const show = (): void => { const el = this.menu.root.querySelector('.pn-banner'); if (el) el.innerHTML = banner(); };
    // a row that steps through a list of { id, label }
    const pick = (id: string, label: string, list: () => readonly { id: string; label: string }[], get: () => string, set: (id: string) => void): Item => ({
      kind: 'slider', id, label, min: 0, max: list().length - 1, step: 1, get: () => Math.max(0, list().findIndex((e) => e.id === get())), set: (v) => { set(list()[Math.round(v)].id); show(); }, fmt: (v) => list()[Math.round(v)].label,
    });
    const inStyle = (style = styleOf(look)): typeof BANNERS => BANNERS.filter((b) => b.style === style);
    const word = (id: 'first' | 'second', label: string, list: string[]): Item => ({ kind: 'slider', id, label, min: 0, max: list.length - 1, step: 1, get: () => n[id], set: (v) => { n[id] = Math.round(v); show(); }, fmt: (v) => list[Math.round(v)] });
    return {
      id: 'name', title: welcome ? 'Welcome' : 'Your player', kicker: welcome ? 'Make your player' : 'Saved on this device', layout: 'center',
      ...(welcome ? {} : { back: () => this.back() }), startOn: 'style', hints: ['move', 'adjust', 'select', 'back'],
      body: `<div class="pn-banner">${banner()}</div>`,
      items: [
        // a new style starts on its first background, so that row is written again
        pick('style', 'Style', () => STYLES, () => styleOf(look), (id) => { look.banner = inStyle(id as typeof STYLES[number]['id'])[0].id; this.menu.refresh(); }),
        pick('back', 'Background', () => inStyle(), () => look.banner, (id) => { look.banner = id; }),
        pick('logo', 'Icon', () => LOGOS, () => look.logo, (id) => { look.logo = id; }),
        pick('title', 'Title', () => TITLES, () => look.title, (id) => { look.title = id; }),
        word('first', 'First word', FIRST), word('second', 'Second word', SECOND),
        { kind: 'slider', id: 'number', label: 'Number', min: 0, max: MOST, step: 1, get: () => n.number, set: (v) => { n.number = Math.round(v); show(); }, fmt: (v) => (Math.round(v) ? String(Math.round(v)) : 'None') },
        { kind: 'button', id: 'surprise', label: 'Surprise me', act: () => { const any = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]; Object.assign(n, surprise()); Object.assign(look, { banner: any(BANNERS).id, logo: any(LOGOS).id, title: any(TITLES).id }); this.menu.refresh(); show(); } },
        { kind: 'button', id: 'save', label: !welcome ? 'Save' : this.net?.launch ? 'Join the match' : "Let's go", primary: true, act: () => { saveName(n); saveLook(look); this.nameThen(); } },
      ],
    };
  }

  // ---- online ----
  // which code entry is on the screen
  private get pad(): CodePad { return this.screen === 'addfriend' ? this.friendPad : this.code; }
  private hookSocial(s: Social): void {
    this.social = s;
    s.onNews = (text) => this.netToast.say(text);
    s.onChange = () => {
      this.room.setParty(s.party.filter((p) => !p.me).map((p) => p.car));
      if (['title', 'social', 'unfriend', 'players', 'blocked', 'casual', 'exhibition', 'settings'].includes(this.screen) && this.menu.visible) this.render(true, this.menu.focusedId());
    };
  }
  // Social: a name first, for friends to see.
  private openSocial(): void {
    this.idCopied = false;
    if (needsName()) this.askName(['title'], () => { this.stack = ['title', 'social']; this.render(); });
    else this.open('social');
  }
  private async copyId(): Promise<void> {
    try { await navigator.clipboard.writeText(this.social?.id ?? ''); this.idCopied = true; } catch { this.idCopied = false; }
    if (this.idCopied) this.netToast.say('Friend ID copied');
    if (this.screen === 'social') this.render(true, 'copy');
  }
  private sendRequest(): void {
    if (!this.friendPad.full) return;
    this.social?.add(this.friendPad.code);
    this.back();
  }
  // Exhibition for the whole party, in a room of its own.
  private startWithParty(size: Size, home: 'exhibition' | 'online' = 'exhibition'): void {
    this.onlineHome = home;
    this.netGo(() => (this.net as Online).exhibition(size));
  }
  // the screens under an online one: where Back and leaving go
  private under(...more: string[]): string[] {
    return ['title', 'play', this.onlineHome, ...more];
  }

  private hookNet(net: Online): void {
    this.net = net;
    net.setMutators(this.muts);
    net.setMode(this.prefs.kind);
    if (net.social) this.hookSocial(net.social);
    this.hud.nameOf = (car) => {
      if (!net.active) return null;
      const id = net.state.seats[car];
      return id ? (net.state.players.find((p) => p.id === id)?.name ?? null) : null;
    };
    this.hud.lookOf = (car) => {
      const id = net.state.seats[car];
      return (net.state.players.find((p) => p.id === id) as { look?: unknown } | undefined)?.look;
    };
    net.onChange = () => { this.netDirty = true; };
    // chat: someone else's message, and this page's own (shown at once, sent to everyone else)
    const who = (id: string): { name: string; team: number } => {
      const p = net.state.players.find((x) => x.id === id);
      return { name: p?.name ?? 'Player', team: p?.team ?? -1 };
    };
    this.chat.stamp = () => this.game.match.clockText();
    net.onChat = (from, text, team) => { const w = who(from); this.chat.add(w.name, w.team, text, team); this.sfx('chat'); };
    this.chat.send = (text, team) => {
      const me = net.state.players.find((x) => x.me);
      this.chat.add(me?.name ?? 'You', me?.team ?? -1, text, team);
      net.chat(text, team);
    };
    this.netDirty = true;
    if (this.screen === 'title') this.render(true);
  }
  // Begin a room (make one, quick match or join by code) unless one is already under way.
  private netGo(f: () => Promise<void>, code = ''): void {
    const net = this.net;
    if (!net || net.state.phase !== 'idle') return;
    this.retry = f;
    this.tryCode = code;
    this.game.options.botSkill = BOT_LEVELS[this.prefs.bot][1]; // (for the match's bots, if this page hosts it)
    void f();
  }
  private joinCode(): void {
    const net = this.net;
    if (!net || !this.code.full) return;
    const code = this.code.code;
    this.netGo(() => net.join(code), code);
  }
  private async inviteLink(): Promise<void> {
    const net = this.net;
    if (!net) return;
    const r = (await net.invite()) as { link?: string; copied?: boolean } | null;
    this.inviteCopied = !!r?.copied;
    this.inviteText = r?.copied ? 'Link copied' : typeof r?.link === 'string' && r.link ? r.link : 'No link';
    this.netDirty = true;
  }
  // Casual or Private match: online play starts with a name, asked for once.
  private goOnline(id: 'casual' | 'ranked' | 'online'): void {
    if (!this.net) return; // still loading
    if (!this.net.available) { this.open('neterr'); return; }
    this.onlineHome = id;
    if (needsName()) this.askName(['title', 'play'], () => this.toOnline());
    else this.open(id);
  }
  private queueRanked(r: RankedGame): void {
    this.netGo(() => (this.net as Online).queue(r.size, { mode: r.mode as ModeId, ranked: true }));
  }
  // After a ranked match there is no rematch: the next one is a new search.
  // To the people in this match (ui/social.ts): only with others in it, and on our own server.
  private playersButton(): Item[] {
    if (!this.social || !this.net?.met.length) return [];
    return [{ kind: 'button', id: 'players', label: 'Players', act: () => { this.blockSure = ''; this.open('players'); } }];
  }
  private rankedNext(net: Online): Item[] {
    const r = RANKED.find((g) => g.id === this.ranked.last?.game);
    const leave: Item = { kind: 'button', id: 'leave', label: 'Leave', act: () => net.leave() };
    if (!r || !(this.social?.leads ?? true)) return [leave]; // (a party's leader searches for all of them)
    return [{ kind: 'button', id: 'next', label: 'Next match', primary: true, act: () => { net.leave(); this.queueRanked(r); } }, leave];
  }
  private toOnline(): void {
    this.stack = this.under();
    this.render();
  }
  // Typing, pasting and clicking on the room code entry.
  private listenCodeEntry(): void {
    // capture: ahead of the game's own keys (F is fullscreen) while a code is typed
    window.addEventListener('keydown', (e) => {
      if ((this.screen !== 'join' && this.screen !== 'addfriend') || e.ctrlKey || e.metaKey || e.altKey) return;
      const m = /^(?:Key([A-Z])|Digit([0-9])|Numpad([0-9]))$/.exec(e.code);
      if (m) {
        this.pad.type(m[1] ?? m[2] ?? m[3]);
        this.sfx('click');
      } else if (e.code === 'Backspace') {
        this.pad.erase();
        this.sfx('back');
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
    window.addEventListener('paste', (e) => {
      if (this.screen !== 'join' && this.screen !== 'addfriend') return;
      this.pad.paste(e.clipboardData?.getData('text') ?? '');
      e.preventDefault();
    });
    this.menu.root.addEventListener('pointerdown', (e) => {
      if ((this.screen !== 'join' && this.screen !== 'addfriend') || e.button !== 0) return;
      const k = (e.target as HTMLElement).closest?.('.cp-key') as HTMLElement | null;
      const key = k?.dataset.key;
      if (!key) return;
      this.pad.focusKey(key);
      this.sfx('click');
      if (this.pad.press(key) === 'join') { if (this.screen === 'addfriend') this.sendRequest(); else this.joinCode(); }
    });
  }

  // The screens follow the room: joining, its lobby, its match, and out of it again (by choice or not).
  private syncNet(game: Game, dt: number): void {
    const net = this.net as Online;
    const s = net.state;
    const seen = this.netSeen;
    // a rematch: the full-time screen gives way to the new kickoff
    if (net.active && this.stack.includes('end') && game.match.phase !== 'ended') {
      this.endTimer = 0;
      this.closeMenus();
    }
    if (this.joinWait > 0) {
      this.joinWait -= dt;
      if (this.joinWait <= 0 && s.phase === 'joining') {
        this.menu.forget('joining');
        this.stack = this.under('joining');
        this.render();
      }
    }
    if (!this.netDirty && net.active === seen.active) return;
    this.netDirty = false;
    // an invite link opened the game on a first visit: the welcome screen, then into the room
    if (net.launch && !this.nameAsked && s.phase === 'idle' && needsName()) {
      this.nameAsked = true;
      const code = net.launch;
      this.onlineHome = 'online';
      const join = (): void => { this.toOnline(); this.netGo(() => net.join(code), code); };
      if (this.screen === 'name' && this.stack.length === 1) { this.nameThen = join; this.render(true); } // already up: only where it leads changes
      else this.askName([], join);
    }
    const prevPhase = seen.phase, prevActive = seen.active, prevHost = seen.hostId, prevCode = seen.code;
    const hostP = s.players.find((p) => p.host);
    const hostId = hostP?.id ?? '';
    seen.phase = s.phase;
    seen.active = net.active;
    seen.hostId = hostId;
    seen.code = s.code ?? '';
    if (s.code) this.lastCode = s.code;
    if (s.code && s.code !== prevCode) {
      this.inviteText = '';
      this.netNames.clear();
    }
    // news: someone else hosts now; someone came or went
    if (s.code && s.code === prevCode) {
      if (prevHost && hostId && hostId !== prevHost) this.netToast.say(hostP?.me ? 'You host now' : `${hostP?.name ?? ''} hosts`);
      else {
        for (const p of s.players) if (!this.netNames.has(p.id) && !p.me) this.netToast.say(`${p.name} joined`);
        for (const [id, name] of this.netNames) if (!s.players.some((p) => p.id === id)) this.netToast.say(`${name} left`);
      }
    }
    this.netNames.clear();
    for (const p of s.players) this.netNames.set(p.id, p.name);

    const sig = JSON.stringify([s.phase, s.code, s.host, s.size, s.quick, s.bots, s.fill, s.mut, s.mode, s.players, s.seats, this.inviteText]);
    const sigChanged = sig !== seen.sig;
    seen.sig = sig;
    const screen = this.screen;
    switch (s.phase) {
      case 'joining':
        if (prevPhase !== 'joining' && screen !== 'joining') this.joinWait = 0.25;
        break;
      case 'lobby': {
        this.joinWait = 0;
        const id = s.quick ? 'quick' : 'lobby';
        if (screen !== id && !(screen === 'mutators' && this.stack.includes(id))) {
          if (!this.attract) this.startAttract();
          this.game.paused = false;
          this.endTimer = 0;
          this.menu.forget(id); // a new visit to a lobby starts on its first choice, never on Leave
          this.onlineHome = s.quick ? (s.ranked ? 'ranked' : 'casual') : this.onlineHome === 'casual' || this.onlineHome === 'ranked' ? 'exhibition' : this.onlineHome; // (a party's leader may have brought this player)
          this.stack = this.under(id);
          this.render();
        } else if (sigChanged) this.render(true, this.menu.focusedId());
        break;
      }
      case 'match':
        this.joinWait = 0;
        if (net.active) {
          if (!prevActive) {
            // the match has begun on this page: the computer no longer plays behind the menus
            this.stopAttract();
            this.tutorial = false;
            this.hud.suppressStrip = false;
            this.game.paused = false;
            if (!['pause', 'settings', 'controls', 'players', 'end'].includes(screen)) this.closeMenus();
          } else if (sigChanged && ['end', 'pause', 'players'].includes(screen)) this.render(true, this.menu.focusedId());
          if (sigChanged) this.hud.relabel();
        } else if (screen !== 'joining') {
          // in the room, waiting for the host to give this page a car
          this.menu.forget('joining');
          this.stack = this.under('joining');
          this.render();
        }
        break;
      default:
        this.joinWait = 0;
        if (prevPhase === 'joining' || prevPhase === 'lobby' || prevPhase === 'match') {
          if (!this.attract) this.startAttract();
          this.game.paused = false;
          this.endTimer = 0;
          this.stack = this.under();
          if (s.why) this.stack.push('neterr');
          this.menu.forget('neterr');
          this.render();
        }
    }
  }

  private netScreen(id: string): ScreenDef {
    const net = this.net as Online;
    const s = net.state;
    const btn = (bid: string, label: string, act: () => void, primary = false): Item => ({ kind: 'button', id: bid, label, act, primary });
    const tile = (bid: string, label: string, sub: string, act: () => void): Item => ({ kind: 'button', id: bid, label, sub, act });
    const back = (): void => this.back();
    const sizes = [1, 2, 3, 4] as const;
    switch (id) {
      case 'online':
        return {
          id, title: 'Private match', kicker: 'Anyone with the code can join', layout: 'tiles', back,
          items: [
            ...sizes.map((n) => withPic(`${n}v${n}`, tile(`s${n}`, `${n}v${n}`, 'Make a room', () => { if ((this.social?.party.length ?? 1) > 1) this.startWithParty(n, 'online'); else this.netGo(() => net.create(n)); }))),
            { ...btn('code', 'Join with a code', () => { this.code.clear(); this.open('join'); }), foot: true },
            ...(myName() ? [{ ...btn('name', 'Your player', () => this.askName(['title', 'play', 'online'], () => this.toOnline())), foot: true }] : []),
          ],
        };
      case 'join':
        return { id, title: 'Join code', kicker: 'Online', layout: 'center', back, items: [], body: this.code.html(), hints: ['move', 'select', ['erase', 'Delete'], ['confirm', 'Join'], 'back'] };
      case 'joining': {
        const code = s.code ?? (this.tryCode || net.launch || '');
        return {
          id, title: 'Joining', kicker: code || 'Online', layout: 'center', back: () => net.leave(),
          body: `<div class="net-wait">${MARKS}</div>`, items: [btn('cancel', 'Cancel', () => net.leave())], hints: ['select', ['back', 'Cancel']],
        };
      }
      case 'lobby': {
        const host = s.host;
        const chips: string[] = [];
        if (!host) chips.push(`<span class="lob-chip wait">${MARKS}<span>Waiting for host</span></span>`);
        const words = mutatorWords(checkMutators(s.mut));
        if (s.bots) words.unshift('Bots on');
        if (s.mode !== 'soccer') words.unshift(MODES[s.mode].name);
        if (!host && words.length) chips.push(`<span class="lob-chip"><span class="lob-ct">${words.join(', ')}</span></span>`);
        if (this.inviteText) chips.push(`<span class="lob-chip${this.inviteCopied ? ' ok' : ' link'}">${this.inviteCopied ? ICON.check : ''}<span class="lob-ct">${this.inviteText.replace(/[<&"]/g, '')}</span></span>`);
        // Back first goes to Leave, so a stray press never throws the room away
        const leaveGuard = (): void => { if (this.menu.focusedId() === 'leave') net.leave(); else this.render(true, 'leave'); };
        return {
          id, title: s.code ?? '', kicker: `Room code · ${s.size}v${s.size}`, layout: 'lobby', back: leaveGuard,
          body: `<div class="lob-note">${chips.join('')}</div>${rosterHtml(s)}`,
          items: [
            btn('invite', 'Invite', () => { void this.inviteLink(); }),
            btn('team', 'Switch team', () => net.switchTeam()),
            ...(host ? [
              { kind: 'choice', id: 'size', label: 'Size', options: ['1v1', '2v2', '3v3', '4v4'], get: () => s.size - 1, set: (i: number) => net.setSize((i + 1) as Size) } as Item,
              { ...btn('mutators', 'Match settings', () => this.open('mutators')), note: words.length || s.bots ? 'Changed' : undefined } as Item,
              btn('start', 'Start', () => net.start(), true),
            ] : []),
            btn('leave', 'Leave', () => net.leave()),
          ],
          hints: host ? ['move', 'adjust', 'select', ['back', 'Leave']] : ['move', 'select', ['back', 'Leave']],
        };
      }
      case 'quick': {
        const many = s.players.length > 1;
        return {
          id, title: s.ranked && s.players.length < s.size * 2 ? `${s.players.length} of ${s.size * 2} players` : many ? 'Starting' : 'Finding players', kicker: `${s.ranked ? 'Ranked' : 'Casual'} · ${s.mode === 'soccer' ? '' : `${MODES[s.mode].name} · `}${s.size}v${s.size}`, layout: 'lobby', back: () => net.leave(),
          body: `<div class="lob-note">${MARKS}</div>${rosterHtml(s)}`,
          items: [btn('leave', 'Leave', () => net.leave())], hints: ['select', ['back', 'Leave']],
        };
      }
      default: {
        const why = s.why ?? 'failed';
        const titles: Record<string, string> = { room_not_found: 'Room not found', room_full: 'Room full', too_many: 'Too many tries. Wait a minute', room_needs_update: 'Update needed', lost: 'Connection lost' };
        const toOnline = (): void => this.toOnline();
        let items: Item[];
        if (why === 'room_not_found') {
          items = [btn('edit', 'Edit code', () => { this.code.clear(); this.code.paste(this.tryCode || net.launch || ''); this.onlineHome = 'online'; this.stack = this.under('join'); this.render(); }, true), btn('back', 'Back', toOnline)];
        } else if (why === 'room_full' || why === 'too_many') items = [btn('back', 'Back', toOnline, true)];
        else if (why === 'room_needs_update') items = [btn('reload', 'Reload', () => location.reload(), true), btn('back', 'Back', toOnline)];
        else if (why === 'lost') {
          const code = this.lastCode;
          items = [...(code ? [btn('rejoin', 'Rejoin', () => this.netGo(() => net.join(code), code), true)] : []), btn('back', 'Back', toOnline)];
        } else items = [...(this.retry ? [btn('retry', 'Try again', () => { if (this.retry) this.netGo(this.retry, this.tryCode); }, true)] : []), btn('back', 'Back', toOnline)];
        const kicker = why === 'lost' ? this.lastCode : why === 'room_not_found' || why === 'room_full' ? this.tryCode || net.launch || '' : '';
        return { id, title: titles[why] ?? "Can't connect", kicker: kicker || 'Online', layout: 'center', back: toOnline, items, hints: ['move', 'select', 'back'] };
      }
    }
  }
  // for tests
  get netToastText(): string {
    return this.netToast?.text ?? '';
  }

  // ---- contract ----
  onReset(game: Game): void {
    if (!this.ready) return;
    const fresh = game.world.tick === 0;
    this.hud.setPart(game.second ? 'shared' : 'all');
    this.hud.reset(game, fresh);
    this.halves?.forEach((h) => h.root.classList.toggle('gone', !game.second));
    if (this.halves && game.second) {
      const [left, right] = this.halves;
      left.reset(game, fresh);
      game.asSecond(() => right.reset(game, fresh));
    }
    if (game.world.tick === 0) this.endTimer = 0;
  }
  onWorldEvent(e: WorldEvent, game: Game): void {
    if (!this.ready) return;
    this.hud.onWorldEvent(e, game);
    this.eachHalf(game, (h) => h.onWorldEvent(e, game));
    if (!game.replaying) this.ob.onWorldEvent(e, game);
  }
  // both players' own displays, each while the game sees things as that player
  private eachHalf(game: Game, f: (h: Hud) => void): void {
    if (!this.halves || !game.second) return;
    const [left, right] = this.halves;
    f(left);
    game.asSecond(() => f(right));
  }
  onCarEvent(car: Car, e: CarEvent, game: Game): void {
    if (!this.ready) return;
    this.hud.onCarEvent(car, e, game);
    if (!game.replaying) this.ob.onCarEvent(car, e, game);
  }
  onMatchEvent(e: MatchEvent, game: Game): void {
    if (!this.ready) return;
    this.hud.onMatchEvent(e, game);
    this.eachHalf(game, (h) => h.onMatchEvent(e, game));
    if (e.type === 'ended' && !game.replaying) {
      if (this.net) this.ranked.ended(this.net, e.winner);
      this.endInfo = { winner: e.winner, overtime: game.match.overtime };
      this.endTimer = 3;
    }
  }

  frame(game: Game, dt: number): void {
    if (!this.ready) return;
    if (!this.net && game.net) this.hookNet(game.net);
    this.nav.typing = this.screen === 'join' || this.screen === 'addfriend' || this.chat.typing;
    const nav = this.nav.poll(dt);
    const dev: Device = game.input.usingPad ? 'pad' : 'keys';
    // while waiting for a new binding, and until the button that set it is let go, the menus hear nothing
    if (this.binding || game.input.capturing || game.input.swallowing) return;
    if (setPadStyle(padStyleOf(game.input.padId))) {
      refreshPrompts(this.root);
      if (this.screen === 'controls') this.render(true, this.menu.focusedId());
    }
    if (setDevice(dev)) {
      this.root.classList.toggle('dev-pad', dev === 'pad');
      this.root.classList.toggle('dev-keys', dev === 'keys');
      refreshPrompts(this.root);
    }

    if (this.touch.takePause()) nav.pause = true; // the pause button on a touchscreen
    // Esc hands the mouse back, and some browsers then keep that key to themselves: either way it means pause
    if (this.mouse.takeLost() && !this.menu.visible && !this.chat.typing) {
      nav.pause = true;
      this.closing = false;
      this.escQuiet = 0.3;
    } else if (this.escQuiet > 0) {
      this.escQuiet -= dt;
      nav.pause = nav.back = false;
    }

    if (this.closing) {
      if (!nav.confirmHeld) {
        this.closing = false;
        game.menuOpen = false;
        game.paused = false;
      }
    } else if (this.menu.visible) {
      if (nav.pause) nav.back = true;
      if (this.screen === 'join' || this.screen === 'addfriend') {
        const was = this.pad.focusedKey;
        const r = this.pad.nav(nav);
        if (this.pad.focusedKey !== was) this.sfx('hover');
        if (nav.accept || nav.erase) this.sfx('click');
        if (r === 'join') {
          if (this.screen === 'addfriend') this.sendRequest(); else this.joinCode();
          nav.accept = nav.alt = false; // (the screen under this one must not take the same press)
        }
      }
      this.menu.nav(nav, dt);
      if (this.screen === 'pause') {
        const t = this.trackName();
        if (t !== this.nowPlayingShown) {
          this.nowPlayingShown = t;
          const n = this.root.querySelector('.np-t');
          if (n) n.textContent = t;
        }
      }
    } else if (nav.pause && !this.attract && game.match.phase !== 'ended') {
      this.pause();
    }

    if (this.saveIn > 0) {
      this.saveIn -= dt;
      if (this.saveIn <= 0) saveSettings(game.settings);
    }
    if (this.endTimer > 0 && !this.menu.visible) {
      this.endTimer -= dt;
      if (this.endTimer <= 0) {
        this.stack = ['end'];
        this.render(false, 'again');
      }
    }

    // a ranked match that is over early: out of the room (syncNet goes back to the menu), then its result on top
    const early = this.net ? this.ranked.watch(this.net, dt) : false;
    if (early && this.net?.active) this.net.leave();
    if (this.net) this.syncNet(game, dt);
    if (early) this.open('rankresult');
    const playing = !this.menu.visible && !this.attract && game.match.phase !== 'ended';
    this.touch.frame(playing);
    this.mouse.frame(playing && !game.input.usingTouch, dt);
    this.marks.frame(dt);
    const inPlay = !this.menu.visible;
    this.netToast.frame(dt, this.menu.visible);
    this.signal.frame(game, inPlay && !game.replaying && game.match.phase !== 'ended', dt);
    this.hud.frame(game, dt, inPlay);
    this.maps.frame(inPlay && !this.attract);
    this.eachHalf(game, (h) => h.frame(game, dt, inPlay));
    // the ball camera switched by the player: a camera's click (blendi's pick, 2026-11-24)
    if (game.ballCamSwitches !== this.ballCamSeen) {
      if (inPlay && !game.replaying) this.sfx('ballcam');
      this.ballCamSeen = game.ballCamSwitches;
    }
    // chat: only in an online match, while playing (not in a menu)
    const chatOn = !!this.net?.active && game.match.mode === 'match' && inPlay;
    const chatDev = game.input.usingPad ? 'pad' : 'keys';
    const qc = game.input.takeQuickChat(), co = game.input.takeChatOpen(), ct = game.input.takeTeamChatOpen(); // (taken every frame, so none waits for later)
    this.chat.frame(dt, chatOn, chatOn ? qc : 0, chatOn && co, (i) => bound((['qc1', 'qc2', 'qc3', 'qc4'] as const)[i - 1], chatDev), chatOn && ct);
    this.ob.frame(game, dt, inPlay);
  }
}
