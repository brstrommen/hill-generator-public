import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { explodeShift, formationLetter } from '../../utils/hills';

// Split pieces are named by an incrementing formation letter (largest hill = A), Excel-style so the
// scheme never runs out: 0→A … 25→Z, 26→AA …
test('formationLetter: 0→A, 25→Z, 26→AA, 27→AB', () => {
  assert.equal(formationLetter(0), 'A');
  assert.equal(formationLetter(1), 'B');
  assert.equal(formationLetter(25), 'Z');
  assert.equal(formationLetter(26), 'AA');
  assert.equal(formationLetter(27), 'AB');
  assert.equal(formationLetter(51), 'AZ');
  assert.equal(formationLetter(52), 'BA');
});

// explodeShift pushes a formation radially out from the map center by `factor`, then nudges a
// segment a fixed `gap` outward from its formation center (so splits open without scattering).
test('explodeShift: factor 1 + gap 0 is a no-op', () => {
  assert.deepEqual(explodeShift([12, 3], [10, 0], [0, 0], 1, 0), [0, 0]);
});

test('explodeShift: single-segment (segC===formC) applies only the formation radial shift', () => {
  // formation at (10,0), map center (0,0), factor 1.5 → (0.5)·(10,0) = (5,0); no gap (no direction)
  assert.deepEqual(explodeShift([10, 0], [10, 0], [0, 0], 1.5, 5), [5, 0]);
});

test('explodeShift: segment opens a fixed gap from its formation center, atop the formation shift', () => {
  // formation (10,0): (1.5−1)·10 = 5 ; segment (13,0) is 3 east → gap 4 along +x = +4 → total x = 9
  assert.deepEqual(explodeShift([13, 0], [10, 0], [0, 0], 1.5, 4), [9, 0]);
});

test('explodeShift: the segment gap is a fixed distance, not scaled by how far the segment sits', () => {
  // diagonal offset (3,4) length 5; gap 5 → unit·5 = (3,4); factor 1 → no formation shift
  assert.deepEqual(explodeShift([3, 4], [0, 0], [0, 0], 1, 5), [3, 4]);
});
