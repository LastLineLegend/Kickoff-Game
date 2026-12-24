// The open side's trees: real trees (Poly Haven's, CC0, from Patch's library) baked into cards. Each kind was drawn
// by Cycles from 12 directions round it, lit by the game's own sun (assets-src/trees/bake.py, pack.py), so here each
// tree is one upright card turned to face the camera, showing the baked view nearest the direction it is seen
// from, crossfading to the next as the camera moves round. The light is in the picture, so a tree is never turned:
// every place in trees2.json (assets-src/trees/place.py) sees the kinds from its own side, which is variety enough.
// Leaves are cut out by the multisampling (alpha to coverage), sharpened so they hold up as the picture shrinks.
// Under each tree a soft patch of shade lies on the ground, pushed away from the sun.

import * as THREE from 'three';

type Atlas = { views: number; rects: number[][]; kinds: { w: number; h: number; cy: number; height: number; radius: number }[] };

const Q = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const GAIN = Number(Q.get('treegain') ?? '') || 1.0;
const KIND_GAIN = [1.45, 1.45, 1.45, 1.0, 1.0, 1.0];

const VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec3 aFoot;
attribute vec3 aTree; // kind, scale, tone
uniform vec4 uRects[RECTS];
uniform vec4 uKinds[KINDS]; // card w, h, centre above the foot, brightness
varying vec2 vUv0;
varying vec2 vUv1;
varying float vMix;
varying float vTone;
varying vec2 vTex;
void main() {
  int k = int(aTree.x + 0.5);
  vec4 kd = uKinds[k];
  float s = aTree.y;
  vec2 dh = cameraPosition.xz - aFoot.xz;
  dh = dh / max(length(dh), 1e-3);
  // view v was baked from the direction (cos a, 0, -sin a), a = 2 pi v / VIEWS
  float f = mod(atan(-dh.y, dh.x) / 6.2831853 * float(VIEWS) + float(VIEWS), float(VIEWS));
  float f0 = floor(f);
  vMix = f - f0;
  int v0 = int(f0) % VIEWS;
  int v1 = (v0 + 1) % VIEWS;
  vec4 r0 = uRects[k * VIEWS + v0];
  vec4 r1 = uRects[k * VIEWS + v1];
  vec2 uv = position.xy + 0.5;
  vUv0 = r0.xy + uv * r0.zw;
  vUv1 = r1.xy + uv * r1.zw;
  vTex = uv * vec2(r0.z, r0.w);
  vTone = aTree.z * kd.w;
  vec3 right = vec3(dh.y, 0.0, -dh.x);
  vec3 p = aFoot + right * (position.x * kd.x * s) + vec3(0.0, (kd.z + position.y * kd.y) * s, 0.0);
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D tAtlas;
uniform vec2 uSize;
uniform float uGain;
varying vec2 vUv0;
varying vec2 vUv1;
varying float vMix;
varying float vTone;
varying vec2 vTex;
void main() {
  vec4 a = texture2D(tAtlas, vUv0);
  vec4 b = texture2D(tAtlas, vUv1);
  vec4 c = mix(a, b, vMix);
  // the mipmaps average leaves with the gaps between them: give coverage back as the picture shrinks, then cut it
  // sharply at the edge, a pixel wide (alpha to coverage softens that over the samples)
  vec2 px = vUv0 * uSize;
  float lod = max(0.0, 0.5 * log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px)))));
  float al = c.a * (1.0 + 0.16 * lod);
  al = clamp((al - 0.45) / max(fwidth(al) * 1.8, 1e-4) + 0.5, 0.0, 1.0);
  if (al < 0.1) discard;
  vec3 col = c.rgb * uGain * vTone;
  gl_FragColor = vec4(col, al);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

