// Loads the car models and fits them to the simulation's car.
// Model files: forward = +Z, up = +Y, origin on the ground at the footprint centre, about 4.2 m long,
// with nodes `body`, `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr` and paint materials named `paint*`.
//
// A wheel node may carry a `<wheel>_caliper` mesh beside its `<wheel>_mesh`: it steers and rides with the wheel but does
// not spin (see make()).
//
// Materials are finished here by NAME, so every car file gets the same treatment:
//   paint, paint.NNN, paint_*   the team colour, a shade deeper, under a glossy clear coat that mirrors the STUDIO below
//   paint_dark*                 a dark graphite shade of the team colour (second tone), same lacquer
//   lens*                       clear lamp covers: a thin reflective film over the lamp's insides (STUDIO reflections)
//   rim*, chrome*               polished alloy: fully metal, fairly smooth, STUDIO reflections
//   glass* (see-through, dark)  tinted glass: reflective (STUDIO), drawn from both sides; pale clear glass is left as it is
//   light*, hub_light*          white lamp emitters: bright enough for the bloom pass to pick up
//   tail_light*                 red lamp lenses: as bright as a red can be and still read as red
//   *_glow                      thin lamp filaments, bright enough to bloom whatever their colour
//   thruster*                   the lens inside each boost port: a soft warm glow, well under the lamps'
//   everything else             as the file has it

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { Car } from '../sim/car.ts';
import { CM } from '../sim/consts.ts';
import { World } from '../sim/world.ts';
import { liveTier } from '../game/settings.ts';
import { shadowCascade } from './pitch/sun.ts';

export const CAR_SLUGS = ['box-hatch', 'cartoon-sports', 'rally-hatch', 'cartoon-suv', 'toon-muscle', 'offroad', 'wedge'] as const;
// the cars in the Garage, in this order (the original game offered only the Hatch, the first one: the computer's cars
// always use it). Take one out of this list and it leaves the Garage.
export const PLAYABLE_CARS: readonly string[] = ['box-hatch', 'cartoon-sports', 'rally-hatch', 'cartoon-suv', 'toon-muscle', 'offroad', 'wedge'];
// Bodies built for this game at its own scale (1 cm = 0.01 m) with the origin on the ground under the simulation's car
// origin: they are placed as they are, so their axles, nose and tail land where they were modelled.
const EXACT = new Set<string>(['box-hatch', 'wedge']);
export type CarSlug = (typeof CAR_SLUGS)[number];
export const TEAM_PAINT = ['#1f6dff', '#ff7a12'];

type Template = { scene: THREE.Group; length: number; width: number; height: number };

const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const PAINT_METAL = Number(q.get('pmetal') ?? 0.12);
const PAINT_ROUGH = Number(q.get('prough') ?? 0.5);
const COAT_ROUGH = Number(q.get('ccrough') ?? 0.06);
const DEEP = Number(q.get('pdeep') ?? 0.5);
const CAR_FILE = q.get('carfile');

const isPaint = (n: string): boolean => n === 'paint' || n.startsWith('paint.') || n.startsWith('paint_');
const isDarkPaint = (n: string): boolean => n.startsWith('paint_dark');
const isEmitter = (n: string): boolean => n.startsWith('light') || n.startsWith('tail_light') || n.startsWith('hub_light');
// the second tone: mostly graphite, with enough of the team colour left in it to belong to the car
const GRAPHITE = new THREE.Color('#0b0d11');
const darkShade = (paint: THREE.ColorRepresentation, out: THREE.Color): THREE.Color => out.set(paint).lerp(GRAPHITE, 0.93);
// The body colour: the team colour at full saturation (the picture's grade takes a quarter of it away again), a shade
// deeper for cool colours. Warm colours are not darkened: a darker orange is brown.
const HSL = { h: 0, s: 0, l: 0 };
const deepShade = (paint: THREE.ColorRepresentation, out: THREE.Color): THREE.Color => {
  out.set(paint).getHSL(HSL);
  const warm = Math.max(0, Math.cos((HSL.h - 0.075) * Math.PI * 2)); // 1 at orange, 0 from green round to violet
  return out.setHSL(HSL.h + 0.012 * warm, Math.min(1, HSL.s * 1.05), HSL.l * (DEEP + (0.9 - DEEP) * warm));
};
// Lamp emitters must sit clearly above sunlit white for the bloom threshold; everything else stays at or below 1.
const EMITTER_INTENSITY = 3;
// A red that bright tone-maps to pink, so red lenses stay just above 1 and read as red; the glow comes from thin
// filaments named *_glow, which are driven hard enough for their luminance to pass the bloom threshold.
const TAIL_INTENSITY = 0.9;
const GLOW_INTENSITY = 4.2;
const THRUSTER_INTENSITY = 0.85;
const WHITE_HOT = new THREE.Color(1, 0.86, 1); // the boost holes' lenses while boosting (setHoles)

