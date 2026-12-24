// Getting the picture ready behind the loading cover without ever stopping the browser.
//
// Linking a shader is slow (up to a second or two for the big ones on Windows) and three does it the first time a
// material is drawn, inside that frame, with the page frozen meanwhile. So nothing is drawn while loading
// (Game.drawHeld) and everything is compiled ahead with compileAsync, which lets the GPU driver link in the
// background and only asks whether it has finished. A material's program also depends on what it is drawn into
// (the finishing pass's buffer or the screen), so each part is compiled for exactly the target it will be drawn to:
// the scene for the finishing pass's input buffer, every step of that pass for its own target, the reflection
// capture once the scene's programs exist. Pictures are sent to the GPU one at a time, between frames. Then a few
// real frames are drawn behind the cover and waited on, so the first frame the player sees is like every other.

import * as THREE from 'three';
import type { Game } from '../game/game.ts';

const LOG = typeof location !== 'undefined' && new URLSearchParams(location.search).has('warmlog');
export const programNames = (r: THREE.WebGLRenderer): string[] => (r.info.programs ?? []).map((p) => `${p.name} ${(p as unknown as { cacheKey: string }).cacheKey}`);
const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));
const later = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
// hand the main thread back to the browser and carry on as soon as it has answered (no timer's 4 ms floor)
const channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
const waiting: (() => void)[] = [];
if (channel) channel.port1.onmessage = (): void => { waiting.shift()?.(); };
const yieldNow = (): Promise<void> => {
  const sch = (globalThis as unknown as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sch?.yield) return sch.yield();
  if (!channel) return later(0);
  return new Promise((r) => { waiting.push(r); channel.port2.postMessage(0); });
};

// Keep each slice of work short. A worker gets its own clock (slicer) and yields once its slice has run this long;
// breathe() always yields. Several workers run at once while loading, so a shared clock let two run in one task.
export function slicer(budget = 8): () => Promise<void> {
  let t = performance.now();
  return async () => {
    if (performance.now() - t < budget) return;
    await yieldNow();
    t = performance.now();
  };
}
export async function breathe(_budget = 0): Promise<void> {
  await yieldNow();
}

// compile the programs for everything under `root`, as drawn into `target`, a few dozen meshes at a time. The meshes
// are handed over in a bare holder that is not their parent (nothing in the scene moves), so the lights come from
// the scene alone: handing over a part of the scene that holds the sun would count it twice, and give programs
// that are never used.
export async function compileFor(renderer: THREE.WebGLRenderer, root: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera, target: THREE.WebGLRenderTarget | null): Promise<void> {
  const all: THREE.Object3D[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if ((m.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) && m.material) all.push(o);
  });
  // every chunk is handed to the driver first, then all are waited on together: it links them side by side
  const linking: Promise<unknown>[] = [];
  for (let i = 0; i < all.length; i += 12) {
    const holder = new THREE.Object3D();
    holder.children = all.slice(i, i + 12);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    try {
      linking.push(renderer.compileAsync(holder, camera, scene));
    } finally {
      renderer.setRenderTarget(prev);
      holder.children = [];
    }
    await breathe();
  }
  await Promise.all(linking);
}

// send every picture the scene's materials use to the GPU, one at a time
export async function uploadPictures(renderer: THREE.WebGLRenderer, scene: THREE.Scene): Promise<void> {
  const seen = new Set<THREE.Texture>();
  const props = renderer.properties as unknown as { get(o: object): { uniforms?: Record<string, { value: unknown }> } };
  const take = (v: unknown): void => {
    if (!v) return;
    if (Array.isArray(v)) { for (const x of v) take(x); return; }
    const t = v as THREE.Texture;
    if (!t.isTexture || seen.has(t) || (t as unknown as { isRenderTargetTexture?: boolean }).isRenderTargetTexture) return;
    seen.add(t);
  };
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      for (const v of Object.values(mat)) take(v);
      const u = props.get(mat).uniforms;
      if (u) for (const k in u) take(u[k]?.value);
    }
  });
  for (const t of seen) {
    const img = t.image as { width?: number; complete?: boolean } | undefined;
    if (!img || t.version === 0) continue;
    if ((img as HTMLImageElement).complete === false) continue;
    // a large picture is decoded again off the main thread, as a bitmap, so sending it does not decode it there
    const el = img as HTMLImageElement;
    if (typeof HTMLImageElement !== 'undefined' && el instanceof HTMLImageElement && (el.width ?? 0) * (el.height ?? 0) >= 1 << 20 && typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(el, {
          imageOrientation: t.flipY ? 'flipY' : 'none',
          premultiplyAlpha: t.premultiplyAlpha ? 'premultiply' : 'none',
          colorSpaceConversion: t.colorSpace === THREE.NoColorSpace ? 'none' : 'default',
        });
        t.image = bmp;
        t.flipY = false;
        t.premultiplyAlpha = false;
        t.needsUpdate = true;
      } catch { /* sent as it is */ }
    }
    const a = performance.now();
    try { renderer.initTexture(t); } catch { /* a picture that cannot be sent now is sent when first drawn */ }
    if (LOG && performance.now() - a > 20) console.log('[warm] picture', t.name || (img as HTMLImageElement).src?.slice(-40) || '?', img.width, (performance.now() - a).toFixed(0), 'ms');
    await breathe(8);
  }
}

