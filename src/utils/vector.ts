import { Vec3, Tri } from '../interfaces/types';

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const faceNormal = (v1: Vec3, v2: Vec3, v3: Vec3): Vec3 => norm(cross(sub(v2, v1), sub(v3, v1)));
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function pushTri(tris: Tri[], v1: Vec3, v2: Vec3, v3: Vec3, outward: Vec3): void {
  let n = faceNormal(v1, v2, v3);
  if (dot(n, outward) < 0) {
    [v2, v3] = [v3, v2];
    n = faceNormal(v1, v2, v3);
  }
  tris.push([n, v1, v2, v3]);
}

// sub/cross/dot/norm/faceNormal are internal building blocks of pushTri — only the
// two helpers with outside callers are exported.
export { lerp, pushTri };