// Crisp reflections without the stadium's mottle. The stadium picture the cars reflect is tiny on purpose (sharper,
// the crowd shows on blue paint as orange speckle), so a lacquer reflecting it is a soft blur. Paint's clear coat, the
// glass, chrome and the alloy rims reflect a "studio" instead: a sharp-edged world drawn in the shader from the
// reflected direction (the dark stands with a crisp skyline above them, a bright band of sky over that, a ring of
// floodlight panels under the roof, a darker roof and ground), coloured by a heavily blurred sample of the stadium
// picture, so orange stands still warm the paint and the sky still cools it. Edges are softened by how fast the
// reflected direction changes across the pixel (no shimmer on small curved parts) and by the surface's roughness.
const STUDIO = /* glsl */ `
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
float carStep( float a, float x, float w ) { return smoothstep( a - w, a + w, x ); }
float carStudio( vec3 r, float w ) {
  const float lo = CAR_STUDIO_LOW;
  float e = r.y;
  float az = atan( r.z, r.x );
  // the skyline's waves stay broad: the body's curved panels and glass sweep the reflected azimuth fast, and a fine
  // ripple there turns into a sawtooth edge
  float line = CAR_STUDIO_LINE + 0.02 * sin( az * 3.0 + 0.6 ) + 0.005 * sin( az * 7.0 );
  float v = mix( lo, 1.0, carStep( line, e, w ) );                       // stands below, sky above
  v *= mix( 1.25, 0.8, carStep( 0.5, e, 0.18 + w ) );                      // bright low sky, a little dimmer overhead
  float band = carStep( 0.6, e, w ) * ( 1.0 - carStep( 0.655, e, w ) );    // floodlights round the roof's edge
  v += 2.6 * band * carStep( 0.55, cos( az * 9.0 ), 0.12 + w * 6.0 );
  v *= mix( 0.45, 1.0, carStep( -0.02, e, w ) );                           // the pitch
  return v;
}
vec3 carStudioRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
  vec3 r = normalize( transformDirectionByInverseViewMatrix( reflect( - viewDir, normal ), viewMatrix ) );
  // colour from the stadium in that direction, brightness from the studio, at the level of the light overhead
  vec3 tint = textureCubeUV( envMap, envMapRotation * r, max( roughness, 0.55 ) ).rgb;
  float level = dot( textureCubeUV( envMap, envMapRotation * vec3( 0.0, 1.0, 0.0 ), 1.0 ).rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 hue = mix( vec3( 1.0 ), tint / max( dot( tint, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-4 ), CAR_STUDIO_HUE );
  float w = clamp( length( fwidth( r ) ) * 0.8, 0.002, 0.25 ) + roughness * 0.3;
  vec3 sharp = hue * ( level * carStudio( r, w ) * CAR_STUDIO_GAIN );
  // rough surfaces go back to the plain picture
  return mix( sharp, textureCubeUV( envMap, envMapRotation * r, roughness ).rgb, smoothstep( 0.35, 0.7, roughness ) ) * envMapIntensity;
}
#endif
`;
const STUDIO_GAIN: Record<string, number> = { coat: Number(q.get('sgain') ?? 2.0), base: Number(q.get('bgain') ?? 1.5) };
const STUDIO_HUE = Number(q.get('shue') ?? 0.7);
const COAT_SHADE = Number(q.get('cshade') ?? 0.6);
const STUDIO_LINE = Number(q.get('sline') ?? 0.13);
const COAT_F0 = Number(q.get('ccf0') ?? 0.1);
const STUDIO_LOW: Record<string, number> = { coat: Number(q.get('slow') ?? 0.25), base: Number(q.get('blow') ?? 0.4) };
// kind 'coat': the clear coat reflects the studio; 'base': the surface itself does (glass, chrome, rims)
function studio(mat: THREE.Material, kind: 'coat' | 'base'): void {
  mat.onBeforeCompile = (shader): void => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <envmap_physical_pars_fragment>', `#include <envmap_physical_pars_fragment>
#define CAR_STUDIO_GAIN ${STUDIO_GAIN[kind].toFixed(3)}
#define CAR_STUDIO_LOW ${STUDIO_LOW[kind].toFixed(3)}
#define CAR_STUDIO_LINE ${STUDIO_LINE.toFixed(3)}
#define CAR_STUDIO_HUE ${STUDIO_HUE.toFixed(3)}
#define CAR_COAT_SHADE 1.0
${STUDIO}`)
      .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace(
        kind === 'coat'
          ? 'clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );'
          : 'vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
        kind === 'coat'
          ? 'clearcoatRadiance += carStudioRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) * CAR_COAT_SHADE;'
          : 'vec3 iblRadiance = carStudioRadiance( geometryViewDir, geometryNormal, material.roughness );',
      ));
    // a lacquer reflects a little more than plain clear plastic: it is what makes the paint read as deep and glossy
    if (kind === 'coat') shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', THREE.ShaderChunk.lights_physical_fragment.replace('material.clearcoatF0 = vec3( 0.04 );', `material.clearcoatF0 = vec3( ${COAT_F0.toFixed(3)} );`));
  };
  mat.customProgramCacheKey = (): string => 'carstudio-' + kind;
}
// Under the stadium roof the clear coat mirrors the roof, not the sky: when the roof-shade mask is in the shader
// (render/pitch/sunmask.ts declares smSun), the studio's reflection dims with the sun there, or the paint goes milky in
// the shade (its colour, lit by the sky alone, drops far more than the reflection would).
function shadeCoat(mat: THREE.Material): void {
  const inner = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer): void => {
    inner.call(mat, shader, renderer);
    if (shader.fragmentShader.includes('float smSun')) {
      shader.fragmentShader = shader.fragmentShader.replace('#define CAR_COAT_SHADE 1.0', `#define CAR_COAT_SHADE mix( 1.0, smSun, ${COAT_SHADE.toFixed(3)} )`);
    }
  };
}
const studioKind = (m: THREE.Material): 'coat' | 'base' | null => {
  if ((m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial && (m as THREE.MeshPhysicalMaterial).clearcoat > 0) return 'coat';
  const n = m.name;
  if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial && (n.startsWith('glass') || n.startsWith('lens') || n.startsWith('rim') || n.startsWith('chrome'))) return 'base';
  return null;
};

