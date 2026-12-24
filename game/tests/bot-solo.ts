// Finishing drill: one bot, nobody else on the pitch. Goals in five minutes, by skill.
// Run: node tests/bot-solo.ts [matches]
import { runMatch } from './bot-harness.ts';
const n = Number(process.argv[2] ?? 4);
for (const sk of [0.3, 0.6, 0.9]) {
  const goals: number[] = [];
  let touches = 0, stuck = 0;
  for (let i = 0; i < n; i++) {
    const s = runMatch({ size: 1, skill: [sk, sk], seconds: 300, seed: 500 + i, solo: true });
    goals.push(s.teams[0].goals);
    touches += s.teams[0].touches;
    stuck += s.stuck;
  }
  const total = goals.reduce((a, b) => a + b, 0);
  console.log(`skill ${sk}: ${(total / n).toFixed(1)} goals per 5 minutes alone [${goals.join(' ')}], ${(touches / Math.max(1, total)).toFixed(1)} touches a goal, stuck ${stuck}`);
}
