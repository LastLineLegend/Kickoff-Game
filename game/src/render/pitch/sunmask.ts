// The stadium's own shadow on the pitch, worked out once.
//
// The roof never moves and neither does the sun, so its shadow is drawn a single time into a picture of the
// pitch seen from the sun (every part of the stadium pushed along the sunlight down onto the ground plane),
// softened to the width a real roof's shadow edge has, and from then on read by the pitch's materials. Under
// the roof nearly all the sun is gone (`uSunShade`) and part of the sky with it (`uSkyShade`: a roof overhead
// hides sky too), which is what makes the shade read as shade. A little sun is left, so cars and the ball still
// cast their own shadows there. Those come from the live shadow maps, which then only ever hold the cars and
// the ball. The picture has mip-maps: far away the thin shadows of the roof's trusses melt together instead of
// shimmering.

import * as THREE from 'three';
import { ARENA_CM } from '../arenaMesh.ts';

export type SunMask = {
  uniforms: {
    tSunMask: { value: THREE.Texture };
    uSunMaskL: { value: THREE.Vector3 };
    uSunMaskHalf: { value: THREE.Vector2 };
    uSunShade: { value: number }; // how much of the sun the stadium's shadow takes away (0..1)
    uSkyShade: { value: number }; // how much of the sky's light it takes away (0..1)
  };
  // draw the shadow of everything under `root` (skipping what `skip` matches; what `thin` matches lets half the
  // light through, like the roof's translucent inner band)
  bake(renderer: THREE.WebGLRenderer, root: THREE.Object3D, skip?: RegExp, thin?: RegExp): void;
  // give a lit material the mask: its sunlight is dimmed where the stadium shades it
  apply(mat: THREE.Material): void;
};

const W = 1024, H = 1536;

export function createSunMask(sunDir: THREE.Vector3): SunMask {
  const half = new THREE.Vector2(ARENA_CM.HX / 100 + 2, (ARENA_CM.HY + ARENA_CM.GD) / 100 + 2);
  const opts = { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
  const a = new THREE.WebGLRenderTarget(W, H, { ...opts, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
  a.texture.anisotropy = 8;
  const b = new THREE.WebGLRenderTarget(W, H, opts);
  const uniforms = {
    tSunMask: { value: a.texture as THREE.Texture },
    uSunMaskL: { value: sunDir.clone().normalize() },
    uSunMaskHalf: { value: half },
    uSunShade: { value: 0.9 },
    uSkyShade: { value: 0.2 },
  };

  const dropMaterial = (amount: number): THREE.ShaderMaterial => new THREE.ShaderMaterial({
    uniforms: { uL: uniforms.uSunMaskL, uHalf: uniforms.uSunMaskHalf, uAmount: { value: amount } },
    vertexShader: /* glsl */ `
      uniform vec3 uL;
      uniform vec2 uHalf;
      varying float vY;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vY = w.y;
        vec2 g = w.xz - uL.xz * (w.y / uL.y);
        gl_Position = vec4(g / uHalf, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uAmount;
      varying float vY;
      void main() {
        if (vY < 0.3) discard;
        gl_FragColor = vec4(uAmount);
      }`,
    // where shadows overlap the darkest one counts: they do not add up
    side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  const dropMat = dropMaterial(1);
  const thinMat = dropMaterial(0.5);
  const blurMat = new THREE.ShaderMaterial({
    uniforms: { tIn: { value: null as THREE.Texture | null }, uStep: { value: new THREE.Vector2() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tIn;
      uniform vec2 uStep;
      varying vec2 vUv;
      void main() {
        float s = texture2D(tIn, vUv).r * 0.1964;
        s += (texture2D(tIn, vUv + uStep * 1.411).r + texture2D(tIn, vUv - uStep * 1.411).r) * 0.2969;
        s += (texture2D(tIn, vUv + uStep * 3.294).r + texture2D(tIn, vUv - uStep * 3.294).r) * 0.0945;
        s += (texture2D(tIn, vUv + uStep * 5.176).r + texture2D(tIn, vUv - uStep * 5.176).r) * 0.0104;
        gl_FragColor = vec4(s, s, s, 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });

  const bake = (renderer: THREE.WebGLRenderer, root: THREE.Object3D, skip?: RegExp, thin?: RegExp): void => {
    const scene = new THREE.Scene();
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (skip && skip.test(m.name))) return;
      const copy = new THREE.Mesh(m.geometry, thin && thin.test(m.name) ? thinMat : dropMat);
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(m.matrixWorld);
      copy.frustumCulled = false;
      scene.add(copy);
    });
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blurMat);
    quad.frustumCulled = false;
    const quadScene = new THREE.Scene();
    quadScene.add(quad);
    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevTone = renderer.toneMapping;
    const prevShadow = renderer.shadowMap.autoUpdate;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x000000, 1);
    renderer.setRenderTarget(a);
    renderer.clear();
    renderer.render(scene, cam);
    // two rounds of a wide soft blur: about 40 cm of shadow edge, as from a roof 40 m up
    for (let i = 0; i < 2; i++) {
      blurMat.uniforms.tIn.value = a.texture;
      (blurMat.uniforms.uStep.value as THREE.Vector2).set(1 / W, 0);
      renderer.setRenderTarget(b);
      renderer.render(quadScene, cam);
      blurMat.uniforms.tIn.value = b.texture;
      (blurMat.uniforms.uStep.value as THREE.Vector2).set(0, 1 / H);
      renderer.setRenderTarget(a);
      renderer.render(quadScene, cam);
    }
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.toneMapping = prevTone;
    renderer.shadowMap.autoUpdate = prevShadow;
    quad.geometry.dispose();
    b.dispose();
  };

  const apply = (mat: THREE.Material): void => {
    const before = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey?.() ?? '';
    mat.onBeforeCompile = (shader, renderer): void => {
      before?.call(mat, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSmPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSmPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
        'getSunLightInfo( sunLight, directLight );',
        'getSunLightInfo( sunLight, directLight );\n\t\tdirectLight.color *= smSun;',
      );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D tSunMask;\nuniform vec3 uSunMaskL;\nuniform vec2 uSunMaskHalf;\nuniform float uSunShade;\nuniform float uSkyShade;\nvarying vec3 vSmPos;')
        .replace('#include <lights_fragment_begin>', `
          vec2 smG = vSmPos.xz - uSunMaskL.xz * (vSmPos.y / uSunMaskL.y);
          float smMask = texture2D(tSunMask, smG / uSunMaskHalf * 0.5 + 0.5).r;
          float smSun = 1.0 - uSunShade * smMask;
          float smSky = 1.0 - uSkyShade * smMask;
          ${lights}`)
        // the sky's light, and half of what the surface mirrors of it
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse *= smSky;\n\treflectedLight.indirectSpecular *= 0.5 + 0.5 * smSky;');
    };
    mat.customProgramCacheKey = (): string => key + '+sunmask';
  };

  return { uniforms, bake, apply };
}
