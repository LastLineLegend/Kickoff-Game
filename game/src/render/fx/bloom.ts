// The picture's finishing pass. The frame is drawn into an HDR buffer (4x multisampled), then:
//   1. contact shade: corners, wall feet and the undersides of cars and the ball darken (worked out from depth
//      alone at half size, inside the pitch only: the stadium's own occlusion is baked into it);
//   2. glow: light clearly brighter than sunlit white spreads (flames, pads, lamps, strips, explosions);
//   3. the tone curve and grade (the same function every material uses when drawn straight to the screen, see
//      `gradeGlsl` in ../scene.ts), a slight vignette, and a dither so soft gradients do not band.
// The haze is not here: it is in the materials (../pitch/sky.ts), so it is right under multisampling and on 'low'.

import * as THREE from 'three';
import { BlendFunction, BloomEffect, Effect, EffectComposer, EffectPass, Pass, RenderPass } from 'postprocessing';
import { ARENA_CM } from '../arenaMesh.ts';
import { GRADE, gradeGlsl } from '../scene.ts';
import { HeatEffect } from './heat.ts';

export type FinishLevel = 'medium' | 'high';

const AO_FAR = 150; // metres: no contact shade beyond this (it fades out over the last 40%)
const AO_SAMPLES: Record<FinishLevel, number> = { medium: 6, high: 10 };

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

// View-space positions and normals are rebuilt from depth; a spiral of taps round each pixel (as in scalable
// ambient obscurance, McGuire et al. 2012) looks for nearby surfaces that rise above its tangent plane. Each tap
// counts by how steeply it rises (the sine of its elevation), not by how near it is, so a low thing (a boost
// pad's rim, a kerb) only shades the turf right beside it and a car or a wall shades further.
// Output: r = light let through (1 = open), g/b = distance as 16 bits (the blur's edge test).
const AO_FRAG = /* glsl */ `
precision highp float;
uniform highp sampler2D tDepth;
uniform vec2 uPx; // one pixel of the depth picture, in uv
uniform vec4 uProj; // view-space xy at depth 1 from uv: uv * uProj.xy + uProj.zw
uniform vec2 uNearFar;
uniform mat4 uCamWorld;
uniform float uRadius; // metres
uniform float uScale; // uv (of the picture's height) one metre covers at one metre
uniform float uAspectInv;
uniform float uStrength;
varying vec2 vUv;
const vec2 BOX = vec2(${(ARENA_CM.HX / 100 + 1.0).toFixed(2)}, ${((ARENA_CM.HY + ARENA_CM.GD) / 100 + 1.0).toFixed(2)});
const float FAR = ${AO_FAR.toFixed(1)};

float viewZ(vec2 uv) {
  float d = textureLod(tDepth, uv, 0.0).r;
  return uNearFar.x * uNearFar.y / ((uNearFar.y - uNearFar.x) * d - uNearFar.y);
}
vec2 texel(vec2 uv) { return (floor(uv / uPx) + 0.5) * uPx; }
vec3 posAt(vec2 uv) {
  uv = texel(uv);
  float z = viewZ(uv);
  return vec3((uv * uProj.xy + uProj.zw) * -z, z);
}
vec4 result(float open, float dist) {
  float k = clamp(dist / FAR, 0.0, 0.9999) * 255.0;
  return vec4(open, floor(k) / 255.0, fract(k), 1.0);
}
void main() {
  vec2 uv = texel(vUv);
  vec3 P = posAt(uv);
  float dist = -P.z;
  if (dist >= FAR) { gl_FragColor = vec4(1.0); return; }
  // only the pitch: beyond its walls the light is baked
  vec3 w = (uCamWorld * vec4(P, 1.0)).xyz;
  float fade = 1.0 - smoothstep(0.0, 1.5, max(abs(w.x) - BOX.x, abs(w.z) - BOX.y));
  fade *= 1.0 - smoothstep(FAR * 0.6, FAR, dist);
  float disk = min(uScale * uRadius / dist, 0.14);
  fade *= smoothstep(1.0, 3.0, disk / uPx.y); // too small on screen to mean anything
  if (fade <= 0.0) { gl_FragColor = result(1.0, dist); return; }

  // the surface's normal, from the neighbours that are nearer in depth (so edges do not bend it)
  vec3 Pl = posAt(uv - vec2(uPx.x, 0.0)), Pr = posAt(uv + vec2(uPx.x, 0.0));
  vec3 Pd = posAt(uv - vec2(0.0, uPx.y)), Pu = posAt(uv + vec2(0.0, uPx.y));
  vec3 dx = abs(Pl.z - P.z) < abs(Pr.z - P.z) ? P - Pl : Pr - P;
  vec3 dy = abs(Pd.z - P.z) < abs(Pu.z - P.z) ? P - Pd : Pu - P;
  vec3 n = normalize(cross(dx, dy));

  // a different turn of the spiral at every pixel (interleaved gradient noise), smoothed out by the blur
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  float r2 = uRadius * uRadius;
  float bias = 0.012 + 0.0015 * dist;
  float sum = 0.0;
  for (int i = 0; i < AO_SAMPLES; i++) {
    float a = (float(i) + 0.5) / float(AO_SAMPLES);
    float ang = a * AO_TURNS * 6.2831853 + turn;
    vec3 v = posAt(uv + vec2(cos(ang) * uAspectInv, sin(ang)) * (a * disk)) - P;
    float vv = dot(v, v);
    float f = max(1.0 - vv / r2, 0.0);
    sum += f * f * max(dot(v, n) - bias, 0.0) * inversesqrt(vv + 1e-4);
  }
  // (never darker than 0.4: with a shadow on top, a crease must keep its colour)
  float open = max(0.4, 1.0 - sum * uStrength / float(AO_SAMPLES));
  gl_FragColor = result(mix(1.0, open, fade), dist);
}`;

