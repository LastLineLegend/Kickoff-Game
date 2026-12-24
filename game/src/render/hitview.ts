// ?hitbox: what everyone collides with, drawn over the game. Pink: the box against the pitch and the other players (the
// car's). Blue: what the ball meets. Yellow: the leg he is kicking with.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Game } from '../game/game.ts';
import type { Subsystem } from '../game/systems.ts';
import { blocking, bodyShape, leg } from '../sim/fighter.ts';

const M = 0.5;
type View = { root: THREE.Object3D; box: THREE.Mesh; leg: THREE.Mesh; key: string };
const mat = (color: string, opacity: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest: false });
export class HitView implements Subsystem {
  private views: View[] = [];
  onReset(): void { this.views = []; }
  frame(game: Game): void {
    for (let i = 0; i < game.world.cars.length; i++) {
      const car = game.world.cars[i], root = game.visuals[i]?.root;
      if (!root || !car.fighter) continue;
      let v = this.views[i];
      if (!v || v.root !== root) {
        v = this.views[i] = { root, box: new THREE.Mesh(new THREE.BufferGeometry(), mat('#27a8ff', 0.3)), leg: new THREE.Mesh(new THREE.BufferGeometry(), mat('#ffd400', 0.65)), key: '' };
        for (const m of [v.box, v.leg]) { m.renderOrder = 98; m.frustumCulled = false; root.add(m); }
      }
      const s = bodyShape(car);
      const key = [s.he.x, s.he.y, s.he.z, s.r].map((x) => x.toFixed(2)).join();
      if (key !== v.key) {
        v.key = key;
        v.box.geometry.dispose();
        v.box.geometry = new RoundedBoxGeometry((s.he.y + s.r) * 2 * M, (s.he.z + s.r) * 2 * M, (s.he.x + s.r) * 2 * M, 5, Math.max(0.002, s.r * M));
      }
      (v.box.material as THREE.MeshBasicMaterial).color.set(blocking(car.fighter) ? '#35d07f' : '#27a8ff'); // green: blocking
      v.box.position.set(-s.c.y * M, s.c.z * M, s.c.x * M);
      const l = leg(car.fighter);
      v.leg.visible = l !== null;
      if (l) {
        const a = new THREE.Vector3(-l.a.y * M, l.a.z * M, l.a.x * M), b = new THREE.Vector3(-l.b.y * M, l.b.z * M, l.b.x * M);
        v.leg.geometry.dispose();
        v.leg.geometry = new THREE.CapsuleGeometry(l.r * M, a.distanceTo(b), 6, 14);
        v.leg.position.copy(a).add(b).multiplyScalar(0.5);
        v.leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      }
    }
  }
}
