// Menu stick: a flick down whose spring back overshoots past the middle gives one Down and no Up; a real Up after
// it still works; holding gives repeats.  npx tsx tests/nav-stick.test.ts
(globalThis as any).window = { addEventListener: () => {} };
let axes = [0, 0];
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [{ connected: true, axes, buttons: Array.from({ length: 17 }, () => ({ pressed: false })) }] } });
const { MenuInput } = await import('../src/ui/nav.ts');
const m = new MenuInput();
const dt = 1 / 60;
let fails = 0;
const run = (seq: number[]) => { let up = 0, down = 0; for (const y of seq) { axes = [0, y]; const s = m.poll(dt, 0); if (s.up) up++; if (s.down) down++; } return { up, down }; };
const ok = (c: boolean, msg: string) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}`); if (!c) fails++; };
let r = run([0, 0.4, 0.8, 1, 1, 0.9, 0.3, -0.3, -0.7, -0.6, -0.2, 0, 0, 0]);
ok(r.down === 1 && r.up === 0, `flick down, spring back to -0.7: down ${r.down} up ${r.up} (want 1, 0)`);
r = run(Array(20).fill(0).concat([-0.8, -1, -1, -0.5, -0.2, 0]));
ok(r.up === 1 && r.down === 0, `a real up afterwards: up ${r.up} down ${r.down} (want 1, 0)`);
r = run(Array(20).fill(0).concat([0.7, 0.5, 0.4, 0.45, 0.6, 0.7, 0.4, 0.38, 0]));
ok(r.down === 1, `wobbling between 0.38 and 0.7 stays one press: down ${r.down} (want 1)`);
r = run(Array(10).fill(0).concat(Array(60).fill(1)));
ok(r.down >= 6, `held a second: ${r.down} downs (repeats)`);
process.exit(fails ? 1 : 0);
