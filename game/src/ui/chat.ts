// Chat in online matches: quick chat (a group on the d-pad or keys 1-4, then a direction picks the line) and typed
// messages (T opens a box; Enter sends, Escape lets go). Messages go through the room (net/rooms.ts sendChat) and show
// in a feed at the bottom left, the sender's name in their team's colour. Nothing here outside an online match.

// The reference's default groups and lines (blendi, 2026-11-24: "exactly like" it; its buttons are confirmed from its own
// default controls, DefaultInput.ini ChatPreset1-4 = d-pad up, left, right, down / keys 1-4; the lines are from memory,
// to check against its Settings > Chat). Each group's lines in the order up, left, right, down.
export const QUICK_CHAT: { group: string; lines: [string, string, string, string] }[] = [
  { group: 'Information', lines: ['I got it!', 'Need boost!', 'Take the shot!', 'Defending...'] },
  { group: 'Compliments', lines: ['Nice shot!', 'Great pass!', 'Thanks!', 'What a save!'] },
  { group: 'Reactions', lines: ['OMG!', 'Noooo!', 'Wow!', 'Close one!'] },
  { group: 'Apologies', lines: ['$#@%!', 'No problem.', 'Whoops...', 'Sorry!'] },
];
const MENU_S = 2.5; // a group left open this long closes
const FEED_S = 7; // a message stays this long
const MAX_LEN = 80;
const BURST = 4, BURST_S = 5; // at most BURST messages from this page in BURST_S seconds

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

export class Chat {
  private root: HTMLElement;
  private feed: HTMLElement;
  private menu: HTMLElement;
  private box: HTMLElement;
  private field: HTMLInputElement;
  private group = -1; // the open quick chat group
  private groupAge = 0;
  private sent: number[] = [];
  typing = false;
  private team = false; // the open box is team chat
  send: ((text: string, team: boolean) => void) | null = null;

  constructor(parent: HTMLElement) {
    const root = document.createElement('div');
    root.className = 'chat';
    // the log is plain lines over the game; typing opens a panel behind it with the input at its foot (as the reference)
    root.innerHTML = `<div class="ch-panel"><div class="ch-feed"></div>
      <div class="ch-box"><span class="ch-to">All</span><input class="ch-field" maxlength="${MAX_LEN}" spellcheck="false" autocomplete="off" /></div></div>
      <div class="ch-menu"></div>`;
    parent.appendChild(root);
    this.root = root;
    this.feed = root.querySelector('.ch-feed') as HTMLElement;
    this.menu = root.querySelector('.ch-menu') as HTMLElement;
    this.box = root.querySelector('.ch-box') as HTMLElement;
    this.field = root.querySelector('.ch-field') as HTMLInputElement;
    this.field.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const t = this.field.value.trim();
        if (t) this.say(t, this.team);
        this.closeBox();
      } else if (e.key === 'Escape') this.closeBox();
    });
    this.field.addEventListener('blur', () => { if (this.typing) this.closeBox(); });
  }

  // `on`: in an online match and playing. `quick`: a quick chat button pressed this frame (1-4, 0 none).
  // `open`: the typed chat key pressed this frame. `glyph(i)`: the symbol for quick chat button i.
  frame(dt: number, on: boolean, quick: number, open: boolean, glyph: (i: number) => string, openTeam = false): void {
    this.root.classList.toggle('on', on);
    if (!on) {
      if (this.typing) this.closeBox();
      this.closeMenu();
      return;
    }
    if (this.typing) return;
    // on our own server there are only the quick chat lines (net/server-rooms.ts)
    const typed = !(globalThis as { patch?: { quickChatOnly?: boolean } }).patch?.quickChatOnly;
    if (typed && (open || openTeam)) { this.openBox(openTeam && !open); return; }
    if (this.group >= 0) {
      this.groupAge += dt;
      if (quick) {
        // the Information lines are for your team only, as the reference's; the other groups go to everyone
        this.say(QUICK_CHAT[this.group].lines[quick - 1], this.group === 0);
        this.closeMenu();
      } else if (this.groupAge > MENU_S) this.closeMenu();
    } else if (quick) {
      this.group = quick - 1;
      this.groupAge = 0;
      const g = QUICK_CHAT[this.group];
      this.menu.innerHTML = `<div class="ch-g">${g.group}</div>${g.lines.map((l, i) => `<div class="ch-l">${glyph(i + 1)}<span>${esc(l)}</span></div>`).join('')}`;
      this.menu.classList.add('on');
    }
  }
  private closeMenu(): void {
    this.group = -1;
    this.menu.classList.remove('on');
  }
  private openBox(team: boolean): void {
    this.closeMenu();
    this.team = team;
    (this.box.querySelector('.ch-to') as HTMLElement).textContent = team ? 'Team' : 'All';
    this.box.classList.toggle('team', team);
    this.typing = true;
    this.field.value = '';
    this.box.classList.add('on');
    this.root.classList.add('open');
    this.field.focus();
  }
  private closeBox(): void {
    this.typing = false;
    this.box.classList.remove('on');
    this.root.classList.remove('open');
    this.field.blur();
  }

  private say(text: string, team = false): void {
    const now = performance.now();
    this.sent = this.sent.filter((t) => now - t < BURST_S * 1000);
    if (this.sent.length >= BURST) {
      this.add('', -1, 'Chat paused: too many messages');
      return;
    }
    this.sent.push(now);
    this.send?.(text.slice(0, MAX_LEN), team);
  }

  // A message to show: the sender's name and team (-1: a note from the game itself).
  stamp: (() => string) | null = null; // the match clock, shown before each line
  add(name: string, team: number, text: string, teamOnly = false): void {
    const n = document.createElement('div');
    n.className = `ch-m${team === 0 ? ' blue' : team === 1 ? ' orange' : ' note'}`;
    const at = this.stamp ? `<i class="ch-at">[${esc(this.stamp())}]</i> ` : '';
    n.innerHTML = name ? `${at}${teamOnly ? '<i class="ch-t">[Team]</i> ' : ''}<b>${esc(name)}:</b> <span>${esc(text.slice(0, MAX_LEN))}</span>` : `<span>${esc(text)}</span>`;
    this.feed.append(n);
    while (this.feed.children.length > 10) this.feed.firstElementChild?.remove();
    setTimeout(() => n.classList.add('out'), FEED_S * 1000); // faded, still there to read while typing
  }
  clear(): void {
    this.feed.textContent = '';
    this.closeMenu();
    if (this.typing) this.closeBox();
  }
}
