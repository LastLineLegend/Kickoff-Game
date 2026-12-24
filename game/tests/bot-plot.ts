// Draws a stretch of a match from above as a PNG: every car's path and the ball's, coloured by time.
// Run: node tests/bot-plot.ts <out.png> <size> <skillA> <skillB> <from> <to> <seed> [idle team or -]
// Ball: dots (bigger when higher). Cars: lines, team 0 solid squares at each second, team 1 hollow.
// The colour runs blue -> green -> yellow -> red over the stretch; digits beside the marks are seconds from <from>.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { noControls } from '../src/sim/car.ts';
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
import { botSeedFor, makeRng } from './bot-harness.ts';
import { botControls, botSeed } from '../src/game/bot.ts';

const a = process.argv.slice(2);
const outFile = a[0] ?? 'shots/bot-plot.png';
const size = Number(a[1] ?? 1), sa = Number(a[2] ?? 0.6), sb = Number(a[3] ?? 0.6), from = Number(a[4] ?? 0), to = Number(a[5] ?? 20), seedN = Number(a[6] ?? 1);
const idle = a[7] === undefined || a[7] === '-' ? -1 : Number(a[7]);

const S = 5; // pixels per unit
const MX = 4, MY = 22;
const W = Math.round((160 + MX * 2) * S), H = Math.round((200 + MY * 2) * S);
const img = new Uint8Array(W * H * 3).fill(18);
const px = (x: number): number => Math.round((x + 80 + MX) * S);
const py = (y: number): number => Math.round((100 + MY - y) * S);
function dot(x: number, y: number, r: number, c: number[], hollow = false): void {
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const d = i * i + j * j;
    if (d > r * r || (hollow && d < (r - 1.5) * (r - 1.5))) continue;
    const X = x + i, Y = y + j;
    if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
    const k = (Y * W + X) * 3;
    img[k] = c[0]; img[k + 1] = c[1]; img[k + 2] = c[2];
  }
}
function lineTo(x0: number, y0: number, x1: number, y1: number, c: number[], r = 0): void {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= n; i++) dot(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), r, c);
}
const FONT: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111', '4': '101101111001001',
  '5': '111100111001111', '6': '111100111101111', '7': '111001001001001', '8': '111101111101111', '9': '111101111001111',
};
function text(x: number, y: number, t: string, c: number[]): void {
  for (const ch of t) {
    const f = FONT[ch];
    if (f) for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (f[j * 3 + i] === '1') dot(x + i * 2, y + j * 2, 1, c);
    x += 8;
  }
}
// pitch outline
const grey = [70, 70, 70];
const HX = 80, HY = 100, CUT = 23, GW = 18, GD = 17.6;
const outline: [number, number][] = [[-GW, HY], [-(HX - CUT), HY], [-HX, HY - CUT], [-HX, -(HY - CUT)], [-(HX - CUT), -HY], [-GW, -HY], [-GW, -HY - GD], [GW, -HY - GD], [GW, -HY], [HX - CUT, -HY], [HX, -(HY - CUT)], [HX, HY - CUT], [HX - CUT, HY], [GW, HY], [GW, HY + GD], [-GW, HY + GD], [-GW, HY]];
for (let i = 0; i + 1 < outline.length; i++) lineTo(px(outline[i][0]), py(outline[i][1]), px(outline[i + 1][0]), py(outline[i + 1][1]), grey);
lineTo(px(-HX), py(0), px(HX), py(0), [40, 40, 40]);