// One direction of a blur that does not cross edges in depth.
const AO_BLUR_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tIn;
uniform vec2 uStep;
varying vec2 vUv;
float key(vec4 t) { return t.g + t.b / 255.0; }
void main() {
  vec4 c = textureLod(tIn, vUv, 0.0);
  float k0 = key(c);
  float sum = c.r * 0.20;
  float wsum = 0.20;
  float tol = 1.0 / (k0 * 0.06 + 0.0008);
  for (int i = 1; i <= 4; i++) {
    float g = i == 1 ? 0.17 : i == 2 ? 0.125 : i == 3 ? 0.075 : 0.035;
    for (int s = -1; s <= 1; s += 2) {
      vec4 t = textureLod(tIn, vUv + uStep * float(i * s), 0.0);
      float wgt = g * clamp(1.0 - abs(key(t) - k0) * tol, 0.0, 1.0);
      sum += t.r * wgt;
      wsum += wgt;
    }
  }
  gl_FragColor = vec4(sum / wsum, c.g, c.b, 1.0);
}`;

class ContactShadePass extends Pass {
  readonly target: THREE.WebGLRenderTarget;
  private temp: THREE.WebGLRenderTarget;
  private ao: THREE.ShaderMaterial;
  private blur: THREE.ShaderMaterial;
  private view: THREE.PerspectiveCamera;

  constructor(view: THREE.PerspectiveCamera, level: FinishLevel) {
    super('ContactShadePass');
    this.needsSwap = false;
    this.needsDepthTexture = true;
    this.view = view;
    const opts = { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, type: THREE.UnsignedByteType };
    this.target = new THREE.WebGLRenderTarget(1, 1, opts);
    this.temp = new THREE.WebGLRenderTarget(1, 1, opts);
    this.target.texture.name = 'ContactShade';
    this.ao = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: null as THREE.Texture | null },
        uPx: { value: new THREE.Vector2(1, 1) },
        uProj: { value: new THREE.Vector4() },
        uNearFar: { value: new THREE.Vector2(0.1, 1500) },
        uCamWorld: { value: view.matrixWorld },
        uRadius: { value: 0.8 },
        uScale: { value: 1 },
        uAspectInv: { value: 1 },
        uStrength: { value: 2.2 },
      },
      defines: { AO_SAMPLES: AO_SAMPLES[level], AO_TURNS: level === 'high' ? '7.0' : '5.0' },
      vertexShader: FULLSCREEN_VERT, fragmentShader: AO_FRAG,
      depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
    });
    this.blur = new THREE.ShaderMaterial({
      uniforms: { tIn: { value: null as THREE.Texture | null }, uStep: { value: new THREE.Vector2() } },
      vertexShader: FULLSCREEN_VERT, fragmentShader: AO_BLUR_FRAG,
      depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
    });
    this.fullscreenMaterial = this.ao;
  }

  override set mainCamera(value: THREE.Camera) {
    this.view = value as THREE.PerspectiveCamera;
  }

  setLevel(level: FinishLevel): void {
    if (this.ao.defines.AO_SAMPLES === AO_SAMPLES[level]) return;
    this.ao.defines.AO_SAMPLES = AO_SAMPLES[level];
    this.ao.defines.AO_TURNS = level === 'high' ? '7.0' : '5.0';
    this.ao.needsUpdate = true;
  }

  setStrength(radius: number, strength: number): void {
    this.ao.uniforms.uRadius.value = radius;
    this.ao.uniforms.uStrength.value = strength;
  }

  override setDepthTexture(depthTexture: THREE.Texture): void {
    this.ao.uniforms.tDepth.value = depthTexture;
  }

  // its two steps, for the warm-up (render/warm.ts)
  materials(): THREE.ShaderMaterial[] {
    return [this.ao, this.blur];
  }

  override setSize(width: number, height: number): void {
    const w = Math.max(1, Math.ceil(width / 2)), h = Math.max(1, Math.ceil(height / 2));
    this.target.setSize(w, h);
    this.temp.setSize(w, h);
    (this.ao.uniforms.uPx.value as THREE.Vector2).set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  override render(renderer: THREE.WebGLRenderer): void {
    const cam = this.view, u = this.ao.uniforms, p = cam.projectionMatrix.elements;
    (u.uProj.value as THREE.Vector4).set(2 / p[0], 2 / p[5], -1 / p[0], -1 / p[5]);
    (u.uNearFar.value as THREE.Vector2).set(cam.near, cam.far);
    u.uCamWorld.value = cam.matrixWorld;
    u.uScale.value = 0.5 * p[5];
    u.uAspectInv.value = p[0] / p[5];
    this.fullscreenMaterial = this.ao;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    const b = this.blur.uniforms;
    this.fullscreenMaterial = this.blur;
    b.tIn.value = this.target.texture;
    (b.uStep.value as THREE.Vector2).set(1 / this.target.width, 0);
    renderer.setRenderTarget(this.temp);
    renderer.render(this.scene, this.camera);
    b.tIn.value = this.temp.texture;
    (b.uStep.value as THREE.Vector2).set(0, 1 / this.target.height);
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
  }
}

// One bad pixel (not a number, or infinite) would be spread over the whole frame by the glow's blur, so bad pixels
// are blacked out and absurdly bright ones capped before the glow reads the picture. The contact shade is laid in
// here too, so the glow is of the shaded picture. Light itself (anything well over white) is not shaded: a flame
// in front of a dark corner stays a flame.
const SHADE_FRAG = /* glsl */ `
uniform sampler2D tShade;
uniform float uShade;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = inputColor.rgb;
  bool bad = !(c.r == c.r) || !(c.g == c.g) || !(c.b == c.b) || abs(c.r) > 1e30 || abs(c.g) > 1e30 || abs(c.b) > 1e30;
  c = bad ? vec3(0.0) : clamp(c, 0.0, 48.0);
  float open = texture2D(tShade, uv).r;
  open = mix(open, 1.0, smoothstep(0.9, 2.6, max(c.r, max(c.g, c.b))));
  // shade is a little blue: what is left in a corner is sky light
  c *= mix(vec3(1.0), mix(vec3(0.90, 0.95, 1.06) * open, vec3(open), open), uShade);
  #ifdef SHADE_ONLY
  c = vec3(texture2D(tShade, uv).r * 0.6);
  #endif
  outputColor = vec4(c, inputColor.a);
}`;

const FINISH_FRAG = /* glsl */ `
uniform float uExposure;
uniform float uVignette;
${gradeGlsl()}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = pictureGrade(max(inputColor.rgb, vec3(0.0)) * uExposure);
  vec2 q = uv - 0.5;
  c *= 1.0 - uVignette * smoothstep(0.25, 1.1, dot(q, q) * 2.0);
  // a dither finer than one step of the screen's 8 bits
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  c += (n - 0.5) * 2.2 * sqrt(max(c, vec3(0.0))) / 255.0;
  outputColor = vec4(c, inputColor.a);
}`;

export class Finish {
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private shadePass: ContactShadePass | null = null;
  private shade: Effect | null = null;
  private exposure: THREE.Uniform | null = null;
  private heat: HeatEffect | null = null;
  private heatPass: EffectPass | null = null;
  private bloom: BloomEffect | null = null;
  private size = new THREE.Vector2();
  private w = 0;
  private h = 0;
  private level: FinishLevel = 'high';
  private params = new URLSearchParams(location.search);

  private num(name: string, fallback: number): number {
    const v = this.params.get(name);
    const n = v === null || v === '' ? NaN : Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  private build(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const samples = Math.min(4, renderer.capabilities.maxSamples);
    const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: samples });
    this.composer = composer;
    this.renderPass = new RenderPass(scene, camera);
    composer.addPass(this.renderPass);

    const noShade = this.params.has('noao');
    const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    white.needsUpdate = true;
    if (!noShade) {
      this.shadePass = new ContactShadePass(camera, this.level);
      this.shadePass.setStrength(this.num('aor', 0.8), this.num('aok', 2.2));
      composer.addPass(this.shadePass);
    }
    this.shade = new Effect('ContactShade', SHADE_FRAG, {
      uniforms: new Map<string, THREE.Uniform>([
        ['tShade', new THREE.Uniform(this.shadePass ? this.shadePass.target.texture : white)],
        ['uShade', new THREE.Uniform(this.num('ao', 1.0))],
      ]),
      // ?aoview shows the contact shade alone
      defines: new Map<string, string>(this.params.has('aoview') ? [['SHADE_ONLY', '1']] : []),
    });
    composer.addPass(new EffectPass(camera, this.shade));
    // heat shimmer (a first jump's push): bends where the picture is read, before the glow so flames bend too
    this.heat = new HeatEffect();
    this.heatPass = new EffectPass(camera, this.heat);
    composer.addPass(this.heatPass);

    // Glow. What spreads is only the part of a pixel's light above the threshold, measured on its brightest
    // channel: a deep orange lens or a red lamp glows in its own colour as soon as that channel is over, and
    // sunlit white (0.75 to about 1) gives a faint soft halo, as white in the sun does to a camera. Turf, crowd
    // and painted panels are under the threshold and do not smear at all.
    const bloom = new BloomEffect({
      blendFunction: BlendFunction.ADD, mipmapBlur: true, luminanceThreshold: this.num('bloomt', 0.7), luminanceSmoothing: 0.25,
      intensity: this.num('bloom', 1.35), radius: 0.72, levels: 7,
    });
    this.bloom = bloom;
    const lum = bloom.luminanceMaterial;
    lum.fragmentShader = lum.fragmentShader
      .replace('float l=luminance(texel.rgb);', 'float l=max(texel.r,max(texel.g,texel.b));')
      .replace('mask=smoothstep(threshold,threshold+smoothing,l);', 'mask=max(l-threshold,0.0)/max(l,1e-4);');
    lum.needsUpdate = true;
    const finish = new Effect('Finish', FINISH_FRAG, {
      blendFunction: BlendFunction.SET,
      uniforms: new Map<string, THREE.Uniform>([
        ['uExposure', (this.exposure = new THREE.Uniform(GRADE.exposure))],
        ['uVignette', new THREE.Uniform(this.num('vignette', 0.16))],
      ]),
    });
    composer.addPass(new EffectPass(camera, bloom, finish));
    if (!this.params.has('oldbuffers')) this.lighten(composer);
  }

  // The composer gives every buffer what the scene's needs: 4x multisampling and a depth buffer, and it copies the
  // scene's depth into a third target for the contact shade. Only the scene needs them. The step after it (the shade
  // and the clamp) draws one full-screen triangle, where multisampling smooths nothing and depth is never read, yet
  // it paid for writing and resolving both: about a third of the whole finishing pass. So that buffer is plain (one
  // sample, no depth), and the contact shade and the heat shimmer read the scene's own depth, resolved from the
  // multisampled buffer, the same values the copy held. The picture is the same. (?oldbuffers keeps the composer's own, for comparing.)
  private lighten(composer: EffectComposer): void {
    // The shimmer reads the scene's depth while drawing into the scene's buffer. That is only fine when what it draws into
    // is a separate multisampled copy, which a few headsets' browsers do without.
    if (composer.multisampling === 0 || composer.getRenderer().extensions.has('WEBGL_multisampled_render_to_texture')) return;
    const C = composer as unknown as { inputBuffer: THREE.WebGLRenderTarget; outputBuffer: THREE.WebGLRenderTarget; depthRenderTarget: THREE.WebGLRenderTarget | null };
    const old = C.outputBuffer;
    const plain = new THREE.WebGLRenderTarget(Math.max(1, old.width), Math.max(1, old.height), {
      type: THREE.HalfFloatType, samples: 0, depthBuffer: false, stencilBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
    });
    plain.texture.name = 'EffectComposer.Buffer';
    old.depthTexture?.dispose();
    old.dispose();
    C.outputBuffer = plain;
    // the contact shade and the heat shimmer read the scene buffer's depth (nothing draws into that buffer before them)
    const input = C.inputBuffer;
    if (this.shadePass && input.depthTexture && this.renderPass) {
      this.renderPass.needsDepthBlit = false;
      for (const p of composer.passes) p.setDepthTexture(input.depthTexture);
      C.depthRenderTarget?.depthTexture?.dispose();
      C.depthRenderTarget?.dispose();
      C.depthRenderTarget = null;
    }
  }

  setLevel(level: FinishLevel): void {
    this.level = level;
    this.shadePass?.setLevel(level);
  }

  // build the pass and size it, and say what the scene is drawn into (for the warm-up, render/warm.ts)
  prepare(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): THREE.WebGLRenderTarget {
    if (!this.composer) this.build(renderer, scene, camera);
    this.fit(renderer);
    return (this.composer as unknown as { inputBuffer: THREE.WebGLRenderTarget }).inputBuffer;
  }

  // compile every step of the pass for the target it draws into, without drawing
  async warm(renderer: THREE.WebGLRenderer): Promise<void> {
    const composer = this.composer as unknown as { passes: Pass[]; inputBuffer: THREE.WebGLRenderTarget } | null;
    if (!composer) return;
    type Step = { pass: Pass; mats: THREE.Material[] };
    const steps: Step[] = [];
    const fs = (p: Pass): THREE.Material | null => (p as unknown as { fullscreenMaterial: THREE.Material | null }).fullscreenMaterial;
    for (const p of composer.passes) {
      if (p === this.shadePass && this.shadePass) steps.push({ pass: p, mats: this.shadePass.materials() });
      else { const m = fs(p); if (m) steps.push({ pass: p, mats: [m] }); }
    }
    const b = this.bloom as unknown as { luminancePass?: Pass; mipmapBlurPass?: Pass & { downsamplingMaterial: THREE.Material; upsamplingMaterial: THREE.Material } } | null;
    if (b?.luminancePass) { const m = fs(b.luminancePass); if (m) steps.push({ pass: b.luminancePass, mats: [m] }); }
    if (b?.mipmapBlurPass) steps.push({ pass: b.mipmapBlurPass, mats: [b.mipmapBlurPass.downsamplingMaterial, b.mipmapBlurPass.upsamplingMaterial] });
    // all handed to the driver first, then waited on together, so it links them side by side
    const linking: Promise<unknown>[] = [];
    for (const { pass, mats } of steps) {
      const P = pass as unknown as { scene: THREE.Scene; camera: THREE.Camera; fullscreenMaterial: THREE.Material | null; renderToScreen: boolean };
      if (!P.scene || !P.camera) continue;
      const keep = P.fullscreenMaterial;
      for (const m of mats) {
        P.fullscreenMaterial = m;
        const prev = renderer.getRenderTarget();
        renderer.setRenderTarget(P.renderToScreen ? null : composer.inputBuffer);
        linking.push(renderer.compileAsync(P.scene, P.camera));
        renderer.setRenderTarget(prev);
      }
      P.fullscreenMaterial = keep;
      await new Promise((r) => setTimeout(r, 0));
    }
    await Promise.all(linking);
  }

  private fit(renderer: THREE.WebGLRenderer): void {
    const composer = this.composer!;
    renderer.getSize(this.size);
    const ratio = renderer.getPixelRatio();
    if (this.size.x * ratio !== this.w || this.size.y * ratio !== this.h) {
      this.w = this.size.x * ratio;
      this.h = this.size.y * ratio;
      composer.setSize(this.size.x, this.size.y, false);
    }
  }

  // the buffers for a part of the screen (the composer's own setSize would resize the screen itself to match)
  private fitShare(renderer: THREE.WebGLRenderer, share: number): void {
    renderer.getSize(this.size);
    const ratio = renderer.getPixelRatio();
    const w = Math.max(1, Math.round(this.size.x * ratio * share)), h = Math.max(1, Math.floor(this.size.y * ratio));
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    const C = this.composer as unknown as { inputBuffer: THREE.WebGLRenderTarget; outputBuffer: THREE.WebGLRenderTarget; depthRenderTarget: THREE.WebGLRenderTarget | null; passes: Pass[] };
    C.inputBuffer.setSize(w, h);
    C.outputBuffer.setSize(w, h);
    C.depthRenderTarget?.setSize(w, h);
    for (const p of C.passes) p.setSize(w, h);
  }

  // share: how much of the screen's width this picture fills (a half with two players; the caller sets the viewport)
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, share = 1): boolean {
    if (!this.composer) this.build(renderer, scene, camera);
    const composer = this.composer!;
    if (share === 1) this.fit(renderer);
    else this.fitShare(renderer, share);
    this.renderPass!.mainScene = scene;
    this.renderPass!.mainCamera = camera;
    if (this.shadePass) this.shadePass.mainCamera = camera;
    this.exposure!.value = renderer.toneMappingExposure; // the renderer's, as the materials use when drawn direct
    if (this.heat && this.heatPass) {
      this.heatPass.enabled = this.heat.prepare(camera, (this.size.x * share) / Math.max(1, this.size.y));
    }
    composer.render();
    return true;
  }
}
