// Small vector, matrix and quaternion helpers for the simulation.
// Coordinates: X and Y span the pitch (Y runs goal to goal), Z is up.
// A car's local axes are forward = +X, right = +Y, up = +Z.

export type V3 = { x: number; y: number; z: number };
// Row-major 3x3. Columns are a body's forward, right and up axes in world space.
export type M3 = [number, number, number, number, number, number, number, number, number];
export type Quat = { x: number; y: number; z: number; w: number };

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const copy = (a: V3): V3 => ({ x: a.x, y: a.y, z: a.z });
export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const addScaled = (a: V3, b: V3, s: number): V3 => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const len2 = (a: V3): number => a.x * a.x + a.y * a.y + a.z * a.z;
export const len = (a: V3): number => Math.sqrt(len2(a));
export const neg = (a: V3): V3 => ({ x: -a.x, y: -a.y, z: -a.z });
export const norm = (a: V3): V3 => {
  const l = len(a);
  return l > 1e-12 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: 0, y: 0, z: 0 };
};
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const sgn = (x: number): number => (x > 0 ? 1 : x < 0 ? -1 : 0);

export const m3Identity = (): M3 => [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const m3Col = (m: M3, c: number): V3 => ({ x: m[c], y: m[3 + c], z: m[6 + c] });
export const m3MulV = (m: M3, v: V3): V3 => ({
  x: m[0] * v.x + m[1] * v.y + m[2] * v.z,
  y: m[3] * v.x + m[4] * v.y + m[5] * v.z,
  z: m[6] * v.x + m[7] * v.y + m[8] * v.z,
});
export const m3TMulV = (m: M3, v: V3): V3 => ({
  x: m[0] * v.x + m[3] * v.y + m[6] * v.z,
  y: m[1] * v.x + m[4] * v.y + m[7] * v.z,
  z: m[2] * v.x + m[5] * v.y + m[8] * v.z,
});

export const quatIdentity = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });
export const quatMul = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});
export const quatNorm = (q: Quat): Quat => {
  const l = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w) || 1;
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l };
};
export const quatFromAxisAngle = (axis: V3, angle: number): Quat => {
  const h = angle * 0.5;
  const s = Math.sin(h);
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(h) };
};
export const quatToM3 = (q: Quat): M3 => {
  const { x, y, z, w } = q;
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy),
    2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx),
    2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy),
  ];
};
// Yaw (about up), pitch (nose up positive) and roll, applied in that order.
export const quatFromYawPitchRoll = (yaw: number, pitch: number, roll: number): Quat => {
  const qy = quatFromAxisAngle({ x: 0, y: 0, z: 1 }, yaw);
  const qp = quatFromAxisAngle({ x: 0, y: 1, z: 0 }, -pitch);
  const qr = quatFromAxisAngle({ x: 1, y: 0, z: 0 }, roll);
  return quatNorm(quatMul(quatMul(qy, qp), qr));
};
// Rotate a quaternion by an angular velocity over dt.
export const quatIntegrate = (q: Quat, w: V3, dt: number): Quat => {
  const a = len(w) * dt;
  if (a < 1e-9) return q;
  const dq = quatFromAxisAngle(norm(w), a);
  return quatNorm(quatMul(dq, q));
};

// A piecewise-linear curve through sorted (input, output) points, clamped at both ends.
export type Curve = [number, number][];
export const curve = (c: Curve, x: number, fallback = 1): number => {
  if (c.length === 0) return fallback;
  if (x <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    if (x <= c[i][0]) {
      const [x0, y0] = c[i - 1];
      const [x1, y1] = c[i];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return c[c.length - 1][1];
};
