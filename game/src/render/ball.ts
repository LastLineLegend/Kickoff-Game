// Dresses the ball in its plated textures (made by assets-src/ball/make_neon.py) and lights its neon dots.
// The dots glow in the colour of the half the ball is in: blue at the blue end, orange at the orange end, and white
// as it crosses halfway. One picture carries three things, so this costs no more textures than the ball it replaced:
// red = where the dots are, green = how rough the surface is, blue = how metallic.
import * as THREE from 'three';

// ---- change these to taste ----
const BLUE = new THREE.Color(0.02, 0.32, 1.0); // red, green, blue: how much of each, 0 to 1
const ORANGE = new THREE.Color(1.0, 0.27, 0.01);
const MIDDLE = new THREE.Color(0.75, 0.8, 0.85); // on the halfway line
const GLOW = 3.2; // how bright the dots are
// *** YOUR SPOT: the glowing ball *** Homing Ball only. Change one number at a time, save, and look.
const SHINE = 0.55; // how brightly the plates themselves glow: 0 is only the dots, 1 is so bright that the plates are hard to see
export const TRAIL = 0.8; // how long the light behind it lasts, in seconds: a bigger number is a longer trail
// ----
const FADE = 3; // metres either side of halfway over which the colour changes

export async function dressBall(ball: THREE.Mesh, renderer: THREE.WebGLRenderer): Promise<void> {
  const m = ball.material as THREE.MeshStandardMaterial;
  const loader = new THREE.TextureLoader();
  const [map, normal, orm] = await Promise.all([
    loader.loadAsync('./ball/neon_albedo.jpg'),
    loader.loadAsync('./ball/neon_normal.webp'),
    loader.loadAsync('./ball/neon_orm.jpg'),
  ]);
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, normal, orm]) {
    t.anisotropy = aniso;
    t.wrapS = THREE.RepeatWrapping;
  }
  m.map = map;
  m.normalMap = normal;
  m.normalScale.set(1, 1);
  m.roughnessMap = orm;
  m.metalnessMap = orm;
  m.roughness = 1;
  m.metalness = 1;
  m.color.set('#ffffff');

  // the dots' light is added on top of the daylight, so they glow in the shade too
  const neon = { value: new THREE.Color() }, whole = { value: 0 };
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, r): void => {
    before.call(m, shader, r);
    shader.uniforms.uNeon = neon;
    shader.uniforms.uWhole = whole;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uNeon;\nuniform float uWhole;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uNeon * texelRoughness.r;\nfloat plate = clamp(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) * 1.6, 0.0, 1.0);\nfloat rim = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);\ntotalEmissiveRadiance += uNeon * uWhole * (0.12 + 0.55 * plate + 0.9 * rim * rim);\ndiffuseColor.rgb *= 1.0 - 0.9 * texelRoughness.r;');
  };
  m.customProgramCacheKey = (): string => key + '+neon';
  // which half is the ball in? (-z is the blue end) In Homing Ball: which team is it flying for? 0 is nobody yet: white. (game.ts says)
  ball.onBeforeRender = (): void => {
    const side = (ball.userData.side as number | null | undefined) ?? THREE.MathUtils.clamp(ball.position.z / FADE, -1, 1);
    whole.value = ball.userData.homing ? SHINE : 0;
    neon.value.copy(MIDDLE).lerp(side < 0 ? BLUE : ORANGE, Math.abs(side)).multiplyScalar(GLOW);
  };
  m.needsUpdate = true;
  // a finer sphere, so the silhouette stays round when the ball fills the screen
  const r = (ball.geometry as THREE.SphereGeometry).parameters?.radius;
  if (r) {
    ball.geometry.dispose();
    ball.geometry = new THREE.SphereGeometry(r, 64, 40);
  }
}

// ---- Volleyball's beach ball: six shiny panels and a white cap at each end. Change the colours here ----
const PANELS = ['#f6f3ea', '#e8352b', '#ffc91f', '#f6f3ea', '#1b7fe0', '#23b573'];
export function beachBall(): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas'), W = (c.width = 1024), H = (c.height = 512), n = PANELS.length;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  PANELS.forEach((p, i) => { g.fillStyle = p; g.fillRect((i * W) / n, 0, W / n + 1, H); });
  g.fillStyle = 'rgba(0, 0, 0, 0.16)'; // the seams
  for (let i = 0; i < n; i++) g.fillRect((i * W) / n - 1.5, 0, 3, H);
  for (const y of [0, H - 44]) { g.fillStyle = PANELS[0]; g.fillRect(0, y, W, 44); g.fillStyle = 'rgba(0, 0, 0, 0.16)'; g.fillRect(0, y ? y - 3 : 44, W, 3); }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.38, metalness: 0 });
}
