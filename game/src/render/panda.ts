// The panda: a rigged character drawn where a car would be, moved by the same simulated car underneath.
// Nothing in the simulation knows: it still drives the hatch's box on four wheels. Here that box's motion is read each frame
// and acted out:
//   on the ground   standing still (he only breathes); a jog, upright and rocking from foot to foot, that becomes a
//                   sprint (the two kept on the same foot); thrown forward as he speeds up, sat back as he brakes,
//                   leaning into turns; with the boost, arms swept back behind him;
//   a jump          a neat tucked hop, standing where he stood;
//   a dodge, a spin forwards or backwards he curls into a ball about his own middle, knees to his chest and hands in
//                   round his shins: a clean somersault or backflip. To the side he cartwheels, arms and legs flung out;
//   boost in the air       flying head-first, fists out in front (a roll then is a straight-bodied barrel roll), rolling
//                   into his turns; between bursts of boost he glides belly-down like a skydiver, until he lands;
//   coming down     he swings his feet under him just before the turf, lands in a crouch with his arms out, and
//                   stands up out of it (straight into the run if he is moving);
//   the ball over him      he braces under it: knees bent, back bowed, hands up to it, only as low as it pushes him
//                   (it is as tall as he is, and can sit on the box he collides with, which is knee high).
//
// Files: panda/panda.glb and panda.json (the body and its size; without them, or with ?body=fighter, a stand-in panda of
// our own takes his place, fighter.glb: see assets-src/panda), panda/anims.glb (clips by bone name) and panda/sprint.glb (one
// more; without it he keeps to his run). Only fighter.glb is in the open repo: MISSING_ASSETS.md.
// Axes inside a car's root: forward +Z, up +Y, left +X; the car's origin is a hand above the ground.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Car } from '../sim/car.ts';
import { CM } from '../sim/consts.ts';
import { m3Col } from '../sim/vec.ts';
import type { Game } from '../game/game.ts';
import type { Subsystem } from '../game/systems.ts';

export const PANDA = 'panda';
const SIM_TO_M = 0.5; // one simulation unit is half a metre (render/scene.ts)
const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
declare const PANDA_SPRINT: boolean; // sprint.glb is there (vite.config.ts)
declare const PANDA_BODY: string; // 'panda' when his files are there, else 'fighter' (vite.config.ts)
const BODY = q.get('body') === 'fighter' ? 'fighter' : PANDA_BODY;
// how much of the team's colour his cloth takes: 0 his own shorts as they are, 1 all team colour
const TINT = Number(q.get('pandatint') ?? (BODY === 'panda' ? 0 : 1));
// how tall he stands, in metres (the ball is 1.85 across; the box he collides with is 1.2 long, 0.87 wide)
const HEIGHT = Number(q.get('pandah') ?? 1.42);
// His legs: strides a second standing still (CADENCE), more with every m/s (CADENCE_UP), never more than CADENCE_MAX;
// the run becomes the sprint between SPRINT_FROM and SPRINT_BY m/s (flat out without boost he does 14, with it 23).
const CADENCE = 1.05, CADENCE_UP = 0.175, CADENCE_MAX = 4.4;
const SPRINT_FROM = 7, SPRINT_BY = 12.5;
// how far he rolls into a turn in the air, radians for each radian a second he turns (and the most he rolls)
const AIR_BANK = Number(q.get('airbank') ?? 0.11), AIR_BANK_MAX = 0.5;
const DEG = Math.PI / 180;
const BALL_R = 0.9275; // metres
// a spin faster than this (radians a second, about any axis but his own length) curls him up; slower than SPIN_OUT opens him
const SPIN_IN = 3.3, SPIN_OUT = 2.0;

type Info = { height: number; minY: number; clothAlpha?: number };
type Pose = Record<string, [axis: 'x' | 'y' | 'z', degrees: number][]>;

