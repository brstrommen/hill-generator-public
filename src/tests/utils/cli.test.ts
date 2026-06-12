import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { parseGenerateArgs, UsageError } from '../../utils/cli';

test('no flags — hill mode, no raise/floor', () => {
  assert.deepEqual(parseGenerateArgs([]), { base: false });
});

test('--base alone — base mode with auto raise and config floor', () => {
  assert.deepEqual(parseGenerateArgs(['--base']), { base: true });
});

test('--base with --raise and --floor, in any order', () => {
  assert.deepEqual(parseGenerateArgs(['--base', '--raise', '2', '--floor', '4.5']), {
    base: true,
    raise: 2,
    floorMm: 4.5,
  });
  assert.deepEqual(parseGenerateArgs(['--floor', '4.5', '--raise', '2', '--base']), {
    base: true,
    raise: 2,
    floorMm: 4.5,
  });
});

test('--raise 0 is allowed (depressions clamp to the floor)', () => {
  assert.deepEqual(parseGenerateArgs(['--base', '--raise', '0']), { base: true, raise: 0 });
});

test('--raise / --floor without --base are rejected', () => {
  assert.throws(() => parseGenerateArgs(['--raise', '1']), UsageError);
  assert.throws(() => parseGenerateArgs(['--floor', '3']), UsageError);
});

test('unknown flags are rejected, naming the offender', () => {
  assert.throws(() => parseGenerateArgs(['--bogus']), /--bogus/);
  assert.throws(() => parseGenerateArgs(['--base', 'extra']), /extra/);
});

test('--raise rejects missing, non-integer, and negative values', () => {
  assert.throws(() => parseGenerateArgs(['--base', '--raise']), UsageError);
  assert.throws(() => parseGenerateArgs(['--base', '--raise', '1.5']), UsageError);
  assert.throws(() => parseGenerateArgs(['--base', '--raise', '-1']), UsageError);
  assert.throws(() => parseGenerateArgs(['--base', '--raise', 'two']), UsageError);
});

test('--raise / --floor reject blank and whitespace-only values (Number("") would be 0)', () => {
  assert.throws(() => parseGenerateArgs(['--base', '--raise', '']), UsageError);
  assert.throws(() => parseGenerateArgs(['--base', '--raise', '   ']), UsageError);
  assert.throws(() => parseGenerateArgs(['--base', '--floor', '']), UsageError);
  assert.throws(() => parseGenerateArgs(['--base', '--floor', '\t']), UsageError);
});

test('--floor rejects missing, negative, and non-numeric values; zero (= no floor) is valid', () => {
  assert.throws(() => parseGenerateArgs(['--base', '--floor']), UsageError);
  assert.throws(() => parseGenerateArgs(['--base', '--floor', '-2']), UsageError);
  assert.throws(() => parseGenerateArgs(['--base', '--floor', 'thin']), UsageError);
  assert.equal(parseGenerateArgs(['--base', '--floor', '0']).floorMm, 0);
});

test('UsageError carries the usage text alongside the specific message', () => {
  try {
    parseGenerateArgs(['--bogus']);
    assert.fail('expected UsageError');
  } catch (error) {
    assert.ok(error instanceof UsageError);
    assert.match(error.usage, /--base/);
    assert.match(error.usage, /--raise/);
    assert.match(error.usage, /--floor/);
  }
});
