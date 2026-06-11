import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { auditMesh } from '../../utils/meshcheck';
import { Tri, Vec3 } from '../../interfaces/types';

// A unit cube as 12 consistently-wound triangles (normals are hints; auditMesh ignores them).
function cube(): Tri[] {
  const v = (x: number, y: number, z: number): Vec3 => [x, y, z];
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): Tri[] => [
    [[0, 0, 0], a, b, c],
    [[0, 0, 0], a, c, d],
  ];
  return [
    ...quad(v(0, 0, 0), v(0, 1, 0), v(1, 1, 0), v(1, 0, 0)), // bottom (faces -z)
    ...quad(v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)), // top (faces +z)
    ...quad(v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1)), // -y
    ...quad(v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1)), // +x
    ...quad(v(1, 1, 0), v(0, 1, 0), v(0, 1, 1), v(1, 1, 1)), // +y
    ...quad(v(0, 1, 0), v(0, 0, 0), v(0, 0, 1), v(0, 1, 1)), // -x
  ];
}

test('auditMesh: a closed cube is clean', () => {
  const r = auditMesh(cube());
  assert.equal(r.zeroArea, 0);
  assert.equal(r.boundaryEdges, 0);
  assert.equal(r.leaks, 0);
  assert.ok(Math.abs(r.widthMm - 1) < 1e-9 && Math.abs(r.heightMm - 1) < 1e-9);
  assert.ok(r.fitsPrintVolume);
});

test('auditMesh: a missing face reports leaks', () => {
  const r = auditMesh(cube().slice(2)); // drop the bottom quad
  assert.ok(r.leaks >= 4, `expected the open square to leak, got ${r.leaks}`);
});

test('auditMesh: colinear half-edges against a full edge classify as T-junctions, not leaks', () => {
  // Replace the -y face with a 3-triangle fan that introduces a midpoint M on the top edge it
  // shares with the top face — the classic zero-gap lattice change.
  const v = (x: number, y: number, z: number): Vec3 => [x, y, z];
  const tris = cube().filter((_, i) => i !== 4 && i !== 5);
  const A = v(0, 0, 1), B = v(1, 0, 1), A0 = v(0, 0, 0), B0 = v(1, 0, 0), M = v(0.5, 0, 1);
  tris.push([[0, 0, 0], M, A, A0]);
  tris.push([[0, 0, 0], M, A0, B0]);
  tris.push([[0, 0, 0], M, B0, B]);
  const r = auditMesh(tris);
  assert.equal(r.leaks, 0, `T-junction misclassified as leak (${r.leaks})`);
  assert.ok(r.tJunctions >= 3, `expected T-junction boundary edges, got ${r.tJunctions}`);
});