// Poses, as turns in his own space from the T-pose he is modelled in (x: to his left, y: up, z: the way he faces).
// A bone listed here turns by that much on top of whatever its parent did; of several turns on one bone the last
// listed is made first.
// (the boost carrying him: a long line from fists to toes, back arched, chin up)
const FLY: Pose = {
  Spine: [['x', -5]], Spine1: [['x', -7]], Spine2: [['x', -7]], Neck: [['x', -24]], Head: [['x', -32]],
  LeftShoulder: [['z', 14]], RightShoulder: [['z', -14]],
  LeftArm: [['z', 70], ['x', 5]], RightArm: [['z', -70], ['x', 5]],
  LeftForeArm: [['z', 6]], RightForeArm: [['z', -6]],
  LeftUpLeg: [['z', 8], ['x', 12]], RightUpLeg: [['z', -8], ['x', 12]],
  LeftLeg: [['x', 12]], RightLeg: [['x', 12]],
  LeftFoot: [['x', 40]], RightFoot: [['x', 40]],
};
// between bursts of boost he glides, belly to the ground like a skydiver: arms out wide with the forearms ahead, back
// arched, legs apart and bent up behind him
const GLIDE: Pose = {
  Spine: [['x', -6]], Spine1: [['x', -8]], Spine2: [['x', -8]], Neck: [['x', -22]], Head: [['x', -28]],
  LeftArm: [['y', 14], ['z', 12]], RightArm: [['y', -14], ['z', -12]],
  LeftForeArm: [['z', 58]], RightForeArm: [['z', -58]],
  LeftUpLeg: [['z', 24], ['x', 16]], RightUpLeg: [['z', -24], ['x', 16]],
  LeftLeg: [['x', 52]], RightLeg: [['x', 52]],
  LeftFoot: [['x', 34]], RightFoot: [['x', 34]],
};
// a dodge to the side: no ball but a cartwheel in the air, arms and legs flung out like a star
const STAR: Pose = {
  Spine1: [['x', -4]], Head: [['x', -6]],
  LeftArm: [['z', 34]], RightArm: [['z', -34]],
  LeftForeArm: [['z', 8]], RightForeArm: [['z', -8]],
  LeftUpLeg: [['z', 34], ['x', -4]], RightUpLeg: [['z', -34], ['x', -4]],
  LeftLeg: [['x', 8]], RightLeg: [['x', 8]],
  LeftFoot: [['x', 30]], RightFoot: [['x', 30]],
};
// a plain jump: both knees up together, arms thrown up and out
const HOP: Pose = {
  Spine1: [['x', 6]], Head: [['x', -10]],
  LeftArm: [['z', 38], ['x', -10]], RightArm: [['z', -38], ['x', -10]],
  LeftForeArm: [['z', 18]], RightForeArm: [['z', -18]],
  LeftUpLeg: [['x', -46], ['z', 9]], RightUpLeg: [['x', -46], ['z', -9]],
  LeftLeg: [['x', 78]], RightLeg: [['x', 78]],
  LeftFoot: [['x', 22]], RightFoot: [['x', 22]],
};
// the flip, as a tumbler does it: chin down, back rounded, knees pulled to the chest, and the hands brought in to
// hold the shins
const TUCK: Pose = {
  Spine: [['x', 30]], Spine1: [['x', 28]], Spine2: [['x', 24]], Neck: [['x', 26]], Head: [['x', 30]],
  LeftUpLeg: [['x', -132], ['z', 9]], RightUpLeg: [['x', -132], ['z', -9]],
  LeftLeg: [['x', 140]], RightLeg: [['x', 140]],
  LeftFoot: [['x', 24]], RightFoot: [['x', 24]],
  LeftShoulder: [['y', -20]], RightShoulder: [['y', 20]],
  LeftArm: [['x', 34], ['y', -58], ['z', -20]], RightArm: [['x', 34], ['y', 58], ['z', 20]],
  LeftForeArm: [['y', -98]], RightForeArm: [['y', 98]],
};
// just before the ground: legs let down under him, a little bent, toes first, arms out wide for balance
const REACH: Pose = {
  Spine1: [['x', -4]], Head: [['x', 6]],
  LeftArm: [['z', 14], ['y', -12]], RightArm: [['z', -14], ['y', 12]],
  LeftUpLeg: [['x', -16], ['z', 9]], RightUpLeg: [['x', -16], ['z', -9]],
  LeftLeg: [['x', 26]], RightLeg: [['x', 26]],
  LeftFoot: [['x', 16]], RightFoot: [['x', 16]],
};
// the landing: knees and hips give, back tips forward, feet flat, arms out and a little ahead
const THIGH = 64, KNEE = 104;
const CROUCH: Pose = {
  Spine: [['x', 16]], Spine1: [['x', 10]], Neck: [['x', -8]], Head: [['x', -14]],
  LeftArm: [['z', -22], ['y', -26]], RightArm: [['z', 22], ['y', 26]],
  LeftForeArm: [['y', -24]], RightForeArm: [['y', 24]],
  LeftUpLeg: [['x', -THIGH], ['z', 13]], RightUpLeg: [['x', -THIGH], ['z', -13]],
  LeftLeg: [['x', KNEE]], RightLeg: [['x', KNEE]],
  LeftFoot: [['x', THIGH - KNEE]], RightFoot: [['x', THIGH - KNEE]],
};
// under the ball: a deep squat with the back bowed forward and the hands up beside the head to take its weight
const SQUAT = 100, SQUAT_KNEE = 140;
const CARRY: Pose = {
  Spine: [['x', 30]], Spine1: [['x', 22]], Spine2: [['x', 14]], Neck: [['x', -28]], Head: [['x', -30]],
  LeftShoulder: [['z', 14]], RightShoulder: [['z', -14]],
  // (the arms go up and back from his bowed shoulders, which is straight up at the ball)
  LeftArm: [['x', -51], ['z', 70]], RightArm: [['x', -51], ['z', -70]],
  LeftForeArm: [['z', 22]], RightForeArm: [['z', -22]],
  LeftUpLeg: [['x', -SQUAT], ['z', 17]], RightUpLeg: [['x', -SQUAT], ['z', -17]],
  LeftLeg: [['x', SQUAT_KNEE]], RightLeg: [['x', SQUAT_KNEE]],
  LeftFoot: [['x', SQUAT - SQUAT_KNEE]], RightFoot: [['x', SQUAT - SQUAT_KNEE]],
};
// boosting on the ground: arms swept back behind him (only his arms: his legs keep running)
const DASH: Pose = {
  LeftShoulder: [['y', 10]], RightShoulder: [['y', -10]],
  LeftArm: [['y', 52], ['z', -34]], RightArm: [['y', -52], ['z', 34]], // (turned back from the T-pose, then down)
  LeftForeArm: [['z', -8]], RightForeArm: [['z', 8]],
};
// (and his back held steadier then: the sprint's own twist threw those arms about)
const BRACE: Pose = { Spine: [['x', 10]], Spine1: [['x', 8]], Spine2: [['x', 6]] };
// The kicks (sim/fighter.ts): for each, the pose he holds and the strike. The roundhouses kick to the front and the whole
// of him turns, so the leg sweeps across; the one to the right is the one to the left, mirrored.
const GUARD: Pose = {
  LeftArm: [['y', -62], ['z', -18]], LeftForeArm: [['y', -78]],
  RightArm: [['y', 48], ['z', 40]], RightForeArm: [['y', 92]],
};
const FLYING_P: Pose = { ...GUARD, Spine1: [['x', 10]], Head: [['x', -8]],
  RightUpLeg: [['x', -112], ['z', -6]], RightLeg: [['x', 122]], RightFoot: [['x', -18]],
  LeftUpLeg: [['x', 8], ['z', 8]], LeftLeg: [['x', 64]], LeftFoot: [['x', 24]] };
const FLYING_S: Pose = { Spine: [['x', -12]], Spine1: [['x', -10]], Neck: [['x', 10]], Head: [['x', 10]],
  RightUpLeg: [['x', -106]], RightLeg: [['x', 2]], RightFoot: [['x', -10]],
  LeftUpLeg: [['x', -58], ['z', 14]], LeftLeg: [['x', 122]], LeftFoot: [['x', 20]],
  LeftArm: [['y', -50], ['z', -10]], LeftForeArm: [['y', -40]], RightArm: [['y', 40], ['z', 34]], RightForeArm: [['y', 22]] };
const AXE_P: Pose = { Spine: [['x', -8]], Head: [['x', -14]],
  RightUpLeg: [['x', -158]], RightLeg: [['x', 8]], RightFoot: [['x', -16]],
  LeftUpLeg: [['x', 10], ['z', 6]], LeftLeg: [['x', 26]], LeftFoot: [['x', 26]],
  LeftArm: [['z', 34]], RightArm: [['z', -34]], LeftForeArm: [['z', 24]], RightForeArm: [['z', -24]] };
const AXE_S: Pose = { Spine: [['x', 20]], Spine1: [['x', 16]], Head: [['x', -16]],
  RightUpLeg: [['x', -62]], RightLeg: [['x', 4]], RightFoot: [['x', -12]],
  LeftUpLeg: [['x', -18], ['z', 8]], LeftLeg: [['x', 82]], LeftFoot: [['x', 20]],
  LeftArm: [['y', 34], ['z', -20]], RightArm: [['y', -34], ['z', 20]] };
