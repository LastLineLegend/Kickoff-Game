// The sun and its shadows, fitted to this pitch.
//
// Two shadow maps side by side in one texture. The far one never moves: it is fitted once to the whole pitch
// (turned so its long side runs goal to goal), so far shadows cannot swim. The near one covers the first few
// metres in front of the camera at several times the detail; it is always the same size and only moves in
// whole texels, so its shadows do not shimmer while driving. The renderer blends from one to the other.

import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightShadow } from 'three/addons/lights/SunLightShadow.js';
import { ARENA_CM } from '../arenaMesh.ts';

const NEAR_RADIUS = 17; // metres: half the side of the near map's square
const SHADOW_NEAR = 0.5;

type Internals = {
  _cameras: THREE.OrthographicCamera[];
  _matrices: THREE.Matrix4[];
  _frustums: THREE.Frustum[];
  _cascadeData: THREE.Vector4[];
  _viewports: THREE.Vector4[];
  _updateMatrix(cam: THREE.Camera, m: THREE.Matrix4, f: THREE.Frustum, vp: THREE.Vector4): void;
};

const _orient = new THREE.Matrix4();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 0, 1);
const _zero = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _c = new THREE.Vector3();
const _fwd = new THREE.Vector3();

// Which shadow map each of the sun's frustums draws (0 near, 1 far). three culls with object.intersectsFrustum both for the
// picture and for every shadow map, so a mesh that answers only these frustums casts a shadow without being drawn
// (render/cars.ts: the cars' shadow casters).
const CASCADE_OF = new WeakMap<object, number>();
export const shadowCascade = (frustum: object): number => CASCADE_OF.get(frustum) ?? -1;

export class PitchSunShadow extends SunLightShadow {
  constructor() {
    super();
    (this as unknown as Internals)._frustums.forEach((f, i) => CASCADE_OF.set(f, i));
  }

  nearRadius = NEAR_RADIUS;
  biasMetres = 0.012;
  // how far the near map reaches, as view depth (set each frame from the field of view)
  nearDepth = 8.5;
  // things outside the pitch that cast onto it (the stadium's roof): the shadow depth is stretched to hold them
  casterBounds: THREE.Box3 | null = null;

  override updateMatrices(light: THREE.Light, viewCamera?: THREE.Camera): void {
    if (viewCamera === undefined) return;
    const self = this as unknown as Internals;
    const insetX = Math.min(0.25, (Math.ceil(this.radius) + 1) / this.mapSize.x);
    const insetY = Math.min(0.25, (Math.ceil(this.radius) + 1) / this.mapSize.y);
    for (let i = 0; i < 2; i++) self._viewports[i].set(i + insetX, insetY, 1 - 2 * insetX, 1 - 2 * insetY);
    const resX = this.mapSize.x * (1 - 2 * insetX);
    const resY = this.mapSize.y * (1 - 2 * insetY);

    // light space: z towards the sun, y along the pitch's length as the sun sees it
    _dir.setFromMatrixPosition(light.matrixWorld).negate().normalize();
    _orient.lookAt(_zero, _dir, _up);
    _orient.extractBasis(_x, _y, _z);

    // the whole playing volume in light space
    const { HX, HY, GD, H } = ARENA_CM;
    const ex = HX / 100 + 1.5, ez = (HY + GD) / 100 + 1.5, top = H / 100 + 1;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < 8; i++) {
      // depth has to hold everything that can cast, up to the roof
      _c.set(i & 1 ? ex : -ex, i & 2 ? top : -0.3, i & 4 ? ez : -ez);
      const lz = _c.dot(_z);
      minZ = Math.min(minZ, lz);
      maxZ = Math.max(maxZ, lz);
    }
    for (let i = 0; i < 8; i++) {
      // sideways it only has to hold what can be shadowed: the floor, the ramp and the board
      _c.set(i & 1 ? ex : -ex, i & 2 ? 3.2 : -0.3, i & 4 ? ez : -ez);
      _c.set(i & 1 ? ex : -ex, i & 2 ? 3.2 : -0.3, i & 4 ? ez : -ez);
      const lx = _c.dot(_x), ly = _c.dot(_y);
      minX = Math.min(minX, lx); maxX = Math.max(maxX, lx);
      minY = Math.min(minY, ly); maxY = Math.max(maxY, ly);
    }
    if (this.casterBounds) {
      const b = this.casterBounds;
      for (let i = 0; i < 8; i++) {
        _c.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z);
        maxZ = Math.max(maxZ, _c.dot(_z));
      }
    }
    const depth = maxZ - minZ + 2 * SHADOW_NEAR;
    // the same few millimetres of bias however deep the shadow volume is
    this.bias = -this.biasMetres / depth;

    const place = (cam: THREE.OrthographicCamera, cx: number, cy: number, hx: number, hy: number): void => {
      _c.set(cx, cy, maxZ + SHADOW_NEAR).applyMatrix4(_orient);
      cam.position.copy(_c);
      cam.quaternion.setFromRotationMatrix(_orient);
      cam.left = -hx; cam.right = hx; cam.top = hy; cam.bottom = -hy;
      cam.near = SHADOW_NEAR;
      cam.far = depth;
      cam.coordinateSystem = this.camera.coordinateSystem;
      (cam as unknown as { _reversedDepth: boolean })._reversedDepth = this.camera.reversedDepth;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
    };

    // near map: a fixed-size square round the first metres of the view, snapped to whole texels
    const pm = viewCamera.projectionMatrix.elements;
    const k = Math.hypot(1 / pm[0], 1 / pm[5]); // how fast the view widens with depth, corner to axis
    const R = this.nearRadius;
    const d0 = Math.min(R / Math.max(k, 0.01), R * 0.5);
    this.nearDepth = d0;
    viewCamera.getWorldDirection(_fwd);
    _c.setFromMatrixPosition(viewCamera.matrixWorld).addScaledVector(_fwd, d0);
    const pad = 1 / (1 - 1 / Math.min(resX, resY));
    const tx = (2 * R * pad) / resX, ty = (2 * R * pad) / resY;
    const cx = Math.round(_c.dot(_x) / tx) * tx;
    const cy = Math.round(_c.dot(_y) / ty) * ty;
    place(self._cameras[0], cx, cy, R * pad, R * pad);
    self._updateMatrix(self._cameras[0], self._matrices[0], self._frustums[0], self._viewports[0]);

    // far map: the pitch, fixed
    place(self._cameras[1], (minX + maxX) / 2, (minY + maxY) / 2, (maxX - minX) / 2, (maxY - minY) / 2);
    self._updateMatrix(self._cameras[1], self._matrices[1], self._frustums[1], self._viewports[1]);

    // ( begin, end, fade start ) as view depth
    const fade = d0 * 0.82;
    self._cascadeData[0].set(-1e10, d0, fade, 0);
    self._cascadeData[1].set(fade, 1e10, 0.9e10, 0);
  }
}

export function createSun(direction: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number): SunLight {
  const sun = new SunLight(color, intensity);
  sun.position.copy(direction).normalize();
  sun.castShadow = true;
  sun.shadow = new PitchSunShadow();
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 1.6;
  return sun;
}
