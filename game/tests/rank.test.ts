// Ranked points: node tests/rank.test.ts
import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
const { START, RANKS, RANKED, MOST_POINTS, beginRanked, change, checkRating, endRanked, leaveRanked, rankOf, rankedGame, settleClosed, standing } = await import('../src/game/rank.ts');

// an even match moves 20; what one side wins the other loses
assert.equal(change([400], [400], true), 20);
assert.equal(change([400], [400], false), -20);
for (const [a, b] of [[400, 700], [100, 90], [1200, 300], [0, 3000]]) assert.equal(change([a], [b], true), -change([b], [a], false));
// an upset is worth more than an expected win, and nothing is worth nothing
assert.ok(change([400], [700], true) > 20 && change([700], [400], true) < 20);
assert.equal(change([3000], [0], true), 5);
assert.equal(change([0], [3000], true), 35);
// a side is the average of its players
assert.equal(change([300, 500], [400, 400], true), 20);
// a loss with someone missing costs half
assert.equal(change([400, 400], [400, 400], false, true), -10);
assert.equal(change([400, 400], [400, 400], true, true), 20);

// ranks
assert.equal(rankOf(0).name, RANKS[0]);
assert.equal(rankOf(199).name, RANKS[0]);
assert.equal(rankOf(200).name, RANKS[1]);
assert.equal(rankOf(START).name, 'Chrome');
assert.equal(rankOf(450).next, 150);
assert.equal(rankOf(450).into, 0.25);
assert.equal(rankOf(MOST_POINTS).name, RANKS[RANKS.length - 1]);
assert.equal(rankOf(MOST_POINTS).next, null);

// whatever is handed in
assert.equal(checkRating('900'), START);
assert.equal(checkRating(NaN), START);
assert.equal(checkRating(-5), 0);
assert.equal(checkRating(1e9), MOST_POINTS);
assert.equal(rankedGame('soccer', 4), undefined);
assert.equal(new Set(RANKED.map((g) => `${g.mode} ${g.size}`)).size, RANKED.length);

// a match counts once, for its own game only
beginRanked('tab', '2v2', [400, 400], [400, 400]);
assert.deepEqual(endRanked('tab', [400, 400], [400, 400], true), { game: '2v2', won: true, before: 400, after: 420 });
assert.equal(endRanked('tab', [400, 400], [400, 400], true), null);
assert.equal(leaveRanked('tab'), null);
assert.deepEqual(standing('2v2'), { points: 420, wins: 1, losses: 0 });
assert.deepEqual(standing('1v1'), { points: START, wins: 0, losses: 0 });
// leaving is a loss
beginRanked('tab', '2v2', [420, 400], [410, 410]);
assert.deepEqual(leaveRanked('tab'), { game: '2v2', won: false, before: 420, after: 400, left: true });
assert.deepEqual(standing('2v2'), { points: 400, wins: 1, losses: 1 });
// two tabs of one browser are two matches; a tab that was closed in the middle lost its match, one that is on goes on
beginRanked('a', '3v3', [400], [400]);
beginRanked('b', '3v3', [400], [400]);
assert.equal(endRanked('a', [400], [400], true)?.after, 420);
assert.equal(settleClosed(), null);
assert.equal(settleClosed(Date.now() + 1e6)?.after, 400);
assert.equal(leaveRanked('b'), null);
// points never go below none, and spoiled storage starts again
store.set('kickoff.rank.1', JSON.stringify({ games: { '1v1': { points: 3, wins: 'x', losses: 2 } }, open: null }));
beginRanked('tab', '1v1', [3], [3]);
assert.equal(endRanked('tab', [3], [3], false)?.after, 0);
store.set('kickoff.rank.1', '{oops');
assert.ok(standing('1v1').points >= 0);
console.log('rank: all good');