const ROUND_P: Pose = { ...GUARD, Spine: [['z', 10]],
  RightUpLeg: [['x', -74], ['z', -58]], RightLeg: [['x', 118]], RightFoot: [['x', 14]],
  LeftUpLeg: [['z', 6], ['x', -6]], LeftLeg: [['x', 22]], LeftFoot: [['x', 20]] };
const ROUND_S: Pose = { Spine: [['z', 16]], Spine1: [['z', 12]],
  RightUpLeg: [['x', -104], ['z', -8]], RightLeg: [['x', 3]], RightFoot: [['x', 26]],
  LeftUpLeg: [['x', -10], ['z', 8]], LeftLeg: [['x', 46]], LeftFoot: [['x', 22]],
  LeftArm: [['z', -8], ['y', 20]], RightArm: [['y', 36], ['z', 22]], LeftForeArm: [['y', -20]], RightForeArm: [['y', 20]] };
const mirror = (p: Pose): Pose => Object.fromEntries(Object.entries(p).map(([k, v]) => [
  k.startsWith('Left') ? 'Right' + k.slice(4) : k.startsWith('Right') ? 'Left' + k.slice(5) : k,
  v.map(([ax, d]) => [ax, ax === 'x' ? d : -d] as [typeof ax, number]),
]));
// the block: spread out as wide as he goes, chest first
const WIDE: Pose = { Spine: [['x', -8]], Spine1: [['x', -6]], Head: [['x', 8]],
  LeftArm: [['z', 24]], RightArm: [['z', -24]], LeftForeArm: [['z', 10]], RightForeArm: [['z', -10]],
  LeftUpLeg: [['x', -14], ['z', 40]], RightUpLeg: [['x', -14], ['z', -40]], LeftLeg: [['x', 16]], RightLeg: [['x', 16]] };
const KICK_POSES: [pose: Pose, strike: Pose][] = [[{}, {}], [FLYING_P, FLYING_S], [AXE_P, AXE_S], [ROUND_P, ROUND_S], [mirror(ROUND_P), mirror(ROUND_S)], [WIDE, WIDE]];
// how tall he is, feet to the top of his head, at the bottom of that squat (metres)
const CARRY_HEIGHT = 0.66;
// what the ground clips never do: both arms a little out from the round body, so they do not sink into his sides
const ARMS_OUT = Number(q.get('pandaarms') ?? 10);
// how far his back is straightened as he runs (radians, shared between two bones of his spine), and how he tips at a jog
const UPRIGHT = Number(q.get('upright') ?? 0.3), LEAN = Number(q.get('lean') ?? -0.06);
// the waddle: how far he rocks (radians) and where in the stride he is furthest over
const WADDLE = Number(q.get('waddle') ?? 0.075), WADDLE_AT = Number(q.get('waddleat') ?? 0.2);

const boneKey = (name: string): string => name.replace(/^mixamorig:?/, '');
const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };

// One still clip from a pose: for every bone, where it ends up when the listed turns are applied down the skeleton.
function poseClip(name: string, pose: Pose, bones: THREE.Bone[]): THREE.AnimationClip {
  const restWorld = new Map<THREE.Bone, THREE.Quaternion>();
  const turned = new Map<THREE.Bone, THREE.Quaternion>(); // world-space turn of each bone, its parent's included
  const tracks: THREE.KeyframeTrack[] = [];
  const tmp = new THREE.Quaternion();
  for (const b of bones) restWorld.set(b, b.getWorldQuaternion(new THREE.Quaternion()));
  for (const b of bones) { // parents come before children in a skeleton's list
    const par = b.parent as THREE.Bone | null;
    const d = (par && turned.get(par)?.clone()) ?? new THREE.Quaternion();
    for (const [axis, deg] of pose[boneKey(b.name)] ?? []) d.multiply(tmp.setFromAxisAngle(AX[axis], deg * DEG));
    turned.set(b, d);
    const world = d.clone().multiply(restWorld.get(b)!);
    const parWorld = par && restWorld.has(par) ? turned.get(par)!.clone().multiply(restWorld.get(par)!) : (par ? par.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion());
    const local = parWorld.invert().multiply(world);
    tracks.push(new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, [0], [local.x, local.y, local.z, local.w]));
  }
  return new THREE.AnimationClip(name, -1, tracks);
}

// One still clip from a moving one: the pose it passes through when the hips are nearest the middle of their sway.
function stillOf(clip: THREE.AnimationClip, name: string): THREE.AnimationClip {
  const hips = clip.tracks.find((t) => /Hips\.position$/.test(t.name));
  let at = 0;
  if (hips) {
    const n = hips.times.length;
    let mean = 0;
    for (let i = 0; i < n; i++) mean += hips.values[i * 3] / n;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const d = Math.abs(hips.values[i * 3] - mean);
      if (d < best) { best = d; at = hips.times[i]; }
    }
  }
  const tracks = clip.tracks.map((t) => {
    // (the key nearest that moment: every track is keyed on the same frames)
    let k = 0;
    for (let i = 1; i < t.times.length; i++) if (Math.abs(t.times[i] - at) < Math.abs(t.times[k] - at)) k = i;
    const size = t.getValueSize();
    const v = Array.from(t.values.slice(k * size, (k + 1) * size));
    return v.length === 4 ? new THREE.QuaternionKeyframeTrack(t.name, [0], v) : new THREE.VectorKeyframeTrack(t.name, [0], v);
  });
  return new THREE.AnimationClip(name, -1, tracks);
}

// Where in a running clip the left thigh is furthest through its swing, as a share of the clip: two clips started from
// there are on the same foot.
function strideStart(clip: THREE.AnimationClip | undefined): number {
  const t = clip?.tracks.find((x) => /LeftUpLeg\.quaternion$/.test(x.name));
  if (!clip || !t) return 0;
  const ref = new THREE.Quaternion().fromArray(t.values, 0).invert(), v = new THREE.Quaternion();
  let best = -Infinity, at = 0;
  for (let i = 0; i < t.times.length; i++) {
    v.fromArray(t.values, i * 4).premultiply(ref);
    const a = 2 * Math.atan2(v.x * Math.sign(v.w || 1), Math.abs(v.w)); // its swing about the hinge of the hip
    if (a > best) { best = a; at = t.times[i]; }
  }
  return at / clip.duration;
}

const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const sstep = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// The dye: where the colour picture's alpha marks cloth, the team's colour takes over, keeping the cloth's light and dark.
function dye(mat: THREE.MeshStandardMaterial, team: THREE.Color, clothAlpha: number): void {
  const uTeam = { value: team };
  mat.onBeforeCompile = (shader): void => {
    shader.uniforms.uPandaTeam = uTeam;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uPandaTeam;')
      .replace('#include <map_fragment>', /* glsl */ `
#ifdef USE_MAP
  vec4 pandaTexel = texture2D( map, vMapUv );
  float pandaCloth = clamp( ( 1.0 - pandaTexel.a ) / ${(1 - clothAlpha).toFixed(4)}, 0.0, 1.0 );
  float pandaLum = dot( pandaTexel.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  pandaTexel.rgb = mix( pandaTexel.rgb, uPandaTeam * ( 0.25 + 2.4 * pandaLum ), pandaCloth * ${TINT.toFixed(3)} );
  diffuseColor.rgb *= pandaTexel.rgb;
#endif`);
  };
  mat.customProgramCacheKey = (): string => 'panda-dye';
}

