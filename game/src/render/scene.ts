// Renderer, light, the pitch and its shell, the ball and the boost pads. Render space: metres, Y up.
// The pitch's look lives in ./pitch/ (grass, shell, trim, sun, sky, stadium); this file puts it together.

import * as THREE from 'three';
import { linkPmrem } from './warm.ts';
import type { SunLight } from 'three/addons/lights/SunLight.js';
import { ARENA_CM, buildArenaParts } from './arenaMesh.ts';
import { BALL } from '../sim/consts.ts';
import { guessTier, gpuName, liveTier, loadSettings, readAutoState } from '../game/settings.ts';
import { MAX_OCCLUDERS, createGrassMaterial, createOccluders, loadGrassTextures, setGrassDetail } from './pitch/grass.ts';
import { type ShellMaterials, createShellMaterials, setShellDetail, setShellSky, setShellSun } from './pitch/shell.ts';
import { createTrimMaterials } from './pitch/trim.ts';
import { PitchSunShadow, createSun } from './pitch/sun.ts';
import { type Haze, installHaze, setupSky } from './pitch/sky.ts';
import { loadStadium, setCrowdDetail, setStadiumDetail } from './pitch/stadium.ts';
import { type SunMask, createSunMask } from './pitch/sunmask.ts';

export const SIM_TO_M = 0.5; // one simulation unit is half a metre

export type Quality = 'low' | 'medium' | 'high';

export type SceneBundle = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  ball: THREE.Mesh;
  ballShadow: THREE.Mesh;
  pads: THREE.Group[];
  // The sun. It is a cascaded sun light (direction = its position, colour, intensity all live); `target` is only
  // kept so older code that moves it keeps working, and does nothing.
  sun: THREE.DirectionalLight;
  resize: () => void;
  // ---- added by the pitch ----
  sunLight: SunLight;
  shell: ShellMaterials;
  // the stadium's shadow on the pitch; `sunMask.apply(material)` makes any lit material dim under the roof too
  sunMask: SunMask;
  quality: Quality;
  setQuality: (q: Quality) => void;
  // Auto (render/autoquality.ts): whether the player left quality on Auto, and the share of the tier's pixels drawn
  auto: boolean;
  setAutoScale: (s: number) => void;
  // quality tier, pixel ratio cap and resolution scale in one go (the scene also follows game.settings.video by itself)
  applyVideo: (v: { quality?: Quality; pixelRatioCap?: number; resolutionScale?: number }) => void;
  stadium: Promise<THREE.Group | null>; // settles once the stadium is in the scene, or with null when there is none
  // What the cars reflect: the stadium, roof lights, sky and turf as seen from the middle of the pitch. Null until captured.
  arenaEnv: THREE.Texture | null;
  // Captures `arenaEnv` from the scene as it is now, with `hide` left out of the picture. Call once the stadium has loaded.
  captureArenaEnv: (hide: THREE.Object3D[]) => THREE.Texture | null;
  // the same, a face of the cube a frame, for the warm-up behind the loading cover (render/warm.ts)
  captureArenaEnvAsync: (hide: THREE.Object3D[]) => Promise<THREE.Texture | null>;
  ready: Promise<void>; // sky, ambient light and stadium have all loaded or failed
};