botSeed(botSeedFor(seedN));
const rnd = makeRng(seedN);
const world = new World();
for (let i = 0; i < size; i++) world.addCar(0);
if (idle !== 9) for (let i = 0; i < size; i++) world.addCar(1); // idle 9 = nobody on the other side
for (const p of world.pads) dot(px(p.x), py(p.y), p.big ? 5 : 2, [45, 45, 30]);
const order = [0, 1, 2, 3, 4];
const shuffle = (): void => { for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } };
shuffle();
world.kickoff(order);
let wait = 0;
const colour = (f: number): number[] => {
  const h = (1 - f) * 240; // blue to red
  const x = 1 - Math.abs(((h / 60) % 2) - 1);
  const [r, g, b] = h < 60 ? [1, x, 0] : h < 120 ? [x, 1, 0] : h < 180 ? [0, 1, x] : [0, x, 1];
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
};
const prev = world.cars.map((c) => ({ x: c.body.pos.x, y: c.body.pos.y }));
for (let tick = 0; tick < to * 120; tick++) {
  for (const car of world.cars) {
    if (car.team === idle) continue;
    Object.assign(car.controls, noControls(), botControls(world, car, car.team === 0 ? sa : sb));
  }
  world.step();
  if (tick >= from * 120) {
    const f = (tick - from * 120) / ((to - from) * 120);
    const c = colour(f);
    const sec = (tick - from * 120) % 120 === 0;
    for (const car of world.cars) {
      const p = car.body.pos;
      const dim = car.team === 0 ? c : c.map((v) => Math.round(v * 0.55));
      lineTo(px(prev[car.id].x), py(prev[car.id].y), px(p.x), py(p.y), dim, car.isBoosting ? 1 : 0);
      if (sec) {
        dot(px(p.x), py(p.y), 5, c, car.team === 1);
        text(px(p.x) + 8, py(p.y) - 4, String((tick - from * 120) / 120), c);
      }
    }
    if (!world.ballGone && tick % 4 === 0) dot(px(world.ball.pos.x), py(world.ball.pos.y), 1 + Math.min(4, Math.round(world.ball.pos.z / 6)), [255, 255, 255]);
    if (!world.ballGone && sec) {
      dot(px(world.ball.pos.x), py(world.ball.pos.y), 7, c, true);
      text(px(world.ball.pos.x) - 6, py(world.ball.pos.y) + 10, String((tick - from * 120) / 120), [255, 255, 255]);
    }
  }
  for (const car of world.cars) { prev[car.id].x = car.body.pos.x; prev[car.id].y = car.body.pos.y; car.events.length = 0; }
  for (const e of world.events) {
    if (e.type === 'goal' && wait === 0) { world.ballGone = true; world.ball.vel = { x: 0, y: 0, z: 0 }; world.ball.angVel = { x: 0, y: 0, z: 0 }; wait = 121; if (tick >= from * 120) console.log(`goal team ${e.team} at ${(tick / 120).toFixed(1)}`); }
    if (e.type === 'ballHit' && tick >= from * 120) { dot(px(e.pos.x), py(e.pos.y), 4, [255, 0, 255], true); console.log(`hit car ${e.car} at ${(tick / 120).toFixed(2)} (+${(tick / 120 - from).toFixed(1)})`); }
  }
  world.events.length = 0;
  if (wait > 0 && --wait === 0) { shuffle(); world.kickoff(order); for (const car of world.cars) { prev[car.id].x = car.body.pos.x; prev[car.id].y = car.body.pos.y; } }
}
// PNG
const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Uint8Array): number => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type: string, data: Uint8Array): Uint8Array => {
  const o = new Uint8Array(12 + data.length);
  const dv = new DataView(o.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) o[4 + i] = type.charCodeAt(i);
  o.set(data, 8);
  dv.setUint32(8 + data.length, crc(o.subarray(4, 8 + data.length)));
  return o;
};
const raw = new Uint8Array((W * 3 + 1) * H);
for (let y = 0; y < H; y++) raw.set(img.subarray(y * W * 3, (y + 1) * W * 3), y * (W * 3 + 1) + 1);
const ihdr = new Uint8Array(13);
const dv = new DataView(ihdr.buffer);
dv.setUint32(0, W); dv.setUint32(4, H); ihdr[8] = 8; ihdr[9] = 2;
const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))];
const outBuf = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
let off = 0;
for (const p of parts) { outBuf.set(p, off); off += p.length; }
writeFileSync(outFile, outBuf);
console.log('wrote', outFile, W, 'x', H, 'team 0 attacks up');
void K;
