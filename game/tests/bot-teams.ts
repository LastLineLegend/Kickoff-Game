// Team play in numbers: goals a match and how often team-mates crowd the ball. Run: node tests/bot-teams.ts [matches]
import { runMatch } from './bot-harness.ts';
const n = Number(process.argv[2] ?? 8);
for (const [size, sk] of [[3, 0.6], [3, 0.9], [3, 0.3], [2, 0.6], [2, 0.9]] as [2 | 3, number][]) {
  let goals = 0, pile = 0, shots = 0, saves = 0, og = 0, stuck = 0, touches = 0;
  for (let i = 0; i < n; i++) {
    const s = runMatch({ size, skill: [sk, sk], seconds: 300, seed: 8000 + i, swap: i % 2 === 1 });
    for (const t of s.teams) { goals += t.goals; pile = Math.max(pile, t.pile); shots += t.shots; saves += t.saves; og += t.ownGoals; touches += t.touches; }
    stuck += s.stuck;
  }
  console.log(`${size}v${size} skill ${sk}: ${(goals / n).toFixed(1)} goals a match, ${(shots / n).toFixed(1)} shots on target, ${(saves / n).toFixed(1)} saves, ${(touches / n / 5).toFixed(0)} touches a minute, own goals ${og}, worst crowding ${(pile * 100).toFixed(1)}%, stuck ${stuck}`);
}