// the shade on the ground: a soft round patch on a flat card at the tree's foot, pushed away from the sun
const SH_VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec4 aShade; // x, y, z, radius
attribute vec3 aSlope; // the ground's rise per metre in x and z, and how dark
varying vec2 vP;
varying float vDark;
void main() {
  vP = position.xz * 2.0;
  vDark = aSlope.z;
  vec2 o = position.xz * aShade.w * 2.0;
  vec3 p = aShade.xyz + vec3(o.x, dot(o, aSlope.xy), o.y);
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;
const SH_FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
varying vec2 vP;
varying float vDark;
void main() {
  float r = length(vP);
  float a = (1.0 - smoothstep(0.25, 1.0, r)) * vDark;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vec3(0.0), a);
}
`;

async function bitmapTexture(url: string): Promise<THREE.Texture> {
  if (typeof createImageBitmap !== 'function') return new THREE.TextureLoader().loadAsync(url);
  const loader = new THREE.ImageBitmapLoader();
  loader.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none' });
  const bmp = await loader.loadAsync(url);
  const t = new THREE.Texture(bmp as unknown as HTMLImageElement);
  t.flipY = false; // (turned over as it was decoded)
  t.needsUpdate = true;
  return t;
}

export async function loadTreeCards(base: string): Promise<THREE.Group | null> {
  let atlas: Atlas, list: number[][];
  let tex: THREE.Texture;
  try {
    const [a, t] = await Promise.all([fetch(base + 'trees-atlas.json'), fetch(base + 'trees2.json')]);
    if (!a.ok || !t.ok) return null;
    atlas = (await a.json()) as Atlas;
    list = ((await t.json()) as { trees: number[][] }).trees;
    // decoded off the main thread (a picture this size decoded as it is sent to the GPU froze the page ~130 ms)
    tex = await bitmapTexture(base + 'trees.webp');
  } catch {
    return null;
  }
  if (!list?.length || !atlas?.rects?.length) return null;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  const img = tex.image as { width: number; height: number };

  const group = new THREE.Group();
  group.name = 'trees_open'; // (the sun mask skips it by name: trees shade nothing on the pitch)

  // the cards
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  const foot = new Float32Array(list.length * 3);
  const tree = new Float32Array(list.length * 3);
  list.forEach(([x, y, z, kind, scale, tone], i) => {
    foot.set([x, y - 0.05, z], i * 3);
    tree.set([kind, scale, tone], i * 3);
  });
  geo.setAttribute('aFoot', new THREE.InstancedBufferAttribute(foot, 3));
  geo.setAttribute('aTree', new THREE.InstancedBufferAttribute(tree, 3));
  geo.instanceCount = list.length;
  const rects = atlas.rects.map((r) => new THREE.Vector4(r[0], r[1], r[2], r[3]));
  // (the pines' needles are dark in their own pictures: next to the broadleaf trees they read as black)
  const kinds = atlas.kinds.map((k, i) => new THREE.Vector4(k.w, k.h, k.cy, KIND_GAIN[i] ?? 1));
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    defines: { VIEWS: atlas.views, RECTS: rects.length, KINDS: kinds.length },
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      tAtlas: { value: tex },
      uSize: { value: new THREE.Vector2(img.width, img.height) },
      uRects: { value: rects },
      uKinds: { value: kinds },
      uGain: { value: GAIN },
    },
    fog: true,
    side: THREE.DoubleSide,
    alphaToCoverage: true,
  });
  mat.name = 'tree-cards';
  const cards = new THREE.Mesh(geo, mat);
  cards.name = 'trees_open_cards';
  cards.frustumCulled = false;
  cards.matrixAutoUpdate = false;

  // the shade under them
  const sgeo = new THREE.InstancedBufferGeometry();
  const sq = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  sgeo.index = sq.index;
  sgeo.setAttribute('position', sq.getAttribute('position'));
  // (placed by place.py: pushed away from the sun, on the ground's own slope there)
  const shade = new Float32Array(list.length * 4);
  const slope = new Float32Array(list.length * 3);
  list.forEach((t, i) => {
    shade.set([t[6], t[7], t[8], t[9]], i * 4);
    slope.set([t[10], t[11], 0.42], i * 3);
  });
  sgeo.setAttribute('aShade', new THREE.InstancedBufferAttribute(shade, 4));
  sgeo.setAttribute('aSlope', new THREE.InstancedBufferAttribute(slope, 3));
  sgeo.instanceCount = list.length;
  const smat = new THREE.ShaderMaterial({
    vertexShader: SH_VERT,
    fragmentShader: SH_FRAG,
    uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    fog: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  smat.name = 'tree-shade';
  const shades = new THREE.Mesh(sgeo, smat);
  shades.name = 'trees_open_shade';
  shades.frustumCulled = false;
  shades.matrixAutoUpdate = false;
  shades.renderOrder = 1;
  group.add(shades, cards);
  group.matrixAutoUpdate = false;
  return group;
}