// One finished material for each material in a car file (done once per file, then cloned per car).
function finish(mat: THREE.Material, low: boolean): THREE.Material {
  const sm = mat as THREE.MeshStandardMaterial;
  if (!sm.isMeshStandardMaterial) return mat;
  const name = mat.name;
  if (isPaint(name)) {
    // A base coat with a little metal in it so reflections take the team colour (more than this dulls orange), under a
    // smooth clear coat. The coat mirrors the STUDIO (crisp skyline and lights, coloured by the stadium) rather than the
    // stadium picture itself, so reflections are sharp without showing the crowd as speckle. Query flags for tuning:
    // ?prough ?pmetal ?ccrough ?ccf0 ?pdeep ?sgain ?slow ?sline ?shue ?cshade ?bgain ?blow.
    // The sky's fill is turned up for paint alone: under the stadium roof nearly all the sun is gone, and a team colour
    // lit only by a dim blue sky goes dull (orange turns to rust) unless it keeps more of that fill than its surroundings.
    sm.metalness = Math.max(sm.metalness, PAINT_METAL);
    sm.roughness = PAINT_ROUGH;
    sm.envMapIntensity = 1.15;
    if (low) {
      sm.roughness = 0.4; // no clear coat on the low tier: one cheaper, slightly glossier layer
      return sm;
    }
    let pm = sm as THREE.MeshPhysicalMaterial;
    if (!pm.isMeshPhysicalMaterial) {
      pm = new THREE.MeshPhysicalMaterial();
      THREE.MeshStandardMaterial.prototype.copy.call(pm, sm);
    }
    pm.clearcoat = 1;
    pm.clearcoatRoughness = COAT_ROUGH;
    return pm;
  }
  if (name.startsWith('glass') && sm.transparent && sm.color.r + sm.color.g + sm.color.b < 0.6) {
    sm.roughness = Math.min(sm.roughness, 0.06);
    sm.envMapIntensity = 1.6;
    sm.side = THREE.DoubleSide; // the far windows are seen through the near ones
    sm.depthWrite = false;
    return sm;
  }
  if (name.startsWith('lens') && sm.transparent) {
    sm.envMapIntensity = 1.4;
    sm.depthWrite = false;
    return sm;
  }
  if (name.startsWith('rim') || name.startsWith('chrome')) {
    // polished alloy: sharp reflections of the studio (see STUDIO)
    sm.metalness = 1;
    sm.roughness = Math.min(sm.roughness, 0.34);
    return sm;
  }
  if (name.startsWith('thruster')) {
    sm.emissiveIntensity = THRUSTER_INTENSITY;
    return sm;
  }
  if (isEmitter(name)) {
    if (sm.emissive.r + sm.emissive.g + sm.emissive.b < 0.01) sm.emissive.copy(sm.color);
    sm.emissiveIntensity = name.endsWith('_glow') ? GLOW_INTENSITY : name.startsWith('tail_light') ? TAIL_INTENSITY : EMITTER_INTENSITY;
    return sm;
  }
  return sm;
}

