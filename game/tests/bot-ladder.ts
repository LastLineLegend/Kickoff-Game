// Skill against skill over several matches. Run: node tests/bot-ladder.ts [matches] [seconds] [size]
import { runMatch } from './bot-harness.ts';

const n = Number(process.argv[2] ?? 6);
const seconds = Number(process.argv[3] ?? 300);
const size = Number(process.argv[4] ?? 1) as 1 | 2 | 3;
const only = process.argv[5];
const all: [number, number][] = [[0.9, 0.3], [0.6, 0.3], [0.9, 0.6], [0.3, 0.3], [0.6, 0.6], [0.9, 0.9]];
const pairs = only ? [only.split(',').map(Number) as [number, number]] : all;
for (const [a, b] of pairs) {
  let oa = 0, ob = 0, ga = 0, gb = 0, wa = 0, wb = 0, sa = 0, sb = 0, ta = 0, tb = 0, og = 0, stuck = 0, qa = 0, qb = 0, va = 0, vb = 0, ba = 0, bb = 0;
  const scores: string[] = [];
  for (let i = 0; i < n; i++) {
    // swap ends every other match so that neither side of the pitch is favoured
    const flip = i % 2 === 1;
    const s = runMatch({ size, skill: flip ? [b, a] : [a, b], seconds, seed: Number(process.env.SEED ?? 100) + i, swap: i % 4 >= 2 });
    const A = s.teams[flip ? 1 : 0], B = s.teams[flip ? 0 : 1];
    ga += A.goals; gb += B.goals;
    if (A.goals > B.goals) wa++; else if (B.goals > A.goals) wb++;
    sa += A.shots; sb += B.shots; ta += A.touches; tb += B.touches;
    qa += A.quickGoals; qb += B.quickGoals; va += A.saves; vb += B.saves; ba += A.boostAvg; bb += B.boostAvg;
    og += A.ownGoals + B.ownGoals; oa += A.ownGoals; ob += B.ownGoals;
    stuck += s.stuck;
    scores.push(`${A.goals}-${B.goals}`);
  }
  const min = (n * seconds) / 60;
  console.log(`${a} v ${b}: goals ${ga}-${gb}  wins ${wa}-${wb}  shots ${sa}-${sb}  touches/min ${(ta / min).toFixed(1)}-${(tb / min).toFixed(1)}  (${((ga / Math.max(1, ga + gb)) * 100).toFixed(0)}%)  from kickoffs ${qa}-${qb}  saves ${va}-${vb}  boost ${(ba / n).toFixed(0)}-${(bb / n).toFixed(0)}  own goals ${oa}-${ob}  stuck ${stuck}`);
}
