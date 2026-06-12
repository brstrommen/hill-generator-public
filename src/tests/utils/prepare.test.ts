import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { prepareColumns } from '../../utils/terrain';
import { Cell } from '../../interfaces/types';

const cells = (...heights: number[]): Cell[] =>
  heights.map((height, index) => ({ q: index, r: 0, height }));

test('default drops level 0 and negative, keeps raw heights', () => {
  const result = prepareColumns(cells(-1, 0, 1, 3));
  assert.deepEqual(
    result.map((c) => c.height),
    [1, 3],
  );
});

test('normalize shifts down to ground when a hex is at or below 0', () => {
  // min is -1 -> shift +1 -> [0, 1, 2, 4] -> drop the 0
  const result = prepareColumns(cells(-1, 0, 1, 3), { normalize: true });
  assert.deepEqual(
    result.map((c) => c.height),
    [1, 2, 4],
  );
});

test('normalize is a no-op when all hexes are > 0', () => {
  // every hex positive: no shift, no drop — heights unchanged
  const result = prepareColumns(cells(1, 2, 4), { normalize: true });
  assert.deepEqual(
    result.map((c) => c.height),
    [1, 2, 4],
  );
});

test('normalize with min exactly 0 just drops the zeros', () => {
  const result = prepareColumns(cells(0, 2, 3), { normalize: true });
  assert.deepEqual(
    result.map((c) => c.height),
    [2, 3],
  );
});

test('includeZero keeps level-0 columns (base mode) but still drops negatives', () => {
  const result = prepareColumns(cells(-1, 0, 2), { includeZero: true });
  assert.deepEqual(
    result.map((c) => c.height),
    [0, 2],
  );
});

test('includeZero off (default) is unchanged: zeros dropped', () => {
  const result = prepareColumns(cells(0, 2));
  assert.deepEqual(
    result.map((c) => c.height),
    [2],
  );
});