// ---- the sun's shadow ----
// A car is some twenty meshes, and each one casting its own shadow cost a draw call in each of the sun's two shadow
// maps. Instead, the parts under each node that moves on its own (the body, each wheel: they steer, spin and ride the
// suspension apart) are merged into one positions-only caster, the only thing of the car that casts. Casters are never
// drawn in the picture itself: three culls with intersectsFrustum for the picture and for every shadow map alike, and a
// caster answers only the sun's maps. (Not frustumCulled = false, then: that would draw it everywhere.)
// The caster draws both faces, as every part of a body does (see load()); the few one-sided parts (the lamp covers)
// lie inside the body's outline as the sun sees it, so the shadow is the same.
const CASTER_MATERIAL = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false, depthWrite: false });
CASTER_MATERIAL.name = 'car-shadow';
class ShadowCaster extends THREE.Mesh {
  override intersectsFrustum(frustum: THREE.Frustum | THREE.FrustumArray): boolean {
    return shadowCascade(frustum) >= 0 && super.intersectsFrustum(frustum);
  }
}
// a part three would draw into the shadow with its plain depth material, whole, so it can go into a merged caster
const plainCaster = (o: THREE.Object3D): o is THREE.Mesh => {
  const m = o as THREE.Mesh;
  if (!m.isMesh || !m.castShadow || !m.visible || m.children.length || (m as THREE.SkinnedMesh).isSkinnedMesh || (m as THREE.InstancedMesh).isInstancedMesh) return false;
  if (o.name.endsWith('_caliper') || Array.isArray(m.material) || !m.material.visible) return false; // calipers never cast (see make())
  const mat = m.material as THREE.MeshStandardMaterial;
  if (mat.alphaTest > 0 || mat.alphaToCoverage || mat.displacementMap || mat.clippingPlanes?.length) return false;
  const g = m.geometry;
  return !!g.attributes.position && !Object.keys(g.morphAttributes).length && g.drawRange.start === 0 && g.drawRange.count === Infinity;
};
const IDENTITY = new THREE.Matrix4();
type Positions = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
const rawOf = (a: Positions): { array: THREE.TypedArray; stride: number; offset: number } => {
  const il = a as THREE.InterleavedBufferAttribute;
  return il.isInterleavedBufferAttribute ? { array: il.data.array, stride: il.data.stride, offset: il.offset } : { array: a.array as THREE.TypedArray, stride: a.itemSize, offset: 0 };
};
// The caster keeps the parts' points as they are stored (the car files hold them as 16-bit numbers, padded to four), so
// it is drawn from exactly the same points, and measuring a wheel with it (make()) gives the same size. Parts stored
// differently, or placed apart under their node, are merged as plain floats.
function mergePositions(parts: THREE.Mesh[]): THREE.BufferGeometry {
  const first = parts[0].geometry.attributes.position as Positions;
  let verts = 0, ids = 0;
  for (const p of parts) {
    p.updateMatrix();
    const n = p.geometry.attributes.position.count;
    verts += n;
    ids += p.geometry.index ? p.geometry.index.count : n;
  }
  const same = parts.every((p) => {
    const a = p.geometry.attributes.position as Positions;
    return a.itemSize === 3 && a.normalized === first.normalized && rawOf(a).array.constructor === rawOf(first).array.constructor && p.matrix.equals(IDENTITY);
  });
  const stride = same && rawOf(first).stride === 4 ? 4 : 3;
  const Ctor = (same ? rawOf(first).array.constructor : Float32Array) as new (n: number) => THREE.TypedArray;
  const pos = new Ctor(verts * stride);
  const index = verts > 65535 ? new Uint32Array(ids) : new Uint16Array(ids);
  const v = new THREE.Vector3();
  let vo = 0, io = 0;
  for (const p of parts) {
    const a = p.geometry.attributes.position as Positions;
    if (same) {
      const { array, stride: s, offset } = rawOf(a);
      for (let i = 0; i < a.count; i++) for (let k = 0; k < 3; k++) pos[(vo + i) * stride + k] = array[i * s + offset + k];
    } else {
      for (let i = 0; i < a.count; i++) v.fromBufferAttribute(a, i).applyMatrix4(p.matrix).toArray(pos, (vo + i) * 3);
    }
    const ix = p.geometry.index;
    const n = ix ? ix.count : a.count;
    for (let i = 0; i < n; i++) index[io + i] = vo + (ix ? ix.getX(i) : i);
    io += n;
    vo += a.count;
  }
  const normalized = same && first.normalized;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', stride === 4
    ? new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(pos, 4), 3, 0, normalized)
    : new THREE.BufferAttribute(pos, 3, normalized));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeBoundingSphere();
  return geo;
}
function addShadowCasters(root: THREE.Object3D): void {
  const sets: { parent: THREE.Object3D; parts: THREE.Mesh[] }[] = [];
  root.traverse((o) => {
    const parts = o.children.filter(plainCaster);
    if (parts.length > 1) sets.push({ parent: o, parts });
  });
  for (const { parent, parts } of sets) {
    const caster = new ShadowCaster(mergePositions(parts), CASTER_MATERIAL);
    caster.name = parent.name + '_shadow';
    caster.castShadow = true;
    caster.receiveShadow = false;
    caster.userData.shadowCaster = true;
    parent.add(caster);
    for (const p of parts) p.castShadow = false;
  }
}

