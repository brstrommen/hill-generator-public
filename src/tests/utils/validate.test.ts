import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { validateBoard } from '../../utils/validate';
import { Board } from '../../interfaces/types';

test('a board with a size and unique hexes passes', () => {
  const board: Board = { size: [2, 2], cells: [{ q: 0, r: 0, height: 1 }, { q: 1, r: 0, height: 2 }] };
  assert.doesNotThrow(() => validateBoard(board));
});

test('a board without a size directive is rejected', () => {
  assert.throws(() => validateBoard({ cells: [{ q: 0, r: 0, height: 1 }] }), /no `size` directive/);
});

test('a board with no hexes is rejected', () => {
  assert.throws(() => validateBoard({ size: [2, 2], cells: [] }), /no hexes/);
});

test('duplicate axial coordinates are rejected, naming the hex', () => {
  const board: Board = { size: [2, 2], cells: [{ q: 1, r: 2, height: 1 }, { q: 1, r: 2, height: 3 }] };
  assert.throws(() => validateBoard(board), /duplicate hex at axial 1,2/);
});
