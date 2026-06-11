import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { lerp, pushTri } from '../../utils/vector';
import { Tri } from '../../interfaces/types';

test('lerp interpolates componentwise', () => {
  assert.deepEqual(lerp([0, 0, 0], [2, 4, 6], 0.5), [1, 2, 3]);
  assert.deepEqual(lerp([1, 1, 1], [3, 3, 3], 0), [1, 1, 1]);
  assert.deepEqual(lerp([1, 1, 1], [3, 3, 3], 1), [3, 3, 3]);
});

test('pushTri stores a unit normal agreeing with the outward hint', () => {
  const tris: Tri[] = [];
  pushTri(tris, [0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
  const [n, v1, v2, v3] = tris[0];
  assert.deepEqual(n, [0, 0, 1]);
  assert.deepEqual([v1, v2, v3], [[0, 0, 0], [1, 0, 0], [0, 1, 0]]); // winding kept
});

test('pushTri flips the winding when the natural normal opposes the hint', () => {
  const tris: Tri[] = [];
  pushTri(tris, [0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, -1]);
  const [n, v1, v2, v3] = tris[0];
  assert.deepEqual(n, [0, 0, -1]);
  assert.deepEqual([v1, v2, v3], [[0, 0, 0], [0, 1, 0], [1, 0, 0]]); // v2/v3 swapped
});
