// Sky, image-based ambient light, and the plain ground that stands in until the stadium is there.

import * as THREE from 'three';
import { linkPmrem, slicer } from '../warm.ts';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type SkyHandle = {
  ground: THREE.Mesh; // the stand-in ground beyond the shell (removed once a stadium is loaded)
  ready: Promise<void>; // settles when both sky files have loaded or failed
};

// ---- haze ----
// The air in the picture. Two parts, both worked out per pixel from where the surface is and where the camera is:
//  - a low pale mist OUTSIDE the pitch's walls: over the apron, at the foot of the stands, round the skyline's
//    feet. A surface gets it by how low it stands and by how much of the line of sight to it is beyond the walls,
//    so the pitch itself stays clear, the wall reads against a pale band behind it, and the stands above that
//    band keep their darks from every camera height;
//  - a thin veil of the arena's own air, inside the walls: it starts some way from the camera, is thickest at the
//    floor and thins out with height, and never takes more than a set share of a surface. It is what makes the
//    far wall, its glass and the goal at the other end sit back in soft aerial depth while the ball and the cars
//    at play distances stay clear. Worked out along the part of the line of sight inside the walls only, so
//    what stands beyond them gets the same veil as the wall in front of it and no more (their own air is the
//    mist), and the stands high up, seen along a rising line of sight, get little of it;
//  - a veil with distance that only starts far out, for the city beyond the stadium.
// It replaces three's fog in every material that has fog on (built-in ones and any shader that includes the fog
// chunks), and it is laid in before tone mapping, so the picture is the same whether the frame goes through the
// finishing pass or straight to the screen. `scene.fog` must be set for materials to get it at all.
export type Haze = {
  box: [number, number]; // half-size of the clear space in plan (metres): the pitch out to just beyond its walls
  mist: number; // density of the mist at the ground outside the walls (per metre)
  mistLow: number; // up to this height the mist is whole (metres)...
  mistHigh: number; // ...and by this height it is gone
  veil: number; // density of the arena's air at the floor, inside the walls (per metre)...
  veilStart: number; // ...from this far from the camera (metres)...
  veilHeight: number; // ...thinning to a third of that every this many metres up...
  veilMax: number; // ...and never taking more than this share of what is behind it
  air: number; // density of the veil with distance (per metre)
  airStart: number; // where the veil starts (metres from the camera)
  color: [number, number, number]; // scene light, linear
};

const glslNumber = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));

export function installHaze(h: Haze): void {
  const C = THREE.ShaderChunk as Record<string, string>;
  const f = glslNumber;
  C.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
	varying float vFogDepth;
	varying vec3 vHazeW;
#endif
`;
  C.fog_vertex = /* glsl */ `
#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	vHazeW = cameraPosition + mvPosition.xyz * mat3( viewMatrix );
#endif
`;
  C.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vHazeW;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
	#define PICTURE_HAZE
	vec3 pictureHaze( vec3 col ) {
		vec3 ray = vHazeW - cameraPosition;
		float d = length( ray );
		vec3 r = ray / max( d, 1e-4 );
		// how far along the ray the clear space ends
		vec2 edge = ( vec2( ${f(h.box[0])}, ${f(h.box[1])} ) - cameraPosition.xz * sign( r.xz ) ) / max( abs( r.xz ), vec2( 1e-5 ) );
		float tIn = clamp( min( edge.x, edge.y ), 0.0, d );
		// the rest of it is in the mist, as far as the surface stands low enough
		float low = 1.0 - smoothstep( ${f(h.mistLow)}, ${f(h.mistHigh)}, vHazeW.y );
		float tau = ${f(h.mist)} * ( d - tIn ) * low + ${f(h.air)} * max( d - ${f(h.airStart)}, 0.0 );
		vec3 hazeCol = vec3( ${f(h.color[0])}, ${f(h.color[1])}, ${f(h.color[2])} );
		// the arena's own air: density k * exp( - height / H ) integrated along the ray from veilStart to where it
		// leaves the walls (exact for a straight ray; (1 - e^-x) / x falls back to its series when the ray is level)
		float t0 = ${f(h.veilStart)};
		float span = max( tIn - t0, 0.0 );
		float y0 = max( cameraPosition.y + r.y * t0, 0.0 );
		float x = r.y * span / ${f(h.veilHeight)};
		float share = abs( x ) < 1e-3 ? 1.0 - 0.5 * x : ( 1.0 - exp( - x ) ) / x;
		float veil = min( 1.0 - exp( - ${f(h.veil)} * exp( - y0 / ${f(h.veilHeight)} ) * span * share ), ${f(h.veilMax)} );
		col = mix( col, hazeCol, veil );
		return mix( col, hazeCol, 1.0 - exp( - tau ) );
	}
#endif
`;
  // three lays fog in after tone mapping; the haze is light in the scene, so it goes in before (see below)
  C.fog_fragment = '';
  C.tonemapping_fragment = /* glsl */ `
#ifdef PICTURE_HAZE
	gl_FragColor.rgb = pictureHaze( gl_FragColor.rgb );
#endif
#if defined( TONE_MAPPING )
	gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif
`;
}

