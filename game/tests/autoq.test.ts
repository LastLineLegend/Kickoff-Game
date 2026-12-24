// Auto quality's decisions (render/autoctl.ts) against a model of a computer: the GPU's time per frame is a fixed part
// plus a part that grows with the pixels drawn, and a frame takes as many display frames as its work needs.
//   node --experimental-strip-types tests/autoq.test.ts
import { guessTier } from '../src/game/settings.ts';
import { AutoController, OwnCost, SCALES, nextVisit, type Second } from '../src/render/autoctl.ts';

let fails = 0, passes = 0;
const ok = (c: boolean, m: string): void => { if (c) passes++; else { fails++; console.log('FAIL ' + m); } };

type Load = { fixed: number; perPixel: number; cpu: number; timer?: boolean; held?: number };
function second(ctl: AutoController, displayMs: number, L: Load): Second {
  const s = ctl.scale;
  const gpu = L.fixed + L.perPixel * s * s;
  const work = Math.max(gpu, L.cpu);
  const vs = Math.max(ctl.divider, Math.ceil(work / displayMs - 1e-9), L.held ? Math.ceil(L.held / displayMs) : 0);
  const interval = vs * displayMs;
  const frames = Math.max(1, Math.round(1000 / interval));
  const budget = displayMs * ctl.divider;
  return { frames, missed: interval > budget * 1.5 ? frames : 0, displayMs, intervalP50: interval, cpuP90: L.cpu, gpuP90: L.timer === false ? null : gpu, hidden: false };
}
// runs `secs` seconds; returns the changes made
function run(ctl: AutoController, displayMs: number, L: Load, secs: number, t0 = 0): { changes: number; t: number } {
  let changes = 0, t = t0;
  for (let i = 0; i < secs; i++) {
    t += 1000;
    if (ctl.step(second(ctl, displayMs, L), t)) changes++;
  }
  return { changes, t };
}
const fits = (ctl: AutoController, displayMs: number, L: Load): boolean => {
  const sc = second(ctl, displayMs, L);
  return sc.missed === 0;
};
const HZ = (hz: number): number => 1000 / hz;

// the divider: half the display's rate must stay 60 or more
ok(AutoController.maxDivider(HZ(60)) === 1, 'no halving at 60 Hz');
ok(AutoController.maxDivider(HZ(100)) === 1, 'no halving at 100 Hz (50 would be too few)');
ok(AutoController.maxDivider(HZ(120)) === 2, 'halving to 60 at 120 Hz');
ok(AutoController.maxDivider(HZ(144)) === 2, 'halving to 72 at 144 Hz');
ok(AutoController.maxDivider(HZ(240)) === 4, 'down to 60 at 240 Hz');

// 1. a quiet, quick computer: nothing changes, and it counts as time to spare
{
  const c = new AutoController(0);
  const r = run(c, HZ(144), { fixed: 0.6, perPixel: 1, cpu: 1 }, 60);
  ok(r.changes === 0 && c.idx === 0 && c.divider === 1, 'quick computer: no change');
  ok(c.goodTopMs >= 30000, 'quick computer: counts time to spare for a tier up');
}

// 2. the GPU too slow for 144 Hz: fewer pixels until it fits, then it holds still
{
  const c = new AutoController(0);
  const L = { fixed: 1.5, perPixel: 7.5, cpu: 1.2 };
  const r = run(c, HZ(144), L, 30);
  ok(fits(c, HZ(144), L), `GPU-bound at 144: fits after stepping down (scale ${c.scale}, /${c.divider})`);
  ok(r.changes <= 3, `GPU-bound at 144: settles in a few changes (${r.changes})`);
  const r2 = run(c, HZ(144), L, 120, r.t);
  ok(r2.changes === 0, `GPU-bound at 144: then holds still (${r2.changes} changes in 2 min)`);
  // the load goes (another program stopped using the GPU): back up to full
  const light = { fixed: 0.8, perPixel: 1.6, cpu: 1.2 };
  run(c, HZ(144), light, 40, r2.t);
  ok(c.idx === 0 && c.divider === 1, `load gone: back to full resolution and rate (scale ${c.scale}, /${c.divider})`);
}

