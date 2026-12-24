// What the stadium's screens show: the two big screens carry the score and clock (or the wordmark in free play),
// and the LED ribbon round the front of the stands scrolls its boards. Everything on them is our own: the working
// title and plain words, no real brands.
import * as THREE from 'three';
import type { Game } from '../game/game.ts';
import type { MatchEvent } from '../game/match.ts';
import type { Subsystem } from '../game/systems.ts';
import { redrawBanners } from './pitch/stadium.ts';

const BLUE = '#2f7bff', ORANGE = '#ff8a1f', INK = '#f3f6fb', DARK = '#070a12';
const FONT = '"Barlow Condensed", "Arial Narrow", system-ui, sans-serif';
const font = (px: number, w = 700): string => `${w} ${px}px ${FONT}`;
// the numerals and the goal word are set as the interface sets them: thin and light
const NUM = 'Bahnschrift, "SF Pro Display", "Helvetica Neue", "Segoe UI", Roboto, system-ui, sans-serif';
const thin = (px: number): string => `300 ${px}px ${NUM}`;
const spaced = (g: CanvasRenderingContext2D, px: number): void => { (g as unknown as { letterSpacing: string }).letterSpacing = `${px}px`; };
// a bar leaning 12 degrees, as the interface's score blocks do
function slant(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lean: number): void {
  const d = h * lean;
  g.beginPath();
  g.moveTo(x + d, y); g.lineTo(x + w + d, y); g.lineTo(x + w - d, y + h); g.lineTo(x - d, y + h);
  g.closePath();
  g.fill();
}
// a screen is a light: a little over white, so the glow pass gives it a soft edge without smearing the picture
const SCREEN_GAIN = 1.15;
const RIBBON_GAIN = 1.0;

const RIBBON_W = 4096, RIBBON_H = 128;

function chevrons(g: CanvasRenderingContext2D, x0: number, w: number, dir: 1 | -1, colour: string): void {
  const H = RIBBON_H;
  g.strokeStyle = colour;
  g.lineWidth = 15;
  g.lineJoin = 'miter';
  const n = Math.floor(w / 56);
  for (let i = 0; i < n; i++) {
    const x = x0 + (w - n * 56) / 2 + i * 56 + 28;
    g.globalAlpha = dir === 1 ? 0.3 + 0.7 * (i / (n - 1 || 1)) : 1 - 0.7 * (i / (n - 1 || 1));
    g.beginPath();
    g.moveTo(x - dir * 17, 22);
    g.lineTo(x + dir * 17, H / 2);
    g.lineTo(x - dir * 17, H - 22);
    g.stroke();
  }
  g.globalAlpha = 1;
}

// The ribbon's normal picture: ten boards to each stretch (the posts on the front wall stand between them), dark,
// with white marks and long quiet gaps. The only colour is the two bars of the wordmark.
function drawRibbon(g: CanvasRenderingContext2D): void {
  const W = RIBBON_W, H = RIBBON_H, BW = W / 10;
  g.fillStyle = '#05070c';
  g.fillRect(0, 0, W, H);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const GREY = '#aab3c2';
  const word = (cx: number, text: string, colour: string, px: number): void => {
    g.fillStyle = colour;
    g.font = font(px);
    g.fillText(text, cx, H / 2 + 5, BW - 90);
  };
  const mark = (cx: number): void => {
    g.font = font(86);
    const tw = Math.min(g.measureText('KICKOFF').width, BW - 150);
    const left = cx - (tw + 46) / 2;
    g.fillStyle = BLUE; g.fillRect(left, 34, 12, H - 68);
    g.fillStyle = ORANGE; g.fillRect(left + 19, 34, 12, H - 68);
    g.fillStyle = INK;
    g.textAlign = 'left';
    g.fillText('KICKOFF', left + 46, H / 2 + 5, BW - 150);
    g.textAlign = 'center';
  };
  const arrows = (cx: number, dir: 1 | -1): void => {
    g.strokeStyle = GREY;
    g.lineWidth = 9;
    for (let i = -2; i <= 2; i++) {
      g.globalAlpha = 0.35 + 0.16 * (dir * i + 2);
      g.beginPath();
      g.moveTo(cx + i * 44 - dir * 13, 38);
      g.lineTo(cx + i * 44 + dir * 13, H / 2);
      g.lineTo(cx + i * 44 - dir * 13, H - 38);
      g.stroke();
    }
    g.globalAlpha = 1;
  };
  const boards: ((cx: number) => void)[] = [
    mark,
    () => undefined,
    (cx) => word(cx, 'MATCH DAY', GREY, 70),
    (cx) => arrows(cx, 1),
    (cx) => word(cx, 'KICKOFF ARENA', INK, 70),
    () => undefined,
    mark,
    (cx) => word(cx, 'FULL BOOST', GREY, 70),
    (cx) => arrows(cx, -1),
    (cx) => {
      g.fillStyle = '#e5484d';
      g.beginPath(); g.arc(cx - 62, H / 2, 11, 0, Math.PI * 2); g.fill();
      g.textAlign = 'left'; g.fillStyle = INK; g.font = font(70); g.fillText('LIVE', cx - 38, H / 2 + 5); g.textAlign = 'center';
    },
  ];
  boards.forEach((draw, i) => {
    const x = i * BW;
    // each board's own dark face and a hairline frame
    g.fillStyle = '#0a0d14';
    g.fillRect(x + 14, 10, BW - 28, H - 20);
    g.strokeStyle = 'rgba(170,179,194,0.28)';
    g.lineWidth = 2;
    g.strokeRect(x + 15, 11, BW - 30, H - 22);
    draw(x + BW / 2);
  });
}

