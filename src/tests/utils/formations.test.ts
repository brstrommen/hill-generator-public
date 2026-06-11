import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { findFormations } from '../../utils/formations';
import { CleanedMap } from '../../utils/cleaned';

const map = (hexes: CleanedMap['hexes']): CleanedMap => ({
  version: 1,
  source: 'test.board',
  size: [10, 10],
  formation: null,
  hexes,
});

test('drops level 0 and negative hexes', () => {
  const result = findFormations(
    map([
      { q: 0, r: 0, level: 0 },
      { q: 1, r: 0, level: -2 },
    ]),
  );
  assert.equal(result.length, 0);
});

test('contiguous positive hexes form one formation', () => {
  // three hexes in a line via the (+1,0) neighbour direction
  const result = findFormations(
    map([
      { q: 0, r: 0, level: 1 },
      { q: 1, r: 0, level: 2 },
      { q: 2, r: 0, level: 1 },
    ]),
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].hexes.length, 3);
  assert.equal(result[0].formation, 0);
});

test('a level-0 gap separates two formations', () => {
  const result = findFormations(
    map([
      { q: 0, r: 0, level: 1 },
      { q: 1, r: 0, level: 0 }, // gap
      { q: 2, r: 0, level: 1 },
      { q: 3, r: 0, level: 1 },
    ]),
  );
  assert.equal(result.length, 2);
  // sorted by descending hex count: the 2-hex formation comes first
  assert.deepEqual(
    result.map((f) => f.hexes.length),
    [2, 1],
  );
  assert.deepEqual(
    result.map((f) => f.formation),
    [0, 1],
  );
});

test('diagonal axial neighbours are adjacent', () => {
  // (0,0) and (1,-1) are neighbours via the (+1,-1) direction
  const result = findFormations(
    map([
      { q: 0, r: 0, level: 1 },
      { q: 1, r: -1, level: 1 },
    ]),
  );
  assert.equal(result.length, 1);
});

test('non-adjacent positive hexes stay separate', () => {
  const result = findFormations(
    map([
      { q: 0, r: 0, level: 1 },
      { q: 5, r: 5, level: 1 },
    ]),
  );
  assert.equal(result.length, 2);
});
