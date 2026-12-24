// The same log as scripts/mechrun.mjs, without a browser: the simulation and the chase camera run in node and the view is
// projected with a pinhole like the renderer's (1280x720, horizontal FOV from the settings). For quick camera trials.
// node tests/mech/camrun.ts "<timeline>" [frames] [lead ms] [out.json] [spot "x,y,yawdeg"]
import { writeFileSync } from 'node:fs';
import { World } from '../../src/sim/world.ts';
import * as K from '../../src/sim/consts.ts';
import { CAM_TUNE, ChaseCamera } from '../../src/game/camera.ts';
import { defaultSettings } from '../../src/game/settings.ts';
import { type V3, add, cross, dot, norm, scale, sub, v3 } from '../../src/sim/vec.ts';
import { keysToControls, parseTimeline } from './timeline.ts';

const tl = parseTimeline(process.argv[2] ?? '');
const frames = Number(process.argv[3] ?? 300);
const lead = Number(process.argv[4] ?? 1000);
const out = process.argv[5] ?? '';
const spot = (process.argv[6] ?? '250,-3750,90').split(',').map(Number);
const w = new World();
const car = w.addCar(0);
car.place(spot[0], spot[1], 17, (spot[2] * Math.PI) / 180);
car.unlimitedBoost = true;
w.ball.pos = v3(70, 0, 2);
const s = defaultSettings();
if (process.env.AIRFPS) CAM_TUNE.airFps = Number(process.env.AIRFPS);
if (process.env.LAGRATE) CAM_TUNE.lagRate = Number(process.env.LAGRATE);
const cam = new ChaseCamera();
const camIn = { swivelX: 0, swivelY: 0, rearView: false, ballCam: false };
const rows: object[] = [];
let tick = 0;
const toCm = (p: V3): V3 => scale(p, K.TO_CM);
for (let f = 0; f < frames; f++) {
  for (let k = 0; k < 2; k++) {
    const ms = (tick / 120) * 1000 - lead;
    Object.assign(car.controls, keysToControls(tl, ms, !car.isOnGround, !!process.env.ALTPITCH));
    const hadDJ = car.hasDoubleJumped;
    w.step();
    if (process.env.DJDV && car.hasDoubleJumped && !hadDJ) car.body.vel.z += (Number(process.env.DJDV) - 875 / 3) * K.CM;
    if (process.env.DJK && car.hasDoubleJumped && !hadDJ) car.body.vel.z += Number(process.env.DJK) * Math.min(car.body.vel.z - (875 / 3) * K.CM, 0);
    tick++;
  }
  let n = v3();
  let contacts = 0;
  for (const wh of car.wheels) if (wh.inContact) { n = add(n, wh.contactNormal); contacts++; }
  const view = cam.update(1 / 60, {
    pos: toCm(car.body.pos), forward: car.forward, right: car.right, up: car.up, vel: toCm(car.body.vel),
    grounded: car.isOnGround && !car.isJumping, contactNormal: contacts ? norm(n) : car.up, supersonic: car.isSupersonic,
  }, toCm(w.ball.pos), s, camIn);
  const F = 640 / Math.tan((view.fov * Math.PI) / 360);
  const fw = view.forward, up = view.up, rt = cross(up, fw);
  const scr = (p: V3): [number, number] => {
    const d = sub(p, view.pos);
    const z = dot(d, fw);
    return [640 + (F * dot(d, rt)) / z, 360 - (F * dot(d, up)) / z];
  };
  const P = toCm(car.body.pos), Fw = car.forward, U = car.up;
  const Q = add(P, add(scale(Fw, -45), scale(U, 25)));
  const cp = scr(Q);
  const yEnd = fw.y >= 0 ? 4999 : -4999;
  const edge = (sx: number): number => {
    let lo = -3990, hi = 3990;
    const sg = scr(v3(hi, yEnd, 0))[0] > scr(v3(lo, yEnd, 0))[0] ? 1 : -1;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if ((scr(v3(mid, yEnd, 0))[0] - sx) * sg > 0) hi = mid; else lo = mid; }
    return scr(v3((lo + hi) / 2, yEnd, 0))[1];
  };
  const av = car.body.angVel;
  const vv = toCm(car.body.vel);
  rows.push({
    tick, t: tick / 120 - lead / 1000, cx: cp[0], cy: cp[1], dist: Math.hypot(Q.x - view.pos.x, Q.y - view.pos.y, Q.z - view.pos.z), hL: edge(120), hR: edge(1160),
    z: P.z, x: P.x, y: P.y, vz: vv.z, vf: dot(vv, Fw), vr: dot(vv, car.right), w: [dot(av, Fw), dot(av, car.right), dot(av, U)],
    fw: [Fw.x, Fw.y, Fw.z], up: [U.x, U.y, U.z], cam: [view.pos.x, view.pos.y, view.pos.z], camf: [fw.x, fw.y, fw.z], fov: view.fov,
    ground: car.isOnGround, jumping: car.isJumping, flipping: car.isFlipping, boost: car.isBoosting,
  });
}
const json = JSON.stringify(rows);
if (out) writeFileSync(out, json);
else console.log(json);
