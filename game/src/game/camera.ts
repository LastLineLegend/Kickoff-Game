// The chase camera and the ball camera.
// Works in the simulation's axes with lengths in centimetres, and returns a view the renderer converts.
// Rules follow reference/camera-and-rules.md; numbers marked "tuned" were adjusted against captures.

import type { Car } from '../sim/car.ts';
import * as K from '../sim/consts.ts';
import { type V3, add, addScaled, clamp, cross, dot, len, lerp, norm, scale, sub, v3 } from '../sim/vec.ts';
import type { Settings } from './settings.ts';

const DEG = Math.PI / 180;
const ROT = (2 * Math.PI) / 65536; // one rotator unit

// Rates checked against the reference captures (tests may change them to compare; the game keeps these).
// airFps: the air camera's per-frame share (lerp(35, 10, speed/2300)/60) is applied as if this many frames ran a second.
// 60 is the rule as researched and it matches the reference's boosted aerial (r_aerial: horizon 106/128/166/239 px in
// the reference, 104/125/165/228 ours, 0.5-1.0 s). Plain jumps (m06) would fit slightly better at 50 (top tilt 6.4 deg
// in the reference, 7.3 ours); left at 60 since 50 put aerials 10-15% behind.
export const CAM_TUNE = { airFps: 60, lagRate: 6.32 };

export type View = { pos: V3; forward: V3; up: V3; fov: number };
type Rot = { yaw: number; pitch: number };

const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const wrap = (a: number): number => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};
const dirOf = (r: Rot): V3 => v3(Math.cos(r.pitch) * Math.cos(r.yaw), Math.cos(r.pitch) * Math.sin(r.yaw), Math.sin(r.pitch));
const rotOf = (d: V3): Rot => ({ yaw: Math.atan2(d.y, d.x), pitch: Math.asin(clamp(d.z, -1, 1)) });
const rotLerp = (a: Rot, b: Rot, t: number): Rot => ({ yaw: a.yaw + wrap(b.yaw - a.yaw) * t, pitch: a.pitch + (b.pitch - a.pitch) * t });
// Blend two directions along the shortest arc.
function slerpDir(a: V3, b: V3, t: number): V3 {
  const d = clamp(dot(a, b), -1, 1);
  const ang = Math.acos(d);
  if (ang < 1e-5) return b;
  if (Math.PI - ang < 1e-4) return norm(add(scale(a, 1 - t), scale(b, t + 1e-3)));
  const s = Math.sin(ang);
  return norm(add(scale(a, Math.sin((1 - t) * ang) / s), scale(b, Math.sin(t * ang) / s)));
}

export type CameraInput = {
  swivelX: number;
  swivelY: number;
  rearView: boolean;
  ballCam: boolean;
};

export class ChaseCamera {
  // car camera state
  private groundBlend = 1;
  private surfaceNormal: V3 = v3(0, 0, 1);
  private focusOffset: V3 = v3(0, 0, 100);
  private groundRot: Rot = { yaw: 0, pitch: 0 };
  private airDir: V3 = v3(1, 0, 0);
  private laggedFocus: V3 = v3();
  private carDistance = 270;
  private carPos: V3 = v3(); // last car-camera position, for the trailing rule
  private lastCarForward: V3 = v3(1, 0, 0);
  // ball camera state
  private ballRot: Rot = { yaw: 0, pitch: 0 };
  // shared
  private distanceExtra = 0;
  private fovExtra = 0;
  private swivel: Rot = { yaw: 0, pitch: 0 };
  private wasBallCam = false;
  private camMix = 1; // 0 car camera, 1 ball camera; moves across a switch
  private started = false;
  private wasGrounded = true;
  last: View = { pos: v3(), forward: v3(1, 0, 0), up: v3(0, 0, 1), fov: 90 };
  shakeTrauma = 0;
  private shakeTime = 0;

  reset(): void {
    this.started = false;
  }

