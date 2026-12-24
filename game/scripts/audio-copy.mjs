// node scripts/audio-copy.mjs
// Ships exactly the sounds the mix table uses: copies them from assets-src/audio/final to public/audio/sfx,
// encodes the music from its sources to public/audio/music (same gain as assets-src/music, lower bitrate so the
// whole set fits the size budget), and removes anything else. Local only (ffmpeg).
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { MUSIC, soundFiles } from '../src/audio/mix.ts';

const SRC = 'assets-src';
const OUT = new URL('../public/audio/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const MUSIC_KBPS = process.env.MUSIC_KBPS ?? '64';
const force = process.argv.includes('--force');

mkdirSync(OUT + 'sfx', { recursive: true });
mkdirSync(OUT + 'music', { recursive: true });

const want = soundFiles();
for (const n of want) {
  const from = `${SRC}/audio/final/${n}.opus`;
  if (!existsSync(from)) throw new Error('missing sound: ' + n);
  copyFileSync(from, `${OUT}sfx/${n}.opus`);
}
for (const f of readdirSync(OUT + 'sfx')) if (!want.includes(f.replace(/\.opus$/, ''))) rmSync(OUT + 'sfx/' + f);

const meta = JSON.parse(readFileSync(`${SRC}/music/music.json`, 'utf8'));
for (const t of MUSIC) {
  const m = meta.find((x) => x.name === t.file);
  if (!m) throw new Error('missing music: ' + t.file);
  const out = `${OUT}music/${t.file}.opus`;
  if (existsSync(out) && !force) continue;
  let af = `volume=${m.gain_applied_db}dB`;
  if (m.peak_limiter !== 'none') af += ',alimiter=limit=0.8:level=false:attack=5:release=50';
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${SRC}/music/${m.source.file}`, '-af', af, '-ar', '48000', '-ac', '2', '-map_metadata', '-1',
    '-c:a', 'libopus', '-b:a', MUSIC_KBPS + 'k', '-vbr', 'on', out]);
}
for (const f of readdirSync(OUT + 'music')) if (!MUSIC.some((t) => t.file + '.opus' === f)) rmSync(OUT + 'music/' + f);

// ---- credits for exactly what ships
const manifest = JSON.parse(readFileSync(`${SRC}/audio/manifest.json`, 'utf8'));
const used = manifest.sounds.filter((s) => want.includes(s.name));
const packs = new Map(); // "library / pack" -> sound names
const free = new Map(); // freesound url -> { author, title, sounds }
for (const s of used) {
  for (const src of s.sources) {
    if (/freesound/i.test(src.library)) {
      const k = src.url;
      if (!free.has(k)) free.set(k, { author: src.author, title: src.file, licence: src.licence, sounds: new Set() });
      free.get(k).sounds.add(s.name);
    } else {
      const k = `${src.library} | ${src.pack}`;
      if (!packs.has(k)) packs.set(k, new Set());
      packs.get(k).add(s.name);
    }
  }
}
const C = [];
C.push('# Sound and music credits', '');
C.push('Every sound in this game is a recording (or, for a few menu and pickup sounds, a designed sound from a', 'professional library). Nothing was synthesised for the game.', '');
C.push('## Licence of the sounds', '');
C.push('Most sound effects come from the Sonniss GDC Game Audio Bundles (2015 to 2020). Their licence', '(https://sonniss.com/gdc-bundle-license/) allows royalty-free use inside a game and needs no credit, but the', 'recordings may **not** be passed on as sound files and may not be used with AI tools. So:', '');
C.push('- the files in `audio/sfx` are part of this game only: do not copy them into another project, an asset', '  library or a public repository as loose files;', '- this game\'s art and sound cannot be offered under CC0 or CC BY while they are in it;', '- the Freesound recordings and all the music below are CC0 1.0 and free for anyone.', '');
C.push('## Sonniss GDC Game Audio Bundle recordings', '', '| Bundle | Library | Used for |', '|---|---|---|');
for (const [k, v] of [...packs].sort()) {
  const [lib, pack] = k.split(' | ');
  C.push(`| ${lib.replace('Sonniss GDC Game Audio Bundle ', '')} | ${pack.replace(/\s+/g, ' ').trim()} | ${[...v].map((n) => n.replace(/_\d+$/, '')).filter((n, i, a) => a.indexOf(n) === i).join(', ')} |`);
}
C.push('', '## Freesound recordings (CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/)', '', '| Recording | By | Page | Used for |', '|---|---|---|---|');
for (const [u, v] of [...free].sort()) C.push(`| ${v.title} | ${v.author} | ${u} | ${[...v.sounds].map((n) => n.replace(/_\d+$/, '')).filter((n, i, a) => a.indexOf(n) === i).join(', ')} |`);
C.push('', '## Music (CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/, from OpenGameArt)', '', '| Track | By | Page |', '|---|---|---|');
for (const t of MUSIC) {
  const m = meta.find((x) => x.name === t.file);
  C.push(`| ${m.title} | ${m.author} | ${m.licence_proof_url} |`);
}
C.push('', 'Credit is not required for the CC0 works; it is given with thanks. The music was re-encoded for size (Opus)', 'and brought to one loudness (the loudest peaks of one track were limited); nothing else was changed.', '');
writeFileSync(OUT + 'CREDITS-audio.md', C.join('\n'));

const size = (d) => readdirSync(d).reduce((a, f) => a + statSync(d + '/' + f).size, 0);
const sfx = size(OUT + 'sfx'), mus = size(OUT + 'music');
console.log(`sfx ${want.length} files ${(sfx / 1e6).toFixed(2)} MB, music ${MUSIC.length} tracks at ${MUSIC_KBPS}k ${(mus / 1e6).toFixed(2)} MB, total ${((sfx + mus) / 1e6).toFixed(2)} MB`);
