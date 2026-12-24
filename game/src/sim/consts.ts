// Tuning for the simulation.
//
// Lengths are written in centimetres ("cm" below) and converted with CM to the
// simulation's own unit, which is half a metre. Forces and suspension numbers are
// tuned in that unit at 120 steps a second, so keep the step rate when changing them.
// The handling model follows the open-source RocketSim project (MIT, credited in CREDITS.md).

import type { Curve } from './vec.ts';

export const CM = 1 / 50; // centimetres -> simulation units
export const TO_CM = 50;
export const TICK_RATE = 120;
export const DT = 1 / TICK_RATE;

export const GRAVITY_Z = -650 * CM;

// ---- Pitch (our own layout) ----
export const ARENA = {
  halfX: 4000 * CM, // side walls
  halfY: 5000 * CM, // back walls (goal lines)
  height: 2000 * CM,
  cornerCut: 1152 * CM, // leg of the 45 degree corner walls
  cornerRadius: 864 * CM, // the arcs that join each corner wall to the side and end walls (plan view)
  filletFloor: 256 * CM, // curved ramp between floor and walls
  filletCeil: 512 * CM, // the wider curve between walls and roof
  goalHalfW: 900 * CM,
  goalH: 640 * CM,
  goalDepth: 880 * CM,
  // Curve joining the goal's back wall to its roof, inside the goal. 0 = a sharp corner, where a car driving up the back
  // wall with throttle held stays pressed into the corner for good; in the reference it leaves within about 0.1 s
  // (night capture s12_goal_try4, frames 512-518). 150 cm makes ours ride onto the roof and drop off 0.2 s later
  // (tests/mech/goalcorner.ts). The goal's drawn interior (render/arenaMesh.ts, pitch/shell.ts) follows the same curve.
  goalFillet: 150 * CM,
  margin: 1.9 * CM, // surfaces act this much thicker, as contact skin
};
// The neon arena: Hoops, Volleyball and Floor Break are played in a regular octagon with no goals (arena.ts, `octagonDistance`).
// It has to fit inside the pitch above, which the effects' shaders are made for.
export const OCTAGON = {
  half: 4000 * CM, // from the middle to each of its eight walls
  corner: 700 * CM, // its corners are rounded this much, so that a car can drive round them on the wall
};
// The beach court (Volleyball): a small rectangle, no goals.
export const BEACH = {
  halfX: 1900 * CM, // from the middle to the side walls
  halfY: 2600 * CM, // and to the end walls
  corner: 600 * CM,
};
export const GOAL_SCORE_EXTRA = 4.25 * CM; // ball centre must pass the line by its radius plus this

export const ARENA_FRICTION = 0.6;
export const ARENA_RESTITUTION = 0.3;

// ---- Ball ----
export const BALL = {
  radius: 91.25 * CM,
  mass: 30,
  drag: 0.03,
  friction: 0.35,
  restitution: 0.6,
  maxSpeed: 6000 * CM,
  maxAngSpeed: 6,
};

// ---- Car body ----
export const CAR_MASS = 180;
export const CAR_MAX_SPEED = 2300 * CM;
export const CAR_MAX_ANG_SPEED = 5.5;
export const CAR_WORLD_FRICTION = 0.3;
export const CAR_WORLD_RESTITUTION = 0.3;
export const CAR_CAR_FRICTION = 0.09;
export const CAR_CAR_RESTITUTION = 0.1;
export const CAR_BALL_FRICTION = 2.0;
export const CAR_BALL_RESTITUTION = 0.0;

export type CarConfig = {
  name: string;
  hitboxSize: [number, number, number]; // length, width, height (cm)
  hitboxOffset: [number, number, number]; // from the car's origin (cm)
  frontWheel: { radius: number; suspensionRest: number; offset: [number, number, number] };
  backWheel: { radius: number; suspensionRest: number; offset: [number, number, number] };
  dodgeDeadzone: number;
};

// The all-round body: short, tall, quick to turn.
export const CAR_HATCH: CarConfig = {
  name: 'hatch',
  hitboxSize: [120.507, 86.6994, 38.6591],
  hitboxOffset: [13.8757, 0, 20.755],
  frontWheel: { radius: 12.5, suspensionRest: 38.755, offset: [51.25, 25.9, 20.755] },
  backWheel: { radius: 15.0, suspensionRest: 37.055, offset: [-33.75, 29.5, 20.755] },
  dodgeDeadzone: 0.5,
};
// A longer, flatter body.
export const CAR_COUPE: CarConfig = {
  name: 'coupe',
  hitboxSize: [130.427, 85.7799, 33.8],
  hitboxOffset: [9.0, 0, 15.75],
  frontWheel: { radius: 12.0, suspensionRest: 33.95, offset: [50.3, 31.1, 15.75] },
  backWheel: { radius: 13.5, suspensionRest: 33.85, offset: [-34.75, 33.0, 15.75] },
  dodgeDeadzone: 0.5,
};

export const SUSPENSION = {
  forceScaleFront: 36 - 1 / 4,
  forceScaleBack: 54 + 1 / 4 + 1.5 / 100,
  stiffness: 500,
  dampingCompression: 25,
  dampingRelaxation: 40,
  maxTravel: 12 * CM,
  subtraction: 0.05,
};