type Rig = {
  standY: number; // his middle above the car's origin when he stands (metres)
  flyAt: THREE.Vector3; // his middle when he flies: the middle of the box he collides with
  ballAt: THREE.Vector3; // his middle when he is curled up: where the car turns about
  legDrop: number; // how far his hips come down in the full crouch
  carryDrop: number; // and in the squat under the ball
  runAt: number; // where in the run clip his left leg is furthest through its swing (share of the clip)
  sprintAt: number; // and in the sprint: the two are kept in step from there
};

// the clips of each kick, by its number (named once, not every frame)
const KICK_POSE = ['', 'k1p', 'k2p', 'k3p', 'k4p', 'k5p'], KICK_STRIKE = ['', 'k1s', 'k2s', 'k3s', 'k4s', 'k5s'];
// His shadow's own material. Sharing three's with everything else that casts one had it look up its program again each
// time it went from a body with bones to a thing without.
const SHADOW = new THREE.MeshDepthMaterial();

class Actor {
  // where the boost leaves him, in the car's own axes (metres: x left, y up, z forward); fx/boost.ts reads it
  readonly port = new THREE.Vector3(0, 0.3, -0.35);
  cheering = false;
  private mixer: THREE.AnimationMixer;
  private acts: Record<string, THREE.AnimationAction> = {};
  private pivot: THREE.Group;
  private rig: Rig;
  private chain: THREE.Object3D[] = []; // from the mark on his behind up to the pivot
  private fly = 0; // 0 upright, 1 head-first
  private hop = 0; // 0 on his feet, 1 off the ground and upright
  private tuck = 0; // 0 open, 1 curled into a ball
  private reach = 0; // 0..1 feet let down for the ground
  private flying = false;
  private curled = false;
  private reaching = false;
  private air = 0; // seconds off the ground
  private move = 0; // 0 standing, 1 running
  private fast = 0; // 0 run, 1 sprint
  private lean = 0;
  private bank = 0;
  private squash = 0;
  private squashVel = 0;
  private wasGround = true;
  private cheer = 0;
  private carry = 0; // 0 standing tall, 1 squatting as low as he goes under the ball
  private ahead = 1; // 0 the ball is right in front of him (he straightens up to meet it), 1 it is not
  private fall = 0; // speed towards the surface under his feet while in the air, m/s
  private landAt = 10; // seconds since he last touched down
  private landK = 0; // how hard that landing was, 0..1
  private crouch = 0;
  private centre = 0; // 0 he turns about his feet (standing), 1 about his middle (in the air and turning)
  private groundUp = { x: 0, y: 0, z: 1 }; // the car's up when it last stood on something (simulation axes)
  private m = new THREE.Matrix4();
  private kicking = 0; // 0 not, 1 all of him in the kick
  private snap = 0; // 0 the pose, 1 the strike
  private kickNow = 1; // which one he is showing
  private whirl = 0; // how far a roundhouse has turned him (radians)
  private jet = 0; // 0..1 boosting, in the air
  private dash = 0; // 0..1 boosting, on the ground
  private puff = 0; // a push in the back as the boost lights, dying away
  private wasBoost = false;
  private twist = 0; // how far his shoulders lead his hips in a roll (radians)
  private flutter = 0;
  private glide = 0; // 0 the boost carries him, 1 he glides between bursts
  private wheel = 0; // 0 he curls into a ball, 1 he cartwheels (a turn about the way he faces)
  private airBank = 0; // his roll into a turn in the air (radians)
  private stride = 0; // where his legs are in their cycle (strides, whole number: left leg through)
  private tall = 0; // 0..1 how much of his running he does with a straightened back
  private accel = 0; // m/s² along his nose, smoothed
  private lastSpeed = 0;
  private roll = new THREE.Quaternion();
  private legs: [left: THREE.Object3D | undefined, right: THREE.Object3D | undefined] = [undefined, undefined];
  // turns added on top of the clips, taken off again before the clips next move him
  private extra: { bone: THREE.Object3D; base: THREE.Quaternion; axis: THREE.Vector3; turn: () => number }[] = [];
  private breath = 0;
  private rest = 1; // what is left for the clips still to be given their share
  private turn = new THREE.Quaternion();

  constructor(pivot: THREE.Group, model: THREE.Object3D, clips: Record<string, THREE.AnimationClip>, rig: Rig) {
    this.pivot = pivot;
    this.rig = rig;
    this.mixer = new THREE.AnimationMixer(model);
    for (const [name, clip] of Object.entries(clips)) {
      const a = this.mixer.clipAction(clip);
      a.setEffectiveWeight(0);
      a.play();
      this.acts[name] = a;
    }
    const bones = new Map<string, THREE.Object3D>();
    model.traverse((o) => { if ((o as THREE.Bone).isBone) bones.set(boneKey(o.name), o); });
    const more = (name: string, axis: THREE.Vector3, turn: () => number): void => {
      const bone = bones.get(name);
      if (bone) this.extra.push({ bone, base: bone.quaternion.clone(), axis, turn });
    };
    this.legs = [bones.get('LeftUpLeg'), bones.get('RightUpLeg')];
    for (const s of ['Spine', 'Spine1', 'Spine2']) more(s, AX.y, () => this.twist / 3); // (a bone's own length is its y)
    more('Head', AX.y, () => this.twist * 0.35);
    // the run clips were made on a lean runner who bends well forward; he carries his belly more upright
    more('Spine', AX.x, () => -UPRIGHT * 0.55 * this.tall);
    more('Spine1', AX.x, () => -UPRIGHT * 0.45 * this.tall);
    // his legs paddle behind him as the boost shakes him
    more('LeftUpLeg', AX.x, () => Math.sin(this.flutter) * 0.2 * this.jet);
    more('RightUpLeg', AX.x, () => -Math.sin(this.flutter) * 0.2 * this.jet);
    more('LeftLeg', AX.x, () => (0.5 + 0.5 * Math.sin(this.flutter + 0.9)) * -0.26 * this.jet);
    more('RightLeg', AX.x, () => (0.5 - 0.5 * Math.sin(this.flutter + 0.9)) * -0.26 * this.jet);
    // gliding, he paddles the air slowly with his arms and legs, as if that kept him up
    const drift = (): number => this.glide * this.fly;
    more('LeftArm', AX.z, () => Math.sin(this.breath * 5.2) * 0.2 * drift());
    more('RightArm', AX.z, () => Math.sin(this.breath * 5.2 + 2.4) * 0.2 * drift());
    more('LeftUpLeg', AX.x, () => Math.sin(this.breath * 4.1) * 0.16 * drift());
    more('RightUpLeg', AX.x, () => -Math.sin(this.breath * 4.1) * 0.16 * drift());
    this.breath = Math.random() * 6; // so a team standing at kickoff does not breathe in step
    let o: THREE.Object3D | null = model.getObjectByName('bum') ?? null;
    while (o && o !== pivot) { this.chain.push(o); o = o.parent; }
    this.place();
  }

