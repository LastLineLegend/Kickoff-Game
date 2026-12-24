// Mouse lock: while you play, the browser hides the mouse and keeps it inside the game, so a click never lands outside.
// The interface (ui.ts) says each frame whether the mouse should be locked: yes in play, no on the home screen and in menus.
//
// Browsers have two rules here. A page may only take the mouse just after a click or a key press, and Esc always gives
// it back. So a refused try is simply made again after the next press, and the mouse coming back in play opens the pause menu.

const RETRY = 0.4; // seconds between tries (a browser refuses for about a second after Esc)

export class MouseLock {
  private want = false;
  private held = false;
  private wait = 0;
  private lost = false;
  private target: HTMLElement;

  constructor(target: HTMLElement) {
    this.target = target;
    document.addEventListener('pointerlockchange', () => {
      const now = document.pointerLockElement === target;
      if (this.held && !now && this.want) this.lost = true; // not our doing: Esc, or another window came to the front
      this.held = now;
      if (now && !this.want) document.exitPointerLock(); // granted too late: a menu is open by now
    });
  }

  // True once after the player (or the browser) took the mouse back in the middle of play.
  takeLost(): boolean {
    const l = this.lost;
    this.lost = false;
    return l;
  }

  frame(want: boolean, dt: number): void {
    this.want = want;
    if (!want) {
      this.lost = false;
      this.wait = 0;
      if (this.held) document.exitPointerLock();
      return;
    }
    this.wait -= dt;
    if (this.held || this.lost || this.wait > 0 || !document.hasFocus() || navigator.userActivation?.isActive === false) return;
    this.wait = RETRY;
    try {
      const r = this.target.requestPointerLock?.() as Promise<void> | undefined;
      r?.catch?.(() => {}); // refused: tried again after the next press
    } catch {
      // no mouse lock in this browser: the game plays as before
    }
  }
}