// Makes the shaders a PMREM generator will use for this texture (an equirectangular picture or a cube) and lets the
// driver link them in the background: three's own compile links at once, freezing the page. They are made as
// fromEquirectangular / fromCubemap make them, on the generator's own planes and into its own kind of target, so they
// are the very programs it then uses.
export async function linkPmrem(renderer: THREE.WebGLRenderer, pmrem: THREE.PMREMGenerator, t: THREE.Texture): Promise<void> {
  try {
    type Pm = { _setSize(n: number): void; _allocateTargets(): THREE.WebGLRenderTarget; _compileMaterial(m: THREE.Material): void; _lodMeshes: THREE.Mesh[];
      _equirectMaterial: THREE.Material | null; _cubemapMaterial: THREE.Material | null; _blurMaterial: THREE.Material | null; _ggxMaterial?: THREE.Material | null;
      _pingPongRenderTarget: THREE.WebGLRenderTarget | null };
    const pm = pmrem as unknown as Pm;
    const cube = t.mapping === THREE.CubeReflectionMapping || t.mapping === THREE.CubeRefractionMapping;
    const imgs = t.image as { width: number } & { length?: number; [i: number]: { width?: number; image?: { width: number } } };
    pm._setSize(cube ? (imgs.length === 0 ? 16 : imgs[0].width || imgs[0].image?.width || 16) : imgs.width / 4);
    const rt = pm._allocateTargets();
    const keep = pm._compileMaterial;
    pm._compileMaterial = () => undefined;
    if (cube) pmrem.compileCubemapShader();
    else pmrem.compileEquirectangularShader();
    pm._compileMaterial = keep;
    const geo = pm._lodMeshes[0]?.geometry;
    const cam = new THREE.OrthographicCamera();
    const linking: Promise<unknown>[] = [];
    for (const m of [cube ? pm._cubemapMaterial : pm._equirectMaterial, pm._blurMaterial, pm._ggxMaterial]) {
      if (!m || !geo) continue;
      const mesh = new THREE.Mesh(geo, m);
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(pm._pingPongRenderTarget ?? rt);
      linking.push(renderer.compileAsync(mesh, cam));
      renderer.setRenderTarget(prev);
    }
    await Promise.all(linking);
    rt.dispose();
  } catch {
    /* three changed inside: the generator links them itself */
  }
}

// wait until the GPU has done everything asked of it so far, without blocking
export async function gpuIdle(renderer: THREE.WebGLRenderer): Promise<void> {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  if (!gl.fenceSync) { await frame(); return; }
  const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!s) return;
  gl.flush();
  const t0 = performance.now();
  while (gl.clientWaitSync(s, 0, 0) === gl.TIMEOUT_EXPIRED && performance.now() - t0 < 5000) await later(4);
  gl.deleteSync(s);
}

