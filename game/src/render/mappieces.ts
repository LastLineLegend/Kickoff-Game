// A training map's pieces as they look: steel ramps, blocks and walls with lit edges, and glowing rings. What they are
// made of comes from game/maps.ts (the same outlines the car and ball feel), so the picture and the physics always agree.

import * as THREE from 'three';
import type { Game } from '../game/game.ts';
import type { MapRun } from '../game/maprun.ts';
import { type Piece, dimsOf, outline } from '../game/maps.ts';
import type { Subsystem } from '../game/systems.ts';
import { Space } from './space.ts';

// ---- colours to change ----
const STEEL = '#737c8a', EDGE = '#bfe0ff', ARROW = '#ffffff', RING = '#ff8a1f', RING_DONE = '#3ddc84', RING_FAR = '#58c7ff'; // far: a Sky Course's rings that are not the closest one
const EDGE_SIZE = 0.09; // thickness of the lit edges (metres)

type Tri = { pos: number[]; uv: number[] };

export class MapPieces implements Subsystem {
  private group = new THREE.Group();
  private shown: MapRun | null = null;
  private rings: THREE.Mesh[] = [];
  private steel = new THREE.MeshStandardMaterial({ color: STEEL, roughness: 0.55, metalness: 0.25, map: plates() });
  private edge = new THREE.MeshBasicMaterial({ color: EDGE });
  private arrow = new THREE.MeshBasicMaterial({ color: ARROW, map: arrows(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  private ring = new THREE.MeshBasicMaterial({ color: new THREE.Color(RING).multiplyScalar(1.6), fog: false });
  private ringLater = new THREE.MeshBasicMaterial({ color: RING, transparent: true, opacity: 0.3, depthWrite: false }); // a lesson's rings after the next one
  private ringFar = new THREE.MeshBasicMaterial({ color: new THREE.Color(RING_FAR).multiplyScalar(1.15), fog: false });
  private space: Space | null = null;
  private ringDone = new THREE.MeshBasicMaterial({ color: RING_DONE, transparent: true, opacity: 0.35, depthWrite: false });

  init(game: Game): void {
    game.bundle.sunMask.apply(this.steel);
    game.bundle.scene.add(this.group);
    // one speck of each material, hidden, so its shader is ready before the first map (render/warm.ts)
    const speck = new THREE.BoxGeometry(0.01, 0.01, 0.01);
    for (const m of [this.steel, this.edge, this.arrow, this.ring, this.ringLater, this.ringFar, this.ringDone]) {
      const s = new THREE.Mesh(speck, m);
      s.castShadow = s.receiveShadow = m === this.steel;
      s.visible = false;
      game.bundle.scene.add(s);
    }
    this.space = new Space(game);
    this.space.set(game, !!game.run?.sky);
    this.build(game.run);
  }
  onReset(game: Game): void {
    this.space?.set(game, !!game.run?.sky);
    if (game.run !== this.shown) this.build(game.run);
  }
  frame(game: Game): void {
    this.space?.frame(game);
    const run = this.shown;
    if (!run || run !== game.run) return;
    this.rings.forEach((r, i) => { r.material = run.passed[i] ? this.ringDone : run.lesson && i !== run.next ? this.ringLater : run.sky && i !== run.closest ? this.ringFar : this.ring; });
  }

  private build(run: MapRun | null): void {
    this.shown = run;
    for (const o of this.group.children) (o as THREE.Mesh).geometry.dispose();
    this.group.clear();
    this.rings = [];
    if (!run) return;
    const steel: Tri = { pos: [], uv: [] }, edge: Tri = { pos: [], uv: [] }, arrow: Tri = { pos: [], uv: [] };
    for (const p of run.map.pieces) {
      if (p.kind === 'ring') continue;
      solid(p, steel, edge, arrow);
    }
    const add = (t: Tri, m: THREE.Material): THREE.Mesh | null => {
      if (!t.pos.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(t.uv, 2));
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, m);
      this.group.add(mesh);
      return mesh;
    };
    const body = add(steel, this.steel);
    if (body) body.castShadow = body.receiveShadow = true;
    add(edge, this.edge);
    add(arrow, this.arrow);
    // rings, in the order the run counts them; in a map without a rings goal they are only there to look at
    for (const p of run.map.pieces.filter((q) => q.kind === 'ring')) {
      const inside = dimsOf(p)[0], thick = 0.09 + inside * 0.035;
      const mesh = new THREE.Mesh(new THREE.TorusGeometry(inside + thick, thick, 12, 56), this.ring);
      mesh.position.set(p.x, p.z, p.y);
      mesh.rotation.set((-(p.tilt ?? 0) * Math.PI) / 180, Math.PI / 2 - (p.turn * Math.PI) / 180, 0, 'YXZ');
      this.group.add(mesh);
      if (run.rings.includes(p)) this.rings.push(mesh);
    }
  }
}

// One solid piece: its outline pushed out to its width, every edge a thin lit bar, and arrows up a ramp.
function solid(p: Piece, steel: Tri, edge: Tri, arrow: Tri): void {
  const pts = outline(p, 0), half = dimsOf(p)[1] / 2;
  const a = (p.turn * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  // a point of the piece (along, up, across) in the scene
  const at = (l: number, u: number, w: number): THREE.Vector3 => new THREE.Vector3(p.x + l * cos - w * sin, p.z + u, p.y + l * sin + w * cos);
  const face = (t: Tri, q: THREE.Vector3[], uv: [number, number][]): void => {
    for (const i of [0, 1, 2, 0, 2, 3]) { const v = q[i]; t.pos.push(v.x, v.y, v.z); t.uv.push(...uv[i]); }
  };
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [l0, u0] = pts[i], [l1, u1] = pts[(i + 1) % n];
    const long = Math.hypot(l1 - l0, u1 - u0);
    // (wound so the outside is the front)
    face(steel, [at(l0, u0, -half), at(l0, u0, half), at(l1, u1, half), at(l1, u1, -half)].reverse(), [[long, 0], [long, half * 2], [0, half * 2], [0, 0]]);
    if (p.kind === 'ramp' && u0 > u1 && l0 > l1) { // the slope, from its top to its foot
      const w = Math.min(half, 2.2);
      face(arrow, [at(l0, u0, -w), at(l0, u0, w), at(l1, u1, w), at(l1, u1, -w)].reverse(), [[0, 0], [1, 0], [1, long / 2.4], [0, long / 2.4]]);
    }
    for (const w of [-half, half]) bar(edge, at(l0, u0, w), at(l1, u1, w));
    bar(edge, at(l0, u0, -half), at(l0, u0, half));
  }
  for (const s of [-1, 1]) {
    // the two ends: a fan from the first corner
    for (let i = 1; i + 1 < n; i++) {
      const tri = [pts[0], pts[i], pts[i + 1]];
      if (s < 0) tri.reverse();
      for (const [l, u] of tri) { const v = at(l, u, s * half); steel.pos.push(v.x, v.y, v.z); steel.uv.push(l, u); }
    }
  }
}
function bar(t: Tri, a: THREE.Vector3, b: THREE.Vector3): void {
  const g = new THREE.BoxGeometry(EDGE_SIZE, EDGE_SIZE, a.distanceTo(b) + EDGE_SIZE).toNonIndexed();
  g.applyMatrix4(new THREE.Matrix4().lookAt(b, a, Math.abs(a.y - b.y) > 0.99 * a.distanceTo(b) ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).setPosition(a.clone().lerp(b, 0.5)));
  t.pos.push(...g.getAttribute('position').array);
  t.uv.push(...g.getAttribute('uv').array);
  g.dispose();
}

const picture = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d') as CanvasRenderingContext2D);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
};
// steel plates two metres square, with a seam and a rivet in each corner
function plates(): THREE.CanvasTexture {
  const t = picture(256, 256, (g) => {
    g.fillStyle = '#e4e9f2';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#8590a6';
    g.lineWidth = 6;
    g.strokeRect(0, 0, 256, 256);
    g.fillStyle = '#9aa5ba';
    for (const x of [22, 234]) for (const y of [22, 234]) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
  });
  t.repeat.set(0.5, 0.5);
  return t;
}
function arrows(): THREE.CanvasTexture {
  return picture(256, 128, (g) => {
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 15;
    g.beginPath();
    g.moveTo(58, 92);
    g.lineTo(128, 34);
    g.lineTo(198, 92);
    g.stroke();
  });
}