function drawRibbonGoal(g: CanvasRenderingContext2D, team: 0 | 1): void {
  const W = 1024, H = RIBBON_H;
  // dark like the boards always are, the word in white and a thin line of the scorer's colour (the reference's boards
  // answer a goal in white on dark; they never flood with team colour)
  g.fillStyle = '#0a0d14';
  g.fillRect(0, 0, W, H);
  g.fillStyle = team === 0 ? BLUE : ORANGE;
  g.fillRect(0, H - 14, W, 5);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.font = thin(104);
  spaced(g, 14);
  g.fillText('GOAL', 256, H / 2 + 6);
  spaced(g, 0);
  chevrons(g, 512, 512, 1, '#ffffff');
}

function ribbonTexture(w: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = RIBBON_H;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// The big screens' goal picture: the dark board, the word in solid bold white, and a thin line of the scorer's colour
// above and below.
function drawScreenGoal(g: CanvasRenderingContext2D, team: 0 | 1): void {
  const W = 1024, H = 576;
  const field = g.createLinearGradient(0, 0, 0, H);
  field.addColorStop(0, '#0e121b');
  field.addColorStop(1, '#080a10');
  g.fillStyle = field;
  g.fillRect(0, 0, W, H);
  g.fillStyle = team === 0 ? BLUE : ORANGE;
  g.fillRect(0, 40, W, 6);
  g.fillRect(0, H - 46, W, 6);
  // the word solid and bold in white, filling the board, as the reference's board answers a goal
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.font = font(330, 700);
  spaced(g, 10);
  g.fillText('GOAL', W / 2 + 5, H * 0.53, 820);
  spaced(g, 0);
}

// A goal on the boards, in step with the blast: white at full, down to the dark board, then the goal picture.
// (no white flash: the reference's boards never go blank white; the ribbon takes its goal picture at once)
const GOAL_WHITE = 0, GOAL_FALL = 0, GOAL_HOLD = 3.0;
// The big screens follow the reference's board (s12_goal_try5, in game seconds, the slow motion taken out): dark
// until the slow motion ends, the word springs up at 0.6 s (0.15 s to full size), holds, is wiped off from the left
// from 1.72 s to 1.95 s, and the board stays dark until the replay.
const SCREEN_IN = 0.6, SCREEN_POP = 0.15, SCREEN_WIPE = 1.72, SCREEN_GONE = 1.95;
const WHITE_GAIN = 1.45; // over white, so the glow pass gives the flash a soft halo, but not so far over that it blinds

export class StadiumScreens implements Subsystem {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private tex: THREE.CanvasTexture | null = null;
  // what the board was last drawn with: the scores, the clock's whole seconds (as clockText() counts them), full time,
  // overtime (all -1 in free play); NaN: draw it again
  private shown = new Float64Array([NaN, 0, 0, 0, 0]);
  private found = false;
  private tries = 0;
  private goalAge = Infinity; // seconds since the last goal
  private goalTeam: 0 | 1 = 0;
  private screen: THREE.MeshBasicMaterial | null = null;
  private screenGoal: THREE.CanvasTexture[] = [];
  private white: THREE.DataTexture | null = null;
  private ribbon: THREE.MeshBasicMaterial | null = null;
  private ribbonMaps: THREE.CanvasTexture[] = [];
  private scroll = 0;
  private wipe = { value: -1 };

  init(): void {
    this.canvas.width = 1024;
    this.canvas.height = 576;
    // the scoreboard's type: the same face as the HUD, fetched here too so the screens never wait on the UI
    try {
      const face = new FontFace('Barlow Condensed', 'url(./ui/barlow-condensed-latin-700-normal.woff2)', { weight: '700' });
      void face.load().then((f) => {
        document.fonts.add(f);
        this.shown[0] = NaN;
        this.redrawFixed();
        redrawBanners();
      }, () => undefined);
    } catch { /* the fallback face stays */ }
  }

  // the pictures that are drawn once (again when the typeface arrives)
  private redrawFixed(): void {
    const ribbon = [drawRibbon, (g: CanvasRenderingContext2D): void => drawRibbonGoal(g, 0), (g: CanvasRenderingContext2D): void => drawRibbonGoal(g, 1)];
    this.ribbonMaps.forEach((t, i) => {
      ribbon[i]((t.image as HTMLCanvasElement).getContext('2d')!);
      t.needsUpdate = true;
    });
    this.screenGoal.forEach((t, i) => {
      drawScreenGoal((t.image as HTMLCanvasElement).getContext('2d')!, i as 0 | 1);
      t.needsUpdate = true;
    });
  }

  private attach(game: Game): void {
    const scene = game.bundle.scene;
    const renderer = game.bundle.renderer;
    const screens = ['screen_blue', 'screen_orange'].map((n) => scene.getObjectByName(n) as THREE.Mesh | undefined);
    if (!screens[0] || !screens[1]) return;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.flipY = false;
    this.tex.anisotropy = 8;
    this.screen = new THREE.MeshBasicMaterial({ map: this.tex, color: new THREE.Color(SCREEN_GAIN, SCREEN_GAIN, SCREEN_GAIN) });
    // the wipe: everything left of uWipe (in the picture's width) shows the dark board
    const wipe = this.wipe;
    this.screen.onBeforeCompile = (sh) => {
      sh.uniforms.uWipe = wipe;
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', 'uniform float uWipe;\nvoid main() {')
        .replace('#include <map_fragment>', '#include <map_fragment>\n\tdiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), step(vMapUv.x, uWipe));');
    };
    this.screen.customProgramCacheKey = () => 'screen-wipe';
    for (const s of screens) s!.material = this.screen;
    this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.white.needsUpdate = true;
    this.screenGoal = [0, 1].map((team) => {
      const cv = document.createElement('canvas');
      cv.width = 1024;
      cv.height = 576;
      drawScreenGoal(cv.getContext('2d')!, team as 0 | 1);
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      t.flipY = false;
      t.anisotropy = 8;
      return t;
    });
    const rib = scene.getObjectByName('led_ribbon') as THREE.Mesh | undefined;
    if (rib) {
      this.ribbonMaps = [
        ribbonTexture(RIBBON_W, drawRibbon),
        ribbonTexture(1024, (g) => drawRibbonGoal(g, 0)),
        ribbonTexture(1024, (g) => drawRibbonGoal(g, 1)),
      ];
      // the goal boards are a quarter as long: four to each stretch of the normal picture
      this.ribbonMaps[1].repeat.x = 4;
      this.ribbonMaps[2].repeat.x = 4;
      this.ribbon = new THREE.MeshBasicMaterial({ map: this.ribbonMaps[0], color: new THREE.Color(RIBBON_GAIN, RIBBON_GAIN, RIBBON_GAIN) });
      rib.material = this.ribbon;
    }
    // every picture goes to the graphics card now, not in the middle of a goal; the materials only ever swap maps,
    // so nothing is compiled then either
    for (const t of [this.white, ...this.screenGoal, ...this.ribbonMaps]) renderer.initTexture(t);
    this.found = true;
  }

  onMatchEvent(e: MatchEvent): void {
    if (e.type === 'goal') {
      this.goalAge = 0;
      this.goalTeam = e.team;
      this.scroll = 0;
    } else if (e.type === 'kickoffReset' || e.type === 'replayStart') {
      this.goalAge = Infinity;
    }
  }

  // one surface through the goal: which map it shows and how bright, from the time since the ball went in
  private goalLook(mat: THREE.MeshBasicMaterial, normal: THREE.Texture, picture: THREE.Texture, gain: number): void {
    const age = this.goalAge;
    if (age >= GOAL_HOLD) {
      if (mat.map !== normal) mat.map = normal;
      mat.color.setScalar(gain);
      return;
    }
    if (age < GOAL_WHITE + GOAL_FALL) {
      if (mat.map !== this.white) mat.map = this.white;
      const k = Math.min(1, Math.max(0, (age - GOAL_WHITE) / GOAL_FALL));
      const f = 1 - (1 - k) * (1 - k) * (1 - k); // most of the fall happens early, as the blast's does
      // from the flash down to the dark board, which the goal picture then takes over
      mat.color.setScalar(WHITE_GAIN + (0.012 - WHITE_GAIN) * f);
      return;
    }
    if (mat.map !== picture) mat.map = picture;
    mat.color.setScalar(gain * 1.1);
  }

  // the big screens through a goal (see SCREEN_IN): the flash, dark, the word springing up, held, wiped off, dark
  private screenLook(mat: THREE.MeshBasicMaterial, normal: THREE.Texture, picture: THREE.Texture): void {
    const age = this.goalAge;
    this.wipe.value = -1;
    if (age >= GOAL_HOLD || age < GOAL_WHITE + GOAL_FALL) {
      this.goalLook(mat, normal, picture, SCREEN_GAIN);
      return;
    }
    if (age < SCREEN_IN || age >= SCREEN_GONE) {
      if (mat.map !== this.white) mat.map = this.white;
      mat.color.setScalar(0.012);
      return;
    }
    if (mat.map !== picture) mat.map = picture;
    mat.color.setScalar(SCREEN_GAIN * 1.1);
    // spring up: from 55% to a touch over full size and back
    const k = Math.min(1, (age - SCREEN_IN) / SCREEN_POP);
    const sc = k >= 1 ? 1 : 0.55 + 0.45 * (1 - (1 - k) * (1 - k)) + 0.06 * Math.sin(k * Math.PI);
    const r = 1 / sc;
    picture.repeat.set(r, r);
    picture.offset.set((1 - r) / 2, (1 - r) / 2);
    if (age >= SCREEN_WIPE) this.wipe.value = 0.18 + 0.66 * ((age - SCREEN_WIPE) / (SCREEN_GONE - SCREEN_WIPE));
  }

  frame(game: Game, dt: number): void {
    if (!this.found) {
      // every frame while loading, so the screens have their material before the warm-up compiles the scene (looked
      // for only every 30th frame, they could miss it and build their shader on the first frame shown)
      if (game.drawHeld || this.tries++ % 30 === 0) this.attach(game);
      if (!this.found) return;
    }
    // the goal clock runs on the game's time, as the blast does: the slow motion after a goal and a replay's speed
    // stretch it, so boards and blast stay locked
    const scale = game.paused || game.over ? 0 : game.replaying ? game.replay.speed : game.timeScale * game.match.timeScale;
    const gdt = dt * scale;
    if (this.goalAge < GOAL_HOLD) this.goalAge += gdt;
    const goal = this.goalAge < GOAL_HOLD;
    if (this.ribbon) {
      this.goalLook(this.ribbon, this.ribbonMaps[0], this.ribbonMaps[1 + this.goalTeam], RIBBON_GAIN);
      // the boards stand still between their posts; only the goal picture runs
      if (goal) this.scroll = (this.scroll + gdt * 0.06) % 1;
      this.ribbonMaps[1 + this.goalTeam].offset.x = -this.scroll * 4;
    }
    this.screenLook(this.screen!, this.tex!, this.screenGoal[this.goalTeam]);
    const m = game.match;
    // redrawn when what it shows changes, about once a second
    const free = m.mode === 'freeplay';
    const s0 = free ? -1 : m.score[0], s1 = free ? -1 : m.score[1];
    const secs = free ? -1 : Math.max(0, Math.floor(m.overtime ? m.clock : Math.ceil(m.clock - 1e-6)));
    const ended = free ? -1 : m.phase === 'ended' ? 1 : 0, ot = free ? -1 : m.overtime ? 1 : 0;
    const k = this.shown;
    if (k[0] === s0 && k[1] === s1 && k[2] === secs && k[3] === ended && k[4] === ot) return;
    k[0] = s0; k[1] = s1; k[2] = secs; k[3] = ended; k[4] = ot;
    this.draw(game);
    this.tex!.needsUpdate = true;
  }

  private draw(game: Game): void {
    const m = game.match;
    const g = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0b1020');
    bg.addColorStop(1, '#05070d');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (m.mode === 'freeplay') {
      g.font = font(210);
      const tw = g.measureText('KICKOFF').width;
      const left = (W - tw - 96) / 2;
      g.fillStyle = BLUE; g.fillRect(left, H * 0.31, 26, H * 0.3);
      g.fillStyle = ORANGE; g.fillRect(left + 40, H * 0.31, 26, H * 0.3);
      g.fillStyle = INK; g.textAlign = 'left'; g.fillText('KICKOFF', left + 96, H * 0.475);
      g.textAlign = 'center';
      g.fillStyle = '#8f9bb3'; g.font = font(58); g.fillText('FREE PLAY', W / 2, H * 0.78);
    } else {
      // The interface's scoreboard, at stadium size and stadium restraint: thin light numerals, no names, a thin
      // leaning bar of each team's colour under its score, a dark keystone for the time with its five minute marks.
      const left = m.overtime ? 0 : Math.max(0, Math.ceil(m.clock - 1e-6));
      const late = !m.overtime && left <= 60, final = !m.overtime && left <= 10;
      g.fillStyle = '#f4f7fc';
      g.font = thin(310);
      g.fillText(String(m.score[0]), W * 0.19, H * 0.44);
      g.fillText(String(m.score[1]), W * 0.81, H * 0.44);
      g.fillStyle = BLUE; slant(g, W * 0.08, H * 0.75, W * 0.22, 12, 0.21);
      g.fillStyle = ORANGE; slant(g, W * 0.70, H * 0.75, W * 0.22, 12, -0.21);
      // the keystone
      const kx0 = W * 0.345, kx1 = W * 0.655, ky0 = H * 0.2, ky1 = H * 0.66, cut = 40;
      const glass = g.createLinearGradient(0, ky0, 0, ky1);
      glass.addColorStop(0, '#1e2432');
      glass.addColorStop(0.55, '#0a0d14');
      glass.addColorStop(1, '#04060a');
      g.fillStyle = glass;
      g.beginPath();
      g.moveTo(kx0, ky0); g.lineTo(kx1, ky0); g.lineTo(kx1 - cut, ky1); g.lineTo(kx0 + cut, ky1);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.3)';
      g.fillRect(kx0, ky0, kx1 - kx0, 3);
      // the time: white, amber in the last minute and in overtime, red in the last ten seconds
      g.fillStyle = final ? '#ffc0b2' : late || m.overtime ? '#ffe0a0' : '#ffffff';
      g.font = thin(m.phase === 'ended' && !m.overtime ? 118 : 136);
      spaced(g, 4);
      g.fillText(m.clockText(), W * 0.5 + 2, H * (m.overtime ? 0.44 : 0.405), kx1 - kx0 - 2 * cut - 10);
      spaced(g, 0);
      if (!m.overtime) {
        // a mark for each minute left; the one being played runs down
        const mw = 46, mh = 10, gap = 9, x0 = W * 0.5 - (5 * mw + 4 * gap) / 2, y0 = H * 0.565;
        for (let k = 0; k < 5; k++) {
          const f = Math.min(1, Math.max(0, left / 60 - k));
          g.fillStyle = 'rgba(255,255,255,0.17)';
          slant(g, x0 + k * (mw + gap), y0, mw, mh, -0.45);
          if (f > 0) {
            g.fillStyle = final ? '#ff3b5c' : late ? '#ffd166' : '#dbe8ff';
            slant(g, x0 + k * (mw + gap), y0, mw * f, mh, -0.45);
          }
        }
      }
      if (m.overtime || m.phase === 'ended') {
        g.fillStyle = m.overtime ? '#ffd166' : '#aab3c2';
        g.font = thin(40);
        spaced(g, 10);
        g.fillText(m.phase === 'ended' ? 'FULL TIME' : 'OVERTIME', W * 0.5 + 5, H * 0.76);
        spaced(g, 0);
      }
    }
  }

  onReset(): void {
    this.shown[0] = NaN;
    this.goalAge = Infinity;
  }
}