  // ball: its centre in the car's own axes (metres: x left, y up, z forward), or null when there is none
  update(car: Car, dt: number, ball: THREE.Vector3 | null): void {
    const ground = car.isOnGround;
    const f = car.forward, r = car.right, u = car.up, vel = car.body.vel, w = car.body.angVel;
    const speed = car.forwardSpeed * SIM_TO_M; // m/s along his nose
    const abs = Math.abs(speed);
    const wasAir = this.air;
    this.air = ground ? 0 : this.air + dt;
    this.landAt += dt;

    // The ball is as tall as he is and can sit on the box he collides with, which is knee high: standing straight, it
    // would swallow him. So he gives under it, exactly as far as it comes down on him and no further: what counts is
    // the height of its underside over where he stands, not how near it is. A ball he runs into, or one that goes by
    // beside him, leaves him standing.
    let wantCarry = 0, wantAhead = 1;
    if (ball && ground) {
      const top = this.rig.standY + HEIGHT * 0.5, low = top - HEIGHT + CARRY_HEIGHT;
      const flat = Math.hypot(ball.x, ball.z - 0.05);
      const off = Math.max(0, flat - 0.3); // from the nearest part of him, not his middle
      if (off < BALL_R * 0.97) {
        const ceiling = ball.y - Math.sqrt(BALL_R * BALL_R - off * off); // its underside there, in the car's axes
        wantCarry = Math.min(1, Math.max(0, (top + 0.05 - ceiling) / (top + 0.05 - low)));
      }
      // meeting it head on he straightens up, so it comes off his belly and not through his nose
      if (ball.z > 0 && ball.y < top + 0.3) wantAhead = sstep(1.35, 2.3, flat);
    }
    this.carry += (wantCarry - this.carry) * ease(wantCarry > this.carry ? 42 : 9, dt);
    this.ahead += (wantAhead - this.ahead) * ease(14, dt);

    // ---- in the air
    // how fast the car turns end over end: about its side axis, and about whichever other axis is not his own length
    // (upright that is the car's nose, flying it is the car's roof; a turn about his length is a clean spin as he is)
    const wf = w.x * f.x + w.y * f.y + w.z * f.z, wr = w.x * r.x + w.y * r.y + w.z * r.z, wu = w.x * u.x + w.y * u.y + w.z * u.z;
    const tumble = Math.hypot(wr, wf + (wu - wf) * this.fly);
    // the turf coming up under his feet: he opens out and lets his legs down for it (the floor only; a wall he meets as
    // he is), unless he is in the middle of a dodge, which he finishes
    const height = car.body.pos.z * SIM_TO_M - 0.17, sink = -vel.z * SIM_TO_M;
    this.reaching = !ground && !car.isFlipping && u.z > 0.5 && sink > 0.6 && height / sink < 0.3;
    if (ground || this.reaching) this.curled = false;
    else if (car.isFlipping || (!car.isBoosting && tumble > SPIN_IN)) this.curled = true;
    else if (tumble < SPIN_OUT || car.isBoosting) this.curled = false;
    // a kick: whatever else he was doing, he comes upright for it, and turns with it
    const fi = car.fighter, kick = fi && fi.phase > 0 ? fi.kick : 0;
    if (kick) this.kickNow = kick;
    this.kicking += ((kick && fi!.phase < 3 ? 1 : 0) - this.kicking) * ease(kick && fi!.phase < 3 ? 30 : 13, dt);
    const striking = fi !== null && fi.phase === 2;
    if (kick && fi!.phase === 1) this.snap = 0;
    this.snap += ((this.kickNow < 5 && (striking || (fi !== null && fi.phase === 3)) ? 1 : 0) - this.snap) * ease(this.kickNow === 2 ? 24 : 46, dt);
    const side = this.kickNow === 3 ? 1 : this.kickNow === 4 ? -1 : 0;
    const wantWhirl = !side || !kick ? 0 : fi!.phase === 1 ? -0.95 * side : 1.05 * side;
    this.whirl += (wantWhirl - this.whirl) * ease(striking ? 20 : 14, dt);
    if (kick) this.curled = false;
    // Head-first once the boost has carried him, and he stays so until he comes down or tumbles: between bursts he
    // glides like a skydiver (feathering the boost no longer stands him up and lays him down again). A jump with no
    // boost stays upright: drifting along flat without ever boosting looked like he had fallen over.
    if (ground || this.curled) this.flying = false;
    else if (car.isBoosting) this.flying = true;
    const prone = this.flying && !this.reaching && !kick ? 1 : 0;
    const wantGlide = this.flying && !car.isBoosting && car.timeSinceBoosted > 0.12 ? 1 : 0;
    this.glide += (wantGlide - this.glide) * ease(wantGlide ? 8 : 16, dt);
    // curled up, which way he turns: end over end is a somersault (the ball), about the way he faces a cartwheel
    // (decided as the curl begins, before any of it shows; after that it only drifts)
    if (this.curled && Math.hypot(wr, wf) > 1) {
      const want = sstep(0.35, 0.75, Math.abs(wf) / Math.hypot(wr, wf));
      this.wheel = this.tuck < 0.5 ? want : this.wheel + (want - this.wheel) * ease(5, dt);
    }
    // rolling into his turns in the air, as anything that flies does
    const wantAirBank = Math.max(-AIR_BANK_MAX, Math.min(AIR_BANK_MAX, wu * AIR_BANK)) * prone;
    this.airBank += (wantAirBank - this.airBank) * ease(7, dt);
    this.fly += (prone - this.fly) * ease(prone > this.fly ? 9 : 13, dt);
    this.hop += ((!ground && !(this.flying && !this.reaching) ? 1 : 0) - this.hop) * ease(ground ? 34 : 16, dt);
    this.tuck += ((this.curled ? 1 : 0) - this.tuck) * ease(this.curled ? 22 : ground ? 34 : this.reaching ? 16 : 9, dt);
    this.reach += ((this.reaching ? 1 : 0) - this.reach) * ease(this.reaching ? 16 : 10, dt);
    // He turns about his middle whenever the car has turned away from how it left the ground (or he is curled up):
    // standing he is pinned by his feet, and a car pitching under him would swing him round his ankles like a plank.
    if (ground) { this.groundUp.x = u.x; this.groundUp.y = u.y; this.groundUp.z = u.z; }
    else this.fall = -(vel.x * this.groundUp.x + vel.y * this.groundUp.y + vel.z * this.groundUp.z) * SIM_TO_M;
    const tilt = ground ? 0 : Math.acos(Math.min(1, Math.max(-1, u.x * this.groundUp.x + u.y * this.groundUp.y + u.z * this.groundUp.z)));
    const wantCentre = ground || this.reaching || kick ? 0 : Math.max(this.curled ? 1 : 0, sstep(0.3, 0.9, tilt));
    this.centre += (wantCentre - this.centre) * ease(wantCentre > this.centre ? 16 : 12, dt);

    // ---- the landing: a crouch as deep as the fall was hard, held a moment, then up (shallower if he lands running)
    if (ground && !this.wasGround && wasAir > 0.12) {
      this.landK = Math.min(1, Math.max(0.42, 0.3 + (this.fall - 0.5) * 0.13)) * (1 - 0.2 * Math.min(1, abs / 14));
      this.landAt = 0;
      this.squashVel -= 0.5 + 0.7 * this.landK;
    }
    this.wasGround = ground;
    const t = this.landAt, down = 0.06, hold = 0.05 + 0.07 * this.landK, up = 0.22 + 0.2 * this.landK;
    const shape = t < down ? t / down : t < down + hold ? 1 : Math.max(0, 1 - (t - down - hold) / up);
    const wantCrouch = ground ? this.landK * shape * shape * (3 - 2 * shape) : 0;
    this.crouch += (wantCrouch - this.crouch) * ease(30, dt);
    this.squashVel += (-this.squash * 190 - this.squashVel * 15) * dt;
    this.squash = Math.max(-0.14, Math.min(0.1, this.squash + this.squashVel * dt));

    // ---- on the ground
    this.move += (sstep(0.25, 2.2, abs) - this.move) * ease(10, dt);
    this.fast += (sstep(SPRINT_FROM, SPRINT_BY, abs) - this.fast) * ease(6, dt);
    // picking up speed he throws himself forward, braking he sits back on his heels
    const gain = dt > 0 ? Math.max(-40, Math.min(40, (speed - this.lastSpeed) / dt)) : 0;
    this.lastSpeed = speed;
    this.accel += ((ground ? gain : 0) - this.accel) * ease(8, dt);
    const push = Math.max(-0.26, Math.min(0.15, this.accel * 0.011)) * sstep(0.5, 3, abs);
    this.cheer += ((this.cheering && ground && abs < 1.5 ? 1 : 0) - this.cheer) * ease(6, dt);
    // into the run he leans forward; into a turn, to its inside
    const k = Math.min(1, abs / 23);
    const wantLean = ground ? (speed >= 0 ? (LEAN + 0.22 * k + (car.isBoosting ? 0.1 : 0) + push) * this.ahead : -0.12 * k + push) * this.move : 0;
    this.lean += (wantLean - this.lean) * ease(7, dt);
    this.tall = this.move * (1 - 0.55 * this.fast) * (1 - this.fly) * (1 - this.tuck) * (1 - this.hop) * (1 - this.carry) * (1 - this.crouch);
    const wantBank = ground ? car.controls.steer * Math.min(1, abs / 9) * 0.3 * Math.sign(speed || 1) : 0;
    this.bank += (wantBank - this.bank) * ease(6, dt);

    // ---- the boost: a push in the back as it lights, then a shaking, paddling flight; on the ground, arms swept back
    if (car.isBoosting && !this.wasBoost) this.puff = 1;
    this.wasBoost = car.isBoosting;
    this.puff *= Math.exp(-7 * dt);
    this.jet += ((car.isBoosting && !ground ? 1 : 0) - this.jet) * ease(12, dt);
    this.dash += ((car.isBoosting && ground && speed > 3 ? 1 : 0) - this.dash) * ease(9, dt);
    this.flutter += dt * 24;
    // in a roll his shoulders lead and his hips follow
    const wantTwist = ground ? 0 : Math.max(-0.75, Math.min(0.75, -wf * 0.14)) * this.fly * (1 - this.tuck);
    this.twist += (wantTwist - this.twist) * ease(11, dt);

    // ---- what he shows: each takes its share of what the ones before it left
    this.rest = 1;
    for (let k = 1; k <= 5; k++) if (k !== this.kickNow) { this.acts[KICK_POSE[k]]?.setEffectiveWeight(0); this.acts[KICK_STRIKE[k]]?.setEffectiveWeight(0); }
    this.take(KICK_STRIKE[this.kickNow], this.kicking * this.snap);
    this.take(KICK_POSE[this.kickNow], Math.min(1, this.kicking * (1 - this.snap) / Math.max(1e-3, 1 - this.kicking * this.snap)));
    this.take('star', this.tuck * this.wheel);
    this.take('tuck', this.tuck * (1 - this.wheel) / Math.max(1e-3, 1 - this.tuck * this.wheel));
    this.take('glide', this.fly * this.glide);
    this.take('fly', this.fly * (1 - this.glide) / Math.max(1e-3, 1 - this.fly * this.glide));
    this.take('reach', this.hop * this.reach);
    this.take('hop', this.hop);
    this.take('carry', this.carry * 0.8); // the rest stays with his legs, so he shuffles along under it
    this.take('crouch', this.crouch);
    this.take('cheer', this.cheer);
    const rest0 = this.rest;
    // his legs are short: the kicking one is thrown out long, as a cartoon's is, and he lunges after it (place())
    const out = this.kicking * this.snap;
    this.legs[0]?.scale.setScalar(1 + (this.kickNow === 4 ? 0.5 * out : 0));
    this.legs[1]?.scale.setScalar(1 + (this.kickNow === 4 ? 0 : 0.5 * out));
    this.take('stand', 1 - this.move);
    this.take('sprint', this.fast);
    this.take('run', 1);
    // One count of strides for both clips, so the run and the sprint are always on the same foot as one becomes the
    // other (each used to keep its own time, and half-way between them his legs were mush).
    const dir = speed < -0.3 ? -1 : 1;
    this.stride += dir * Math.min(CADENCE_MAX, CADENCE + CADENCE_UP * abs) * dt * (ground ? 1 : 0.4);
    this.stride -= Math.floor(this.stride);
    this.keepStride(this.acts.run, this.rig.runAt);
    this.keepStride(this.acts.sprint, this.rig.sprintAt);
    this.acts.dash?.setEffectiveWeight(this.dash * 14 * rest0); // (its arms against the run's: 14 to 1)
    this.acts.brace?.setEffectiveWeight(this.dash * 1.2 * rest0);
    for (const e of this.extra) e.bone.quaternion.copy(e.base);
    this.mixer.update(dt);
    for (const e of this.extra) {
      e.base.copy(e.bone.quaternion);
      e.bone.quaternion.multiply(this.turn.setFromAxisAngle(e.axis, e.turn()));
    }
    this.breath += dt;
    this.place();
  }