// The sun's shadow is drawn with three's own depth materials, made per kind of mesh as the shadow is first drawn.
// Programs are shared by what they are made of, so compiling stand-ins made the same way (same side, alpha test,
// instancing, as WebGLShadowMap.getDepthMaterial does) leaves nothing to link then.
const SHADOW_SIDE: Record<number, THREE.Side> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
async function compileShadows(renderer: THREE.WebGLRenderer, scene: THREE.Scene, target: THREE.WebGLRenderTarget | null): Promise<void> {
  let light: THREE.DirectionalLight | undefined;
  scene.traverse((o) => { const l = o as THREE.DirectionalLight & { isSunLight?: boolean }; if (!light && (l.isDirectionalLight || l.isSunLight) && l.castShadow) light = l; });
  if (!light || !renderer.shadowMap.enabled) return;
  const done = new Set<string>();
  const jobs: { obj: THREE.Mesh; mat: THREE.Material }[] = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.castShadow || !m.material) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const own = (m as unknown as { customDepthMaterial?: THREE.MeshDepthMaterial }).customDepthMaterial;
      if (own && !own.isMeshDepthMaterial) continue; // (a plain one of its own is drawn just as three's is)
      const mm = mat as THREE.MeshStandardMaterial;
      const cut = (mm.map && mm.alphaTest > 0) || (mm.alphaMap && mm.alphaTest > 0) || mm.alphaToCoverage === true;
      const side = mm.shadowSide !== null && mm.shadowSide !== undefined ? mm.shadowSide : SHADOW_SIDE[mm.side];
      const alphaTest = mm.alphaToCoverage ? 0.5 : mm.alphaTest;
      // (three hands the caster's map, alpha map and alpha test to the depth material whether or not it cuts out)
      const key = [(m as THREE.InstancedMesh).isInstancedMesh ? 1 : 0, (m as THREE.SkinnedMesh).isSkinnedMesh ? 1 : 0, side, cut ? 1 : 0, !!m.morphTargetInfluences, !!mm.map, !!mm.alphaMap, alphaTest > 0].join();
      if (done.has(key)) continue;
      done.add(key);
      const d = new THREE.MeshDepthMaterial();
      d.side = side;
      d.map = mm.map ?? null;
      d.alphaMap = mm.alphaMap ?? null;
      d.alphaTest = alphaTest;
      jobs.push({ obj: m, mat: d });
    }
  });
  const cam = light.shadow.camera;
  const fog = scene.fog;
  scene.fog = null; // (the shadow is drawn with no scene, so with no fog)
  for (const { obj, mat } of jobs) {
    const keep = obj.material;
    obj.material = mat;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(target ?? (light.shadow.map as THREE.WebGLRenderTarget | null) ?? null);
    const holder = new THREE.Object3D();
    holder.children = [obj];
    const p = renderer.compileAsync(holder, cam, scene);
    holder.children = [];
    renderer.setRenderTarget(prev);
    obj.material = keep;
    scene.fog = fog;
    await p;
    await breathe();
    scene.fog = null;
  }
  scene.fog = fog;
}

// the sky behind everything is drawn with a material three makes at its first draw: a stand-in made the same way
async function compileBackground(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, target: THREE.WebGLRenderTarget | null): Promise<void> {
  const bg = scene.background as THREE.Texture | null;
  if (!bg || !(bg as THREE.Texture).isTexture) return;
  const cube = (bg as THREE.CubeTexture).isCubeTexture || bg.mapping === THREE.CubeUVReflectionMapping || bg.mapping === THREE.EquirectangularReflectionMapping || bg.mapping === THREE.EquirectangularRefractionMapping;
  if (!cube) return;
  const lib = THREE.ShaderLib.backgroundCube;
  const mat = new THREE.ShaderMaterial({
    name: 'BackgroundCubeMaterial', uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader,
    side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false,
  });
  (mat as unknown as { allowOverride: boolean }).allowOverride = false;
  Object.defineProperty(mat, 'envMap', { get() { return this.uniforms.envMap.value; } });
  mat.uniforms.envMap.value = renderer.properties.get(bg) && bg.mapping === THREE.CubeUVReflectionMapping ? bg : bg;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.deleteAttribute('normal'); // (as WebGLBackground does)
  geo.deleteAttribute('uv');
  const box = new THREE.Mesh(geo, mat);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  const holder = new THREE.Object3D();
  holder.children = [box];
  const p = renderer.compileAsync(holder, camera, scene);
  holder.children = [];
  renderer.setRenderTarget(prev);
  await p;
}

export async function warmUp(game: Game, opts: { capture: boolean }): Promise<void> {
  const B = game.bundle, r = B.renderer;
  const T = ((window as unknown as { __loadTimes?: Record<string, number> }).__loadTimes ??= {});
  const mark = (k: string): void => { T[`warm_${k}`] = Math.round(performance.now()); };
  mark('start');
  // every system once in the menu's state, nothing drawn (so what shows and hides is as it will be)
  game.render(1, 1 / 60);
  await breathe();
  // what the scene will be drawn into: the finishing pass's buffer, or the screen on the lowest tier
  const target = game.postPrepare ? game.postPrepare(r, B.scene, B.camera) : null;
  if (LOG) console.log('[warm] env at start', (B.scene.environment?.image as { height?: number } | undefined)?.height, 'target', !!target);
  await compileFor(r, B.scene, B.scene, B.camera, target);
  mark('compiled');
  await uploadPictures(r, B.scene);
  mark('pictures');
  // the reflections the cars carry: taken now that the stadium's programs exist, then the cars dressed in them
  if (opts.capture) {
    const env = await B.captureArenaEnvAsync(game.visuals.map((v) => v.root));
    mark('captured');
    if (env) {
      game.rebuildVisuals();
      await breathe();
      await compileFor(r, B.scene, B.scene, B.camera, target);
    }
    mark('recompiled');
  }
  game.render(1, 1 / 60);
  await compileShadows(r, B.scene, target);
  await compileBackground(r, B.scene, B.camera, target);
  mark('shadows');
  await game.postWarm?.(r);
  mark('passes');
  await uploadPictures(r, B.scene); // (what is new since: the cars' reflections)
  mark('pictures2');
  await gpuIdle(r);
  mark('idle');
}
