// The whole online game on one web server: the built game (npm run build) and its rooms (server/rooms.ts).
//   npm run build && npm run serve          for this computer only
//   npm run serve -- --home                 also for other devices on the same home network
// On a hosting service it listens where the service says (PORT).

import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { findHome } from './address.ts';
import { MapShelf } from './maps.ts';
import { RoomServer } from './rooms.ts';
import { SocialServer } from './social.ts';

const DIST = fileURLToPath(new URL('../dist', import.meta.url));
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.opus': 'audio/ogg', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.hdr': 'application/octet-stream', '.ktx2': 'image/ktx2', '.bin': 'application/octet-stream',
};
const PACK = new Set(['.html', '.js', '.css', '.json', '.svg', '.md', '.txt', '.wasm', '.glb', '.bin']);

// Each file is packed once and kept, since a small hosting computer takes seconds to pack a big one.
const PACKED = new Map<string, { tag: string; bytes: Promise<Buffer> }>();
function packed(file: string, tag: string): Promise<Buffer> {
  let p = PACKED.get(file);
  if (p?.tag !== tag) PACKED.set(file, p = { tag, bytes: readFile(file).then((b) => promisify(gzip)(b)) });
  return p.bytes;
}

const home = process.argv.includes('--home');
const hosted = process.env.PORT !== undefined;
const port = Number(process.env.PORT ?? 5590);
// this computer's addresses on the home network, the likeliest first
const homes = home ? await findHome() : [];
const share = homes.length ? `http://${homes[0]}:${port}` : null;

if (!existsSync(join(DIST, 'index.html'))) { console.error('Build the game first: npm run build'); process.exit(1); }

// maps that players publish: on this computer and the home network only, not on a hosting service that anyone can reach
const maps = hosted ? null : new MapShelf();
const server = createServer((req, res) => {
  if (maps?.handle(req, res)) return;
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  let path: string;
  try { path = decodeURIComponent((req.url ?? '/').split('?')[0]); } catch { res.writeHead(400).end(); return; }
  if (path === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }).end('ok'); return; }
  const file = normalize(join(DIST, path.endsWith('/') ? `${path}index.html` : path));
  // only what is in the built game
  if (!file.startsWith(DIST + sep) || path.includes('\0') || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not here'); return; }
  const { size, mtimeMs } = statSync(file);
  const ext = extname(file), tag = `"${size}-${Math.round(mtimeMs)}"`;
  const head: Record<string, string> = {
    'content-type': TYPES[ext] ?? 'application/octet-stream', etag: tag, 'x-content-type-options': 'nosniff',
    // built code has its own name for each version, so it can be kept; everything else is asked about again
    'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  };
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, head).end(); return; }
  const pack = PACK.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
  if (pack) {
    head['content-encoding'] = 'gzip';
    head.vary = 'accept-encoding';
    void packed(file, tag).then((b) => { res.writeHead(200, { ...head, 'content-length': String(b.length) }).end(req.method === 'HEAD' ? undefined : b); }, () => res.destroy());
    return;
  }
  head['content-length'] = String(size);
  res.writeHead(200, head);
  if (req.method === 'HEAD') { res.end(); return; }
  const from = createReadStream(file);
  from.on('error', () => res.destroy());
  res.on('close', () => from.destroy());
  from.pipe(res);
});
const rooms = new RoomServer(share);
rooms.attach(server);
new SocialServer(rooms).attach(server);
server.on('error', (e) => { console.error(`The server could not start: ${e.message}`); process.exit(1); });
server.listen(port, home || hosted ? '0.0.0.0' : '127.0.0.1', () => {
  if (!home) { console.log(`The game is on: http://127.0.0.1:${port}`); return; }
  console.log(`  On THIS computer:       http://127.0.0.1:${port}`);
  if (!share) { console.log('  This computer is not on a home network, so other computers cannot join.'); return; }
  console.log(`  On ANOTHER computer:    ${share}`);
  if (homes.length > 1) console.log(`  If that does not open:  ${homes.slice(1).map((a) => `http://${a}:${port}`).join('  or  ')}`);
  console.log('\n  127.0.0.1 always means "this same computer", so it never works from another one.');
  console.log('  Run this on one computer only. The others just open the address above in a browser.');
});