const QUERY = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const queryNumber = (name: string, fallback: number): number => {
  const v = QUERY.get(name);
  const n = v === null || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

// Towards the sun: 45 degrees up, from the west stand and a little from the blue end. With the roof's inner edge
// 52 m out and 47 m up, its shadow then lies over the western two fifths of the pitch (edge near x = -8 m, the
// translucent band's half shade to about -19, full shade beyond), the same for both teams, and the centre spot
// stays in the sun. Each degree lower moves the edge about 1.6 m further in. (?sunel= and ?sunaz= in degrees are
// for trying others.) The stadium's own light is baked for a sun direction and should be baked for this one.
const SUN_ELEVATION = queryNumber('sunel', 45);
const SUN_AZIMUTH = queryNumber('sunaz', 20); // from the -x axis towards -z
export const SUN_DIRECTION = new THREE.Vector3(
  -Math.cos((SUN_ELEVATION * Math.PI) / 180) * Math.cos((SUN_AZIMUTH * Math.PI) / 180),
  Math.sin((SUN_ELEVATION * Math.PI) / 180),
  -Math.cos((SUN_ELEVATION * Math.PI) / 180) * Math.sin((SUN_AZIMUTH * Math.PI) / 180),
).normalize();

// ---- the picture's tone and grade ----
// One function takes scene light to the picture. It is compiled into every material (as the renderer's custom
// tone mapping, for frames drawn straight to the screen) and into the finishing pass (render/fx/bloom.ts), so
// both ways of drawing give the same picture. Numbers are compiled in: nothing here changes while playing.
export type Grade = {
  tone: 'agx' | 'aces' | 'neutral';
  exposure: number;
  power: number; // AgX only: contrast inside the curve (1 = the plain curve)
  gamma: number; // contrast that pivots on white: over 1 deepens the mid-tones and darks and leaves white where it is
  contrast: number; // S-curve on the finished picture: slope added at mid grey (0 = none, keep under 0.5)
  highlights: number; // lifts the top two fifths of the range towards white (at most this much, at 0.8; keep under 0.08)
  saturation: number; // of the finished picture (1 = as the curve leaves it)
  vivid: number; // the same, for colours that are strongly coloured already (team paint, trims, flames)
  lift: number; // the darkest the picture goes (0 = black)
  whiten: number; // Neutral only: how fast light far over white loses its colour (the curve's own value is 0.15)
  shadowTint: [number, number, number]; // multiplies the darks...
  highlightTint: [number, number, number]; // ...and the lights
};

const TONES = ['agx', 'aces', 'neutral'] as const;
const askedTone = QUERY.get('tone') as Grade['tone'] | null;
export const GRADE: Grade = {
  // Neutral keeps hues where they were painted (team orange stays orange, blue stays blue) and has a soft shoulder
  // for whites; the filmic feel comes from the look below. The exposure is set high so sunlit white reaches the top
  // of the range (the stadium's baked white, 0.75, comes out at 0.95) and the gamma, which pivots on white, takes
  // the mid-tones and darks back down: that pair is the picture's contrast. Then less colour in the large areas,
  // and blacks that stop short of black.
  // Compared on the same stills with AgX (whites stay dull at any sensible exposure, with the stadium's baked light
  // topping out near 0.75) and ACES (good contrast, but orange drifts to yellow): shots/vq2/picture/tone/.
  tone: askedTone && TONES.includes(askedTone) ? askedTone : 'neutral',
  exposure: queryNumber('exposure', 1.62),
  power: queryNumber('power', 1.25),
  gamma: queryNumber('gamma', 1.7),
  contrast: queryNumber('contrast', 0.08),
  highlights: queryNumber('highlights', 0.04),
  // the large areas (turf, crowd, concrete) lose some of their colour; strongly coloured things keep theirs,
  // so team orange stays orange (not terracotta) and team blue stays deep
  saturation: queryNumber('sat', 0.86),
  vivid: queryNumber('vivid', 1.04),
  lift: queryNumber('lift', 0.085),
  // low, so a deep orange lens, a red lamp or a team-coloured strip stays its colour when it is bright enough to glow
  whiten: queryNumber('whiten', 0.05),
  shadowTint: [0.97, 1.0, 1.04],
  highlightTint: [1.0, 1.0, 1.0],
};

const glslNumber = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const glslVec3 = (v: readonly number[]): string => `vec3( ${v.map(glslNumber).join(', ')} )`;

// `vec3 pictureGrade( vec3 c )`: c is scene light times exposure; the result is the picture, linear, 0 to 1.
export function gradeGlsl(g: Grade = GRADE): string {
  const curve = g.tone === 'agx' ? /* glsl */ `
	// AgX (the curve Blender and Filament use), with its contrast step
	const mat3 inset = mat3( 0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859 );
	const mat3 outset = mat3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826, - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294, - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 );
	const mat3 toRec2020 = mat3( 0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956 );
	const mat3 fromRec2020 = mat3( 1.6605, - 0.1246, - 0.0182, - 0.5876, 1.1329, - 0.1006, - 0.0728, - 0.0083, 1.1187 );
	c = inset * ( toRec2020 * c );
	c = clamp( ( log2( max( c, vec3( 1e-10 ) ) ) + 12.47393 ) / 16.5, 0.0, 1.0 );
	vec3 c2 = c * c;
	vec3 c4 = c2 * c2;
	c = 15.5 * c4 * c2 - 40.14 * c4 * c + 31.96 * c4 - 6.868 * c2 * c + 0.4298 * c2 + 0.1191 * c - 0.00232;
	c = pow( max( c, vec3( 0.0 ) ), vec3( ${glslNumber(g.power)} ) );
	c = outset * c;
	c = pow( max( c, vec3( 0.0 ) ), vec3( 2.2 ) );
	c = clamp( fromRec2020 * c, 0.0, 1.0 );`
    : g.tone === 'aces' ? /* glsl */ `
	// ACES filmic (the fit three uses)
	const mat3 acesIn = mat3( 0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777 );
	const mat3 acesOut = mat3( 1.60475, - 0.10208, - 0.00327, - 0.53108, 1.10813, - 0.07276, - 0.07367, - 0.00605, 1.07602 );
	c = acesIn * ( c / 0.6 );
	c = ( c * ( c + 0.0245786 ) - 0.000090537 ) / ( c * ( 0.983729 * c + 0.4329510 ) + 0.238081 );
	c = clamp( acesOut * c, 0.0, 1.0 );`
    : /* glsl */ `
	// Khronos neutral
	float low = min( c.r, min( c.g, c.b ) );
	c -= low < 0.08 ? low - 6.25 * low * low : 0.04;
	float peak = max( c.r, max( c.g, c.b ) );
	if ( peak >= 0.76 ) {
		float newPeak = 1.0 - 0.0576 / ( peak - 0.52 );
		c *= newPeak / peak;
		c = mix( c, vec3( newPeak ), 1.0 - 1.0 / ( ${glslNumber(g.whiten)} * ( peak - newPeak ) + 1.0 ) );
	}
	c = clamp( c, 0.0, 1.0 );`;
  return /* glsl */ `
vec3 pictureGrade( vec3 c ) {
	c = max( c, vec3( 0.0 ) );
	${curve}
	// the look, on the picture as the eye gets it
	vec3 p = pow( c, vec3( ${glslNumber(g.gamma / 2.2)} ) );
	p += ${glslNumber(g.contrast * 4)} * ( p - 0.5 ) * p * ( 1.0 - p );
	vec3 top = clamp( ( p - 0.6 ) / 0.4, 0.0, 1.0 );
	p += ${glslNumber(g.highlights * 4)} * top * ( 1.0 - top );
	float l = dot( p, vec3( 0.2126, 0.7152, 0.0722 ) );
	float hi = max( p.r, max( p.g, p.b ) );
	float chroma = ( hi - min( p.r, min( p.g, p.b ) ) ) / max( hi, 1e-4 );
	p = l + mix( ${glslNumber(g.saturation)}, ${glslNumber(g.vivid)}, smoothstep( 0.5, 0.82, chroma ) ) * ( p - l );
	p *= mix( ${glslVec3(g.shadowTint)}, ${glslVec3(g.highlightTint)}, smoothstep( 0.12, 0.8, l ) );
	p = ${glslNumber(g.lift)} + ${glslNumber(1 - g.lift)} * clamp( p, 0.0, 1.0 );
	return pow( p, vec3( 2.2 ) );
}
`;
}

// Makes the grade the renderer's custom tone mapping. Call before any material is compiled.
function installGrade(renderer: THREE.WebGLRenderer): void {
  const C = THREE.ShaderChunk as Record<string, string>;
  const plain = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  if (C.tonemapping_pars_fragment.includes(plain)) {
    C.tonemapping_pars_fragment = C.tonemapping_pars_fragment.replace(plain, `${gradeGlsl()}\nvec3 CustomToneMapping( vec3 color ) { return pictureGrade( color * toneMappingExposure ); }`);
  }
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = GRADE.exposure;
}

// ---- the sun's shadows: soft edge and sky colour ----
// Two changes to how every lit material reads the sun's shadow map (cars, the ball and the goals' steelwork; the
// roof's shade is the sun mask, not this):
//  - The edge is a fixed width on the ground, `shadow.radius` in centimetres (set per tier), whatever the
//    cascade's texel size, filtered with a fixed spread of taps (8 near on 'high' and 'medium', 5 on 'low' and far
//    away; 12 when the edge is set wider than about 3 texels). No per-pixel noise rotation: with the near map moving in whole texels and the far one fixed,
//    the edge cannot crawl or sparkle when a car moves.
//  - What the shadow leaves is the sky's light, so it takes the sky's colour: the light a surface gets from its
//    surroundings is tinted towards the open sky's blue by as much of the sun as the shadow hides. Surfaces
//    turned away from the sun (and the roof's shade, where the sun was already gone) are left as they were.
// Measured against the reference's car shadow on sunlit turf (still 01, kickoff frame s12_start): shadow/sun about
// 0.54 / 0.72 / 0.93 in red / green / blue on screen, against 0.81 / 0.83 / 0.87 here before.
const SHADE_TINT = (QUERY.get('shadetint') ?? '0.55,0.84,1.1').split(',').map(Number);
// vogel spirals (no rotation) of 5, 8 and 12 taps in the unit disc
const vogel = (n: number): string[] => Array.from({ length: n }, (_, k) => {
  const r = Math.sqrt((k + 0.5) / n), a = k * 2.399963229728653;
  return `vec2( ${(r * Math.cos(a)).toFixed(5)}, ${(r * Math.sin(a)).toFixed(5)} )`;
});
const taps = (n: number): string => vogel(n).map((o) => `texture( shadowMap, vec3( uv + ${o} * rad, z ) )`).join(' +\n\t\t\t\t') + `;\n\t\t\tshadow *= ${(1 / n).toFixed(6)};`;
function installSunShade(): void {
  const C = THREE.ShaderChunk as Record<string, string>;
  if (C.lights_fragment_begin.includes('pictureSunVis')) return; // already in (a hot reload)
  const tint = SHADE_TINT.length === 3 && SHADE_TINT.every(Number.isFinite) ? SHADE_TINT : [0.55, 0.84, 1.1];
  const soft = /* glsl */ `
	#if defined( SHADOWMAP_TYPE_PCF )
		float getSunSoftShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, mat4 toMap ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			shadowCoord.z += shadowBias;
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			if ( inFrustum && shadowCoord.z <= 1.0 ) {
				// shadowRadius centimetres on the ground, in this cascade's map
				vec2 rad = 0.01 * shadowRadius * vec2( length( vec3( toMap[ 0 ][ 0 ], toMap[ 1 ][ 0 ], toMap[ 2 ][ 0 ] ) ), length( vec3( toMap[ 0 ][ 1 ], toMap[ 1 ][ 1 ], toMap[ 2 ][ 1 ] ) ) );
				float texels = rad.x * shadowMapSize.x;
				vec2 uv = shadowCoord.xy;
				float z = shadowCoord.z;
				if ( texels > 2.75 ) {
					shadow = ${taps(12)}
				} else if ( texels > 1.75 ) {
					shadow = ${taps(8)}
				} else {
					shadow = ${taps(5)}
				}
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#else
		#define getSunSoftShadow( a, b, c, d, e, f, m ) getShadow( a, b, c, d, e, f )
	#endif
`;
  const call = /getShadow\(\s*shadowMap,([\s\S]*?)sunShadowMatrix\[ cascadeOffset \+ i \] \* shadowWorldPosition\s*\)/;
  const head = 'float getSunShadow(';
  if (call.test(C.shadowmap_pars_fragment) && C.shadowmap_pars_fragment.includes(head)) {
    C.shadowmap_pars_fragment = C.shadowmap_pars_fragment
      .replace(head, soft + '\n\t\t' + head)
      .replace(call, 'getSunSoftShadow( shadowMap,$1sunShadowMatrix[ cascadeOffset + i ] * shadowWorldPosition, sunShadowMatrix[ cascadeOffset + i ] )');
  } else console.warn('sun shadow: soft edge not installed (three changed)');
  const line = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getSunShadow( sunShadowMap[ i ], sunLightShadow, UNROLLED_LOOP_INDEX ) : 1.0;';
  if (C.lights_fragment_begin.includes(line)) {
    C.lights_fragment_begin = 'float pictureSunVis = 1.0;\nfloat pictureShade = 0.0;\n' + C.lights_fragment_begin.replace(line, /* glsl */ `pictureSunVis = ( directLight.visible && receiveShadow ) ? getSunShadow( sunShadowMap[ i ], sunLightShadow, UNROLLED_LOOP_INDEX ) : 1.0;
		pictureShade = max( pictureShade, ( 1.0 - pictureSunVis ) * clamp( dot( directLight.color, vec3( 1.0 ) ) / max( dot( sunLight.color, vec3( 1.0 ) ), 1e-5 ), 0.0, 1.0 ) * smoothstep( 0.0, 0.3, dot( geometryNormal, directLight.direction ) ) );
		directLight.color *= pictureSunVis;`);
    C.lights_fragment_end += `\nreflectedLight.indirectDiffuse *= mix( vec3( 1.0 ), ${glslVec3(tint)}, pictureShade );\n`;
  } else console.warn('sun shadow: sky colour not installed (three changed)');
}

// The air (see pitch/sky.ts). The clear space is the pitch with its goals, out to just beyond the walls.
// (?veil=0 leaves the arena's own air out, for comparing)
const HAZE: Haze = {
  box: [ARENA_CM.HX / 100 + 1.2, (ARENA_CM.HY + ARENA_CM.GD) / 100 + 1.2],
  mist: queryNumber('mist', 0.055),
  mistLow: queryNumber('mistlow', 1.0),
  mistHigh: queryNumber('misthigh', 6.5),
  // the arena's own air (night pass, 2026-11-23): set on the kickoff view against the reference's, so the far wall
  // and goal lift by about as much as its do while play distances and the stands high up stay as they were
  veil: queryNumber('veil', 0.0022),
  veilStart: queryNumber('veilstart', 25),
  veilHeight: queryNumber('veilh', 5),
  veilMax: queryNumber('veilmax', 0.2),
  air: queryNumber('air', 0.0012),
  airStart: queryNumber('airstart', 140),
  color: [0.88, 0.93, 1.0],
};
// parts of the stadium that are too low, too far or too thin to shade the pitch
const STADIUM_NO_SHADOW = /^(led_|exterior|apron|floodlights|screen_blue|screen_orange|plaza|ground|trees|skyline|crowd_|frame$)/;
// the roof's inner band is translucent
const STADIUM_THIN_SHADOW = /^roof_band/;

const CAR_REST_HEIGHT = 0.17; // a standing car's origin above the turf (m)

// shadowRadius: the sun shadow's soft edge, centimetres on the ground (see installSunShade; ?shadowsoft= overrides).
// 3 cm (before this it was about 1.5 cm on 'high' and 2 cm on 'medium', with a noisy edge). Measured from the chase
// camera the reference's edge is 2-6 % of its car's width; ours was about 5 % and is now about 7 %, so wider is not
// closer. 'low' keeps what its coarse map gives anyway.
// pixels: the most a tier draws (a little over 1440p on 'high', 1080p on 'medium', 900p on 'low')
type Tier = { shadow: number; shadowRadius: number; anisotropy: number; pixelRatio: number; pixels: number; detail: boolean };
const TIERS: Record<Quality, Tier> = {
  low: { shadow: 1024, shadowRadius: 3, anisotropy: 2, pixelRatio: 1, pixels: 1600 * 900 * 1.05, detail: false },
  medium: { shadow: 2048, shadowRadius: queryNumber('shadowsoft', 3), anisotropy: 8, pixelRatio: 1.5, pixels: 1920 * 1080 * 1.05, detail: true },
  high: { shadow: 3072, shadowRadius: queryNumber('shadowsoft', 3), anisotropy: 16, pixelRatio: 2, pixels: 2560 * 1440 * 1.15, detail: true },
};

function startTier(renderer: THREE.WebGLRenderer): Quality {
  const name = gpuName(renderer.getContext());
  // what Auto learned, never above what this chip is guessed to manage
  const guess = guessTier(name), learned = readAutoState(name)?.tier;
  const order: Quality[] = ['low', 'medium', 'high'];
  return learned && order.indexOf(learned) < order.indexOf(guess) ? learned : guess;
}

function ballTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c9ced6';
  g.fillRect(0, 0, 1024, 512);
  // panel seams: a lattice of lines so spin is readable
  g.strokeStyle = '#2b3038';
  g.lineWidth = 7;
  for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo((i * 1024) / 8, 0); g.lineTo((i * 1024) / 8, 512); g.stroke(); }
  for (let j = 1; j < 4; j++) { g.beginPath(); g.moveTo(0, (j * 512) / 4); g.lineTo(1024, (j * 512) / 4); g.stroke(); }
  g.fillStyle = '#e8ecf2';
  for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2 === 0) g.fillRect((i * 1024) / 8 + 10, (j * 512) / 4 + 10, 1024 / 8 - 20, 512 / 4 - 20);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function createScene(canvas: HTMLCanvasElement): SceneBundle {
  const params = new URLSearchParams(location.search);
  const settings = loadSettings();
  const asked = params.get('q');
  const autoWanted = !(asked === 'low' || asked === 'medium' || asked === 'high') && settings.video.quality === 'auto';
  let quality: Quality = asked === 'low' || asked === 'medium' || asked === 'high' ? asked : settings.video.quality === 'auto' ? 'high' : settings.video.quality;
  const lockQuality = asked !== null; // ?q= pins the tier (for captures and for trying a tier out)

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  // reading each shader's log makes its first use wait for the driver to finish linking it (render/warm.ts)
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  if (autoWanted) quality = startTier(renderer);
  liveTier.value = quality;
  renderer.shadowMap.enabled = true;
  renderer.info.autoReset = false; // the game resets the counters once a frame
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // the tone curve and grade (?tone=agx|aces|neutral, ?exposure=, ?power=, ?contrast=, ?sat= are for comparing looks)
  installGrade(renderer);
  installSunShade();
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const scene = new THREE.Scene();
  // the air: scene.fog switches it on in the materials; what it looks like is installHaze's (?nohaze leaves it out)
  if (!params.has('nohaze')) {
    installHaze(HAZE);
    // (the haze's numbers are compiled in; the fog's own colour and density are only there for anything that reads them)
    scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(HAZE.color[0], HAZE.color[1], HAZE.color[2]), 0.0016);
  }
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1500);

  // ---- light: one hard sun with shadows, the sky for everything else ----
  // The sun carries the picture and the sky fills its shadows. The balance is set on the turf, measured against
  // the reference stills: turf in a car's shadow or in the roof's shade comes out at a little over half the
  // display brightness of sunlit turf (0.23-0.26 against 0.4-0.55), dark green with its detail, never black.
  // (The sun's strength is the one the stadium's light was baked with. scripts/pictune.mjs reads these boxes.)
  const sunLight = createSun(SUN_DIRECTION, QUERY.get('suncol') ? '#' + QUERY.get('suncol') : '#fff5e4', queryNumber('sun', 3.1));
  const sunShadow = sunLight.shadow as PitchSunShadow;
  scene.add(sunLight);
  const sun = sunLight as unknown as THREE.DirectionalLight;
  (sun as { target: THREE.Object3D }).target = new THREE.Object3D();
  scene.environmentIntensity = queryNumber('env', 1.0);

  // the stadium's own shadow on the pitch: drawn once when the stadium arrives, read by the pitch's materials
  const sunMask = createSunMask(SUN_DIRECTION);
  sunMask.uniforms.uSunShade.value = queryNumber('shade', 0.9);
  sunMask.uniforms.uSkyShade.value = queryNumber('skyshade', 0.2);

  // ---- the pitch ----
  const parts = buildArenaParts();
  const grassTex = loadGrassTextures('./pitch/');
  const occluders = createOccluders();
  const grassMat = createGrassMaterial(grassTex, occluders);
  sunMask.apply(grassMat);
  const grass = new THREE.Mesh(parts.grass, grassMat);
  grass.name = 'pitch-grass';
  grass.receiveShadow = true;
  scene.add(grass);

  const trim = createTrimMaterials();
  sunMask.apply(trim.board);
  sunMask.apply(trim.trim);
  const board = new THREE.Mesh(parts.board, trim.board);
  board.name = 'pitch-board';
  board.receiveShadow = true;
  const teamTrim = new THREE.Mesh(parts.trim, trim.trim);
  teamTrim.name = 'pitch-trim';
  teamTrim.receiveShadow = true;
  teamTrim.castShadow = true; // the goals' steelwork shades the goal floor
  const lightStrip = new THREE.Mesh(parts.light, trim.light);
  lightStrip.name = 'pitch-light';
  // the plate under the walls: unlit, and of no weight (a few hundred triangles that the turf and the metal hide)
  const under = new THREE.Mesh(parts.under, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  under.name = 'pitch-under';
  scene.add(board, teamTrim, lightStrip, under);

  const shell = createShellMaterials();
  setShellSun(shell, SUN_DIRECTION);
  const shellMeshes: [THREE.BufferGeometry, THREE.Material, string, number][] = [
    [parts.net, shell.net, 'pitch-net', 4],
    [parts.glass, shell.wall, 'pitch-glass', 5],
    [parts.cove, shell.cove, 'pitch-cove', 5],
    [parts.ceiling, shell.ceiling, 'pitch-ceiling', 5],
  ];
  for (const [g, m, name, order] of shellMeshes) {
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.renderOrder = order;
    scene.add(mesh);
  }

  // ---- sky, ambient light, and the stadium when there is one ----
  const sky = setupSky(renderer, scene, './stadium/', (t) => setShellSky(shell, t), SUN_DIRECTION);
  const stadium = params.has('nostadium')
    ? Promise.resolve(null)
    : loadStadium('./stadium/stadium.glb').then((s) => {
      if (!s) return null;
      scene.add(s.root);
      scene.remove(sky.ground);
      sunMask.bake(renderer, s.root, STADIUM_NO_SHADOW, STADIUM_THIN_SHADOW);
      return s.root;
    });

  // ---- ball ----
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(BALL.radius * SIM_TO_M, 48, 32),
    new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.45, metalness: 0.1 }),
  );
  ball.castShadow = true;
  sunMask.apply(ball.material as THREE.Material); // the ball dims under the roof like the turf it is on
  scene.add(ball);
  // the ring on the ground under the ball
  const ballShadow = new THREE.Mesh(
    new THREE.RingGeometry(BALL.radius * SIM_TO_M * 0.86, BALL.radius * SIM_TO_M * 1.0, 48),
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.75, depthWrite: false }),
  );
  ballShadow.rotation.x = -Math.PI / 2;
  ballShadow.renderOrder = 3;
  scene.add(ballShadow);

  // ---- boost pads ----
  // drawn by the effects add-on (render/fx/pads.ts); this list stays for older code that walks it
  const pads: THREE.Group[] = [];

  // ---- quality ----
  let pixelRatioCap = settings.video.pixelRatioCap;
  let resolutionScale = settings.video.resolutionScale ?? 1;
  let autoScale = 1;
  const resize = (): void => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    // a tier draws at most so many pixels, whatever the screen's density (a sharp laptop screen at 2x is 4K)
    const budget = Math.sqrt(TIERS[quality].pixels / Math.max(1, w * h));
    const ratio = Math.min(window.devicePixelRatio || 1, pixelRatioCap, TIERS[quality].pixelRatio, budget) * resolutionScale * autoScale;
    renderer.setPixelRatio(Math.max(0.35, ratio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const applyQuality = (): void => {
    const t = TIERS[quality];
    sunShadow.mapSize.set(t.shadow, t.shadow);
    sunShadow.radius = t.shadowRadius;
    const an = Math.min(maxAniso, t.anisotropy);
    for (const tex of [grassTex.albedo, grassTex.normal, grassTex.orh, trim.boardMap]) {
      if (tex.anisotropy !== an) {
        tex.anisotropy = an;
        tex.needsUpdate = true;
      }
    }
    setGrassDetail(grassMat, t.detail);
    setShellDetail(shell, t.detail);
    setCrowdDetail(t.detail);
    setStadiumDetail(quality);
    resize();
  };
  const setQuality = (q: Quality): void => {
    if (q === quality) return;
    quality = q;
    bundle.quality = q;
    applyQuality();
  };
  const setAutoScale = (s: number): void => {
    const k = Math.min(1, Math.max(0.5, s));
    if (Math.abs(k - autoScale) < 1e-3) return;
    autoScale = k;
    resize();
  };
  type Video = { quality?: Quality | 'auto'; pixelRatioCap?: number; resolutionScale?: number };
  const applyVideo = (v: Video): void => {
    if (!lockQuality && v.quality) {
      const auto = v.quality === 'auto';
      if (auto !== bundle.auto) {
        bundle.auto = auto;
        if (!auto) setAutoScale(1);
      }
    }
    const cap = v.pixelRatioCap ?? pixelRatioCap;
    const scale = Math.min(1, Math.max(0.25, v.resolutionScale ?? resolutionScale));
    if (cap !== pixelRatioCap || scale !== resolutionScale) {
      pixelRatioCap = cap;
      resolutionScale = scale;
      resize();
    }
    if (!lockQuality && v.quality && v.quality !== 'auto' && v.quality !== quality && v.quality in TIERS) setQuality(v.quality as Quality);
  };
  // whether the finishing pass (render/post.ts) is there to add contact shade on the 'medium' and 'high' tiers
  const passShade = !params.has('nobloom') && !params.has('noao') && !params.has('nopost');
  // follow the player's settings without the game loop having to know about it
  type LiveCar = { config: { hitboxSize: number[]; hitboxOffset: number[] }; isDemoed: boolean };
  type LiveGame = { settings?: { video?: Video }; visuals?: { root: THREE.Object3D }[]; world?: { cars: LiveCar[]; ballGone: boolean } };
  scene.onBeforeRender = (): void => {
    const g = (window as unknown as { __game?: LiveGame }).__game;
    if (!g) return;
    if (g.settings?.video) applyVideo(g.settings.video);
    // where the cars and the ball are, for the dark patch under them on the turf. When the finishing pass adds its
    // own contact shade, a car's patch is drawn in to under its body: the two together, on top of the car's
    // shadow, made a black blob round it.
    const inset = passShade && quality !== 'low' ? 0.2 : 0;
    let n = 0;
    const cars = g.world?.cars, vis = g.visuals;
    if (cars && vis) {
      for (let i = 0; i < cars.length && i < vis.length && n < MAX_OCCLUDERS - 1; i++) {
        if (cars[i].isDemoed) continue;
        const r = vis[i].root, c = cars[i].config;
        occluders.pos[n].set(r.position.x, r.position.y, r.position.z, 1);
        occluders.quat[n].set(r.quaternion.x, r.quaternion.y, r.quaternion.z, r.quaternion.w);
        occluders.size[n].set(Math.max(0.05, c.hitboxSize[0] * 0.005 * 0.94 - inset), Math.max(0.05, c.hitboxSize[1] * 0.005 * 0.9 - inset), c.hitboxOffset[0] * 0.01, CAR_REST_HEIGHT);
        n++;
      }
    }
    if (ball.visible && !g.world?.ballGone) {
      occluders.pos[n].set(ball.position.x, ball.position.y, ball.position.z, 2);
      occluders.size[n].set(BALL.radius * SIM_TO_M * ball.scale.x, 0, 0, 0);
      n++;
    }
    for (; n < MAX_OCCLUDERS; n++) occluders.pos[n].w = 0;
  };

  const captureArenaEnv = (hide: THREE.Object3D[]): THREE.Texture | null => {
    try {
      const hidden = [ball, ballShadow, ...pads, ...hide].filter((o) => o.visible);
      for (const o of hidden) o.visible = false;
      // small on purpose: paint should carry broad, soft reflections of the stands and lights, not a mottled picture of the crowd
      const target = new THREE.WebGLCubeRenderTarget(Number(new URLSearchParams(location.search).get('envsize')) || 32, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter });
      const cube = new THREE.CubeCamera(0.5, 1400, target);
      cube.position.set(0, 1.5, 0);
      const before = renderer.info.autoReset;
      cube.update(renderer, scene);
      renderer.info.autoReset = before;
      for (const o of hidden) o.visible = true;
      const pmrem = new THREE.PMREMGenerator(renderer);
      const env = pmrem.fromCubemap(target.texture).texture;
      pmrem.dispose();
      target.dispose();
      bundle.arenaEnv?.dispose();
      bundle.arenaEnv = env;
      return env;
    } catch (e) {
      console.warn('arena reflections not captured', e);
      return null;
    }
  };

  const captureArenaEnvAsync = async (hide: THREE.Object3D[]): Promise<THREE.Texture | null> => {
    const hidden = [ball, ballShadow, ...pads, ...hide].filter((o) => o.visible);
    try {
      for (const o of hidden) o.visible = false;
      const target = new THREE.WebGLCubeRenderTarget(Number(new URLSearchParams(location.search).get('envsize')) || 32, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter });
      const cube = new THREE.CubeCamera(0.5, 1400, target);
      cube.position.set(0, 1.5, 0);
      cube.coordinateSystem = renderer.coordinateSystem; // (as CubeCamera.update does)
      cube.updateCoordinateSystem();
      cube.updateMatrixWorld(true);
      const cams = cube.children as THREE.PerspectiveCamera[];
      const prev = renderer.getRenderTarget();
      for (let i = 0; i < 6; i++) {
        renderer.setRenderTarget(target, i);
        renderer.render(scene, cams[i]);
        renderer.setRenderTarget(prev);
        await new Promise((r) => requestAnimationFrame(r));
      }
      for (const o of hidden) o.visible = true;
      const pmrem = new THREE.PMREMGenerator(renderer);
      await linkPmrem(renderer, pmrem, target.texture);
      const env = pmrem.fromCubemap(target.texture).texture;
      pmrem.dispose();
      target.dispose();
      bundle.arenaEnv?.dispose();
      bundle.arenaEnv = env;
      return env;
    } catch (e) {
      for (const o of hidden) o.visible = true;
      console.warn('arena reflections not captured', e);
      return null;
    }
  };

  const bundle: SceneBundle = {
    renderer, scene, camera, ball, ballShadow, pads, sun, resize,
    sunLight, shell, sunMask, quality, setQuality, applyVideo, stadium, arenaEnv: null, captureArenaEnv, captureArenaEnvAsync, auto: autoWanted, setAutoScale,
    ready: Promise.all([sky.ready, stadium, grassTex.ready]).then(() => undefined),
  };
  applyQuality();
  return bundle;
}

