// Skid marks: the dark lines a sliding car's back wheels leave on the turf.
//
// Every mark is one short flat piece from where the wheel was to where it is now. A piece is written to the graphics
// card once, when it is made, and never touched again: the shader works out from the clock how far it has faded. All
// the marks on the pitch are one draw call. There is room for a fixed number of pieces; when they run out the oldest
// are used again, and those thin out first, so none ever pops away.

import * as THREE from 'three';

const MAX = 1536; // pieces kept (half as many on the low tier)
const STEP = 0.4; // metres between pieces: smaller = smoother curves, but fewer metres of marks
const WIDTH = 0.19; // metres, a tyre's tread
const SECONDS = 7; // how long a mark lasts
const DARK = 0.62; // how dark a fresh mark is, 0 (nothing) .. 1 (black)
const Y = 0.012; // metres over the turf
const JUMP = 4; // metres: a wheel that moved further than this in a frame was put somewhere else

const VERT = /* glsl */ `
attribute vec4 aMark; // across the mark (-1 or 1), how hard the tyre slid, when it was made, the piece's number
uniform float uTime;
uniform float uHead;
uniform float uRoom;
varying vec3 vMark;
varying vec2 vGround;
void main() {
  float old = (uTime - aMark.z) / ${SECONDS.toFixed(1)};
  float left = 1.0 - (uHead - aMark.w) / uRoom; // 1 just made .. 0 about to be used again
  float a = aMark.y * (1.0 - smoothstep(0.35, 1.0, old)) * smoothstep(0.0, 0.15, left);
  vMark = vec3(aMark.x, a, 0.0);
  vGround = position.xz;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  // a piece that has faded is folded away, so it costs no pixels
  if (a < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const FRAG = /* glsl */ `
varying vec3 vMark;
varying vec2 vGround;
void main() {
  float x = abs(vMark.x);
  // two darker edges and a lighter middle, as a tyre's shoulders press harder; broken up a little by the grass
  float tread = (1.0 - smoothstep(0.7, 1.0, x)) * (0.72 + 0.28 * smoothstep(0.1, 0.6, x));
  float grain = 0.85 + 0.15 * sin(vGround.x * 41.0 + sin(vGround.y * 37.0) * 2.0);
  gl_FragColor = vec4(0.012, 0.011, 0.007, vMark.y * tread * grain * ${DARK.toFixed(2)});
}
`;

export class Skids {
  readonly mesh: THREE.Mesh;
  private pos = new Float32Array(MAX * 12);
  private mark = new Float32Array(MAX * 16);
  private posAttr: THREE.BufferAttribute;
  private markAttr: THREE.BufferAttribute;
  private geo = new THREE.BufferGeometry();
  private uniforms = { uTime: { value: 0 }, uHead: { value: 0 }, uRoom: { value: MAX } };
  private made = 0; // pieces made since the start: the newest one's number
  private from = 0; // the first piece not sent to the graphics card yet
  private room = MAX;
  // each wheel: is it marking, where its last piece ended (middle, and both edges), and how hard it slid there
  private on: Uint8Array;
  private last: Float32Array;

  constructor(wheels: number) {
    this.on = new Uint8Array(wheels);
    this.last = new Float32Array(wheels * 7);
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.markAttr = new THREE.BufferAttribute(this.mark, 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('aMark', this.markAttr);
    const index = new Uint16Array(MAX * 6);
    for (let i = 0; i < MAX; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    this.geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.geo.setDrawRange(0, 6); // (one empty piece is always drawn, so the shader is ready before the first slide)
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }));
    this.mesh.name = 'skid-marks';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1; // under the light on the grass, the ball's ring and everything else
  }

  // call every frame for every wheel: where it touches the turf (metres) and how hard it slides, 0 (not at all) .. 1
  feed(wheel: number, x: number, z: number, slide: number, time: number): void {
    if (slide <= 0) { this.on[wheel] = 0; return; }
    const L = this.last, k = wheel * 7;
    if (!this.on[wheel]) {
      this.on[wheel] = 1;
      L[k] = x; L[k + 1] = z;
      L[k + 2] = NaN; // no edges yet: the first piece makes its own
      L[k + 6] = 0; // a mark starts from nothing
      return;
    }
    const dx = x - L[k], dz = z - L[k + 1];
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < STEP) return;
    if (d > JUMP) { this.on[wheel] = 0; return; }
    const ex = (-dz / d) * WIDTH * 0.5, ez = (dx / d) * WIDTH * 0.5; // from the middle to an edge
    if (Number.isNaN(L[k + 2])) { L[k + 2] = L[k] - ex; L[k + 3] = L[k + 1] - ez; L[k + 4] = L[k] + ex; L[k + 5] = L[k + 1] + ez; }
    const slot = this.made % this.room;
    this.made++;
    const p = this.pos, m = this.mark;
    let i = slot * 12;
    p[i++] = L[k + 2]; p[i++] = Y; p[i++] = L[k + 3];
    p[i++] = L[k + 4]; p[i++] = Y; p[i++] = L[k + 5];
    L[k] = x; L[k + 1] = z;
    L[k + 2] = x - ex; L[k + 3] = z - ez; L[k + 4] = x + ex; L[k + 5] = z + ez;
    p[i++] = L[k + 2]; p[i++] = Y; p[i++] = L[k + 3];
    p[i++] = L[k + 4]; p[i++] = Y; p[i++] = L[k + 5];
    i = slot * 16;
    for (let c = 0; c < 4; c++) {
      m[i++] = c % 2 ? 1 : -1;
      m[i++] = c < 2 ? L[k + 6] : slide;
      m[i++] = time;
      m[i++] = this.made;
    }
    L[k + 6] = slide;
  }

  // once a frame, after the wheels: only the pieces made since the last frame are sent
  end(time: number, low: boolean): void {
    const room = low ? MAX / 2 : MAX;
    if (room !== this.room) { this.room = room; this.clear(); }
    this.uniforms.uTime.value = time;
    this.uniforms.uHead.value = this.made;
    this.uniforms.uRoom.value = this.room;
    const n = Math.min(this.made - this.from, this.room);
    if (n <= 0) return;
    const a = (this.made - n) % this.room, first = Math.min(n, this.room - a);
    for (const [attr, size] of [[this.posAttr, 12], [this.markAttr, 16]] as const) {
      // (three empties this list once it has sent them; it only grows while nothing is drawn, as behind a loading cover)
      if (attr.updateRanges.length > 60) { attr.clearUpdateRanges(); attr.addUpdateRange(0, attr.array.length); }
      attr.addUpdateRange(a * size, first * size);
      if (n > first) attr.addUpdateRange(0, (n - first) * size);
      attr.needsUpdate = true;
    }
    this.from = this.made;
    this.geo.setDrawRange(0, Math.min(this.made, this.room) * 6);
  }

  clear(): void {
    this.on.fill(0);
    this.made = this.from = 0;
    this.mark.fill(0, 0, 16);
    this.geo.setDrawRange(0, 6);
    this.markAttr.addUpdateRange(0, 16);
    this.markAttr.needsUpdate = true;
  }
}