// A see-through material drawn from both sides is drawn by three in two passes, back faces then front, flipping the
// material's side and marking it changed each time, so its shader program is looked up twice a frame. The same two
// passes, kept apart: two materials, back and front, over the same triangles (two groups, back first, drawn one
// straight after the other as they share their place in the sort).
function splitTwoSided(root: THREE.Object3D): void {
  const split = new Map<THREE.Material, THREE.Material[]>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const mat = m.material;
    if (!mat.transparent || mat.side !== THREE.DoubleSide || mat.forceSinglePass) return;
    let pair = split.get(mat);
    if (!pair) {
      const back = mat.clone(), front = mat.clone();
      back.side = THREE.BackSide;
      front.side = THREE.FrontSide;
      split.set(mat, pair = [back, front]);
    }
    const g = m.geometry;
    const n = g.index ? g.index.count : g.attributes.position.count;
    g.clearGroups();
    g.addGroup(0, n, 0);
    g.addGroup(0, n, 1);
    m.material = pair;
  });
}

export class CarLibrary {
  private templates = new Map<string, Template>();
  // light copies of the exact bodies (cars/<slug>-lod.glb: same nodes and materials, about half the triangles), for
  // the cars other than the player's: make(..., lod = true)
  private lods = new Map<string, Template>();
  private restLength: number[] | null = null;

