import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { earClip } from '../../utils/hex';
import { Vec2 } from '../../interfaces/types';

// Unsigned area of a triangle / polygon, to check the clip covers the outline exactly.
const triArea = ([a, b, c]: [Vec2, Vec2, Vec2]): number =>
  Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
const polyArea = (poly: Vec2[]): number => {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(area) / 2;
};
const clippedArea = (poly: Vec2[]): number => earClip(poly).reduce((s, t) => s + triArea(t), 0);

test('a convex square clips to 2 triangles covering the full area', () => {
  const square: Vec2[] = [[0, 0], [2, 0], [2, 2], [0, 2]];
  const out = earClip(square);
  assert.equal(out.length, 2);
  assert.ok(Math.abs(clippedArea(square) - 4) < 1e-9);
});

test('a concave L-shape clips to n-2 triangles preserving its area', () => {
  const ell: Vec2[] = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]]; // area 3
  const out = earClip(ell);
  assert.equal(out.length, 4);
  assert.ok(Math.abs(clippedArea(ell) - 3) < 1e-9);
});

test('winding does not matter (CW input is normalized to CCW)', () => {
  const cw: Vec2[] = [[0, 2], [2, 2], [2, 0], [0, 0]];
  assert.ok(Math.abs(clippedArea(cw) - 4) < 1e-9);
});

test('a degenerate (collinear) outline warns instead of silently dropping vertices', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const out = earClip([[0, 0], [1, 0], [2, 0], [3, 0]]);
  assert.equal(out.length, 0);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0].arguments[0]), /failed to triangulate/);
});
