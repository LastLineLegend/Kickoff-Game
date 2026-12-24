// "Don't match me with this player again": the players this device keeps away from. The list is saved here only. The
// server is told it while the game is open, so that it can keep the two apart (server/rooms.ts, `apart`), and forgets it.
//
// A player on the list is a tag: letters and numbers the server works out from their device's own secret key. It says
// nothing about who they are, it is not their friend ID, and a player who clears their browser gets a new one.

export type Blocked = { tag: string; name: string };
export const MOST_BLOCKED = 200;
export const isTag = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{12}$/.test(v);

const LIST = 'kickoff.blocked.1';
let kept: Blocked[] = []; // for a browser that stores nothing: at least until the page closes

// (read afresh each time: the game may be open in two windows)
export function blocked(): Blocked[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LIST) ?? 'null');
    if (Array.isArray(saved)) kept = saved.filter((b) => isTag(b?.tag)).map((b) => ({ tag: b.tag, name: String(b.name ?? 'Player').slice(0, 24) }));
  } catch { /* private window */ }
  return kept;
}
function save(list: Blocked[]): void {
  kept = list;
  try { localStorage.setItem(LIST, JSON.stringify(list)); } catch { /* kept above */ }
}
// False: the list is full.
export function block(tag: string, name: string): boolean {
  const others = blocked().filter((b) => b.tag !== tag);
  if (others.length >= MOST_BLOCKED) return false;
  save([{ tag, name }, ...others]);
  return true;
}
export const unblock = (tag: string): void => save(blocked().filter((b) => b.tag !== tag));
