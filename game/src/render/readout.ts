// The smoothness readout (Settings > Video): small numbers in the corner that say how smoothly the game is running,
// and what is holding it up when it isn't.
//
//   pictures a second   how many new pictures reached the screen in the last second (60 is smooth on most screens)
//   longest wait        the longest gap between two pictures: 17 ms is perfect at 60 a second, over 50 is a visible hitch
//   game / graphics     how long the game's own code and the graphics chip needed for one picture
//   keys                the longest wait between a key going down and the game hearing about it
//
// While it is on and the game was started with "Play Kickoff.command", a line a second also goes into
// "Smoothness log.txt" in the game's folder (vite.config.ts writes it). It holds only the numbers built in second()
// below and the names of the browser and graphics chip. It never leaves this computer.

import type { Game } from '../game/game.ts';
import type { Subsystem } from '../game/systems.ts';
import { gpuName } from '../game/settings.ts';
import type { AutoView } from './autoquality.ts';

const LATE = 1.5; // a picture is late when it took this many times the screen's own gap

export class Readout implements Subsystem {
  private on = false;
  private box: HTMLElement | null = null;
  private last = 0;
  private start = 0;
  private gaps: number[] = [];
  private keyWait = 0;
  private busy = 0; // the longest the browser was stuck on one job (ms), where it says
  private lines: object[] = [];

  init(game: Game): void {
    window.addEventListener('keydown', (e) => {
      if (this.on && !e.repeat) this.keyWait = Math.max(this.keyWait, performance.now() - e.timeStamp);
    }, true);
    try {
      new PerformanceObserver((l) => { for (const e of l.getEntries()) this.busy = Math.max(this.busy, e.duration); }).observe({ type: 'longtask' });
    } catch {
      // this browser doesn't say
    }
    // its own count of the browser's frames, so nothing the game does to its own can hide a late one
    const tick = (t: number): void => {
      requestAnimationFrame(tick);
      const want = game.settings.video.readout;
      if (want !== this.on) this.turn(want, game);
      if (!want) return;
      if (this.last) this.gaps.push(t - this.last);
      else this.start = t;
      this.last = t;
      if (t - this.start >= 1000) {
        this.second(game, t - this.start);
        this.start = t;
      }
    };
    requestAnimationFrame(tick);
  }

  private turn(on: boolean, game: Game): void {
    this.on = on;
    this.last = 0;
    this.gaps.length = 0;
    this.keyWait = this.busy = 0;
    if (!on) {
      this.box?.remove();
      this.box = null;
      this.send();
      return;
    }
    this.box = document.createElement('div');
    this.box.style.cssText = 'position:fixed;left:10px;top:10px;z-index:50;padding:8px 12px;border-radius:8px;background:rgba(6,9,15,0.85);color:#fff;font:14px/1.45 ui-monospace,Menlo,monospace;white-space:pre;pointer-events:none';
    this.box.textContent = 'measuring...';
    document.body.append(this.box);
    this.lines.push({ start: new Date().toISOString(), gpu: gpuName(game.bundle.renderer.getContext()), browser: navigator.userAgent, screen: [screen.width, screen.height, devicePixelRatio] });
  }

  private second(game: Game, ms: number): void {
    const auto = (window as unknown as { __autoq?: AutoView }).__autoq;
    const g = [...this.gaps].sort((a, b) => a - b);
    const longest = g[g.length - 1] ?? 0;
    const hz = auto?.displayHz ?? 60;
    const line = {
      fps: Math.round((g.length * 1000) / ms), longest: Math.round(longest), middle: Math.round(g[g.length >> 1] ?? 0),
      late: g.filter((x) => x > (1000 / hz) * LATE).length, screenHz: hz,
      gameMs: auto?.cpuMs ?? null, gpuMs: auto?.gpuTimer ? auto.gpuMs : null, keyMs: Math.round(this.keyWait), busyMs: Math.round(this.busy),
      quality: game.bundle.quality, auto: game.bundle.auto, share: auto?.scale ?? 1, every: auto?.divider ?? 1,
      size: [game.bundle.renderer.domElement.width, game.bundle.renderer.domElement.height],
      doing: game.menuOpen ? 'menu' : game.replaying ? 'replay' : game.match.phase, cars: game.world.cars.length,
      mouseLocked: !!document.pointerLockElement, full: !!document.fullscreenElement, front: document.hasFocus(), hidden: document.hidden,
    };
    if (this.box) {
      this.box.textContent = [
        `${line.fps} pictures a second`,
        `longest wait ${line.longest} ms`,
        `game ${line.gameMs ?? '?'} ms, graphics ${line.gpuMs ?? '?'} ms`,
        `keys ${line.keyMs} ms`,
      ].join('\n');
    }
    this.lines.push(line);
    this.gaps.length = 0;
    this.keyWait = this.busy = 0;
    if (this.lines.length >= 5) this.send(); // (a few at a time, so writing them down doesn't cause a hitch of its own)
  }

  private send(): void {
    if (!import.meta.env.DEV || !this.lines.length) return; // a finished build has nobody to write the file
    const body = JSON.stringify(this.lines.splice(0));
    fetch('/__smoothness', { method: 'POST', headers: { 'content-type': 'application/json' }, body }).catch(() => {});
  }
}
