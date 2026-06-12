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

test('a hex cap with a male connector bulge keeps the throat vertices on its edges (no chord skips them)', () => {
  // Regression: hex (9,4) of "16x17 Grassland 2 (Low Bridges)" in base mode. Clipping reduced
  // the polygon to corner5-throatL-…-throatR where the three hex-edge points are collinear; the
  // CORNER got dropped, leaving the chord corner5→throatR passing through the never-dropped
  // throatL — a T-junction against the walls that still use both corner5→throatL and throatL.
  const outline: Vec2[] = [
    [276.2621038072359, -280.5],
    [266.73582436560713, -264],
    [247.68326548234947, -264],
    [238.15698604072062, -280.5],
    [247.68326548234944, -297],
    [266.73582436560713, -297], // corner 5 — start of the connector edge
    [269.24896408642155, -292.64711431703], // throat-L (on the hex edge)
    [274.2531292110204, -296.9796460717605], // tip-L (bulged outward)
    [280.0031292110204, -287.0203539282395], // tip-R
    [273.74896408642155, -284.85288568297], // throat-R (on the hex edge)
  ];
  const out = earClip(outline);
  assert.ok(Math.abs(clippedArea(outline) - polyArea(outline)) < 1e-6);
  // no triangle edge may span corner5→throat-R: throat-L lies on it and the walls use it
  const onSeg = (p: Vec2, a: Vec2, b: Vec2): boolean => {
    const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (Math.abs(cross) > 1e-6) return false;
    const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) /
      ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
    return t > 1e-9 && t < 1 - 1e-9;
  };
  for (const tri of out) {
    for (const [p, q] of [[tri[0], tri[1]], [tri[1], tri[2]], [tri[2], tri[0]]] as Array<[Vec2, Vec2]>) {
      for (const v of outline) {
        assert.ok(!onSeg(v, p, q), `triangle edge skips outline vertex (${v})`);
      }
    }
  }
});

test('a degenerate (collinear) outline warns instead of silently dropping vertices', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const out = earClip([[0, 0], [1, 0], [2, 0], [3, 0]]);
  assert.equal(out.length, 0);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0].arguments[0]), /failed to triangulate/);
});
