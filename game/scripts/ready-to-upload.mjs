// "Get Ready to Upload" on Windows: copies the game into the folder that GitHub Desktop uploads. It uploads nothing
// itself: GitHub Desktop does that, when someone presses Commit and then Push.
// It leaves out the backups, the tools and every sound that may not be shared, as Get Ready to Upload.command does on
// a Mac: change the two together.
//   node ready-to-upload.mjs <the Kickoff-game folder> <a folder where the GitHub copy may be> ...

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const REPO = 'LastLineLegend/Kickoff-Game';
const [from, ...places] = process.argv.slice(2);

const stop = (why) => { console.log(`\nStopped, and nothing was uploaded: ${why}`); process.exit(1); };

// ---- what goes ----
const PAPERS = ['LICENSE', 'LICENSE-ART', 'CREDITS.md', 'MISSING_ASSETS.md', 'README.md', '.gitignore'];
const NEVER = /^(node_modules|\.DS_Store|Thumbs\.db|desktop\.ini|\.env.*|.*\.(log|pem|zip)|Community maps\.json.*)$/i; // anywhere
const NOT_THESE = /^(dist|shots|public\/panda\/(panda\..*|anims\.glb|sprint\.glb))$/i;
// the sounds: only the ones that are free to share (the same list as in .gitignore)
const SOUNDS = 'public/audio/sfx/';
const FREE = /^(ball_hit_light_.*|ball_hit_medium_.*|ball_hit_heavy_1|ball_bounce_.*|overtime_horn|chat_ping|post_ding_.*|panda_.*)\.opus$/;
const goes = (path) => !NEVER.test(path.split('/').at(-1)) && !NOT_THESE.test(path) && (!path.startsWith(SOUNDS) || FREE.test(path.slice(SOUNDS.length)));

// every file under a folder, as 'src/main.ts'; `take` says which files and folders to look at
function files(folder, take = () => true, under = '') {
  return readdirSync(join(folder, under), { withFileTypes: true }).flatMap((e) => {
    const path = under + e.name;
    if (!take(path)) return [];
    return e.isDirectory() ? files(folder, take, `${path}/`) : e.isFile() ? [path] : [];
  });
}

// ---- from where, to where ----
const game = join(from ?? '', 'game');
for (const f of [join(game, 'index.html'), ...PAPERS.map((p) => join(from, p))]) if (!existsSync(f)) stop(`this file is missing: ${f}`);
// only ever into the right place
const ours = (folder) => {
  try { return new RegExp(`github\\.com[:/]${REPO}(\\.git)?\\s*$`, 'im').test(readFileSync(join(folder, '.git', 'config'), 'utf8')); } catch { return false; }
};
const to = places.find(ours);
if (!to) stop(`there is no copy of ${REPO} on this computer yet. Do the GitHub Desktop step first. (Looked in: ${places.join(' and ')})`);
if (realpathSync(from) === realpathSync(to)) stop('the game and the upload folder are the same folder.');

// ---- check first, then copy ----
console.log('Checking the game...');
const list = files(game, goes);
const KEY = /AIza[0-9A-Za-z_-]{30}|gh[pousr]_[A-Za-z0-9]{30}|github_pat_[A-Za-z0-9_]{30}|sk-[A-Za-z0-9_-]{30}|-----BEGIN [A-Z ]*PRIVATE KEY/;
for (const f of [...PAPERS.map((p) => join(from, p)), ...list.map((p) => join(game, p))]) {
  if (statSync(f).size > 95e6) stop(`this file is too big for GitHub: ${f}`);
  const bytes = readFileSync(f);
  if (!bytes.subarray(0, 8000).includes(0) && KEY.test(bytes.toString('latin1'))) stop(`something that looks like a secret key is in: ${f}`);
}

console.log(`Copying the game to ${to}`);
for (const p of PAPERS) cpSync(join(from, p), join(to, p));
writeFileSync(join(to, '.node-version'), '24\n'); // the version of Node for the hosting service
writeFileSync(join(to, '.gitattributes'), '* -text\n'); // every file goes up exactly as it is, on Windows too
const there = join(to, 'game');
mkdirSync(there, { recursive: true });
const keep = new Set(list);
for (const f of files(there)) if (!keep.has(f)) rmSync(join(there, f)); // no longer in the game
for (const f of list) {
  mkdirSync(dirname(join(there, f)), { recursive: true });
  cpSync(join(game, f), join(there, f));
}

// what is there now, looked at once more
const now = files(there);
if (now.length !== list.length || !now.every((f) => goes(f) && statSync(join(there, f)).size === statSync(join(game, f)).size)) stop('the copy is not complete. Try again.');
console.log(`\nReady: ${now.length} game files. Open GitHub Desktop, type what changed, press Commit, then Push.`);