  private take(name: string, share: number): void {
    this.acts[name]?.setEffectiveWeight(this.rest * share);
    this.rest *= 1 - share;
  }

  private keepStride(a: THREE.AnimationAction | undefined, from: number): void {
    if (!a) return;
    a.timeScale = 0;
    a.time = ((this.stride + from) % 1) * a.getClip().duration;
  }

  private place(): void {
    const p = this.pivot, R = this.rig;
    const fl = this.fly, c = Math.max(this.centre, this.tuck) * (1 - fl);
    const standY = R.standY - R.legDrop * this.crouch * (1 - this.carry) - R.carryDrop * this.carry;
    p.position.set(
      R.flyAt.x * fl + R.ballAt.x * c,
      standY * (1 - fl - c) + R.flyAt.y * fl + R.ballAt.y * c,
      0.04 * (1 - fl - c) + R.flyAt.z * fl + R.ballAt.z * c + 0.16 * this.kicking * this.snap,
    );
    const shake = this.jet * fl, drift = this.glide * fl;
    // on his feet he rocks from one to the other as he runs, a waddle that the sprint mostly irons out
    const waddle = WADDLE * this.move * (1 - 0.65 * this.fast) * (1 - fl - c) * Math.cos((this.stride - WADDLE_AT) * Math.PI * 2);
    p.rotation.set(
      fl * Math.PI * 0.5 + 0.02 * shake * Math.sin(this.flutter * 1.7) + 0.03 * drift * Math.sin(this.breath * 2.1) + (1 - fl) * (this.lean * (1 - this.carry) + 0.1 * this.crouch),
      this.whirl,
      this.bank * (1 - fl) + waddle + 0.03 * shake * Math.sin(this.flutter * 1.1) + 0.04 * drift * Math.sin(this.breath * 1.3),
      'YXZ');
    // (and about his own length, flying: the roll into a turn, and a slow rocking as he glides)
    p.quaternion.multiply(this.roll.setFromAxisAngle(AX.y, (this.airBank + 0.06 * drift * Math.sin(this.breath * 1.7)) * fl));
    // standing still he only breathes: no swaying from foot to foot
    const s = this.squash + 0.006 * Math.sin(this.breath * 1.7) * (1 - this.move) * (1 - fl - c);
    // the boost's push stretches him along his length; curled up he is pulled in rounder
    const long = 0.13 * this.puff + 0.03 * shake, ball = 0.07 * this.tuck * (1 - this.wheel);
    p.scale.set((1 - s * 0.5) * (1 - long * 0.5) * (1 + ball), (1 + s) * (1 + long) * (1 - ball), (1 - s * 0.5) * (1 - long * 0.5));
    // where the boost leaves him: the mark on his behind, in the car's axes
    if (this.chain.length) {
      p.updateMatrix();
      const m = this.m.copy(p.matrix);
      for (let i = this.chain.length - 1; i >= 0; i--) {
        this.chain[i].updateMatrix();
        m.multiply(this.chain[i].matrix);
      }
      this.port.setFromMatrixPosition(m);
    }
  }
}