  // car: interpolated render state. ball: ball centre (cm). groundZ: floor height under the camera (cm).
  update(dt: number, car: { pos: V3; forward: V3; right: V3; up: V3; vel: V3; grounded: boolean; contactNormal: V3; supersonic: boolean },
    ball: V3, s: Settings, input: CameraInput): View {
    const cs = s.camera;
    const H = cs.height;
    const anglePitch = cs.angle * DEG;
    const speed = len(car.vel);
    const stiff = clamp(cs.stiffness, 0, 1);

    // ---------- car camera ----------
    const grounded = car.grounded;
    if (!this.started) {
      this.groundBlend = grounded ? 1 : 0;
      this.surfaceNormal = grounded ? car.contactNormal : v3(0, 0, 1);
      this.focusOffset = scale(grounded ? car.up : v3(0, 0, 1), H);
      const f0 = norm(v3(car.forward.x, car.forward.y, 0));
      this.groundRot = { yaw: Math.atan2(f0.y, f0.x), pitch: anglePitch };
      this.airDir = dirOf(this.groundRot);
      this.laggedFocus = add(car.pos, this.focusOffset);
      this.lastCarForward = dirOf(this.groundRot);
      this.carPos = addScaled(this.laggedFocus, this.lastCarForward, -cs.distance);
      this.carDistance = cs.distance;
      this.distanceExtra = 0;
      this.fovExtra = 0;
      this.swivel = { yaw: 0, pitch: 0 };
      this.ballRot = this.ballTarget(car.pos, ball, H, anglePitch).rot;
      this.wasBallCam = input.ballCam;
    }
    this.groundBlend = clamp(this.groundBlend + (grounded ? 2 : -4) * dt, 0, 1);
    const g = this.groundBlend;

    if (grounded) {
      if (!this.wasGrounded) this.surfaceNormal = car.contactNormal;
      else this.surfaceNormal = norm(add(this.surfaceNormal, scale(sub(car.contactNormal, this.surfaceNormal), ease(10.46, dt))));
    }
    this.wasGrounded = grounded;
    const U = this.surfaceNormal;

    const offsetTarget = scale(g >= 1 ? car.up : v3(0, 0, 1), H);
    this.focusOffset = add(this.focusOffset, scale(sub(offsetTarget, this.focusOffset), ease(2.03, dt)));
    const trueFocus = add(car.pos, this.focusOffset);

    // on a surface: follow the nose, within the surface plane
    {
      let f = addScaled(car.forward, U, -dot(car.forward, U));
      if (len(f) < 1e-4) f = car.forward;
      f = norm(f);
      // climbing: lean the view towards the surface's own up, a third of the way at vertical
      const climb = Math.asin(clamp(f.z, -1, 1));
      const lean = Math.min(Math.abs(climb) / (48000 * ROT), 1);
      if (lean > 0 && climb > 0) f = norm(add(scale(f, 1 - lean), scale(U, lean)));
      // add the Angle setting, pitching about the surface-plane side axis
      const side = norm(cross(U, f));
      const upAxis = len(side) > 1e-4 ? norm(cross(f, side)) : U;
      const target = norm(add(scale(f, Math.cos(anglePitch)), scale(upAxis, Math.sin(anglePitch))));
      const factor = lerp(1, 3.427, stiff);
      const rate = lerp(13.39 * factor, 2.03 * factor, 1 - Math.abs(U.z));
      const cur = dirOf(this.groundRot);
      const next = stiff >= 1 && Math.abs(U.z) > 0.99 ? target : slerpDir(cur, target, ease(rate, dt));
      this.groundRot = rotOf(next);
    }
    // focus lag: the view centre trails the car a little, sideways and vertically (less with stiffness)
    this.laggedFocus = add(this.laggedFocus, scale(sub(trueFocus, this.laggedFocus), ease(CAM_TUNE.lagRate, dt)));
    {
      const d = sub(this.laggedFocus, trueFocus);
      const l = len(d);
      if (l > 100) this.laggedFocus = add(trueFocus, scale(d, 100 / l));
    }
    let lagOffset = sub(this.laggedFocus, trueFocus);
    lagOffset = addScaled(lagOffset, this.lastCarForward, -dot(lagOffset, this.lastCarForward)); // keep only sideways and vertical
    // The lag stays on in the air: measured against the reference (night captures m04-m06), the car rises on screen by
    // about 38 px in a tapped jump and drops about 36 px below its resting place before landing; with the lag faded out
    // in the air ours stayed within 9 px and the whole view swung instead, which read as the camera jumping.
    const carFocus = add(trueFocus, scale(lagOffset, 1 - stiff));

    // in the air: trail behind, turning towards the line from the camera to the view centre
    {
      const toFocus = sub(carFocus, this.carPos);
      let target = len(toFocus) > 1e-3 ? norm(toFocus) : this.airDir;
      const hSpeed = Math.hypot(car.vel.x, car.vel.y);
      const towardCamera = dot(car.vel, target) < 0;
      if (towardCamera) {
        const r = rotOf(target);
        r.pitch *= clamp(1 - hSpeed / 2300, 0, 1);
        target = dirOf(r);
      }
      const share = clamp(lerp(35, 10, clamp(speed / 2300, 0, 1)) / 60, 0, 1);
      const t = 1 - Math.pow(1 - share, dt * CAM_TUNE.airFps);
      this.airDir = slerpDir(this.airDir, target, t);
      if (g >= 1) this.airDir = dirOf(this.groundRot); // hand over from where the ground view was
    }
    const carForward = g >= 1 ? dirOf(this.groundRot) : g <= 0 ? this.airDir : slerpDir(this.airDir, dirOf(this.groundRot), g);
    if (g <= 0) this.groundRot = rotOf(this.airDir);

    this.lastCarForward = carForward;

    // distance stretch and field of view, shared by both cameras
    const m0 = this.camMix * this.camMix * (3 - 2 * this.camMix);
    const viewDirForStretch = slerpDir(carForward, dirOf(this.ballRot), m0);
    const stretchTarget = Math.max(dot(car.vel, viewDirForStretch) * 0.05 * (1 - stiff), -50);
    this.distanceExtra += (stretchTarget - this.distanceExtra) * ease(4.14, dt);
    const distance = cs.distance + this.distanceExtra;
    {
      const target = car.supersonic ? 10 : 5 * clamp(speed / 2300, 0, 1);
      const rate = (car.supersonic ? 40 : 25) * dt;
      this.fovExtra += clamp(target - this.fovExtra, -rate, rate);
    }

    const rightPitch = Math.asin(clamp(car.right.z, -1, 1));
    const carRoll = -0.1 * rightPitch * g;
    this.carPos = addScaled(carFocus, carForward, -distance);

    // ---------- ball camera ----------
    const bt = this.ballTarget(car.pos, ball, H, anglePitch);
    this.ballRot = this.started ? rotLerp(this.ballRot, bt.rot, ease(8.59, dt)) : bt.rot;
    const ballForward = dirOf(this.ballRot);
    const ballFocus = bt.focus;

    // ---------- pick, and blend across a switch ----------
    // Both cameras follow the car every frame; a switch moves a mix between them (0 car, 1 ball) over the transition
    // time, eased, so the view never falls behind a moving car. (It used to blend from the old view frozen in the world
    // at the press, so driving on, the camera trailed ~45 cm and the car slid forward on screen: blendi, 2026-11-24.)
    const useBall = input.ballCam;
    if (!this.started) this.camMix = useBall ? 1 : 0;
    {
      const T = lerp(0.5, 0, clamp(cs.transitionSpeed - 1, 0, 1));
      const goal = useBall ? 1 : 0;
      this.camMix = T > 0 ? clamp(this.camMix + Math.sign(goal - this.camMix) * dt / T, Math.min(goal, this.camMix), Math.max(goal, this.camMix)) : goal;
    }
    const e = this.camMix * this.camMix * (3 - 2 * this.camMix);
    let focus = e <= 0 ? carFocus : e >= 1 ? ballFocus : add(scale(carFocus, 1 - e), scale(ballFocus, e));
    let forward = e <= 0 ? carForward : e >= 1 ? ballForward : slerpDir(carForward, ballForward, e);
    const roll = carRoll * (1 - e);
    this.wasBallCam = useBall;

    // swivel
    {
      const maxYaw = lerp(22500, 18000, clamp(speed / 2500, 0, 1)) * ROT;
      const k = cs.fov / 90;
      // measured against the reference: stick right looks right; "invert" flips only up and down (stick up looks down)
      const sx = clamp(input.swivelX * k, -1, 1);
      const lookUp = clamp(-input.swivelY * k * (cs.invertSwivel ? -1 : 1), -1, 1);
      const target: Rot = { yaw: sx * maxYaw, pitch: lookUp > 0 ? lookUp * 5500 * ROT : lookUp * 8900 * ROT };
      const returning = Math.hypot(target.yaw, target.pitch) < Math.hypot(this.swivel.yaw, this.swivel.pitch);
      const t = Math.min(cs.swivelSpeed * (returning ? 2 : 1) * dt, 1);
      this.swivel = { yaw: lerp(this.swivel.yaw, target.yaw, t), pitch: lerp(this.swivel.pitch, target.pitch, t) };
    }
    let viewRot = rotOf(forward);
    viewRot = { yaw: viewRot.yaw + this.swivel.yaw + (input.rearView ? Math.PI : 0), pitch: clamp(viewRot.pitch + this.swivel.pitch, -1.55, 1.55) };
    forward = dirOf(viewRot);
    let pos = addScaled(focus, forward, -distance);

    // world-up based frame with a little roll
    let side = cross(v3(0, 0, 1), forward);
    if (len(side) < 1e-4) side = v3(-Math.sin(viewRot.yaw), Math.cos(viewRot.yaw), 0);
    side = norm(side);
    let up = norm(cross(forward, side));
    if (roll !== 0) up = norm(add(scale(up, Math.cos(roll)), scale(side, Math.sin(roll))));

    // optional shake
    if (cs.shake && this.shakeTrauma > 0) {
      this.shakeTime += dt;
      const a = this.shakeTrauma * this.shakeTrauma;
      const yaw = a * 2 * DEG * Math.sin(this.shakeTime * 61);
      const pit = a * 2 * DEG * Math.sin(this.shakeTime * 47 + 1.3);
      const r = rotOf(forward);
      forward = dirOf({ yaw: r.yaw + yaw, pitch: r.pitch + pit });
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.5);
    }

    // never under the floor
    if (pos.z < 10) pos = v3(pos.x, pos.y, 10);

    this.started = true;
    const fov = cs.fov + this.fovExtra;
    this.last = { pos, forward, up, fov };
    return this.last;
  }

  private ballTarget(carPos: V3, ball: V3, H: number, anglePitch: number): { rot: Rot; focus: V3 } {
    let focus = add(carPos, v3(0, 0, H));
    const d = sub(ball, focus);
    const yaw = Math.atan2(d.y, d.x);
    const pitchToBall = Math.atan2(d.z, Math.hypot(d.x, d.y));
    const units = Math.abs(pitchToBall) / ROT;
    const t = 0.8 * clamp((units - 4000) / 4000, 0, 1);
    const pitch = lerp(anglePitch, pitchToBall, t);
    focus = add(focus, v3(0, 0, units * 0.005));
    return { rot: { yaw, pitch }, focus };
  }
}

export const CM_TO_SIM = K.CM;
