import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { buildTerrain } from '../../utils/terrain';
import { Cell } from '../../interfaces/types';

const socket = { mouthSize: 7, floorSize: 6, depth: 2 };
const flagged: Cell[] = [{ q: 0, r: 0, height: 1, socket: true }];
const plain: Cell[] = [{ q: 0, r: 0, height: 1 }];

test('socket replaces the top cap with ring + walls + floor (44 tris)', () => {
  const tris = buildTerrain(flagged, { size: 10, scale: 5, socket });
  assert.equal(tris.length, 44); // 28 top + 4 bottom + 12 side
});

test('no socket option leaves a normal top even when flagged', () => {
  const tris = buildTerrain(flagged, { size: 10, scale: 5 });
  assert.equal(tris.length, 20);
});

test('socket applies only to flagged cells', () => {
  const tris = buildTerrain(plain, { size: 10, scale: 5, socket });
  assert.equal(tris.length, 20);
});

test('socket mouth, floor, and depth match the spec', () => {
  const zTop = 1 * 5;
  const tris = buildTerrain(flagged, { size: 10, scale: 5, socket });
  const verts = tris.flatMap((t) => [t[1], t[2], t[3]]);
  const radiiAt = (z: number): number[] =>
    [...new Set(verts.filter((v) => Math.abs(v[2] - z) < 1e-6).map((v) => +Math.hypot(v[0], v[1]).toFixed(3)))].sort(
      (a, b) => a - b,
    );
  // at the top surface: socket mouth (7) and the outer hex edge (10)
  assert.deepEqual(radiiAt(zTop), [7, 10]);
  // socket floor sits depth below, at floorSize
  assert.deepEqual(radiiAt(zTop - socket.depth), [6]);
});