// ---- Driving ----
export const THROTTLE_TORQUE = CAR_MASS * 400 * CM;
export const BRAKE_TORQUE = CAR_MASS * (14.25 + 1 / 3) * CM;
export const STOPPING_FORWARD_VEL = 25; // cm/s
export const COASTING_BRAKE_FACTOR = 0.15;
export const BRAKING_NO_THROTTLE_SPEED_THRESH = 0.01; // cm/s
export const THROTTLE_DEADZONE = 0.001;
export const THROTTLE_AIR_ACCEL = (200 / 3) * CM;
export const POWERSLIDE_RISE_RATE = 5;
export const POWERSLIDE_FALL_RATE = 2;
export const ROLLING_FRICTION_SCALE = 113.73963;

// Inputs to these curves are in cm/s.
export const STEER_ANGLE_FROM_SPEED: Curve = [
  [0, 0.53356], [500, 0.3193], [1000, 0.18203], [1500, 0.1057], [1750, 0.08507], [3000, 0.03454],
];
export const POWERSLIDE_STEER_ANGLE_FROM_SPEED: Curve = [[0, 0.39235], [2500, 0.1261]];
export const DRIVE_SPEED_TORQUE_FACTOR: Curve = [[0, 1.0], [1400, 0.1], [1410, 0.0]];
export const NON_STICKY_FRICTION_FACTOR: Curve = [[0, 0.1], [0.7075, 0.5], [1, 1.0]];
export const LAT_FRICTION: Curve = [[0, 1.0], [1, 0.2]];
export const LONG_FRICTION: Curve = [];
export const HANDBRAKE_LAT_FRICTION_FACTOR: Curve = [[0, 0.1]];
export const HANDBRAKE_LONG_FRICTION_FACTOR: Curve = [[0, 0.5], [1, 0.9]];

// ---- Boost ----
export const BOOST_MAX = 100;
export const BOOST_USED_PER_SECOND = BOOST_MAX / 3;
export const BOOST_MIN_TIME = 0.1;
export const BOOST_ACCEL_GROUND = (2975 / 3) * CM;
export const BOOST_ACCEL_AIR = (3175 / 3) * CM;
export const BOOST_SPAWN_AMOUNT = BOOST_MAX / 3;

export const SUPERSONIC_START_SPEED = 2200 * CM;
export const SUPERSONIC_MAINTAIN_MIN_SPEED = 2100 * CM;
export const SUPERSONIC_MAINTAIN_MAX_TIME = 1;

// ---- Jump, double jump, dodge ----
export const JUMP_ACCEL = (4375 / 3) * CM;
export const JUMP_IMMEDIATE_FORCE = (875 / 3) * CM;
export const JUMP_MIN_TIME = 0.025;
export const JUMP_RESET_TIME_PAD = 1 / 40;
export const JUMP_MAX_TIME = 0.2;
export const JUMP_PRE_MIN_ACCEL_SCALE = 0.62;
export const DOUBLEJUMP_MAX_DELAY = 1.25;

export const FLIP_Z_DAMP_120 = 0.35;
export const FLIP_Z_DAMP_START = 0.15;
export const FLIP_Z_DAMP_END = 0.21;
export const FLIP_TORQUE_TIME = 0.65;
export const FLIP_PITCHLOCK_EXTRA_TIME = 0.3;
export const FLIP_INITIAL_VEL_SCALE = 500 * CM;
export const FLIP_TORQUE_X = 260;
export const FLIP_TORQUE_Y = 224;
export const FLIP_FORWARD_IMPULSE_MAX_SPEED_SCALE = 1.0;
export const FLIP_SIDE_IMPULSE_MAX_SPEED_SCALE = 1.9;
export const FLIP_BACKWARD_IMPULSE_MAX_SPEED_SCALE = 2.5;
export const FLIP_BACKWARD_IMPULSE_SCALE_X = 16 / 15;

// ---- Air control (pitch, yaw, roll) ----
export const CAR_TORQUE_SCALE = ((2 * Math.PI) / (1 << 16)) * 1000;
export const AIR_CONTROL_TORQUE = { pitch: 130, yaw: 95, roll: 400 };
export const AIR_CONTROL_DAMPING = { pitch: 30, yaw: 20, roll: 50 };

// ---- Getting back on the wheels ----
export const AUTOFLIP_IMPULSE = 200 * CM;
export const AUTOFLIP_TORQUE = 50;
export const AUTOFLIP_TIME = 0.4;
export const AUTOFLIP_NORMZ_THRESH = Math.SQRT1_2;
export const AUTOFLIP_ROLL_THRESH = 2.8;
export const AUTOROLL_FORCE = 100 * CM;
export const AUTOROLL_TORQUE = 80;