export class PandaLibrary {
  private scene: THREE.Object3D | null = null;
  private clips: Record<string, THREE.AnimationClip> = {};
  private info: Info = { height: 2.2, minY: 0 };
  private material: THREE.MeshStandardMaterial | null = null;
  private legs = 0.5; // thigh and shin, in the model's own units
  private thigh = 0.25;
  private runAt = 0;
  private sprintAt = 0;

  async load(): Promise<void> {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const [body, anims, sprint, info] = await Promise.all([
      loader.loadAsync(`./panda/${BODY}.glb`),
      loader.loadAsync('./panda/anims.glb'),
      PANDA_SPRINT ? loader.loadAsync('./panda/sprint.glb') : null,
      fetch(`./panda/${BODY}.json`).then((r) => r.json() as Promise<Info>),
    ]);
    this.info = info;
    this.scene = body.scene;
    body.scene.updateMatrixWorld(true);
    let bones: THREE.Bone[] = [];
    body.scene.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      bones = m.skeleton.bones;
      m.castShadow = true;
      m.receiveShadow = false;
      m.frustumCulled = false; // his bounds are the T-pose's; he is always near the action anyway
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.metalness = 0;
      mat.roughness = 0.82;
      mat.envMapIntensity = 0.55;
      mat.transparent = false;
      mat.alphaTest = 0;
      mat.side = THREE.FrontSide;
      if (mat.map) mat.map.anisotropy = 4;
      this.material = mat;
    });
    const bone = (key: string): THREE.Bone | undefined => bones.find((b) => boneKey(b.name) === key);
    // leg lengths, for how far the crouch lowers him
    const at = (key: string): THREE.Vector3 => bone(key)?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
    this.thigh = at('LeftUpLeg').distanceTo(at('LeftLeg'));
    this.legs = this.thigh + at('LeftLeg').distanceTo(at('LeftFoot'));
    // a mark on his behind, riding on his hips: where the boost comes out
    const hips = bone('Hips');
    if (hips) {
      const mark = new THREE.Object3D();
      mark.name = 'bum';
      const back = new THREE.Vector3(0, -0.06 * info.height, -0.2 * info.height); // behind and a little below the hips, his own space
      mark.position.copy(hips.worldToLocal(hips.getWorldPosition(new THREE.Vector3()).add(back)));
      hips.add(mark);
    }
    // the ground clips keep his arms where a slimmer runner's would be: swing them a little wider
    const wide = (clip: THREE.AnimationClip): THREE.AnimationClip => {
      const turn = new THREE.Quaternion(), v = new THREE.Quaternion();
      for (const t of clip.tracks) {
        const side = /Left(Arm)\.quaternion$/.test(t.name) ? 1 : /Right(Arm)\.quaternion$/.test(t.name) ? -1 : 0;
        if (!side) continue;
        const b = bones.find((x) => t.name.startsWith(x.name + '.'));
        if (!b?.parent) continue;
        // a turn about his front-to-back axis, said in the arm's parent's space at rest
        const parentWorld = b.parent.getWorldQuaternion(new THREE.Quaternion());
        const axis = AX.z.clone().applyQuaternion(parentWorld.clone().invert());
        turn.setFromAxisAngle(axis, side * ARMS_OUT * DEG);
        for (let i = 0; i < t.values.length; i += 4) {
          v.fromArray(t.values, i).premultiply(turn);
          v.toArray(t.values, i);
        }
      }
      return clip;
    };
    for (const clip of [...anims.animations, ...(sprint?.animations ?? [])]) this.clips[clip.name] = clip.name === 'idle' || clip.name === 'cheer' ? (clip.name === 'idle' ? wide(clip) : clip) : wide(clip);
    if (!this.clips.sprint && this.clips.run) {
      this.clips.sprint = this.clips.run.clone();
      this.clips.sprint.name = 'sprint';
    }
    this.runAt = strideStart(this.clips.run);
    this.sprintAt = strideStart(this.clips.sprint);
    // Standing, he stands: the idle clip shifts his weight from foot to foot, which reads as a little dance while
    // everyone waits for the kickoff, so only one pose of it is kept.
    if (this.clips.idle) {
      this.clips.stand = stillOf(this.clips.idle, 'stand');
      delete this.clips.idle;
    }
    this.clips.fly = poseClip('fly', FLY, bones);
    this.clips.glide = poseClip('glide', GLIDE, bones);
    this.clips.star = poseClip('star', STAR, bones);
    this.clips.hop = poseClip('hop', HOP, bones);
    this.clips.tuck = poseClip('tuck', TUCK, bones);
    this.clips.reach = poseClip('reach', REACH, bones);
    this.clips.crouch = poseClip('crouch', CROUCH, bones);
    this.clips.carry = poseClip('carry', CARRY, bones);
    for (let k = 1; k <= 5; k++) {
      this.clips[`k${k}p`] = poseClip(`k${k}p`, KICK_POSES[k][0], bones);
      this.clips[`k${k}s`] = poseClip(`k${k}s`, KICK_POSES[k][1], bones);
    }
    const dash = poseClip('dash', DASH, bones);
    dash.tracks = dash.tracks.filter((t) => /(Left|Right)(Shoulder|Arm|ForeArm)\.quaternion$/.test(t.name));
    this.clips.dash = dash;
    const brace = poseClip('brace', BRACE, bones);
    brace.tracks = brace.tracks.filter((t) => /Spine[12]?\.quaternion$/.test(t.name));
    this.clips.brace = brace;
  }

  get ready(): boolean {
    return this.scene !== null;
  }

  make(car: Car, paint: string, prepare?: (mat: THREE.Material) => void): { root: THREE.Group; body: THREE.Object3D; steer: THREE.Object3D[] } | null {
    if (!this.scene || !this.material) return null;
    const cfg = car.config;
    const root = new THREE.Group();
    const pivot = new THREE.Group(); // at his middle: he tips, banks, turns and squashes about it
    const model = cloneSkinned(this.scene);
    const k = HEIGHT / this.info.height;
    model.scale.setScalar(k);
    model.position.set(0, -HEIGHT * 0.5 - this.info.minY * k, 0);
    const mat = this.material.clone();
    const team = new THREE.Color(paint);
    dye(mat, team, this.info.clothAlpha ?? 0.2157);
    prepare?.(mat); // chains the roof's shade after the dye
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      m.material = mat;
      m.customDepthMaterial = SHADOW;
    });
    pivot.add(model);
    root.add(pivot);
    // standing: feet on the turf (the car's origin rides 17 cm up at rest: half a simulation unit per 100 cm)
    const feet = -17 * CM * SIM_TO_M;
    const shin = this.legs - this.thigh;
    const actor = new Actor(pivot, model, this.clips, {
      standY: feet + HEIGHT * 0.5,
      // flying: his middle at the middle of the box he collides with, so its nose is his hands and its tail his feet
      flyAt: new THREE.Vector3(0, cfg.hitboxOffset[2] * 0.01 + 0.02, cfg.hitboxOffset[0] * 0.01),
      // curled up: his middle where the car turns about, a little above its origin
      ballAt: new THREE.Vector3(0, cfg.hitboxOffset[2] * 0.01 - 0.06, 0.03),
      legDrop: (this.thigh * (1 - Math.cos(THIGH * DEG)) + shin * (1 - Math.cos((KNEE - THIGH) * DEG))) * k,
      carryDrop: (this.thigh * (1 - Math.cos(SQUAT * DEG)) + shin * (1 - Math.cos((SQUAT_KNEE - SQUAT) * DEG))) * k,
      runAt: this.runAt,
      sprintAt: this.sprintAt,
    });
    root.userData.panda = actor;
    root.userData.gasPort = actor.port; // fx/boost.ts: this body's boost is a cloud from here, not a pair of jets
    root.userData.setPaint = (c: THREE.ColorRepresentation): void => { team.set(c); };
    return { root, body: pivot, steer: [] };
  }
}

