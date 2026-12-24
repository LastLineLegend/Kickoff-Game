// The wire format. Run: node tests/net-wire.test.ts
//  - a world set from a packed state, and the world that packed it and loaded its own bytes back, play on identically
//    (so nothing that matters is missing from the wire, and the host really is where it told everyone it was);
//  - loading its own bytes moves the host's continuous numbers by a rounding only and its step-counted timers not at all;
//  - sizes, against a room message's 16 KB.
import { noControls } from '../src/sim/car.ts';
import { World } from '../src/sim/world.ts';
import { Match } from '../src/game/match.ts';
import { Reader, Writer, fromBase64, toBase64 } from '../src/net/bytes.ts';
import { REC, applyRec, newHead, packInput, packState, quantise, readBody, readHead, readInputHead, wireStats } from '../src/net/wire.ts';
import { type Op, SCENARIOS, applyOp, drain } from './net-scen.ts';

let failed = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
};
const twin = (of: World): World => {
  const w = new World();
  for (const c of of.cars) w.addCar(c.team, c.config);
  return w;
};
// controls as they are online: six bytes each
const rec = new Int8Array(REC);
const online = (op: Op): Op => {
  const controls = op.controls.map((c) => {
    quantise(c, 0.5, rec, 0);
    const out = noControls();
    applyRec(rec, 0, out);
    return out;
  });
  return { ...op, controls };
};
const sameBytes = (a: Writer, b: Writer): boolean => {
  if (a.n !== b.n) return false;
  for (let k = 0; k < a.n; k++) if (a.buf[k] !== b.buf[k]) return false;
  return true;
};

// base64 both ways
{
  const src = new Uint8Array(1000);
  let ok = true;
  for (let len = 0; len < 40; len++) {
    for (let k = 0; k < len; k++) src[k] = (k * 37 + len * 11) & 255;
    const text = toBase64(src, len);
    const back = new Uint8Array(64);
    const n = fromBase64(text, back);
    ok = ok && n === len && text === Buffer.from(src.subarray(0, len)).toString('base64');
    for (let k = 0; k < len; k++) ok = ok && back[k] === src[k];
  }
  check('bytes to text and back', ok && fromBase64('not base64!', new Uint8Array(16)) === -1);
}

const sizes: Record<number, { min: number; max: number; sum: number; n: number }> = {};
const moved = { continuous: 0, worst: 0 };
for (const make of SCENARIOS) {
  const s = make();
  s.ticks = Math.min(s.ticks, 9600);
  const a = s.world;
  const match = new Match();
  match.mode = 'match';
  const ops: Op[] = [];
  const saves: { tick: number; state: Float64Array }[] = [];
  let goal = false;
  for (let t = 0; t < s.ticks; t++) {
    if (t % 97 === 0) saves.push({ tick: t, state: a.save() });
    const op = online(s.next(t, goal));
    ops.push(op);
    applyOp(a, op);
    a.step();
    goal = drain(a, {});
  }
  const wa = new Writer(), wb = new Writer();
  const r = new Reader();
  const head = newHead();
  const mb = new Match();
  let bad = '';
  let compared = 0;
  wireStats.inexact = 0;
  for (const sv of saves) {
    a.load(sv.state);
    const b = twin(a);
    // a continuous number before the round trip, to see how far loading its own bytes moves the host
    const before = a.cars.map((c) => ({ x: c.body.pos.x, vx: c.body.vel.x, jump: c.jumpTime, flip: c.flipTime, air: c.airTime, sinceJump: c.airTimeSinceJump, boosting: c.boostingTime, super: c.supersonicTime, demo: c.demoRespawnTimer, bump: c.carContact.cooldown, demoed: c.isDemoed }));
    const pads = a.pads.map((p) => p.cooldown);
    packState(wa, a, match, head);
    const sz = (sizes[a.cars.length] ??= { min: 1e9, max: 0, sum: 0, n: 0 });
    sz.min = Math.min(sz.min, wa.n); sz.max = Math.max(sz.max, wa.n); sz.sum += wa.n; sz.n++;
    // the other page: through text, as it would arrive
    if (!r.fromText(wa.text()) || !readHead(r, head) || !readBody(r, head, b, mb)) { bad = `state of step ${sv.tick} did not unpack`; break; }
    // the host loads what it sent
    r.from(wa);
    if (!readHead(r, head) || !readBody(r, head, a, match)) { bad = `host could not load its own state of step ${sv.tick}`; break; }
    for (let k = 0; k < a.cars.length; k++) {
      const c = a.cars[k], o = before[k];
      const rel = Math.max(Math.abs(c.body.pos.x - o.x) / Math.max(1, Math.abs(o.x)), Math.abs(c.body.vel.x - o.vx) / Math.max(1, Math.abs(o.vx)));
      moved.worst = Math.max(moved.worst, rel);
      if (rel > 0) moved.continuous++;
      if (c.jumpTime !== o.jump || c.flipTime !== o.flip || c.airTime !== o.air || c.airTimeSinceJump !== o.sinceJump || c.boostingTime !== o.boosting || c.supersonicTime !== o.super || c.carContact.cooldown !== o.bump || (o.demoed && c.demoRespawnTimer !== o.demo)) bad = `a timer of car ${k} moved at step ${sv.tick}`;
    }
    for (let k = 0; k < pads.length; k++) if (a.pads[k].cooldown !== pads[k]) bad = `pad ${k}'s clock moved at step ${sv.tick}`;
    if (bad) break;
    for (let t = sv.tick; t < Math.min(sv.tick + 300, s.ticks); t++) {
      packState(wa, a, match, head);
      packState(wb, b, mb, head);
      if (!sameBytes(wa, wb)) { bad = `the two worlds differ at step ${t}, ${t - sv.tick} steps after the state of step ${sv.tick}`; break; }
      compared++;
      applyOp(a, ops[t]); a.step(); drain(a, {});
      applyOp(b, ops[t]); b.step(); drain(b, {});
    }
    if (bad) break;
  }
  check(`${s.name}: a world set from the wire plays on exactly as the host does`, bad === '', bad || `${saves.length} states, ${compared} steps compared`);
  check(`${s.name}: every step-counted timer was exact on the wire`, wireStats.inexact === 0, `${wireStats.inexact} off their tables`);
}
check('loading its own bytes moves a host position or speed by a rounding only', moved.worst < 1e-6, `largest relative change ${moved.worst.toExponential(2)}`);

for (const n of [2, 4, 6]) {
  const z = sizes[n];
  if (!z) continue;
  const text = (b: number): number => Math.ceil(b / 3) * 4;
  check(`state for ${n / 2}v${n / 2} fits a room message with a wide margin`, text(z.max) + 16 < 16384 / 4, `bytes ${z.min}..${z.max}, mean ${(z.sum / z.n).toFixed(0)}; as text in a message at most ${text(z.max) + 16} of 16384`);
}
{
  const ring = new Int8Array(256 * REC);
  const w = new Writer();
  for (const count of [2, 8, 12, 24]) {
    packInput(w, ring, 255, 1000, count, false, 990);
    const text = w.text();
    const r = new Reader();
    const h = { tick: 0, count: 0, skip: false, shown: 0 };
    const ok = r.fromText(text) && readInputHead(r, h) && h.tick === 1000 && h.count === count && h.shown === 990;
    check(`input message of ${count} steps`, ok, `${w.n} bytes, ${text.length + 12} as a message`);
  }
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
