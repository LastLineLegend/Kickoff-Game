// Is the game fair to both ends? Same skill both sides, by kickoff spot and by which team's cars are made first.
// Run: node tests/bot-sym.ts <skill> <first seed> <matches>
import { runMatch } from './bot-harness.ts';
const sk = Number(process.argv[2] ?? 0.9);
const base = Number(process.argv[3] ?? 100);
const n = Number(process.argv[4] ?? 16);
for (const swap of [false, true]) {
  for (const spot of [2, 3, undefined]) {
    let g0 = 0, g1 = 0, w0 = 0, w1 = 0;
    for (let i = 0; i < n; i++) {
      const s = runMatch({ size: 1, skill: [sk, sk], seconds: 180, seed: base + i, spot, swap });
      const a = s.teams[0].goals, b = s.teams[1].goals;
      g0 += a; g1 += b;
      if (a > b) w0++; else if (b > a) w1++;
    }
    console.log(`skill ${sk} spot ${spot ?? 'any'} ${swap ? 'team 1 first' : 'team 0 first'}: team 0 v team 1 goals ${g0}-${g1} wins ${w0}-${w1}`);
  }
}
