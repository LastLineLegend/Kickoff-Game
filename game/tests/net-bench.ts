// What the netcode costs: one simulation step, a full save, load and hash, and a state packed for the wire and
// loaded back, by number of cars. Run: node tests/net-bench.ts
import { Match } from '../src/game/match.ts';
import { Reader, Writer } from '../src/net/bytes.ts';
import { newHead, packState, readBody, readHead } from '../src/net/wire.ts';
import { applyOp, bots, drain } from './net-scen.ts';

const pct = (xs: number[], p: number): number => xs[Math.min(xs.length - 1, Math.floor(xs.length * p))];
const us = (xs: number[]): string => {
  xs.sort((x, y) => x - y);
  return `median ${(pct(xs, 0.5) * 1000).toFixed(1)} us, 99th ${(pct(xs, 0.99) * 1000).toFixed(1)} us, mean ${((xs.reduce((x, y) => x + y, 0) / xs.length) * 1000).toFixed(1)} us`;
};
for (const size of [1, 2, 3] as const) {
  const s = bots(size, 60, 40 + size, [1, 1]);
  const w = s.world;
  const match = new Match();
  match.mode = 'match';
  const step: number[] = [], save: number[] = [], load: number[] = [], hash: number[] = [], pack: number[] = [], unpack: number[] = [];
  let buf = w.save();
  const writer = new Writer(), reader = new Reader();
  const head = newHead();
  let goal = false;
  for (let t = 0; t < s.ticks; t++) {
    applyOp(w, s.next(t, goal));
    const t0 = performance.now();
    w.step();
    const t1 = performance.now();
    goal = drain(w, {});
    if (t <= 600) continue;
    step.push(t1 - t0);
    if (t % 4 !== 0) continue;
    const a = performance.now();
    buf = w.save(buf);
    const b = performance.now();
    w.load(buf);
    const c = performance.now();
    w.hash();
    const d = performance.now();
    packState(writer, w, match, head);
    const text = writer.text();
    const e = performance.now();
    reader.fromText(text);
    readHead(reader, head);
    readBody(reader, head, w, match);
    const f = performance.now();
    save.push(b - a); load.push(c - b); hash.push(d - c); pack.push(e - d); unpack.push(f - e);
  }
  const mean = step.reduce((x, y) => x + y, 0) / step.length;
  console.log(`${size * 2} cars: one step            ${us(step)}`);
  console.log(`         full save           ${us(save)}`);
  console.log(`         full load           ${us(load)}`);
  console.log(`         hash                ${us(hash)}`);
  console.log(`         state to text       ${us(pack)}`);
  console.log(`         text into the world ${us(unpack)}`);
  console.log(`         a frame at 60 a second is 16.7 ms: 3 ms of it buys ${Math.floor(3 / mean)} steps here, ${Math.floor(3 / mean / 3)} on a machine a third as fast`);
}
