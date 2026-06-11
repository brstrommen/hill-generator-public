import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { buildTerrain } from '../../utils/terrain';
import { Cell } from '../../interfaces/types';

const oneHex: Cell[] = [{ q: 0, r: 0, height: 1 }];

test('no chamfer: a hex is 20 triangles (2 caps + 6 vertical walls)', () => {
  const tris = buildTerrain(oneHex, { size: 10, scale: 5 });
  assert.equal(tris.length, 20);
});

test('chamfer adds a tapered wall ring: 32 triangles', () => {
  const tris = buildTerrain(oneHex, { size: 10, scale: 5, chamfer: { height: 2.5, topSize: 9 } });
  assert.equal(tris.length, 32);
});

test('chamfer insets the top to topSize, leaving the base at full size', () => {
  const zTop = 1 * 5; // height*scale
  const tris = buildTerrain(oneHex, { size: 10, scale: 5, chamfer: { height: 2.5, topSize: 9 } });
  const verts = tris.flatMap((t) => [t[1], t[2], t[3]]);
  const radiusAt = (z: number): number =>
    Math.max(...verts.filter((v) => Math.abs(v[2] - z) < 1e-6).map((v) => Math.hypot(v[0], v[1])));
  assert.ok(Math.abs(radiusAt(zTop) - 9) < 1e-6, `top radius ${radiusAt(zTop)} != 9`);
  assert.ok(Math.abs(radiusAt(0) - 10) < 1e-6, `base radius ${radiusAt(0)} != 10`);
});