  async load(slugs: readonly string[] = CAR_SLUGS): Promise<void> {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    // the tier at load time decides how rich the paint is (?q= pins it, as in the scene)
    const asked = new URLSearchParams(location.search).get('q');
    const low = (asked === 'low' || asked === 'medium' || asked === 'high' ? asked : liveTier.value) === 'low';
    const read = async (file: string): Promise<Template> => {
      const gltf = await loader.loadAsync(`./cars/${file}.glb`);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const size = box.getSize(new THREE.Vector3());
      const done = new Map<THREE.Material, THREE.Material>();
      const one = (mat: THREE.Material): THREE.Material => {
        let f = done.get(mat);
        if (!f) {
          f = finish(mat, low);
          // bodies are drawn from both sides (the cabin is seen through the glass); see-through materials stay as set
          if (!f.transparent) f.side = THREE.DoubleSide;
          done.set(mat, f);
        }
        return f;
      };
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
          m.receiveShadow = false;
          m.material = Array.isArray(m.material) ? m.material.map(one) : one(m.material);
        }
      });
      addShadowCasters(gltf.scene);
      splitTwoSided(gltf.scene);
      return { scene: gltf.scene, length: size.z, width: size.x, height: size.y };
    };
    await Promise.all(slugs.map(async (slug) => {
      try {
        // ?carfile=<name> loads cars/<name>.glb in place of the default body (for looking at a model being built)
        const file = slug === CAR_SLUGS[0] && CAR_FILE && /^[\w-]+$/.test(CAR_FILE) ? CAR_FILE : slug;
        this.templates.set(slug, await read(file));
      } catch (e) {
        console.warn('car model failed to load:', slug, e);
      }
      if (EXACT.has(slug)) {
        try {
          this.lods.set(slug, await read(`${slug}-lod`));
        } catch {
          // no light copy: everyone gets the full body
        }
      }
    }));
  }

  has(slug: string): boolean {
    return this.templates.has(slug);
  }
  get loaded(): string[] {
    // in the listed order, whatever order the files arrived in
    const known = CAR_SLUGS.filter((s) => this.templates.has(s)) as string[];
    return [...known, ...[...this.templates.keys()].filter((k) => !known.includes(k))];
  }

  // Suspension length of each wheel with the car standing still (simulation units).
  private rest(car: Car): number[] {
    if (!this.restLength) {
      const w = new World();
      const c = w.addCar(0, car.config);
      c.place(0, 0, 17, 0);
      w.ballGone = true;
      for (let i = 0; i < 240; i++) w.step();
      this.restLength = c.wheels.map((x) => x.suspensionLength);
      this.restHeight = c.body.pos.z;
    }
    return this.restLength;
  }
  private restHeight = 17 * CM;

  make(car: Car, slug: string, paint: string, prepare?: (mat: THREE.Material) => void, lod = false): { root: THREE.Group; body: THREE.Object3D; steer: THREE.Object3D[] } | null {
    const t = (lod && !CAR_FILE ? this.lods.get(slug) : undefined) ?? this.templates.get(slug);
    if (!t) return null;
    const rest = this.rest(car);
    const cfg = car.config;
    const root = new THREE.Group();
    const model = t.scene.clone(true);
    // own materials, so paint can differ per car
    const mats = new Map<THREE.Material, THREE.Material>();
    const painted: THREE.MeshStandardMaterial[] = [];
    const tint = (colour: THREE.ColorRepresentation): void => {
      for (const p of painted) {
        if (isDarkPaint(p.name)) darkShade(colour, p.color);
        else deepShade(colour, p.color);
      }
    };
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.shadowCaster) return; // casters share one material, never drawn
      const swap = (mat: THREE.Material): THREE.Material => {
        let c = mats.get(mat);
        if (!c) {
          c = mat.clone();
          if (isPaint(c.name)) painted.push(c as THREE.MeshStandardMaterial);
          const kind = studioKind(c);
          if (kind) studio(c, kind); // before `prepare`, which chains its own shader changes after these
          // lit materials dim under the stadium roof like the turf around them
          if (prepare && !(c as THREE.MeshBasicMaterial).isMeshBasicMaterial) prepare(c);
          if (kind === 'coat') shadeCoat(c);
          mats.set(mat, c);
        }
        return c;
      };
      m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
    });
    tint(paint);
    root.userData.setPaint = tint; // repaint a built car (used by capture scripts)
    // the boost holes' lenses: lit with the car's speed (and white-hot while boosting) by effects/fx/boost.ts
    const lenses: { m: THREE.MeshStandardMaterial; base: THREE.Color }[] = [];
    for (const c of mats.values()) {
      const sm = c as THREE.MeshStandardMaterial;
      if (sm.isMeshStandardMaterial && sm.name.startsWith('thruster')) lenses.push({ m: sm, base: sm.emissive.clone() });
    }
    const lit = new THREE.Color();
    root.userData.setHoles = (level: number, hot: number, r: number, g: number, b: number): void => {
      if (!lenses.length) return;
      lit.setRGB(r, g, b).lerp(WHITE_HOT, 0.85 * hot);
      for (const { m, base } of lenses) {
        m.emissive.copy(base).lerp(lit, Math.min(1, level * 1.4));
        m.emissiveIntensity = THRUSTER_INTENSITY + level * 5.5;
      }
    };
    root.userData.hasHoles = lenses.length > 0;
    // Fit the body over the box it collides with the way the reference's boxy hatch sits over the same box (measured
    // from the resting chase camera): a little longer than the box and set back over its tail, roof just under the
    // box's top, and narrower than the box. Wheels keep their shape; only the body is stretched to get there.
    const L = cfg.hitboxSize[0] * 0.01;
    const W = cfg.hitboxSize[1] * 0.01;
    const boxTop = this.restHeight * 0.5 + (cfg.hitboxOffset[2] + cfg.hitboxSize[2] / 2) * 0.01; // above the ground (m)
    const exact = EXACT.has(slug);
    const k = exact ? 1 : (L * 1.045) / t.length;
    const clamp = (v: number): number => Math.min(1.15, Math.max(0.9, v));
    const ax = exact ? 1 : clamp((W * 0.82) / (t.width * k));
    const ay = exact ? 1 : clamp((boxTop * 0.965) / (t.height * k));
    model.scale.set(k, k, k);
    const bodyNode = model.getObjectByName('body');
    if (bodyNode) {
      bodyNode.scale.set(bodyNode.scale.x * ax, bodyNode.scale.y * ay, bodyNode.scale.z);
      bodyNode.position.set(bodyNode.position.x * ax, bodyNode.position.y * ay, bodyNode.position.z);
    }
    // tyres on the ground when the car rests; the body's middle sits a hand behind the box's
    model.position.set(0, -this.restHeight * 0.5, exact ? 0 : (cfg.hitboxOffset[0] - cfg.hitboxSize[0] * 0.09) * 0.01);
    root.add(model);

    const names = ['wheel_fr', 'wheel_fl', 'wheel_rr', 'wheel_rl']; // simulation wheel order
    const steer: THREE.Object3D[] = [];
    for (let i = 0; i < 4; i++) {
      const node = model.getObjectByName(names[i]);
      if (!node) return null;
      node.rotation.order = 'YXZ';
      node.position.x *= ax; // the track follows the body's width
      const wb = new THREE.Box3().setFromObject(node);
      const radius = Math.max(0.01, (wb.max.y - wb.min.y) / 2);
      node.userData.base = node.position.clone();
      node.userData.rest = rest[i];
      node.userData.modelScaleY = k;
      node.userData.radius = radius; // metres, in root space
      node.userData.model = true;
      steer.push(node);
      // The brake caliper steers and rides with its wheel but must not spin with it: it hangs from a pivot under the
      // wheel node that is turned back by the wheel's spin just before it is drawn.
      const caliper = node.children.find((c) => c.name.endsWith('_caliper')) as THREE.Mesh | undefined;
      if (caliper) {
        const pivot = new THREE.Group();
        node.add(pivot);
        pivot.add(caliper);
        caliper.castShadow = false; // it sits inside the rim
        caliper.onBeforeRender = (): void => {
          pivot.rotation.x = -node.rotation.x;
          pivot.updateMatrix();
          pivot.matrixWorld.multiplyMatrices(node.matrixWorld, pivot.matrix);
          caliper.matrixWorld.multiplyMatrices(pivot.matrixWorld, caliper.matrix);
        };
      }
    }
    const body = model.getObjectByName('body') ?? model;
    return { root, body, steer };
  }
}