// Moves every panda on the pitch, once a frame.
export class PandaLife implements Subsystem {
  private goalTeam = -1;
  private goalUntil = 0;
  private clock = 0;
  private tmp = new THREE.Vector3();

  onMatchEvent(e: { type: string; team?: number }): void {
    if (e.type === 'goal' && typeof e.team === 'number') {
      this.goalTeam = e.team;
      this.goalUntil = this.clock + 6;
    }
  }

  frame(game: Game, dt: number): void {
    // a menu over a single-player game stops the clock; online and replays keep running
    const online = game.net !== null && game.net.active;
    const step = game.over || (game.paused && !online && !game.replaying) ? 0 : dt;
    this.clock += step;
    const cars = game.world.cars;
    for (let i = 0; i < cars.length; i++) {
      const actor = game.visuals[i]?.root.userData.panda as Actor | undefined;
      if (!actor) continue;
      actor.cheering = this.clock < this.goalUntil && cars[i].team === this.goalTeam && !game.replaying;
      let ball: THREE.Vector3 | null = null;
      if (!game.world.ballGone) {
        // the ball in this car's own axes, from the poses drawn this frame
        const v = game.visuals[i];
        const dx = (game.ballPos.x - v.pos.x) * SIM_TO_M, dy = (game.ballPos.y - v.pos.y) * SIM_TO_M, dz = (game.ballPos.z - v.pos.z) * SIM_TO_M;
        const f = m3Col(v.rot, 0), r = m3Col(v.rot, 1), u = m3Col(v.rot, 2);
        ball = this.tmp.set(-(dx * r.x + dy * r.y + dz * r.z), dx * u.x + dy * u.y + dz * u.z, dx * f.x + dy * f.y + dz * f.z);
      }
      actor.update(cars[i], step, ball);
    }
  }
}
