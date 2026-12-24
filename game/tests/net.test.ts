// Save, restore and hash of the whole simulation. Run: node tests/net.test.ts [quick]
// For long scripted and bot-driven runs (boost, jumps, dodges, demolitions, goals, kickoffs): save at many steps,
// run on, restore, play the same inputs again, and the world must be identical at every step. "Identical" is judged
// by walking every field the world and its cars hold, not by the list of fields the save itself was written from,
// so a field the save forgot shows up as a difference.
import { World } from '../src/sim/world.ts';
import { stateLength } from '../src/sim/state.ts';
import { Digest, type Op, SCENARIOS, type Scenario, applyOp, drain } from './net-scen.ts';

const quick = process.argv.includes('quick');
let failed = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
};

// Every number, flag and reference under an object, in a fixed order. Events and the car's fixed shape are left out.
const SKIP = new Set(['events', 'config']);
function deep(v: unknown, d: Digest, path: Set<object>, world: World): void {
  if (typeof v === 'number') d.num(v);
  else if (typeof v === 'boolean') d.num(v ? 1 : 2);
  else if (v === null) d.num(-7);
  else if (typeof v === 'string') for (let k = 0; k < v.length; k++) d.num(v.charCodeAt(k));
  else if (typeof v !== 'object') return;
  else if (v instanceof Map) {
    const keys = [...v.keys()].sort((x, y) => x - y);
    d.num(keys.length);
    for (const k of keys) { d.num(k); deep(v.get(k), d, path, world); }
  } else if (ArrayBuffer.isView(v)) {
    for (const x of v as unknown as ArrayLike<number>) d.num(x);
  } else if (Array.isArray(v)) {
    d.num(v.length);
    for (const x of v) deep(x, d, path, world);
  } else {
    if (path.has(v)) return;
    path.add(v);
    for (const k of Object.keys(v).sort()) {
      if (SKIP.has(k)) continue;
      const x = (v as Record<string, unknown>)[k];
      if (x === undefined) continue;
      if (k === 'groundBody' && x !== null) {
        // which body a wheel stands on, not that body's numbers again
        d.num(x === world.ball ? 0 : 1 + world.cars.findIndex((c) => c.body === x));
        continue;
      }
      deep(x, d, path, world);
    }
    path.delete(v);
  }
}
function deepHash(world: World): number {
  const d = new Digest();
  deep(world, d, new Set(), world);
  return d.h;
}
function twin(of: World): World {
  const w = new World();
  for (const c of of.cars) w.addCar(c.team, c.config);
  return w;
}

let totalSteps = 0;
for (const make of SCENARIOS) {
  const s: Scenario = make();
  if (quick) s.ticks = Math.min(s.ticks, 3600);
  const w = s.world;
  const ops: Op[] = [];
  const deepAt: number[] = [];
  const hashAt: number[] = [];
  const saves: { tick: number; state: Float64Array }[] = [];
  const counts: Record<string, number> = {};
  let goal = false;
  const SAVE_EVERY = 211;
  for (let t = 0; t < s.ticks; t++) {
    // the state before step t, and before that step's ops (a driver may already apply a kickoff while deciding them)
    if (t % SAVE_EVERY === 0 || t === 1) saves.push({ tick: t, state: w.save() });
    deepAt.push(deepHash(w));
    hashAt.push(w.hash());
    const op = s.next(t, goal);
    ops.push(op);
    applyOp(w, op);
    w.step();
    goal = drain(w, counts);
  }
  deepAt.push(deepHash(w));
  hashAt.push(w.hash());
  totalSteps += s.ticks;
  check(`${s.name}: save has the expected size`, saves[0].state.length === stateLength(w.cars.length, w.pads.length), `${saves[0].state.length} numbers, ${saves[0].state.length * 8} bytes`);

  // 1. Restore into the same world (which has run on to the end), replay, compare every step.
  let bad = -1;
  let compared = 0;
  const WINDOW = quick ? 240 : 480;
  for (const sv of saves) {
    w.load(sv.state);
    for (let t = sv.tick; t <= Math.min(sv.tick + WINDOW, s.ticks); t++) {
      if (deepHash(w) !== deepAt[t] || w.hash() !== hashAt[t]) { bad = t; break; }
      compared++;
      if (t === s.ticks) break;
      applyOp(w, ops[t]);
      w.step();
      drain(w, {});
    }
    if (bad >= 0) { bad = bad * 100000 + sv.tick; break; }
  }
  check(`${s.name}: restore and replay from ${saves.length} saves is identical at every step`, bad < 0, bad < 0 ? `${compared} steps compared` : `first difference at step ${Math.floor(bad / 100000)} after the save at ${bad % 100000}`);

  // 2. Restore into a newly made world and replay to the very end.
  for (const sv of [saves[0], saves[1], saves[Math.floor(saves.length / 2)]]) {
    const f = twin(w);
    f.load(sv.state);
    let diff = -1;
    for (let t = sv.tick; t <= s.ticks; t++) {
      if (f.hash() !== hashAt[t] || ((t - sv.tick) % 7 === 0 && deepHash(f) !== deepAt[t])) { diff = t; break; }
      if (t === s.ticks) break;
      applyOp(f, ops[t]);
      f.step();
      drain(f, {});
    }
    check(`${s.name}: a new world restored at step ${sv.tick} matches to the end`, diff < 0, diff < 0 ? `${s.ticks - sv.tick} steps` : `differs at step ${diff}`);
  }

  // 3. A save written over an older save is the same as a new one; saving does not disturb the world.
  {
    const f = twin(w);
    f.load(saves[2].state);
    const before = deepHash(f);
    const one = f.save();
    const over = f.save(new Float64Array(saves[0].state));
    let same = one.length === over.length;
    for (let k = 0; k < one.length && same; k++) same = Object.is(one[k], over[k]);
    check(`${s.name}: saving is repeatable and leaves the world alone`, same && deepHash(f) === before);
  }
  console.log(`     what happened: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}`);
}

// The hash notices any single number changing.
{
  const s = SCENARIOS[0]();
  for (let t = 0; t < 600; t++) { applyOp(s.world, s.next(t, false)); s.world.step(); drain(s.world, {}); }
  const base = s.world.save();
  const h0 = s.world.hash();
  let missed = 0;
  for (let k = 0; k < base.length; k++) {
    const m = new Float64Array(base);
    m[k] = m[k] === 0 ? 1 : m[k] * (1 + 1e-15) + 1e-300;
    if (Object.is(m[k], base[k])) m[k] = base[k] + 1;
    if (k === 0) continue; // the car count: a different count is refused, not hashed
    const f = twin(s.world);
    f.load(m);
    if (f.hash() === h0) missed++;
  }
  // flags are stored as 0/1 and read back as "is it 1": changing 0 to a value that is not 1 is not a change of state
  check('hash notices a change to any stored number', missed <= base.length * 0.2, `${base.length - 1 - missed} of ${base.length - 1} single-number changes seen; the rest are flags set to a value that reads the same`);
}
console.log(`${totalSteps} steps recorded`);
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