// A stand-in car until the real models are loaded: body box, cabin, four wheels.
export function makePlaceholderCar(color: string, size: [number, number, number], offset: [number, number, number], wheels: { r: number; x: number; y: number; z: number }[]): {
  root: THREE.Group; wheels: THREE.Object3D[]; frontWheels: THREE.Object3D[]; body: THREE.Object3D;
} {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const [L, W, Hh] = size.map((s) => s * 0.01);
  const [ox, , oz] = offset.map((s) => s * 0.01);
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.55 });
  const lower = new THREE.Mesh(new THREE.BoxGeometry(W, Hh * 0.62, L), paint);
  lower.position.set(0, oz - Hh * 0.19, ox);
  lower.castShadow = true;
  body.add(lower);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, Hh * 0.45, L * 0.5), new THREE.MeshStandardMaterial({ color: '#15191f', roughness: 0.15, metalness: 0.7 }));
  cabin.position.set(0, oz + Hh * 0.28, ox - L * 0.06);
  cabin.castShadow = true;
  body.add(cabin);
  const tyre = new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.8 });
  const out: THREE.Object3D[] = [];
  const fronts: THREE.Object3D[] = [];
  for (let i = 0; i < wheels.length; i++) {
    const w = wheels[i];
    const steer = new THREE.Group();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(w.r * 0.01, w.r * 0.01, 0.2, 20), tyre);
    m.rotation.z = Math.PI / 2;
    m.castShadow = true;
    const spin = new THREE.Group();
    spin.add(m);
    const hub = new THREE.Mesh(new THREE.BoxGeometry(0.21, w.r * 0.012, w.r * 0.004), new THREE.MeshStandardMaterial({ color: '#b8bcc4', metalness: 0.8, roughness: 0.3 }));
    spin.add(hub);
    steer.add(spin);
    root.add(steer);
    out.push(spin);
    if (i < 2) fronts.push(steer);
    steer.userData.spin = spin;
    steer.userData.base = new THREE.Vector3(-w.y * 0.01, w.z * 0.01, w.x * 0.01);
    steer.position.copy(steer.userData.base);
  }
  return { root, wheels: root.children.filter((c) => c !== body), frontWheels: fronts, body };
}
