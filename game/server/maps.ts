// Community maps: training maps that players publish for everyone who plays on this server. They are kept in one file,
// "Community maps.json" in the game's folder, and never leave it.
//
//   GET  /maps?page=0     a page of maps, newest first
//   POST /maps            publish one, or publish it again after a change (the same id)
//   POST /maps/remove     take one down
//
// What is kept about a map: the map itself (checked piece by piece with the game's own list, src/game/maps.ts), its maker's
// player name (ready-made words, src/game/playername.ts) and the time. A map belongs to the device that published it: that device
// sends a secret with every change, and only a fingerprint of the secret is kept.
//
// Used by server/main.ts (on a home network only) and vite.config.ts.

import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { type TrainingMap, checkMap, playProblem } from '../src/game/maps.ts';
import { nameText, readName } from '../src/game/playername.ts';

// ---- numbers to change ----
const A_PAGE = 8;
const MOST_MAPS = 500;
const MOST_EACH = 30; // maps from one device
const MOST_BODY = 8 * 1024; // letters in one request
const A_MINUTE = 20; // changes one address may ask for a minute

export const MAPS_FILE = fileURLToPath(new URL('../../Community maps.json', import.meta.url));

type Kept = { id: string; by: string; owner: string; at: number; map: TrainingMap };

export class MapShelf {
  private file: string;
  private asked = new Map<string, { minute: number; n: number }>();
  constructor(file = MAPS_FILE) { this.file = file; }

  // The file is read every time, so two servers on this computer (Play Kickoff and Play Online at Home) show the same maps.
  private load(): Kept[] {
    if (!existsSync(this.file)) return [];
    try {
      const list = JSON.parse(readFileSync(this.file, 'utf8')) as unknown;
      if (!Array.isArray(list)) throw new Error('not a list');
      return list.flatMap((k: Kept) => {
        const map = checkMap(k?.map), name = readName(k?.by);
        return map && name && typeof k.id === 'string' && typeof k.owner === 'string' ? [{ id: k.id, by: nameText(name), owner: k.owner, at: Number(k.at) || 0, map }] : [];
      });
    } catch {
      // it can't be read: put it aside, never write over it
      renameSync(this.file, `${this.file}.broken-${Date.now()}`);
      return [];
    }
  }
  private save(list: Kept[]): void {
    const part = `${this.file}.part`;
    writeFileSync(part, JSON.stringify(list));
    renameSync(part, this.file); // whole or not at all
  }

  page(n: number): object {
    const list = this.load().sort((a, b) => b.at - a.at);
    const pages = Math.max(1, Math.ceil(list.length / A_PAGE));
    const page = Math.max(0, Math.min(pages - 1, Math.floor(n) || 0));
    return { page, pages, maps: list.slice(page * A_PAGE, (page + 1) * A_PAGE).map(({ id, by, map }) => ({ id, by, map })) };
  }
  publish(x: Record<string, unknown>): { id: string } | string {
    const map = checkMap(x.map), by = readName(x.by), owner = fingerprint(x.key);
    if (!map || !by || !owner || playProblem(map)) return 'bad_map';
    const list = this.load();
    const old = list.find((k) => k.id === x.id && k.owner === owner);
    if (old) Object.assign(old, { map, by: nameText(by), at: Date.now() });
    else {
      if (list.length >= MOST_MAPS) return 'full';
      if (list.filter((k) => k.owner === owner).length >= MOST_EACH) return 'too_many';
      list.push({ id: `map-${randomBytes(6).toString('hex')}`, by: nameText(by), owner, at: Date.now(), map });
    }
    this.save(list);
    return { id: (old ?? list[list.length - 1]).id };
  }
  remove(x: Record<string, unknown>): void {
    const owner = fingerprint(x.key), list = this.load();
    const left = list.filter((k) => !(k.id === x.id && owner && k.owner === owner));
    if (left.length < list.length) this.save(left);
  }

  // Answer a request if it is about maps; false: it is not.
  handle(req: IncomingMessage, res: ServerResponse): boolean {
    const [path, query] = (req.url ?? '').split('?');
    if (path !== '/maps' && path !== '/maps/remove') return false;
    const answer = (status: number, body: object): void => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(JSON.stringify(body));
    };
    if (req.method === 'GET' && path === '/maps') { answer(200, this.page(Number(new URLSearchParams(query).get('page')))); return true; }
    if (req.method !== 'POST') { answer(405, { why: 'method' }); return true; }
    // only the game's own page may change anything (another site can't send this type of content without asking first)
    if (!sameSite(req) || req.headers['content-type'] !== 'application/json') { answer(403, { why: 'site' }); return true; }
    if (!this.allow(req.socket.remoteAddress ?? '')) { answer(429, { why: 'slow_down' }); return true; }
    const parts: Buffer[] = [];
    let size = 0;
    req.on('data', (d: Buffer) => { size += d.length; if (size > MOST_BODY) { req.destroy(); return; } parts.push(d); });
    req.on('end', () => {
      try {
        const x = JSON.parse(Buffer.concat(parts).toString('utf8')) as Record<string, unknown> | null;
        if (!x || typeof x !== 'object') { answer(400, { why: 'bad_map' }); return; }
        if (path === '/maps/remove') { this.remove(x); answer(200, {}); return; }
        const r = this.publish(x);
        if (typeof r === 'string') answer(400, { why: r }); else answer(200, r);
      } catch (e) {
        if (!(e instanceof SyntaxError)) console.warn('maps:', e);
        answer(e instanceof SyntaxError ? 400 : 500, { why: 'failed' });
      }
    });
    return true;
  }
  private allow(address: string): boolean {
    const minute = Math.floor(Date.now() / 60_000);
    if (this.asked.size > 1000) this.asked.clear();
    const a = this.asked.get(address);
    if (!a || a.minute !== minute) { this.asked.set(address, { minute, n: 1 }); return true; }
    return ++a.n <= A_MINUTE;
  }
}

const fingerprint = (key: unknown): string => (typeof key === 'string' && /^[0-9a-f]{32}$/.test(key) ? createHash('sha256').update(key).digest('hex') : '');
function sameSite(req: IncomingMessage): boolean {
  try { return new URL(req.headers.origin ?? '').host === req.headers.host; } catch { return false; }
}
