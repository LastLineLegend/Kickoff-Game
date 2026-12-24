// Upload a built version to Patch as a public-channel release draft, naming the open repository's commit and tag.
// Never submits or publishes: the draft waits for its owner (the repo can stay private until then).
//   node scripts/patch-release.mjs <build folder> --version 1.1.0 --commit <hash> --tag v1.1.0 --env production [--changelog <file>]
//   node scripts/patch-test-upload.mjs <build folder, e.g. ../builds/v33> [--owner blendi] [--slug kickoff] [--env production]
// Staging uses ~/.patch/staging-admin.key, production pch's saved login (~/.pch/config.json); neither is printed. Sonniss sounds are inside: the project stays closed source.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { arg } from './lib.mjs';

const ENV = arg('env', 'staging');
const API = ENV === 'production' ? 'https://patch.gg/api/v1' : 'https://staging.patch.gg/api/v1';
const dir = process.argv[2];
const owner = arg('owner', 'blendi');
const slug = arg('slug', 'kickoff');
if (!dir) throw new Error('usage: node scripts/patch-release.mjs <build folder> --version <v> --commit <hash> --tag <tag>');
const VERSION = arg('version', null), COMMIT = arg('commit', null), TAG = arg('tag', null);
const CHANGELOG = arg('changelog', null) ? readFileSync(arg('changelog'), 'utf8').trim() : undefined;
const key = ENV === 'production'
  ? Object.values(JSON.parse(readFileSync(join(homedir(), '.pch', 'config.json'), 'utf8')).accounts).find((a) => a.env === 'production').token
  : readFileSync(join(homedir(), '.patch', 'staging-admin.key'), 'utf8').trim();

async function api(method, path, body) {
  const res = await fetch(API + path, { method, headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  if (!res.ok && !(method === 'GET' && res.status === 404)) throw new Error(`${method} ${path} -> ${res.status} ${typeof json === 'string' ? json.slice(0, 300) : JSON.stringify(json).slice(0, 600)}`);
  return { status: res.status, json };
}
async function put(url, headers, body) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { method: 'PUT', headers, body });
      if (!res.ok) throw new Error(`PUT -> ${res.status} ${(await res.text()).slice(0, 200)}`);
      return res.headers.get('etag');
    } catch (e) {
      if (attempt >= 5) throw e;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}
const walk = (d, out = []) => {
  for (const n of readdirSync(d)) {
    const f = join(d, n);
    if (statSync(f).isDirectory()) walk(f, out); else out.push(f);
  }
  return out;
};
// the other cars are hidden for now (render/cars.ts PLAYABLE_CARS): only the Hatch goes up
const HIDDEN = /^cars\/(cartoon-sports|rally-hatch|cartoon-suv|toon-muscle|offroad)/;

// 1. the project, closed source
const found = await api('GET', `/projects/${owner}/${slug}`);
if (found.status === 404) {
  await api('POST', '/projects', { owner, slug, name: 'KICKOFF', summary: 'Rocket-car football, 1v1 to 3v3.', source_visibility: 'source_private', code_license: 'LicenseRef-Proprietary', art_license: 'LicenseRef-Proprietary' });
  console.log('created project', `${owner}/${slug}`);
} else console.log('project exists', `${owner}/${slug}`);

// 2. a public-channel release draft with the build's files
const files = walk(dir).map((f) => {
  const b = readFileSync(f);
  return { full: f, path: relative(dir, f).split(sep).join('/'), sha256: createHash('sha256').update(b).digest('hex'), size: b.length };
}).filter((f) => !HIDDEN.test(f.path));
console.log(`files: ${files.length}, ${(files.reduce((a, f) => a + f.size, 0) / 1048576).toFixed(1)} MB`);
const body = { files: files.map(({ path, sha256, size }) => ({ path, sha256, size })), channel: 'public' };
if (VERSION) body.version = VERSION;
if (COMMIT) body.commit = COMMIT;
if (TAG) body.tag = TAG;
if (CHANGELOG) body.changelog = CHANGELOG;
const created = await api('POST', `/projects/${owner}/${slug}/releases`, body);
const release = created.json.release;
console.log('release', release.version, release.channel, release.status, 'commit', release.commit ?? '-', 'tag', release.tag ?? '-', 'uploads needed:', created.json.uploads.length);
const bySha = new Map(files.map((f) => [f.sha256, f]));
for (const u of created.json.uploads) {
  const f = bySha.get(u.sha256);
  const buf = readFileSync(f.full);
  if (!u.multipart) { await put(u.url, u.headers, buf); continue; }
  const parts = [];
  for (const p of u.multipart.parts) {
    const start = (p.part_number - 1) * u.multipart.part_size;
    parts.push({ part_number: p.part_number, etag: await put(p.url, p.headers, buf.subarray(start, start + u.multipart.part_size)) });
  }
  await api('POST', u.multipart.complete_path.replace(/^\/api\/v1/, ''), { parts });
}
console.log('uploads finished; the release is a draft: nothing is submitted or published');
