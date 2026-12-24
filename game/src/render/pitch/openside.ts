// The open side's built parts, finished per pixel and with a little added geometry (stage two of the greenery pass).
// The hedges, paths, promenade and stair live in the stadium file's `apron` mesh, whose material the whole bowl
// shares, so `apron` gets its own copy, and its shader picks out each part by where it is in the section
// (assets-src/stadium/build_stadium.py: LAWN_PROF, build_lawn_stair) and by its baked colour:
//  - the hedges: clipped leaves, lighter on top and in the sun, darker at the foot, a few yellower shoots;
//  - the paths and the promenade: slabs with fine joints and a slightly different tone each;
//  - the stair: risers in shade under each nosing, so the steps read as steps and not as a ramp;
//  - the stair's white cheek walls: courses of dressed stone.
// And the stair gets handrails: one down each cheek wall and one down the middle, on posts.

import * as THREE from 'three';
import { RING_GLSL } from './lawn.ts';

// the stair (build_lawn_stair): from the low stand's walkway to the promenade, on the +x axis
const HX0 = 47.5;
const STAIR = { d0: 7.02, d1: 36.6, y0: 6.55, y1: 18.0, hw: 3.2, cheek: 0.35, steps: 96 };

const HEAD = /* glsl */ `
varying vec3 vOpenW;
${RING_GLSL}
float oHash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float oNoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(oHash3(i), oHash3(i + vec3(1, 0, 0)), f.x), mix(oHash3(i + vec3(0, 1, 0)), oHash3(i + vec3(1, 1, 0)), f.x), f.y);
  float b = mix(mix(oHash3(i + vec3(0, 0, 1)), oHash3(i + vec3(1, 0, 1)), f.x), mix(oHash3(i + vec3(0, 1, 1)), oHash3(i + vec3(1, 1, 1)), f.x), f.y);
  return mix(a, b, f.z);
}
// fine lines that fade out before they would shimmer: 1 on a joint, 0 elsewhere
float oJoint(float u, float w) {
  float fw = fwidth(u);
  float t = abs(fract(u + 0.5) - 0.5);
  return (1.0 - smoothstep(w, w + fw, t)) * (1.0 - smoothstep(0.15, 0.45, fw));
}
`;

const BODY = /* glsl */ `
{
  vec3 W = vOpenW;
  vec3 N = normalize(cross(dFdx(W), dFdy(W)));
  vec2 nrm;
  vec2 ds = lRing(W.xz, nrm);
  float d = ds.x, s = ds.y;
  vec3 vc = vColor.rgb; // (the file's colours may carry alpha: vColor is then a vec4)
  bool openSide = W.x > 0.0;
  float up = abs(N.y);
  // the hedges: dark green, in their two strips behind the paths
  bool hedge = openSide && vc.g > vc.r * 1.4 && vc.g < 0.12 &&
    ((d > 16.35 && d < 17.35 && W.y > 10.95 && W.y < 11.95) || (d > 26.55 && d < 27.55 && W.y > 14.6 && W.y < 15.6));
  if (hedge) {
    float baseY = d < 20.0 ? 11.05 : 14.7;
    // leaves a few centimetres across in clumps, with dark gaps between the clumps; the fine leaves fade to their
    // average once they are smaller than a pixel or two, so the hedge never shimmers from the pitch
    float near = 1.0 - smoothstep(0.02, 0.06, length(fwidth(W)));
    float fine = oNoise3(W / 0.06);
    float mid = oNoise3(W / 0.2 + 7.0);
    float leaf = smoothstep(0.25, 0.8, mix(0.5, fine, near) * 0.55 + mid * 0.45);
    float clump = oNoise3(W / 0.55 + 3.0);
    vec3 g = vec3(0.42 + 1.05 * leaf) * mix(0.5, 1.08, smoothstep(0.18, 0.5, clump));
    g *= mix(1.0, 1.3, smoothstep(0.5, 0.9, up));                 // the clipped top catches the sky
    g *= mix(0.55, 1.0, smoothstep(0.0, 0.35, W.y - baseY));         // dark at the foot
    float shoot = smoothstep(0.78, 0.92, leaf) * smoothstep(0.4, 0.7, clump);
    g = mix(g, g * vec3(1.45, 1.6, 0.8), shoot * 0.7);              // young yellower shoots
    diffuseColor.rgb *= g;
    // toned like the lawns' photographed grass, so the hedge isn't the greenest thing on the bank
    diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, 0.68) * vec3(1.08, 1.04, 0.96);
  }
  // the paths and the promenade: slabs along the ring
  bool path = openSide && up > 0.9 && vc.r > 0.25 && abs(vc.r - vc.b) < 0.08 &&
    ((d > 15.4 && d < 16.5 && abs(W.y - 11.05) < 0.03) || (d > 25.6 && d < 26.7 && abs(W.y - 14.7) < 0.03) ||
     (d > 36.6 && d < 43.4 && abs(W.y - 18.0) < 0.03));
  if (path) {
    float u = s / 0.9, v = (d - 15.4) / 0.6;
    float row = floor(v);
    u += 0.5 * mod(row, 2.0);
    float j = max(oJoint(u, 0.03), oJoint(v, 0.04));
    float slab = oHash3(vec3(floor(u), row, 3.0));
    float stain = oNoise3(vec3(W.xz / 3.0, 1.0));
    diffuseColor.rgb *= (0.95 + 0.1 * slab) * (0.93 + 0.1 * stain) * (1.0 - 0.28 * j);
  }
  // the stair and its cheek walls
  float sd = W.x - ${HX0.toFixed(2)};
  bool inRun = openSide && sd > ${STAIR.d0.toFixed(2)} - 0.05 && sd < ${STAIR.d1.toFixed(2)} + 0.05;
  if (inRun && abs(W.z) < ${(STAIR.hw - 0.002).toFixed(3)}) {
    float run = ${((STAIR.d1 - STAIR.d0) / STAIR.steps).toFixed(5)};
    float k = (sd - ${STAIR.d0.toFixed(2)}) / run;
    float f = fract(k);
    if (abs(N.x) > 0.7) {
      // a riser: in the shade of the nosing above, darkest just under it
      float rise = ${((STAIR.y1 - STAIR.y0) / STAIR.steps).toFixed(5)};
      float top = fract((W.y - ${STAIR.y0.toFixed(2)}) / rise);
      diffuseColor.rgb *= 0.62 * mix(1.0, 0.75, smoothstep(0.55, 1.0, top));
    } else {
      // a tread: its front edge worn lighter, a little grain
      float grain = oNoise3(W * 4.0);
      diffuseColor.rgb *= (0.95 + 0.1 * grain) * mix(1.0, 1.14, smoothstep(0.86, 0.97, f));
    }
  } else if (inRun && abs(W.z) < ${(STAIR.hw + STAIR.cheek + 0.01).toFixed(3)} && vc.r > 0.55) {
    // a cheek wall: dressed stone in courses, the cap left plain
    if (up < 0.5) {
      float c = (W.y - ${STAIR.y0.toFixed(2)}) / 0.42;
      float course = floor(c);
      float jv = oJoint(sd / 1.15 + 0.5 * mod(course, 2.0), 0.012);
      float jh = oJoint(c, 0.025);
      float stone = oHash3(vec3(floor(sd / 1.15 + 0.5 * mod(course, 2.0)), course, 9.0));
      diffuseColor.rgb *= (0.95 + 0.08 * stone) * (1.0 - 0.22 * max(jv, jh));
    }
  }
}
`;

