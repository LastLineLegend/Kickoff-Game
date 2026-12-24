// The car: a box on four ray-cast wheels with jump, dodge, air control and boost.
// The order of the steps in preTick matters; the handling was tuned around it.

import * as K from './consts.ts';
import { type Fighter, stepFighter } from './fighter.ts';
import { Body, boxInertia } from './rigid.ts';
import { respawnSpots } from './play.ts';
import { NORMAL, type Rules } from './rules.ts';
import {
  type V3,
  add, addScaled, clamp, cross, curve, dot, len, len2, m3Col, m3MulV, norm, quatFromAxisAngle, quatFromYawPitchRoll, quatToM3,
  scale, sgn, sub, v3,
} from './vec.ts';

export type Controls = {
  throttle: number; // -1..1
  steer: number; // -1..1, right is positive
  pitch: number; // -1..1, nose up is positive
  yaw: number;
  roll: number;
  jump: boolean;
  boost: boolean;
  handbrake: boolean;
  kick?: number; // a character's kick in the air: 0 none, 1 up, 2 down, 3 left, 4 right (fighter.ts)
  dodgeMag?: number; // stick deflection for the dodge test, before sensitivity; defaults to the sum of the air inputs
};
export const noControls = (): Controls => ({ throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, boost: false, handbrake: false });

export type RayResult = { t: number; point: V3; normal: V3; body: Body | null };
export type Raycaster = (origin: V3, dir: V3, maxDist: number, ignore: Body) => RayResult | null;

type Wheel = {
  front: boolean;
  connection: V3; // local
  restLength: number;
  radius: number;
  forceScale: number;
  steerAngle: number;
  engineForce: number;
  brake: number;
  latFriction: number;
  longFriction: number;
  // per-tick ray results
  hardPoint: V3;
  contactPoint: V3;
  contactNormal: V3;
  suspensionLength: number;
  inContact: boolean;
  inContactWithWorld: boolean;
  groundBody: Body | null;
  hasGround: boolean;
  suspensionRelVel: number;
  clippedInvContactDotSuspension: number;
  extraPushback: number;
  suspensionForce: number;
  impulse: V3;
  axleDir: V3; // steered, world
  forwardDir: V3; // steered, world
  spin: number; // visual only, radians
};

export class Car {
  id: number;
  team: 0 | 1; // 0 defends -Y, 1 defends +Y
  config: K.CarConfig;
  body: Body;
  halfExtents: V3;
  hitboxOffset: V3;
  wheels: Wheel[] = [];
  controls: Controls = noControls();
  lastControls: Controls = noControls();
  unlimitedBoost = false;

  isOnGround = true;
  wheelsWithContact = [false, false, false, false];
  hasJumped = false;
  hasDoubleJumped = false;
  hasFlipped = false;
  flipRelTorque: V3 = v3();
  jumpTime = 0;
  flipTime = 0;
  isFlipping = false;
  isJumping = false;
  airTime = 0;
  airTimeSinceJump = 0;
  boost = K.BOOST_SPAWN_AMOUNT;
  timeSinceBoosted = 0;
  isBoosting = false;
  boostingTime = 0;
  isSupersonic = false;
  supersonicTime = 0;
  handbrakeVal = 0;
  isAutoFlipping = false;
  autoFlipTimer = 0;
  autoFlipTorqueScale = 0;
  worldContact = { hasContact: false, normal: v3(0, 0, 1) };
  carContact = { otherId: -1, cooldown: 0 };
  isDemoed = false;
  demoRespawnTimer = 0;
  out = false; // nobody drives this car and it isn't on the pitch (an empty place online; World.setOut): like demolished, but it does not come back
  velocityImpulseCache: V3 = v3();
  // events for sound and effects, cleared by whoever reads them
  events: { type: string; value?: number }[] = [];
  lastBallHitTick = -100;
  fighter: Fighter | null = null; // a character on foot and not a car (fighter.ts)

  readonly rules: Rules; // its world's (rules.ts)