// 3. far too slow for 144 Hz even at fewer pixels: a steady 72 rather than a stumbling 100-odd
{
  const c = new AutoController(0);
  const L = { fixed: 6, perPixel: 6, cpu: 1.2 };
  run(c, HZ(144), L, 30);
  ok(c.divider === 2, `very GPU-bound at 144: half rate (scale ${c.scale}, /${c.divider})`);
  ok(fits(c, HZ(144), L), 'very GPU-bound at 144: fits at half rate');
  // and it gets the pixels back that the half rate makes room for
  run(c, HZ(144), L, 60, 30000);
  ok(c.scale >= 0.8, `half rate: resolution climbs back where it fits (scale ${c.scale})`);
  ok(fits(c, HZ(144), L), 'half rate: still fits after climbing');
}

// 4. at 60 Hz there is no half rate: resolution all the way down
{
  const c = new AutoController(0);
  const L = { fixed: 6, perPixel: 22, cpu: 2 };
  run(c, HZ(60), L, 40);
  ok(c.divider === 1, '60 Hz: never halves');
  ok(fits(c, HZ(60), L), `60 Hz GPU-bound: fits (scale ${c.scale})`);
}

// 5. held back by the browser (a hidden or covered page): slow frames but little work, so nothing changes
{
  const c = new AutoController(0);
  const r = run(c, HZ(144), { fixed: 1, perPixel: 2, cpu: 1, held: 60 }, 60);
  ok(r.changes === 0 && c.idx === 0, 'held back by the browser: no change');
  const c2 = new AutoController(0);
  const r2 = run(c2, HZ(60), { fixed: 1, perPixel: 2, cpu: 1, held: 300, timer: false }, 60);
  ok(r2.changes === 0, 'held back, no GPU timer, very slow frames: no change');
}

// 6. held up by JavaScript: fewer pixels would not help; on a fast display, half rate
{
  const c = new AutoController(0);
  run(c, HZ(144), { fixed: 1, perPixel: 2, cpu: 9 }, 20);
  ok(c.idx === 0 && c.divider === 2, `JavaScript-bound at 144: half rate, pixels kept (scale ${c.scale}, /${c.divider})`);
  const c2 = new AutoController(0);
  run(c2, HZ(60), { fixed: 1, perPixel: 2, cpu: 20 }, 20);
  ok(c2.idx === 0 && c2.divider === 1, 'JavaScript-bound at 60: nothing to give, pixels kept');
  ok(c2.bottomBadMs > 0, 'JavaScript-bound at 60: noted as bad with nothing left');
}

// 7. no GPU timer (Safari, Firefox): it goes by frame times; a step up that fails is taken back and tried less often
{
  const c = new AutoController(0);
  const L = { fixed: 2, perPixel: 16, cpu: 2, timer: false };
  const r = run(c, HZ(60), L, 600);
  ok(fits(c, HZ(60), L) || c.idx === SCALES.length - 1, `no timer: fits (scale ${c.scale})`);
  ok(r.changes < 40, `no timer: probing up backs off (${r.changes} changes in 10 min)`);
}

// 8. a short spike (a goal's explosion) of one bad second does nothing
{
  const c = new AutoController(0);
  let t = 0;
  t = run(c, HZ(144), { fixed: 1, perPixel: 2, cpu: 1 }, 10, t).t;
  t = run(c, HZ(144), { fixed: 8, perPixel: 6, cpu: 1 }, 1, t).t;
  run(c, HZ(144), { fixed: 1, perPixel: 2, cpu: 1 }, 10, t);
  ok(c.idx === 0 && c.divider === 1, 'one bad second: no change');
}