export function patchApron(mesh: THREE.Mesh): void {
  const m = (mesh.material as THREE.MeshBasicMaterial).clone();
  m.onBeforeCompile = (sh): void => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOpenW;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n  vOpenW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${BODY}`);
  };
  m.customProgramCacheKey = (): string => 'open-apron';
  m.name = 'baked-apron';
  m.needsUpdate = true;
  mesh.material = m;
}

// the stair's handrails: brushed steel tubes on posts, one along each cheek wall and one down the middle
export function stairRails(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'stair_rails';
  const a = new THREE.Vector3(HX0 + STAIR.d0 + 0.3, STAIR.y0, 0);
  const b = new THREE.Vector3(HX0 + STAIR.d1 - 0.3, STAIR.y1, 0);
  const len = a.distanceTo(b);
  const dir = b.clone().sub(a).normalize();
  const H = 0.9; // the rail's height above the nosings
  // lit as the stadium is: the top of a tube catches the sun and the sky, its underside is dark
  const tube = new THREE.CylinderGeometry(0.025, 0.025, 1, 8, 1);
  const post = new THREE.CylinderGeometry(0.02, 0.02, 1, 6, 1);
  shadeTube(tube);
  shadeTube(post);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const rails: number[] = [-(STAIR.hw - 0.12), 0, STAIR.hw - 0.12];
  const nPosts = Math.floor(len / 2.4);
  const tm = new THREE.InstancedMesh(tube, mat, rails.length);
  const pm = new THREE.InstancedMesh(post, mat, rails.length * (nPosts + 1));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  let pi = 0;
  rails.forEach((z, i) => {
    q.setFromUnitVectors(yAxis, dir);
    p.copy(a).addScaledVector(dir, len / 2).setZ(z).add(new THREE.Vector3(0, H, 0));
    tm.setMatrixAt(i, m4.compose(p, q, sc.set(1, len, 1)));
    for (let k = 0; k <= nPosts; k++) {
      const t = k / nPosts;
      p.copy(a).lerp(b, t).setZ(z);
      p.y += H / 2;
      pm.setMatrixAt(pi++, m4.compose(p, q.identity(), sc.set(1, H, 1)));
    }
  });
  tm.instanceMatrix.needsUpdate = true;
  pm.instanceMatrix.needsUpdate = true;
  for (const m of [tm, pm]) {
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    g.add(m);
  }
  g.matrixAutoUpdate = false;
  return g;
}

function shadeTube(geo: THREE.BufferGeometry): void {
  const n = geo.getAttribute('normal');
  const col = new Float32Array(n.count * 3);
  const sun = new THREE.Vector3(-0.6645, 0.7071, -0.2418).normalize();
  const v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(n, i);
    const l = 0.32 + 0.55 * Math.max(0, v.dot(sun)) + 0.18 * Math.max(0, v.y);
    col.set([0.62 * l, 0.64 * l, 0.68 * l], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