  constructor(id: number, team: 0 | 1, config: K.CarConfig, rules: Rules = NORMAL) {
    this.id = id;
    this.rules = rules;
    this.unlimitedBoost = rules.boost === 'unlimited';
    if (rules.boost === 'none') this.boost = 0;
    this.team = team;
    this.config = config;
    const [sx, sy, sz] = config.hitboxSize.map((s) => s * K.CM);
    this.body = new Body(K.CAR_MASS, boxInertia(K.CAR_MASS, sx, sy, sz));
    this.halfExtents = v3(sx / 2, sy / 2, sz / 2);
    this.hitboxOffset = v3(config.hitboxOffset[0] * K.CM, config.hitboxOffset[1] * K.CM, config.hitboxOffset[2] * K.CM);
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      const left = i % 2 === 1;
      const w = front ? config.frontWheel : config.backWheel;
      this.wheels.push({
        front,
        connection: v3(w.offset[0] * K.CM, (left ? -1 : 1) * w.offset[1] * K.CM, w.offset[2] * K.CM),
        restLength: w.suspensionRest * K.CM - K.SUSPENSION.maxTravel,
        radius: w.radius * K.CM,
        forceScale: front ? K.SUSPENSION.forceScaleFront : K.SUSPENSION.forceScaleBack,
        steerAngle: 0, engineForce: 0, brake: 0, latFriction: 0, longFriction: 0,
        hardPoint: v3(), contactPoint: v3(), contactNormal: v3(0, 0, 1), suspensionLength: 0,
        inContact: false, inContactWithWorld: false, groundBody: null, hasGround: false,
        suspensionRelVel: 0, clippedInvContactDotSuspension: 1, extraPushback: 0, suspensionForce: 0,
        impulse: v3(), axleDir: v3(0, 1, 0), forwardDir: v3(1, 0, 0), spin: 0,
      });
      this.wheels[i].suspensionLength = this.wheels[i].restLength;
    }
  }

  get forward(): V3 { return m3Col(this.body.rot, 0); }
  get right(): V3 { return m3Col(this.body.rot, 1); }
  get up(): V3 { return m3Col(this.body.rot, 2); }
  get hitboxCenter(): V3 { return add(this.body.pos, m3MulV(this.body.rot, this.hitboxOffset)); }
  get forwardSpeed(): number { return dot(this.body.vel, this.forward); }

  place(xCm: number, yCm: number, zCm: number, yaw: number): void {
    const b = this.body;
    b.pos = v3(xCm * K.CM, yCm * K.CM, zCm * K.CM);
    b.setRotation(quatFromYawPitchRoll(yaw, 0, 0));
    b.vel = v3();
    b.angVel = v3();
    b.force = v3();
    b.torque = v3();
    this.velocityImpulseCache = v3();
    this.isOnGround = true;
    this.hasJumped = this.hasDoubleJumped = this.hasFlipped = false;
    this.isJumping = this.isFlipping = this.isAutoFlipping = false;
    this.jumpTime = this.flipTime = this.airTime = this.airTimeSinceJump = 0;
    this.handbrakeVal = 0;
    this.isBoosting = false;
    this.boostingTime = 0;
    this.isSupersonic = false;
    this.supersonicTime = 0;
    this.worldContact.hasContact = false;
    for (const w of this.wheels) {
      w.steerAngle = 0; w.engineForce = 0; w.brake = 0; w.latFriction = 0; w.longFriction = 0;
      w.suspensionLength = w.restLength; w.impulse = v3(); w.inContact = false;
    }
  }

  demolish(respawnDelay: number): void {
    this.isDemoed = true;
    this.demoRespawnTimer = respawnDelay;
    this.body.active = false;
    this.events.push({ type: 'demolished' });
  }

  respawn(spotIndex: number): void {
    const spots = respawnSpots(this.rules.mode);
    const s = spots[spotIndex % spots.length];
    const flip = this.team === 0 ? 1 : -1;
    this.place(s[0] * flip, s[1] * flip, K.CAR_RESPAWN_Z * K.TO_CM, s[2] + (this.team === 0 ? 0 : Math.PI));
    this.isDemoed = false;
    this.body.active = true;
    this.boost = this.rules.boost === 'none' ? 0 : K.BOOST_SPAWN_AMOUNT;
    this.isOnGround = false;
    this.events.push({ type: 'respawned' });
  }

  // ---- one simulation step, part 1: everything the car does before bodies move ----
  preTick(dt: number, raycast: Raycaster, tick: number): void {
    const c = this.controls;
    c.throttle = clamp(c.throttle, -1, 1);
    c.steer = clamp(c.steer, -1, 1);
    c.pitch = clamp(c.pitch, -1, 1);
    c.yaw = clamp(c.yaw, -1, 1);
    c.roll = clamp(c.roll, -1, 1);

    if (this.out) return;
    if (this.isDemoed) {
      this.demoRespawnTimer = Math.max(this.demoRespawnTimer - dt, 0);
      if (this.demoRespawnTimer === 0) this.respawn((tick * 7 + this.id * 3) % K.RESPAWN_SPOTS.length);
      else return;
    }

    this.updateWheelRays(dt, raycast);
    this.calcFrictionImpulses();

    const jumpPressed = c.jump && !this.lastControls.jump;
    let numWheels = 0, offBall = 0;
    for (let i = 0; i < 4; i++) {
      this.wheelsWithContact[i] = this.wheels[i].inContact;
      if (this.wheels[i].inContact) {
        numWheels++;
        if (!this.wheels[i].groundBody?.isBall) offBall++;
      }
    }
    const wasOnGround = this.isOnGround;
    // three wheels make ground, but on the ball it takes all four, as in the reference (a flip reset); one wheel up on
    // a ball lying on the floor still leaves the car on the ground
    this.isOnGround = numWheels === 4 || (numWheels === 3 && offBall >= 2);
    if (this.isOnGround && !wasOnGround) this.events.push({ type: 'land', value: -dot(this.body.vel, this.up) });

    const forwardSpeed = this.forwardSpeed * K.TO_CM;
    this.updateWheels(dt, numWheels, forwardSpeed);

    if (!this.isOnGround) this.updateAirTorque(dt, numWheels === 0);
    else this.isFlipping = false;

    this.updateJump(dt, jumpPressed);
    this.updateAutoFlip(dt, jumpPressed);
    this.updateDoubleJumpOrFlip(dt, jumpPressed, forwardSpeed);

    if (c.throttle !== 0 && ((numWheels > 0 && numWheels < 4) || this.worldContact.hasContact)) this.updateAutoRoll(numWheels);
    const touching = this.worldContact.hasContact;
    this.worldContact.hasContact = false;

    this.updateSuspension(dt);
    this.applyFrictionImpulses(dt);
    this.updateBoost(dt);
    if (this.fighter) stepFighter(this, dt, touching);

    // wheel spin for the visuals
    for (const w of this.wheels) {
      const v = w.inContact ? dot(this.body.velocityAt(sub(w.contactPoint, this.body.pos)), w.forwardDir) : this.forwardSpeed + c.throttle * 10;
      w.spin += (v / w.radius) * dt;
    }
  }

  // ---- part 2: after bodies moved ----
  postTick(dt: number): void {
    if (this.isDemoed) return;
    const speed2 = len2(this.body.vel);
    if (this.isSupersonic && this.supersonicTime < K.SUPERSONIC_MAINTAIN_MAX_TIME) {
      this.isSupersonic = speed2 >= K.SUPERSONIC_MAINTAIN_MIN_SPEED * K.SUPERSONIC_MAINTAIN_MIN_SPEED;
    } else {
      const was = this.isSupersonic;
      this.isSupersonic = speed2 >= K.SUPERSONIC_START_SPEED * K.SUPERSONIC_START_SPEED;
      if (this.isSupersonic && !was) this.events.push({ type: 'supersonic' });
    }
    this.supersonicTime = this.isSupersonic ? this.supersonicTime + dt : 0;
    if (this.carContact.cooldown > 0) this.carContact.cooldown = Math.max(this.carContact.cooldown - dt, 0);
    this.lastControls = { ...this.controls };
  }

  finishTick(): void {
    if (this.isDemoed) return;
    const b = this.body;
    if (len2(this.velocityImpulseCache) > 0) {
      b.vel = add(b.vel, this.velocityImpulseCache);
      this.velocityImpulseCache = v3();
    }
    if (len2(b.vel) > K.CAR_MAX_SPEED * K.CAR_MAX_SPEED) b.vel = scale(norm(b.vel), K.CAR_MAX_SPEED);
    if (len2(b.angVel) > K.CAR_MAX_ANG_SPEED * K.CAR_MAX_ANG_SPEED) b.angVel = scale(norm(b.angVel), K.CAR_MAX_ANG_SPEED);
  }

  // ---- wheels ----
  private updateWheelRays(dt: number, raycast: Raycaster): void {
    const b = this.body;
    const up = this.up;
    const down = scale(up, -1);
    const fwd = this.forward;
    const right = this.right;
    const travel = K.SUSPENSION.maxTravel;
    for (const w of this.wheels) {
      // steered wheel axes (from last tick's steer angle)
      const cs = Math.cos(w.steerAngle);
      const sn = Math.sin(w.steerAngle);
      w.forwardDir = add(scale(fwd, cs), scale(right, sn));
      w.axleDir = add(scale(right, cs), scale(fwd, -sn));

      w.inContact = false;
      w.inContactWithWorld = false;
      w.hardPoint = add(b.pos, m3MulV(b.rot, w.connection));
      const rayLen = w.restLength + travel + w.radius - K.SUSPENSION.subtraction;
      const hit = raycast(w.hardPoint, down, rayLen, b);
      w.groundBody = null;
      w.hasGround = false;
      if (hit) {
        w.contactPoint = hit.point;
        w.contactNormal = hit.normal;
        w.inContact = true;
        w.inContactWithWorld = hit.body === null;
        w.groundBody = hit.body;
        w.hasGround = true;
        const traceLen = dot(sub(w.hardPoint, w.contactPoint), up);
        w.suspensionLength = clamp(traceLen - w.radius, w.restLength - travel, w.restLength + travel);
        const denom = dot(w.contactNormal, up);
        const rel = sub(w.contactPoint, b.pos);
        const projVel = dot(w.contactNormal, b.velocityAt(rel));
        if (denom > 0.1) {
          w.suspensionRelVel = projVel / denom;
          w.clippedInvContactDotSuspension = 1 / denom;
        } else {
          w.suspensionRelVel = 0;
          w.clippedInvContactDotSuspension = 10;
        }
        w.extraPushback = 0;
        if (hit.body === null) {
          const thresh = w.restLength + w.radius - K.SUSPENSION.subtraction;
          if (traceLen < thresh) {
            const delta = traceLen - thresh;
            const relVel = dot(w.contactNormal, b.velocityAt(rel));
            const positionalError = (0.2 * -delta) / dt;
            const velocityError = -relVel;
            const denom0 = b.impulseDenominator(rel, w.contactNormal);
            const impulse = Math.max(0, (positionalError + velocityError) / denom0);
            w.extraPushback = impulse / 4;
          }
        }
      } else {
        w.contactPoint = addScaled(w.hardPoint, down, rayLen);
        w.suspensionLength = w.restLength + travel;
        w.suspensionRelVel = 0;
        w.contactNormal = up;
        w.clippedInvContactDotSuspension = 1;
        w.extraPushback = 0;
      }
    }
  }

  private calcFrictionImpulses(): void {
    const b = this.body;
    const frictionScale = b.mass / 3;
    for (const w of this.wheels) {
      if (!w.hasGround) {
        w.impulse = v3();
        continue;
      }
      const n = w.contactNormal;
      let axle = addScaled(w.axleDir, n, -dot(w.axleDir, n));
      axle = norm(axle);
      const back = norm(cross(n, axle)); // points backwards along the wheel
      const rel = sub(w.contactPoint, b.pos);
      const g = w.groundBody;
      const relG = g ? sub(w.contactPoint, g.pos) : v3();
      const vel = sub(b.velocityAt(rel), g ? g.velocityAt(relG) : v3());
      // sideways grip: remove a share of the sideways slip
      const denom = b.impulseDenominator(rel, axle) + (g ? g.impulseDenominator(relG, axle) : 0);
      const sideImpulse = (-0.2 * dot(axle, vel)) / denom;

      let rolling = 0;
      if (w.engineForce === 0) {
        if (w.brake) {
          // note: the ground point's velocity is taken at the car's arm, as the handling was tuned
          const v2 = g ? g.velocityAt(rel) : v3();
          const relVel = dot(sub(b.velocityAt(rel), v2), back);
          rolling = clamp(-relVel * K.ROLLING_FRICTION_SCALE, -w.brake, w.brake);
        }
      } else {
        rolling = -w.engineForce / frictionScale;
      }
      const total = add(scale(back, rolling * w.longFriction), scale(axle, sideImpulse * w.latFriction));
      w.impulse = scale(total, frictionScale);
    }
  }

  private updateWheels(dt: number, numWheels: number, forwardSpeed: number): void {
    const c = this.controls;
    const b = this.body;
    const absSpeed = Math.abs(forwardSpeed);
    let wheelsHaveWorldContact = false;
    for (const w of this.wheels) wheelsHaveWorldContact = wheelsHaveWorldContact || w.inContactWithWorld;

    this.handbrakeVal = clamp(this.handbrakeVal + (c.handbrake ? K.POWERSLIDE_RISE_RATE : -K.POWERSLIDE_FALL_RATE) * dt, 0, 1);

    let realThrottle = c.throttle;
    let realBrake = 0;
    if (c.boost && this.boost > 0) realThrottle = 1;

    let driveSpeedScale = curve(K.DRIVE_SPEED_TORQUE_FACTOR, absSpeed);
    let engineThrottle = realThrottle;
    if (!c.handbrake) {
      if (Math.abs(realThrottle) >= K.THROTTLE_DEADZONE) {
        if (absSpeed > K.STOPPING_FORWARD_VEL && sgn(realThrottle) !== sgn(forwardSpeed)) {
          realBrake = 1;
          if (absSpeed > K.BRAKING_NO_THROTTLE_SPEED_THRESH) engineThrottle = 0;
        }
      } else {
        engineThrottle = 0;
        realBrake = absSpeed < K.STOPPING_FORWARD_VEL ? 1 : K.COASTING_BRAKE_FACTOR;
      }
    }
    if (numWheels < 3) driveSpeedScale /= 4;
    const engineForce = engineThrottle * K.THROTTLE_TORQUE * driveSpeedScale;
    const brakeForce = realBrake * K.BRAKE_TORQUE;
    for (const w of this.wheels) {
      w.engineForce = engineForce;
      w.brake = brakeForce;
    }

    let steerAngle = curve(K.STEER_ANGLE_FROM_SPEED, absSpeed);
    if (this.handbrakeVal) steerAngle += (curve(K.POWERSLIDE_STEER_ANGLE_FROM_SPEED, absSpeed) - steerAngle) * this.handbrakeVal;
    steerAngle *= c.steer;
    this.wheels[0].steerAngle = steerAngle;
    this.wheels[1].steerAngle = steerAngle;

    for (const w of this.wheels) {
      if (!w.hasGround) continue;
      const latDir = w.axleDir;
      const longDir = cross(latDir, w.contactNormal);
      const wheelDelta = sub(w.hardPoint, b.pos);
      const crossVec = scale(add(cross(b.angVel, wheelDelta), b.vel), K.TO_CM);
      const baseFriction = Math.abs(dot(crossVec, latDir));
      let input = 0;
      if (baseFriction > 5) input = baseFriction / (Math.abs(dot(crossVec, longDir)) + baseFriction);
      let lat = curve(K.LAT_FRICTION, input);
      let long = curve(K.LONG_FRICTION, input);
      if (this.handbrakeVal) {
        lat *= (curve(K.HANDBRAKE_LAT_FRICTION_FACTOR, input) - 1) * this.handbrakeVal + 1;
        long *= (curve(K.HANDBRAKE_LONG_FRICTION_FACTOR, input) - 1) * this.handbrakeVal + 1;
      } else {
        long = 1;
      }
      if (realThrottle === 0) {
        const s = curve(K.NON_STICKY_FRICTION_FACTOR, w.contactNormal.z);
        lat *= s;
        long *= s;
      }
      w.latFriction = lat;
      w.longFriction = long;
    }

    if (wheelsHaveWorldContact) {
      const upDir = this.upFromWheelContacts();
      const fullStick = realThrottle !== 0 || absSpeed > K.STOPPING_FORWARD_VEL;
      let stick = 0.5;
      if (fullStick) stick += 1 - Math.abs(upDir.z);
      b.applyCentralForce(scale(upDir, stick * this.rules.gravity * K.CAR_MASS));
    }
  }

  private upFromWheelContacts(): V3 {
    let sum = v3();
    for (const w of this.wheels) if (w.inContact) sum = add(sum, w.contactNormal);
    if (len2(sum) === 0) return this.up;
    return norm(sum);
  }

  private updateSuspension(dt: number): void {
    const b = this.body;
    for (const w of this.wheels) {
      if (w.inContact) {
        let force = (w.restLength - w.suspensionLength) * K.SUSPENSION.stiffness * w.clippedInvContactDotSuspension;
        const damp = w.suspensionRelVel < 0 ? K.SUSPENSION.dampingCompression : K.SUSPENSION.dampingRelaxation;
        force -= damp * w.suspensionRelVel;
        force *= w.forceScale;
        w.suspensionForce = force < 0 ? 0 : force;
      } else {
        w.suspensionForce = 0;
      }
    }
    for (const w of this.wheels) {
      if (w.suspensionForce !== 0) {
        const off = sub(w.contactPoint, b.pos);
        b.applyImpulse(scale(w.contactNormal, w.suspensionForce * dt + w.extraPushback), off);
      }
    }
  }

  private applyFrictionImpulses(dt: number): void {
    const b = this.body;
    const up = this.up;
    for (const w of this.wheels) {
      if (len2(w.impulse) === 0) continue;
      const off = sub(w.contactPoint, b.pos);
      const rel = addScaled(off, up, -dot(up, off));
      b.applyImpulse(scale(w.impulse, dt), rel);
    }
  }

  // ---- boost ----
  private updateBoost(dt: number): void {
    const c = this.controls;
    const b = this.body;
    if (this.unlimitedBoost) this.boost = K.BOOST_MAX;
    const wasBoosting = this.isBoosting;
    if (this.boost > 0) {
      if (this.isBoosting) this.isBoosting = c.boost || this.boostingTime < K.BOOST_MIN_TIME;
      else if (c.boost) this.isBoosting = true;
    } else {
      this.isBoosting = false;
    }
    this.boostingTime = this.isBoosting ? this.boostingTime + dt : 0;
    if (this.isBoosting) {
      if (!this.unlimitedBoost) this.boost = Math.max(this.boost - K.BOOST_USED_PER_SECOND * dt, 0);
      b.applyCentralForce(scale(this.forward, (this.isOnGround ? K.BOOST_ACCEL_GROUND : K.BOOST_ACCEL_AIR) * K.CAR_MASS));
      this.timeSinceBoosted = 0;
    } else {
      this.timeSinceBoosted += dt;
    }
    if (this.isBoosting !== wasBoosting) this.events.push({ type: this.isBoosting ? 'boostStart' : 'boostEnd' });
    this.boost = Math.min(this.boost, K.BOOST_MAX);
  }

  // ---- jump ----
  private updateJump(dt: number, jumpPressed: boolean): void {
    const b = this.body;
    if (this.isOnGround && !this.isJumping) {
      if (!(this.hasJumped && this.jumpTime < K.JUMP_MIN_TIME + K.JUMP_RESET_TIME_PAD)) {
        this.hasJumped = false;
        this.jumpTime = 0;
      }
    }
    if (this.isJumping) {
      this.isJumping = this.jumpTime < K.JUMP_MIN_TIME || (this.controls.jump && this.jumpTime < K.JUMP_MAX_TIME);
    } else if (this.isOnGround && jumpPressed) {
      this.isJumping = true;
      this.jumpTime = 0;
      b.applyCentralImpulse(scale(this.up, K.JUMP_IMMEDIATE_FORCE * K.CAR_MASS));
      this.events.push({ type: 'jump' });
    }
    if (this.isJumping) {
      this.hasJumped = true;
      let accel = K.JUMP_ACCEL;
      if (this.jumpTime < K.JUMP_MIN_TIME) accel *= K.JUMP_PRE_MIN_ACCEL_SCALE;
      b.applyCentralForce(scale(this.up, accel * K.CAR_MASS));
    }
    if (this.isJumping || this.hasJumped) this.jumpTime += dt;
  }

  // ---- air control and the dodge's spin ----
  private updateAirTorque(dt: number, updateAirControl: boolean): void {
    const c = this.controls;
    const b = this.body;
    const dirPitch = scale(this.right, -1);
    const dirYaw = this.up;
    const dirRoll = scale(this.forward, -1);

    let doAirControl = false;
    if (this.isFlipping) this.isFlipping = this.hasFlipped && this.flipTime < K.FLIP_TORQUE_TIME;
    if (this.isFlipping) {
      const rel = { ...this.flipRelTorque };
      if (len2(rel) > 0) {
        let pitchScale = 1;
        if (rel.y !== 0 && c.pitch !== 0 && sgn(rel.y) === sgn(c.pitch)) {
          // holding against the dodge cancels its pitch
          pitchScale = 1 - Math.min(Math.abs(c.pitch), 1);
          doAirControl = true;
        }
        rel.y *= pitchScale;
        const local = v3(rel.x * K.FLIP_TORQUE_X, rel.y * K.FLIP_TORQUE_Y, 0);
        b.applyTorque(b.inertiaMul(m3MulV(b.rot, local)));
      } else {
        doAirControl = true; // a dodge with no direction: free to steer
      }
    } else {
      doAirControl = true;
    }
    doAirControl = doAirControl && !this.isAutoFlipping && updateAirControl;
    if (doAirControl) {
      let pitchTorqueScale = 1;
      let torque = v3();
      if (c.pitch || c.yaw || c.roll) {
        if (this.isFlipping) pitchTorqueScale = 0;
        else if (this.hasFlipped && this.flipTime < K.FLIP_TORQUE_TIME + K.FLIP_PITCHLOCK_EXTRA_TIME) pitchTorqueScale = 0;
        torque = add(
          add(scale(dirPitch, c.pitch * pitchTorqueScale * K.AIR_CONTROL_TORQUE.pitch), scale(dirYaw, c.yaw * K.AIR_CONTROL_TORQUE.yaw)),
          scale(dirRoll, c.roll * K.AIR_CONTROL_TORQUE.roll),
        );
      }
      const w = b.angVel;
      const dampPitch = dot(dirPitch, w) * K.AIR_CONTROL_DAMPING.pitch * (1 - Math.abs(c.pitch * pitchTorqueScale));
      const dampYaw = dot(dirYaw, w) * K.AIR_CONTROL_DAMPING.yaw * (1 - Math.abs(c.yaw));
      const dampRoll = dot(dirRoll, w) * K.AIR_CONTROL_DAMPING.roll;
      const damping = add(add(scale(dirYaw, dampYaw), scale(dirPitch, dampPitch)), scale(dirRoll, dampRoll));
      b.applyTorque(b.inertiaMul(scale(sub(torque, damping), K.CAR_TORQUE_SCALE)));
    }
    if (c.throttle !== 0) b.applyCentralForce(scale(this.forward, c.throttle * K.THROTTLE_AIR_ACCEL * K.CAR_MASS));
  }

  // ---- double jump or dodge ----
  private updateDoubleJumpOrFlip(dt: number, jumpPressed: boolean, forwardSpeed: number): void {
    const c = this.controls;
    const b = this.body;
    const tickScale = dt / (1 / 120);
    if (this.isOnGround) {
      this.hasDoubleJumped = false;
      this.hasFlipped = false;
      this.airTime = 0;
      this.airTimeSinceJump = 0;
      this.flipTime = 0;
    } else {
      this.airTime += dt;
      if (this.hasJumped && !this.isJumping) this.airTimeSinceJump += dt;
      else this.airTimeSinceJump = 0;

      if (jumpPressed && this.airTimeSinceJump < K.DOUBLEJUMP_MAX_DELAY) {
        const mag = c.dodgeMag ?? Math.abs(c.yaw) + Math.abs(c.pitch) + Math.abs(c.roll);
        const isFlipInput = mag >= this.config.dodgeDeadzone;
        let canUse = !this.hasDoubleJumped && !this.hasFlipped;
        if (this.isAutoFlipping) canUse = false;
        if (canUse) {
          if (isFlipInput) {
            this.flipTime = 0;
            this.hasFlipped = true;
            this.isFlipping = true;
            const ratio = Math.abs(forwardSpeed) / (K.CAR_MAX_SPEED * K.TO_CM);
            let dir = v3(-c.pitch, c.yaw + c.roll, 0);
            if (Math.abs(c.yaw + c.roll) < 0.1 && Math.abs(c.pitch) < 0.1) dir = v3();
            else dir = norm(dir);
            this.flipRelTorque = v3(-dir.y / tickScale, dir.x / tickScale, 0);
            if (Math.abs(dir.x) < 0.1) dir.x = 0;
            if (Math.abs(dir.y) < 0.1) dir.y = 0;
            if (len2(dir) > 1e-12) {
              let backwards: boolean;
              if (Math.abs(forwardSpeed) < 100) backwards = dir.x < 0;
              else backwards = (dir.x >= 0) !== (forwardSpeed >= 0);
              let vx = dir.x * K.FLIP_INITIAL_VEL_SCALE;
              let vy = dir.y * K.FLIP_INITIAL_VEL_SCALE;
              const maxScaleX = backwards ? K.FLIP_BACKWARD_IMPULSE_MAX_SPEED_SCALE : K.FLIP_FORWARD_IMPULSE_MAX_SPEED_SCALE;
              vx *= (maxScaleX - 1) * ratio + 1;
              vy *= (K.FLIP_SIDE_IMPULSE_MAX_SPEED_SCALE - 1) * ratio + 1;
              if (backwards) vx *= K.FLIP_BACKWARD_IMPULSE_SCALE_X;
              const f = this.forward;
              const f2 = norm(v3(f.x, f.y, 0));
              const r2 = v3(-f2.y, f2.x, 0);
              b.applyCentralImpulse(scale(add(scale(f2, vx), scale(r2, vy)), K.CAR_MASS));
            }
            this.events.push({ type: 'dodge' });
          } else {
            b.applyCentralImpulse(scale(this.up, K.JUMP_IMMEDIATE_FORCE * K.CAR_MASS));
            this.hasDoubleJumped = true;
            this.events.push({ type: 'doubleJump' });
          }
        }
      }
    }
    if (this.isFlipping) {
      this.flipTime += dt;
      if (this.flipTime <= K.FLIP_TORQUE_TIME) {
        if (this.flipTime >= K.FLIP_Z_DAMP_START && (b.vel.z < 0 || this.flipTime < K.FLIP_Z_DAMP_END)) {
          b.vel.z *= Math.pow(1 - K.FLIP_Z_DAMP_120, tickScale);
        }
      }
    } else if (this.hasFlipped) {
      this.flipTime += dt;
    }
  }

  // ---- pressing jump while on the roof rolls the car over ----
  private updateAutoFlip(dt: number, jumpPressed: boolean): void {
    const b = this.body;
    if (jumpPressed && this.worldContact.hasContact && this.worldContact.normal.z > K.AUTOFLIP_NORMZ_THRESH) {
      const up = this.up;
      const right = this.right;
      const absRoll = Math.abs(Math.atan2(right.z, up.z));
      if (absRoll > K.AUTOFLIP_ROLL_THRESH) {
        this.autoFlipTimer = K.AUTOFLIP_TIME * (absRoll / Math.PI);
        // roll whichever way brings the roof up
        const s = dot(cross(this.forward, up), v3(0, 0, 1));
        this.autoFlipTorqueScale = s >= 0 ? 1 : -1;
        this.isAutoFlipping = true;
        b.applyCentralImpulse(scale(up, -K.AUTOFLIP_IMPULSE * K.CAR_MASS));
      }
    }
    if (this.isAutoFlipping) {
      if (this.autoFlipTimer <= 0) {
        this.isAutoFlipping = false;
        this.autoFlipTimer = 0;
      } else {
        b.angVel = addScaled(b.angVel, this.forward, K.AUTOFLIP_TORQUE * this.autoFlipTorqueScale * dt);
        this.autoFlipTimer -= dt;
      }
    }
  }

  // ---- with throttle held, a car on one or two wheels pulls itself flat to the surface ----
  private updateAutoRoll(numWheels: number): void {
    const b = this.body;
    const groundUp = numWheels > 0 ? this.upFromWheelContacts() : this.worldContact.normal;
    const groundDown = scale(groundUp, -1);
    const f = this.forward;
    const r = this.right;
    const crossRight = cross(groundUp, f);
    const crossForward = cross(groundDown, crossRight);
    const rightFactor = 1 - clamp(dot(r, crossRight), 0, 1);
    const forwardFactor = 1 - clamp(dot(f, crossForward), 0, 1);
    const torqueDirRight = scale(f, dot(r, groundUp) >= 0 ? -1 : 1);
    const torqueDirForward = scale(r, dot(f, groundUp) >= 0 ? 1 : -1);
    const torque = add(scale(torqueDirRight, rightFactor), scale(torqueDirForward, forwardFactor));
    b.applyCentralForce(scale(groundDown, K.AUTOROLL_FORCE * K.CAR_MASS));
    b.applyTorque(b.inertiaMul(scale(torque, K.AUTOROLL_TORQUE)));
  }

  hasFlipOrJump(): boolean {
    return this.isOnGround || (!this.hasFlipped && !this.hasDoubleJumped && this.airTimeSinceJump < K.DOUBLEJUMP_MAX_DELAY);
  }
}

// helpers for callers
export { quatFromAxisAngle, quatToM3, len };
