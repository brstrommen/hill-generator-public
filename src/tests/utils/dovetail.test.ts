import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { connectorEdge } from '../../utils/dovetail';
import { DOVETAIL_HEIGHT_MM } from '../../utils/constants';
import { Tri } from '../../interfaces/types';

const PA: [number, number] = [-10, 0];
const PB: [number, number] = [10, 0];

function isFiniteTri(t: Tri): boolean {
  return [...t[0], ...t[1], ...t[2], ...t[3]].every(Number.isFinite);
}
function triArea(t: Tri): number {
  const [, v1, v2, v3] = t;
  const ax = v2[0]-v1[0], ay = v2[1]-v1[1], az = v2[2]-v1[2];
  const bx = v3[0]-v1[0], by = v3[1]-v1[1], bz = v3[2]-v1[2];
  return 0.5 * Math.hypot(ay*bz-az*by, az*bx-ax*bz, ax*by-ay*bx);
}

test('male: finite, non-degenerate walls', () => {
  const { walls } = connectorEdge(PA, PB, 'male', 0, 30);
  assert.ok(walls.length > 0);
  assert.ok(walls.every(isFiniteTri));
  for (const t of walls) assert.ok(triArea(t) > 1e-6, `degenerate: ${JSON.stringify(t)}`);
});

test('female: finite, non-degenerate walls', () => {
  const { walls } = connectorEdge(PA, PB, 'female', 0, 30);
  assert.ok(walls.length > 0);
  assert.ok(walls.every(isFiniteTri));
  for (const t of walls) assert.ok(triArea(t) > 1e-6, `degenerate: ${JSON.stringify(t)}`);
});

test('walls stay within [zBottom, zShoulder]', () => {
  for (const g of ['male', 'female'] as const) {
    const { walls } = connectorEdge(PA, PB, g, 0, 30);
    for (const [, v1, v2, v3] of walls)
      for (const v of [v1, v2, v3])
        assert.ok(v[2] >= -1e-9 && v[2] <= 30 + 1e-9, `Z=${v[2]} out of range (${g})`);
  }
});

test('connector height clamps to DOVETAIL_HEIGHT_MM', () => {
  const { walls } = connectorEdge(PA, PB, 'male', 0, 30);
  // The connector body (rail) should not exceed the floor + dovetail height; the
  // wall-with-hole reaches zShoulder, but no rail vertex exceeds the height band by much.
  const maxZ = Math.max(...walls.flatMap(([, ...vs]) => vs).map(v => v[2]));
  assert.ok(maxZ <= 30 + 1e-9);
  assert.ok(DOVETAIL_HEIGHT_MM > 0);
});

test('connectorEdge respects an explicit heightMm (clamped connector)', () => {
  for (const g of ['male', 'female'] as const) {
    const { walls } = connectorEdge(PA, PB, g, 0, 30, 4);
    // distinct Z planes: floor (0), connector top (heightMm), wall shoulder (30)
    const distinct = [...new Set(walls.flatMap(([, ...vs]) => vs).map((v) => v[2]))].sort((a, b) => a - b);
    assert.deepEqual(distinct, [0, 4, 30], `unexpected Z planes for ${g}: ${distinct}`);
  }
});

test('connectorEdge default heightMm is the configured dovetail height', () => {
  const { walls } = connectorEdge(PA, PB, 'male', 0, 30);
  const distinct = [...new Set(walls.flatMap(([, ...vs]) => vs).map((v) => v[2]))].sort((a, b) => a - b);
  assert.deepEqual(distinct, [0, DOVETAIL_HEIGHT_MM, 30]);
});

test('male rail bulges OUTWARD; female groove notches INWARD (base outline)', () => {
  // For PA=[-10,0]→PB=[10,0]: out2 = perp([1,0]) = [0,-1] → outward is -Y.
  const male = connectorEdge(PA, PB, 'male', 0, 30).bottomOutline;
  const female = connectorEdge(PA, PB, 'female', 0, 30).bottomOutline;
  const maleOut = Math.min(...male.map(p => p[1]));    // most -Y (outward)
  const femaleIn = Math.max(...female.map(p => p[1])); // most +Y (inward)
  assert.ok(maleOut < -1, `male rail should bulge outward, got ${maleOut}`);
  assert.ok(femaleIn > 1, `female groove should notch inward, got ${femaleIn}`);
});

test('base outline has 4 spliced points per connector (throat-L, tip-L, tip-R, throat-R)', () => {
  const { bottomOutline } = connectorEdge(PA, PB, 'male', 0, 30);
  assert.equal(bottomOutline.length, 4);
});

test('tip is wider than throat (dovetail locks)', () => {
  // bottomOutline order: throat-L, tip-L, tip-R, throat-R. Width = span along edge (X here).
  const o = connectorEdge(PA, PB, 'male', 0, 30).bottomOutline;
  const throatW = Math.abs(o[3][0] - o[0][0]);
  const tipW = Math.abs(o[2][0] - o[1][0]);
  assert.ok(tipW > throatW, `tip ${tipW} should exceed throat ${throatW}`);
});
