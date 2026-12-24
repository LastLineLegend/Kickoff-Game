// The empty space a Sky Course is flown in: a dome of stars round the camera in place of the pitch and the stadium, which
// are only hidden, so leaving is instant.

import * as THREE from 'three';
import type { Game } from '../game/game.ts';
import { hideArena } from './modearenas.ts';

// ---- colours to change ----
const TOP = '#141b36', MIDDLE = '#2b3157', GLOW = '#6b5f8a', BOTTOM = '#171d3a';
const STARS = 1500;

export class Space {
  private dome: THREE.Mesh;
  private on = false;

  constructor(game: Game) {
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 20), new THREE.MeshBasicMaterial({ map: sky(), side: THREE.BackSide, fog: false, depthWrite: false }));
    this.dome.name = 'space';
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    this.dome.visible = false; // (still made ready behind the loading cover: render/warm.ts)
    game.bundle.scene.add(this.dome);
  }

  set(game: Game, on: boolean): void {
    if (on === this.on) return;
    this.on = this.dome.visible = on;
    hideArena(game, 'space', on);
    const pads = game.bundle.scene.getObjectByName('boost-pads');
    if (pads) pads.visible = !on;
  }
  frame(game: Game): void {
    if (this.on) this.dome.position.copy(game.bundle.camera.position);
  }
}

// The dome's picture: a soft band of colour round the middle, and stars all over (the same ones every time).
function sky(): THREE.CanvasTexture {
  const W = 4096, H = 2048;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const fade = g.createLinearGradient(0, 0, 0, H);
  fade.addColorStop(0, TOP);
  fade.addColorStop(0.4, MIDDLE);
  fade.addColorStop(0.52, GLOW);
  fade.addColorStop(0.64, MIDDLE);
  fade.addColorStop(1, BOTTOM);
  g.fillStyle = fade;
  g.fillRect(0, 0, W, H);
  let seed = 7;
  const any = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < STARS; i++) {
    const up = any() * 2 - 1; // even over the dome, so not crowded at the top
    const y = (Math.acos(up) / Math.PI) * H, x = any() * W, r = 0.8 + any() ** 6 * 3.2;
    const wide = 1 / Math.max(0.12, Math.sqrt(1 - up * up)); // the picture is squeezed towards the top and bottom
    g.fillStyle = `rgba(255,255,255,${(0.45 + any() * 0.55).toFixed(2)})`;
    g.beginPath();
    g.ellipse(x, y, r * wide, r, 0, 0, 7);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}
