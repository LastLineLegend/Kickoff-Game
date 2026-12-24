// The picture's finishing pass (render/fx/bloom.ts): contact shade, glow, the tone curve and grade.
// 'high' gets all of it, 'medium' a cheaper contact shade. On the 'low' tier and with ?nobloom there is no pass at
// all: the game draws straight to the screen, where every material applies the same tone curve and grade itself
// (and the haze, the sun and the sky are in the materials on every tier).

import type * as THREE from 'three';
import type { Game } from '../game/game.ts';
import type { Subsystem } from '../game/systems.ts';
import { Finish } from './fx/bloom.ts';
import { FX } from './fx/particles.ts';

export class Post implements Subsystem {
  private finish = new Finish();
  private off = new URLSearchParams(location.search).has('nobloom');

  init(game: Game): void {
    game.postDraw = (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, share = 1): boolean => {
      const quality = game.bundle.quality;
      const on = !(this.off || quality === 'low');
      FX.hdr.value = on ? 1 : 0; // effects may write colours brighter than white only when this pass will tone map them
      if (!on) return false;
      this.finish.setLevel(quality === 'medium' ? 'medium' : 'high');
      return this.finish.render(renderer, scene, camera, share);
    };
    game.postPrepare = (renderer, scene, camera) => {
      const quality = game.bundle.quality;
      if (this.off || quality === 'low') return null;
      this.finish.setLevel(quality === 'medium' ? 'medium' : 'high');
      return this.finish.prepare(renderer, scene, camera);
    };
    game.postWarm = (renderer) => (this.off || game.bundle.quality === 'low' ? Promise.resolve() : this.finish.warm(renderer));
  }
}
