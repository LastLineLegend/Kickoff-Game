// Contact points between two oriented boxes (separating-axis test, then face clipping or an edge pair).

import { type M3, type V3, add, addScaled, cross, dot, len, m3Col, scale, sub, v3 } from './vec.ts';

export type BoxContact = { normal: V3; points: { p: V3; depth: number }[] }; // normal points from box B towards box A

type Poly = V3[];

function clip(poly: Poly, n: V3, offset: number): Poly {
  // keep the part where dot(p, n) <= offset
  const out: Poly = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = dot(a, n) - offset;
    const db = dot(b, n) - offset;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) out.push(addScaled(a, sub(b, a), da / (da - db)));
  }
  return out;
}

export function boxBoxContacts(ca: V3, ra: M3, ha: V3, cb: V3, rb: M3, hb: V3): BoxContact | null {
  const A = [m3Col(ra, 0), m3Col(ra, 1), m3Col(ra, 2)];
  const B = [m3Col(rb, 0), m3Col(rb, 1), m3Col(rb, 2)];
  const hA = [ha.x, ha.y, ha.z];
  const hB = [hb.x, hb.y, hb.z];
  const d = sub(cb, ca);
  let best = Infinity;
  let bestAxis = v3();
  let kind = 0; // 1 = face of A, 2 = face of B, 3 = edge pair
  let bi = 0, bj = 0;
  const test = (L: V3, k: number, i: number, j: number, bias: number): boolean => {
    const ra2 = hA[0] * Math.abs(dot(L, A[0])) + hA[1] * Math.abs(dot(L, A[1])) + hA[2] * Math.abs(dot(L, A[2]));
    const rb2 = hB[0] * Math.abs(dot(L, B[0])) + hB[1] * Math.abs(dot(L, B[1])) + hB[2] * Math.abs(dot(L, B[2]));
    const dist = dot(d, L);
    const overlap = ra2 + rb2 - Math.abs(dist);
    if (overlap < 0) return false;
    if (overlap * bias + (bias > 1 ? 1e-4 : 0) < best) {
      best = overlap;
      bestAxis = dist < 0 ? scale(L, -1) : L; // from A towards B
      kind = k; bi = i; bj = j;
    }
    return true;
  };
  for (let i = 0; i < 3; i++) if (!test(A[i], 1, i, 0, 1)) return null;
  for (let j = 0; j < 3; j++) if (!test(B[j], 2, 0, j, 1)) return null;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const c = cross(A[i], B[j]);
      const l = len(c);
      if (l < 1e-4) continue;
      if (!test(scale(c, 1 / l), 3, i, j, 1.05)) return null;
    }
  }
  const nAB = bestAxis;
  const normal = scale(nAB, -1);
  if (kind === 3) {
    // the two edges that touch
    let pA = ca;
    for (let k = 0; k < 3; k++) if (k !== bi) pA = addScaled(pA, A[k], (dot(nAB, A[k]) > 0 ? 1 : -1) * hA[k]);
    let pB = cb;
    for (let k = 0; k < 3; k++) if (k !== bj) pB = addScaled(pB, B[k], (dot(nAB, B[k]) > 0 ? -1 : 1) * hB[k]);
    const u = A[bi], v = B[bj];
    const w = sub(pA, pB);
    const uv = dot(u, v);
    const den = 1 - uv * uv;
    let s = 0, t = 0;
    if (den > 1e-6) {
      s = (uv * dot(v, w) - dot(u, w)) / den;
      t = (dot(v, w) - uv * dot(u, w)) / den;
    }
    s = Math.max(-hA[bi], Math.min(hA[bi], s));
    t = Math.max(-hB[bj], Math.min(hB[bj], t));
    const qa = addScaled(pA, u, s);
    const qb = addScaled(pB, v, t);
    return { normal, points: [{ p: scale(add(qa, qb), 0.5), depth: best }] };
  }
  // face contact: clip the other box's facing side against this face
  const refIsA = kind === 1;
  const cRef = refIsA ? ca : cb;
  const R = refIsA ? A : B;
  const hR = refIsA ? hA : hB;
  const cInc = refIsA ? cb : ca;
  const I = refIsA ? B : A;
  const hI = refIsA ? hB : hA;
  const refIdx = refIsA ? bi : bj;
  const refNormal = refIsA ? nAB : scale(nAB, -1); // out of the reference box, towards the other
  let k = 0, kd = -1;
  for (let i = 0; i < 3; i++) {
    const a = Math.abs(dot(refNormal, I[i]));
    if (a > kd) { kd = a; k = i; }
  }
  const sgn = dot(refNormal, I[k]) > 0 ? -1 : 1;
  const fc = addScaled(cInc, I[k], sgn * hI[k]);
  const u = (k + 1) % 3, v = (k + 2) % 3;
  let poly: Poly = [
    add(add(fc, scale(I[u], hI[u])), scale(I[v], hI[v])),
    add(add(fc, scale(I[u], -hI[u])), scale(I[v], hI[v])),
    add(add(fc, scale(I[u], -hI[u])), scale(I[v], -hI[v])),
    add(add(fc, scale(I[u], hI[u])), scale(I[v], -hI[v])),
  ];
  for (let t = 1; t <= 2 && poly.length; t++) {
    const ax = (refIdx + t) % 3;
    const c0 = dot(cRef, R[ax]);
    poly = clip(poly, R[ax], c0 + hR[ax]);
    poly = clip(poly, scale(R[ax], -1), -c0 + hR[ax]);
  }
  const points: { p: V3; depth: number }[] = [];
  const face = dot(cRef, refNormal) + hR[refIdx];
  for (const p of poly) {
    const sep = dot(p, refNormal) - face;
    if (sep <= 0) points.push({ p, depth: -sep });
  }
  if (!points.length) return null;
  // at most four, keeping the deepest
  points.sort((a, b) => b.depth - a.depth);
  return { normal, points: points.slice(0, 4) };
}
