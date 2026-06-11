import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { parseBoard } from '../../utils/board';
import { validateBoard } from '../../utils/validate';

test('parses size and hex lines, ignoring comments and directives', () => {
  const board = parseBoard(
    [
      '# a comment',
      'size 3 3',
      'option exit_roads_to_pavement false',
      'tag "Water (Auto)"',
      'hex 0101 0 "" "grass"',
      'hex 0203 2 "woods:1;foliage_elev:2" "grass"',
      'end',
      'hex 9999 9 "" ""', // after end, ignored
    ].join('\n'),
  );
  assert.deepEqual(board.size, [3, 3]);
  assert.equal(board.cells.length, 2);
});

test('converts label 0203 to axial via approved odd-q convention', () => {
  // col 2, row 3 (1-based) -> col0 1, row0 2 -> q=1, r=2-floor(1/2)=2
  const board = parseBoard('size 3 3\nhex 0203 5 "" ""\nend');
  assert.deepEqual(board.cells[0], { q: 1, r: 2, height: 5 });
});

test('parses negative levels', () => {
  const board = parseBoard('size 2 2\nhex 0101 -2 "water:1" ""\nend');
  assert.equal(board.cells[0].height, -2);
});

test('throws on a malformed hex label', () => {
  assert.throws(() => parseBoard('size 2 2\nhex 0X01 1 "" ""\nend'), /malformed hex/);
});

test('throws on a non-integer level', () => {
  assert.throws(() => parseBoard('size 2 2\nhex 0101 1.5 "" ""\nend'), /malformed hex/);
});

test('validateBoard rejects a missing size directive', () => {
  const board = parseBoard('hex 0101 1 "" ""\nend');
  assert.throws(() => validateBoard(board), /no `size`/);
});

test('validateBoard rejects duplicate coordinates', () => {
  const board = parseBoard('size 3 3\nhex 0101 1 "" ""\nhex 0101 2 "" ""\nend');
  assert.throws(() => validateBoard(board), /duplicate hex/);
});

test('validateBoard accepts a well-formed board', () => {
  const board = parseBoard('size 3 3\nhex 0101 1 "" ""\nhex 0201 2 "" ""\nend');
  assert.doesNotThrow(() => validateBoard(board));
});
