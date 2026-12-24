// What the long tasks in a CPU profile (scripts/perf/load.mjs --profile) were: runs of busy samples over 50 ms,
// each with the functions that took its time (self time, and the game's own function nearest the top of the stack).
//   node scripts/perf/prof-summary.mjs prof.json [--min 50]
import { readFileSync } from 'node:fs';
const P = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const min = Number(process.argv[process.argv.indexOf('--min') + 1] || 50) || 50;
const byId = new Map(P.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of P.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const idle = new Set(['(idle)', '(program)', '(garbage collector)']);
const label = (n) => { const f = n.callFrame; const u = (f.url || '').split('/').slice(-2).join('/').replace(/\?.*$/, ''); return `${f.functionName || '(anon)'} ${u}:${f.lineNumber + 1}`; };
const ours = (id) => { // nearest frame from the game's own source (not three, not vite deps)
  let cur = id;
  while (cur) { const n = byId.get(cur); const u = n.callFrame.url || ''; if (/\/src\//.test(u) && !/node_modules|\.vite\/deps/.test(u)) return label(n); cur = parent.get(cur); }
  return '?';
};
let t = 0;
const runs = [];
let run = null;
for (let i = 0; i < P.samples.length; i++) {
  t += P.timeDeltas[i] / 1000;
  const n = byId.get(P.samples[i]);
  const busy = !idle.has(n.callFrame.functionName) || n.callFrame.functionName === '(garbage collector)';
  const dt = (P.timeDeltas[i + 1] ?? 500) / 1000;
  if (busy) {
    if (!run || t - run.end > 4) { run = { start: t, end: t, self: new Map(), top: new Map() }; runs.push(run); }
    run.end = t + dt;
    const k = label(n); run.self.set(k, (run.self.get(k) ?? 0) + dt);
    const o = ours(P.samples[i]); run.top.set(o, (run.top.get(o) ?? 0) + dt);
  }
}
for (const r of runs) {
  const d = r.end - r.start;
  if (d < min) continue;
  const top = (m, k) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([f, v]) => `${v.toFixed(0).padStart(5)} ms  ${f}`).join('\n    ');
  console.log(`\n== ${r.start.toFixed(0)} ms, ${d.toFixed(0)} ms long\n  game code:\n    ${top(r.top, 6)}\n  self:\n    ${top(r.self, 6)}`);
}
