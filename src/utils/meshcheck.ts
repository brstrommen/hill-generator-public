// Mesh QA for generated STLs (consumed by the tests and local QA tooling). Generated pieces are unions of
// individually-watertight hex prisms, so every directed edge should pair with its reverse —
// the generator now guarantees ZERO boundary edges (lattice-conforming walls, caps, connector
// flanks, and socket annuli). Unpaired (boundary) edges are classified as zero-gap colinear
// T-junctions (geometrically watertight but topologically open — slicers report each as an open
// edge) or genuine LEAKS (holes); both are defects.
import { Tri, Vec3 } from '../interfaces/types';
import { PRINT_VOLUME_WIDTH_MM, PRINT_VOLUME_LENGTH_MM } from './constants';

interface MeshReport {
  tris: number;
  zeroArea: number;
  boundaryEdges: number;
  tJunctions: number;
  leaks: number;
  leakSamples: Array<[Vec3, Vec3]>;
  widthMm: number;
  lengthMm: number;
  heightMm: number;
  fitsPrintVolume: boolean;
}

const vkey = (v: Vec3): string => `${Math.round(v[0] * 1e4)},${Math.round(v[1] * 1e4)},${Math.round(v[2] * 1e4)}`;

// Is point p on segment a-b (inclusive), within tol (mm)?
function onSeg(p: Vec3, a: Vec3, b: Vec3, tol: number): boolean {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const len2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
  if (len2 < 1e-12) return false;
  const t = (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / len2;
  if (t < -1e-6 || t > 1 + 1e-6) return false;
  const cx = ap[1] * ab[2] - ap[2] * ab[1];
  const cy = ap[2] * ab[0] - ap[0] * ab[2];
  const cz = ap[0] * ab[1] - ap[1] * ab[0];
  return (cx * cx + cy * cy + cz * cz) / len2 < tol * tol;
}

function auditMesh(tris: Tri[]): MeshReport {
  let zeroArea = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const count = new Map<string, number>();
  const edges: Array<[Vec3, Vec3]> = [];
  for (const [, a, b, c] of tris) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (Math.hypot(cx, cy, cz) < 1e-9) zeroArea++;
    for (const v of [a, b, c]) {
      if (v[0] < minX) minX = v[0];
      if (v[0] > maxX) maxX = v[0];
      if (v[1] < minY) minY = v[1];
      if (v[1] > maxY) maxY = v[1];
      if (v[2] < minZ) minZ = v[2];
      if (v[2] > maxZ) maxZ = v[2];
    }
    for (const [p, q] of [[a, b], [b, c], [c, a]] as Array<[Vec3, Vec3]>) {
      count.set(`${vkey(p)}|${vkey(q)}`, (count.get(`${vkey(p)}|${vkey(q)}`) ?? 0) + 1);
      edges.push([p, q]);
    }
  }

  // Boundary edges: directed edges with no matching reverse. Coincident interior walls contribute
  // balanced pairs (each prism is closed), so only T-junctions and holes appear here.
  const boundary: Array<[Vec3, Vec3]> = [];
  for (const [p, q] of edges) {
    const fwd = count.get(`${vkey(p)}|${vkey(q)}`) ?? 0;
    const rev = count.get(`${vkey(q)}|${vkey(p)}`) ?? 0;
    if (fwd > rev) boundary.push([p, q]); // report the surplus direction once per instance
  }

  // Spatial grid over edge bounding boxes so coverage checks stay fast on large meshes.
  const CELL = 8;
  const grid = new Map<string, number[]>();
  const cellOf = (x: number, y: number, z: number): string =>
    `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
  edges.forEach(([p, q], i) => {
    const x0 = Math.floor(Math.min(p[0], q[0]) / CELL), x1 = Math.floor(Math.max(p[0], q[0]) / CELL);
    const y0 = Math.floor(Math.min(p[1], q[1]) / CELL), y1 = Math.floor(Math.max(p[1], q[1]) / CELL);
    const z0 = Math.floor(Math.min(p[2], q[2]) / CELL), z1 = Math.floor(Math.max(p[2], q[2]) / CELL);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const k = `${x},${y},${z}`;
      const bucket = grid.get(k);
      if (bucket) bucket.push(i);
      else grid.set(k, [i]);
    }
  });

  let tJunctions = 0;
  const leakSamples: Array<[Vec3, Vec3]> = [];
  for (const [p, q] of boundary) {
    const mid: Vec3 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    let covered = false;
    for (const i of grid.get(cellOf(mid[0], mid[1], mid[2])) ?? []) {
      const [a, b] = edges[i];
      if (a === p && b === q) continue;
      if (onSeg(mid, a, b, 2e-3)) { covered = true; break; }
    }
    if (covered) tJunctions++;
    else if (leakSamples.length < 16) leakSamples.push([p, q]);
  }
  const leaks = boundary.length - tJunctions;

  return {
    tris: tris.length,
    zeroArea,
    boundaryEdges: boundary.length,
    tJunctions,
    leaks,
    leakSamples,
    widthMm: tris.length ? maxX - minX : 0,
    lengthMm: tris.length ? maxY - minY : 0,
    heightMm: tris.length ? maxZ - minZ : 0,
    fitsPrintVolume: tris.length ? maxX - minX <= PRINT_VOLUME_WIDTH_MM + 1e-6 && maxY - minY <= PRINT_VOLUME_LENGTH_MM + 1e-6 : true,
  };
}

export { MeshReport, auditMesh };