// 9. the next visit
{
  const now = 1e12, day = 24 * 3600 * 1000;
  const v = (tier: 'low' | 'medium' | 'high', idx: number, up = false, failed: { tier: 'low' | 'medium' | 'high'; at: number }[] = []) => ({ tier, idx, divider: 1, failed, up });
  const n1 = nextVisit(v('medium', 4), { goodTopMs: 0, bottomBadMs: 0 }, 'high', now);
  ok(n1.tier === 'low' && n1.failed.length === 0, 'settled at 0.6 once: a tier down, nothing barred (it may have shared the computer)');
  const n1b = nextVisit(v('low', 0), { goodTopMs: 40000, bottomBadMs: 0 }, 'high', now);
  ok(n1b.tier === 'medium' && n1b.up, '... and with time to spare the next climbs back, as a step to prove');
  const n1c = nextVisit(v('medium', 4, true), { goodTopMs: 0, bottomBadMs: 0 }, 'high', now);
  ok(n1c.tier === 'low' && n1c.failed.some((f) => f.tier === 'medium'), 'a step up that did not hold: barred');
  const n1d = nextVisit(v('low', 0, false, n1c.failed), { goodTopMs: 40000, bottomBadMs: 0 }, 'high', now + day);
  ok(n1d.tier === 'low', 'no swinging back to a tier barred lately');
  const n1e = nextVisit(v('low', 0, false, n1c.failed), { goodTopMs: 40000, bottomBadMs: 0 }, 'high', now + 15 * day);
  ok(n1e.tier === 'medium' && n1e.failed.length === 0, 'a bar lasts two weeks');
  const n2 = nextVisit(v('medium', 0), { goodTopMs: 40000, bottomBadMs: 0 }, 'high', now);
  ok(n2.tier === 'high', 'lots to spare: next visit a tier up');
  const n4 = nextVisit(v('medium', 0), { goodTopMs: 40000, bottomBadMs: 0 }, 'medium', now);
  ok(n4.tier === 'medium', 'the host page caps the tier');
  const n5 = nextVisit(v('high', 2, true), { goodTopMs: 0, bottomBadMs: 0 }, 'high', now);
  ok(n5.tier === 'high' && n5.idx === 1 && !n5.up, 'settled at 0.8: same tier (now proven), a rung higher to try');
  const n6 = nextVisit(v('low', 5), { goodTopMs: 0, bottomBadMs: 9000 }, 'high', now);
  ok(n6.tier === 'low', 'low stays low');
}

// 10. a quick computer with other programs on its GPU, coming and going: the picture is left alone
{
  const own = 2.6; // ms of its own work, of 6.9 at 144 Hz
  const busy = (c: AutoController, on: boolean): Second => ({
    frames: on ? 110 : 144, missed: on ? 24 : 0, displayMs: HZ(144), intervalP50: on ? HZ(144) * 1.3 : HZ(144),
    cpuP90: 1.4, gpuP90: on ? 9 : 2.8, hidden: false, own,
  });
  const c = new AutoController(0);
  let changes = 0, t = 0;
  for (let i = 0; i < 300; i++) if (c.step(busy(c, Math.floor(i / 7) % 2 === 0), (t += 1000))) changes++;
  ok(changes === 0 && c.idx === 0 && c.divider === 1, `shared GPU: full resolution and rate throughout (${changes} changes in 5 min)`);
  const d = new AutoController(4);
  d.divider = 2;
  d.step(busy(d, true), 1000);
  ok(d.idx === 0 && d.divider === 1, 'shared GPU: one that starts low goes straight back to full');
  // the same lateness on a chip that really is slow still draws fewer pixels
  const e = new AutoController(0);
  for (let i = 0; i < 6; i++) e.step({ ...busy(e, true), own: 8 }, (i + 1) * 1000);
  ok(e.idx > 0, 'a slow chip still steps down');
}

// 11. one quiet second (a wall filling the view) does not make a slow chip a quick one
{
  const o = new OwnCost();
  for (let i = 0; i < 9; i++) o.add(20);
  ok(o.value() === null, 'own cost: nothing to say before ten seconds of play');
  o.add(3); o.add(3);
  for (let i = 0; i < 5; i++) o.add(20);
  ok(o.value() === 20, 'own cost: quiet seconds do not hide a slow chip');
  const p = new OwnCost();
  for (let i = 0; i < 40; i++) p.add(i % 3 ? 2.6 : 9);
  ok(p.value() === 2.6, 'own cost: other programs coming and going do not hide a quick one');
}

// 12. half rate learned on a 144 Hz display, then a 60 Hz one: back to every frame at once
{
  const c = new AutoController(0);
  c.divider = 2;
  const ch = c.step(second(c, HZ(60), { fixed: 1, perPixel: 2, cpu: 1 }), 1000);
  ok(c.divider === 1 && ch?.divider === 1, '60 Hz: a half rate from a faster display is dropped in the first second');
}

// 13. the first tier by the chip's name
{
  const t = (n: string): string => guessTier(`ANGLE (Intel, Intel(R) ${n} (0x000056A0) Direct3D11 vs_5_0 ps_5_0, D3D11)`);
  ok(t('Arc(TM) A770 Graphics') === 'high' && t('Arc(TM) B580 Graphics') === 'high', 'Intel Arc cards: high');
  ok(t('Arc(TM) Graphics') === 'medium' && t('Arc(TM) 140V GPU (16GB)') === 'medium' && t('UHD Graphics 770') === 'medium', 'Intel chips built into the processor: medium');
}

console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
