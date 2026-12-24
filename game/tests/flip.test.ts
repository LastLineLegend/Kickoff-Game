// node tests/flip.test.ts: which way the second jump goes, from the key or button pressed to the car's own movement.
// Every way of air rolling has to give a sideways flip; nothing held has to give a plain double jump. Each is tried
// alone, and as another page online gets it (six bytes: net/wire.ts).
import assert from 'node:assert/strict';
const heard: Record<string, ((e: object) => void)[]> = {};
const target = { addEventListener: (t: string, f: (e: object) => void) => { (heard[t] ??= []).push(f); } };
let pads: object[] = [];
Object.assign(globalThis, { window: target });
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const key = (type: 'keydown' | 'keyup', code: string): void => heard[type]?.forEach((f) => f({ code, preventDefault() {}, shiftKey: true }));

const { Input } = await import('../src/game/input.ts');
const { defaultSettings } = await import('../src/game/settings.ts');
const { pairSettings } = await import('../src/game/second.ts');
const { World } = await import('../src/sim/world.ts');
const { CAR_HATCH } = await import('../src/sim/consts.ts');
const { REC, applyRec, quantise } = await import('../src/net/wire.ts');
const { noControls } = await import('../src/sim/car.ts');
const { dot } = await import('../src/sim/vec.ts');

const s = defaultSettings();
const input = new Input(target as never);
const pad = (buttons: number[], x = 0): object => ({ index: 0, id: 'xbox', connected: true, mapping: 'standard', axes: [x, 0, 0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: buttons.includes(i), value: buttons.includes(i) ? 1 : 0 })) });

// Jump, let go, jump again with `held` down all along. What did the car do, and how fast to its right does it now go?
type How = { keys?: string[]; jump?: string; buttons?: number[]; x?: number; side?: 0 | 1 };
function flip(how: How, online: boolean): string {
  const world = new World(), car = world.addCar(0, { ...CAR_HATCH }), rec = new Int8Array(REC), jump = how.jump ?? 'KeyK';
  const settings = how.side === undefined ? s : pairSettings(s, how.side);
  input.pair = how.side !== undefined;
  world.ball.pos.x = 60;
  const right = { ...car.right }, seen: string[] = [];
  for (const k of how.keys ?? []) key('keydown', k);
  for (let i = 0; i < 40; i++) {
    const press = i < 6 || (i >= 20 && i < 24);
    if (how.buttons) pads = [pad([...how.buttons, ...(press ? [0] : [])], how.x)];
    else key(press ? 'keydown' : 'keyup', jump);
    const inp = input.read(settings, !car.isOnGround, i);
    // (the same two lines as takeInput in game.ts)
    const c = Object.assign(noControls(), inp.controls);
    c.dodgeMag = Math.abs(inp.dodgeX) + Math.abs(inp.dodgeY) + Math.abs(inp.dodgeRoll);
    if (online) { quantise(c, s.controls.dodgeDeadzone, rec, 0); applyRec(rec, 0, c); }
    Object.assign(car.controls, c);
    world.step();
    for (const e of car.events) if (e.type === 'dodge' || e.type === 'doubleJump') seen.push(e.type);
    car.events.length = 0;
  }
  for (const k of [...(how.keys ?? []), jump]) key('keyup', k);
  pads = [];
  input.usingPad = false;
  input.read(s, false, 0);
  const v = dot(car.body.vel, right);
  return `${seen.join()} ${v > 5 ? 'right' : v < -5 ? 'left' : 'straight'}`;
}
const cases: [string, How, string][] = [
  ['nothing held', {}, 'doubleJump straight'],
  ['air roll right', { keys: ['KeyE'] }, 'dodge right'],
  ['air roll left', { keys: ['KeyQ'] }, 'dodge left'],
  ['air roll key and right', { keys: ['ShiftLeft', 'KeyD'] }, 'dodge right'],
  ['air roll key and left', { keys: ['ShiftLeft', 'KeyA'] }, 'dodge left'],
  ['air roll key alone', { keys: ['ShiftLeft'] }, 'doubleJump straight'],
  ['steering right', { keys: ['KeyD'] }, 'dodge right'],
  ['controller: nothing held', { buttons: [] }, 'doubleJump straight'],
  ['controller: air roll right', { buttons: [5] }, 'dodge right'],
  ['controller: air roll left', { buttons: [4] }, 'dodge left'],
  ['controller: air roll and stick right', { buttons: [6], x: 1 }, 'dodge right'],
  ['player 1 of two: air roll and right', { side: 0, jump: 'KeyG', keys: ['ShiftLeft', 'KeyD'] }, 'dodge right'],
  ['player 2 of two: air roll and left', { side: 1, jump: 'Quote', keys: ['ShiftRight', 'KeyJ'] }, 'dodge left'],
  ['player 2 of two: nothing held', { side: 1, jump: 'Quote' }, 'doubleJump straight'],
];
let bad = 0;
for (const [name, how, want] of cases) for (const online of [false, true]) {
  const got = flip(how, online);
  if (got !== want) bad++;
  if (got !== want || !online) console.log(`${got === want ? 'ok  ' : 'FAIL'} ${name}${online ? ' (online)' : ''}: ${got}`);
}
assert.equal(bad, 0);
console.log('flips ok');