// A plain blue gradient, used until (or instead of) the sky picture.
function gradientSky(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#2f63bd');
  grad.addColorStop(0.42, '#86b3e6');
  grad.addColorStop(0.5, '#d3e3f2');
  grad.addColorStop(0.54, '#aab7c2');
  grad.addColorStop(1, '#8e99a3');
  g.fillStyle = grad;
  g.fillRect(0, 0, 16, 256);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Where the sun is in the sky picture and its light (assets-src/stadium/sky_info.json): 47.9 degrees up, at this
// angle round the compass (atan2 of z over x).
const PICTURE_SUN_AZIMUTH = Math.atan2(-0.3723406637525904, -0.5577240391870402);

// The sky picture was made for a flatter tone curve: its clouds come out grey under the game's. This lifts what is
// pale in it (the clouds, the glow round the sun) towards white and leaves the blue alone. Done once, as it loads.
async function sunlitClouds(t: THREE.Texture): Promise<THREE.Texture> {
  const asked = new URLSearchParams(location.search).get('clouds');
  const strength = asked !== null && asked !== '' ? Number(asked) : 0.55;
  const img = t.image as HTMLImageElement;
  if (!(strength > 0) || !img?.width) return t;
  try {
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    const g = cv.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    const data = g.getImageData(0, 0, cv.width, cv.height);
    const d = data.data;
    // (in slices, so the browser keeps answering while it works)
    const SLICE = 4 * 16384;
    const pace = slicer(8);
    for (let s0 = 0; s0 < d.length; s0 += SLICE) {
      const s1 = Math.min(d.length, s0 + SLICE);
      for (let i = s0; i < s1; i += 4) {
        const pale = (Math.min(d[i], d[i + 1], d[i + 2]) / 255 - 0.5) / 0.35;
        if (pale <= 0) continue;
        const k = pale >= 1 ? strength : pale * pale * (3 - 2 * pale) * strength;
        d[i] += (255 - d[i]) * k;
        d[i + 1] += (255 - d[i + 1]) * k;
        d[i + 2] += (255 - d[i + 2]) * k;
      }
      await pace();
    }
    g.putImageData(data, 0, 0);
    const out = new THREE.CanvasTexture(cv);
    t.dispose();
    return out;
  } catch {
    return t;
  }
}

// Loads `sky.jpg` (what you see) and `sky_1k.hdr` (what lights the scene). Each is optional: without the picture
// a gradient stays, without the HDR a neutral studio light stays. `onSky` gets the picture for reflections.
// Both are turned round the compass so the picture's sun stands where the game's sun (`sun`, pointing at it) is.
export function setupSky(renderer: THREE.WebGLRenderer, scene: THREE.Scene, base: string, onSky: (sky: THREE.Texture | null) => void, sun?: THREE.Vector3): SkyHandle {
  const asked = new URLSearchParams(location.search).get('skyrot');
  const turn = asked !== null && asked !== '' ? (Number(asked) * Math.PI) / 180 : sun ? PICTURE_SUN_AZIMUTH - Math.atan2(sun.z, sun.x) : 0;
  scene.backgroundRotation.set(0, turn, 0);
  scene.environmentRotation.set(0, turn, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  // (no stand-in ambient while loading: nothing is drawn until the warm-up behind the cover, render/warm.ts, and
  // making one linked its shaders at once, freezing the page. A studio light stands in only if the HDR is missing.)
  const studio = (): void => {
    const standIn = pmrem.fromScene(new RoomEnvironment(), 0.04, 0.1, 100, { size: 256 });
    scene.environment = standIn.texture;
  };
  scene.background = gradientSky();
  scene.backgroundIntensity = 1;

  const picture = new Promise<void>((resolve) => {
    new THREE.TextureLoader().load(base + 'sky.jpg', async (loaded) => {
      const t = await sunlitClouds(loaded);
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = 4;
      const old = scene.background;
      scene.background = t;
      if (old instanceof THREE.Texture) old.dispose();
      onSky(t);
      resolve();
    }, undefined, () => resolve());
  });
  const light = new Promise<void>((resolve) => {
    const loader = new HDRLoader();
    loader.setDataType(THREE.FloatType);
    loader.load(base + 'sky_1k.hdr', async (t) => {
      // the sun is its own light with its own shadows: take it out of the ambient, or everything is lit twice
      const d = t.image.data as Float32Array;
      const w = t.image.width as number, h = t.image.height as number;
      const CAP = 6;
      for (let i = 0; i < d.length; i += 4) {
        const m = Math.max(d[i], d[i + 1], d[i + 2]);
        if (m > CAP) {
          const k = CAP / m;
          d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
        }
      }
      // below the horizon the picture is a blurred mirror of the sky; what is really there is ground and stands
      for (let y = Math.floor(h * 0.5); y < h; y++) {
        const f = Math.min(1, (y - h * 0.5) / (h * 0.06));
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          d[i] += (0.16 - d[i]) * f;
          d[i + 1] += (0.2 - d[i + 1]) * f;
          d[i + 2] += (0.15 - d[i + 2]) * f;
        }
      }
      t.needsUpdate = true;
      t.mapping = THREE.EquirectangularReflectionMapping;
      await linkPmrem(renderer, pmrem, t);
      const env = pmrem.fromEquirectangular(t);
      scene.environment = env.texture;
      t.dispose();
      pmrem.dispose();
      resolve();
    }, undefined, () => {
      studio();
      pmrem.dispose();
      resolve();
    });
  });

  // ground beyond the shell: a wide dish a little below the pitch, fading into the haze
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(900, 64),
    new THREE.MeshStandardMaterial({ color: '#59615c', roughness: 0.95, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.6;
  ground.name = 'pitch-standin-ground';
  scene.add(ground);

  return { ground, ready: Promise.all([picture, light]).then(() => undefined) };
}
