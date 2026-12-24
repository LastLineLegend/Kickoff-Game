// Writes (or checks) the reference trajectories of the simulation: the same inputs must give the same motion
// before and after any change to src/sim. Run: node tests/net-ref.ts [write]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { SCENARIOS, play } from './net-scen.ts';

const FILE = new URL('./net-ref.json', import.meta.url);
const write = process.argv[2] === 'write';
const out: Record<string, { digests: number[]; counts: Record<string, number> }> = {};
for (const make of SCENARIOS) {
  const s = make();
  const t0 = performance.now();
  const r = play(s);
  out[s.name] = { digests: r.digests, counts: r.counts };
  console.log(`${s.name}: ${s.ticks} steps in ${(performance.now() - t0).toFixed(0)} ms, final ${r.digests[r.digests.length - 1].toString(16)}, ${JSON.stringify(r.counts)}`);
}
if (write) {
  if (existsSync(FILE)) {
    console.log('net-ref.json already exists: not overwritten (delete it by hand to record again)');
    process.exit(1);
  }
  writeFileSync(FILE, JSON.stringify(out, null, 1));
  console.log('reference written');
} else {
  const ref = JSON.parse(readFileSync(FILE, 'utf8')) as typeof out;
  let failed = 0;
  for (const name of Object.keys(ref)) {
    const a = ref[name].digests, b = out[name]?.digests ?? [];
    let first = -1;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { first = i; break; }
    const ok = first < 0 && a.length === b.length;
    if (!ok) failed++;
    console.log(`${ok ? 'pass' : 'FAIL'} ${name}: same trajectory as the reference${ok ? '' : ` (differs from step ${first * 600})`}`);
  }
  console.log(failed ? `${failed} FAILED` : 'trajectories unchanged');
  process.exit(failed ? 1 : 0);
}
