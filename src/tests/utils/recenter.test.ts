import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { recenterXY } from '../../utils/terrain';
import { Tri } from '../../interfaces/types';

test('recenterXY centres the XY bounding box on the origin, leaving Z alone', () => {
  // bbox x [90,110], y [40,60] -> centre (100, 50)
  const tris: Tri[] = [[[0, 0, 1], [90, 40, 0], [110, 60, 5], [100, 50, 2]]];
  const [t] = recenterXY(tris);
  assert.deepEqual(t[1], [-10, -10, 0]);
  assert.deepEqual(t[2], [10, 10, 5]);
  assert.deepEqual(t[3], [0, 0, 2]);
});

test('recenterXY of an empty mesh is a no-op', () => {
  assert.deepEqual(recenterXY([]), []);
});

test('recenterXY does not mutate the input triangles', () => {
  const tris: Tri[] = [[[0, 0, 1], [90, 40, 0], [110, 60, 5], [100, 50, 2]]];
  recenterXY(tris);
  assert.deepEqual(tris[0][1], [90, 40, 0]);
});