// ---- Car hits ball ----
export const BALL_CAR_EXTRA_IMPULSE_Z_SCALE = 0.35;
export const BALL_CAR_EXTRA_IMPULSE_FORWARD_SCALE = 0.65;
export const BALL_CAR_EXTRA_IMPULSE_MAXDELTAVEL = 4600; // cm/s
export const BALL_CAR_EXTRA_IMPULSE_FACTOR: Curve = [[0, 0.65], [500, 0.65], [2300, 0.55], [4600, 0.3]];

// ---- Car hits car ----
export const BUMP_COOLDOWN_TIME = 0.25;
export const BUMP_MIN_FORWARD_DIST = 64.5; // cm, how far forward on the nose counts as the bumper
export const DEMO_RESPAWN_TIME = 3;
export const BUMP_VEL_GROUND: Curve = [[0, 5 / 6], [1400, 1100], [2200, 1530]];
export const BUMP_VEL_AIR: Curve = [[0, 5 / 6], [1400, 1390], [2200, 1945]];
export const BUMP_UPWARD_VEL: Curve = [[0, 2 / 6], [1400, 278], [2200, 417]];

export const CAR_SPAWN_REST_Z = 17 * CM;
export const CAR_RESPAWN_Z = 36 * CM;

// ---- Boost pads (our own layout) ----
export const PAD = {
  cylHeight: 95 * CM,
  cylRadBig: 208 * CM,
  cylRadSmall: 144 * CM,
  boxHeight: 64 * CM,
  boxRadBig: 160 * CM,
  boxRadSmall: 120 * CM,
  cooldownBig: 10,
  cooldownSmall: 4,
  amountBig: 100,
  amountSmall: 12,
};
const mirror4 = (x: number, y: number): [number, number][] => [[x, y], [-x, y], [x, -y], [-x, -y]];
const mirrorY = (x: number, y: number): [number, number][] => [[x, y], [x, -y]];
const mirrorX = (x: number, y: number): [number, number][] => [[x, y], [-x, y]];
// cm
export const PADS_BIG: [number, number][] = [...mirrorX(3500, 0), ...mirror4(3000, 4000)];
export const PADS_SMALL: [number, number][] = [
  ...mirrorX(1000, 0),
  ...mirrorY(0, 1000),
  ...mirrorY(0, 2750),
  ...mirrorY(0, 4140),
  ...mirror4(2000, 1010),
  ...mirror4(1750, 2250),
  ...mirror4(3500, 2430),
  ...mirror4(920, 3230),
  ...mirror4(1750, 4090),
];

// The neon arena's: as many of each as above (the drawing and the messages online count on that), in rings.
const ring8 = (r: number, turn: number): [number, number][] => Array.from({ length: 8 }, (_, i) => [r * Math.cos((i / 8) * 2 * Math.PI + turn), r * Math.sin((i / 8) * 2 * Math.PI + turn)]);
export const OCTAGON_PADS_BIG: [number, number][] = [...mirrorX(3350, 0), ...mirror4(2350, 2350)];
export const OCTAGON_PADS_SMALL: [number, number][] = [...ring8(1200, 0), ...ring8(2250, Math.PI / 8), ...ring8(3500, Math.PI / 8), ...mirrorX(2300, 0), ...mirrorY(0, 3000)];

export const BEACH_PADS_BIG: [number, number][] = [...mirror4(1550, 850), ...mirrorY(0, 2150)];
export const BEACH_PADS_SMALL: [number, number][] = [...mirror4(350, 500), ...mirror4(1050, 450), ...mirror4(600, 1100), ...mirror4(350, 1650), ...mirror4(1150, 1550), ...mirror4(750, 2150), ...mirror4(1400, 2050)];

// ---- Kickoff and respawn spots for the team defending -Y (mirrored for the other) ----
// x, y in cm; yaw in radians (0 faces +X, pi/2 faces +Y).
export const KICKOFF_SPOTS: [number, number, number][] = [
  [-2000, -2500, Math.PI / 4],
  [2000, -2500, (3 * Math.PI) / 4],
  [-250, -3750, Math.PI / 2],
  [250, -3750, Math.PI / 2],
  [0, -4500, Math.PI / 2],
];
export const OCTAGON_KICKOFF_SPOTS: [number, number, number][] = [
  [-1800, -2250, Math.atan2(2250, 1800)],
  [1800, -2250, Math.atan2(2250, -1800)],
  [-250, -3000, Math.PI / 2],
  [250, -3000, Math.PI / 2],
  [0, -3550, Math.PI / 2],
];
export const BEACH_RESPAWN_SPOTS: [number, number, number][] = [
  [-450, -2200, Math.PI / 2],
  [450, -2200, Math.PI / 2],
  [-1100, -2100, Math.PI / 2],
  [1100, -2100, Math.PI / 2],
];
export const OCTAGON_RESPAWN_SPOTS: [number, number, number][] = [
  [-1000, -3500, Math.PI / 2],
  [-1350, -3500, Math.PI / 2],
  [1000, -3500, Math.PI / 2],
  [1350, -3500, Math.PI / 2],
];
export const RESPAWN_SPOTS: [number, number, number][] = [
  [-2250, -4500, Math.PI / 2],
  [-2625, -4500, Math.PI / 2],
  [2250, -4500, Math.PI / 2],
  [2625, -4500, Math.PI / 2],
];
