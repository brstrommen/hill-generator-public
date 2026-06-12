import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { DEFAULT_CONFIG, parseJsonc, resolveConfig } from '../../utils/config';

test('parseJsonc strips line comments, block comments, and trailing commas', () => {
  const parsed = parseJsonc(
    [
      '// header comment',
      '{',
      '  /* block',
      '     comment */',
      '  "a": 1, // trailing note',
      '  "b": [1, 2,],',
      '}',
    ].join('\n'),
  );
  assert.deepEqual(parsed, { a: 1, b: [1, 2] });
});

test('parseJsonc tolerates a leading UTF-8 BOM (Windows editors)', () => {
  assert.deepEqual(parseJsonc('﻿{ "a": 1 }'), { a: 1 });
});

test('parseJsonc leaves comment-like sequences inside strings intact', () => {
  assert.deepEqual(parseJsonc('{"url": "http://example.com/*x*/", "note": "a // b"}'), {
    url: 'http://example.com/*x*/',
    note: 'a // b',
  });
});

test('parseJsonc rejects malformed JSON', () => {
  assert.throws(() => parseJsonc('{"a": }'));
});

test('resolveConfig applies defaults for omitted keys and overrides supplied ones', () => {
  const config = resolveConfig({ hexFlatToFlatMm: 40, chamfer: false }, 'config.jsonc');
  assert.equal(config.hexFlatToFlatMm, 40);
  assert.equal(config.chamfer, false);
  assert.equal(config.levelHeightMm, DEFAULT_CONFIG.levelHeightMm);
  assert.deepEqual(config.socketTerrainKeywords, DEFAULT_CONFIG.socketTerrainKeywords);
});

test('resolveConfig rejects a negative or non-numeric dimension, naming the key and file', () => {
  assert.throws(() => resolveConfig({ levelHeightMm: -1 }, 'config.jsonc'), /config\.jsonc: "levelHeightMm"/);
  assert.throws(() => resolveConfig({ dovetailTipMm: 'wide' }, 'config.jsonc'), /"dovetailTipMm"/);
});

test('resolveConfig rejects a non-boolean flag and a non-string-array keyword list', () => {
  assert.throws(() => resolveConfig({ exploded: 1 }, 'config.jsonc'), /"exploded"/);
  assert.throws(() => resolveConfig({ socketTerrainKeywords: 'woods' }, 'config.jsonc'), /"socketTerrainKeywords"/);
  assert.throws(() => resolveConfig({ socketTerrainKeywords: [1] }, 'config.jsonc'), /"socketTerrainKeywords"/);
});

test('resolveConfig accepts a custom keyword list', () => {
  const config = resolveConfig({ socketTerrainKeywords: ['swamp'] }, 'config.jsonc');
  assert.deepEqual(config.socketTerrainKeywords, ['swamp']);
});

test('baseFloorHeightMm defaults to 0 (no floor) and accepts an override', () => {
  assert.equal(DEFAULT_CONFIG.baseFloorHeightMm, 0);
  assert.equal(resolveConfig({}, 'config.jsonc').baseFloorHeightMm, 0);
  assert.equal(resolveConfig({ baseFloorHeightMm: 5 }, 'config.jsonc').baseFloorHeightMm, 5);
});

test('baseFloorHeightMm rejects negative or non-numeric values', () => {
  assert.throws(() => resolveConfig({ baseFloorHeightMm: -1 }, 'config.jsonc'), /"baseFloorHeightMm"/);
  assert.throws(() => resolveConfig({ baseFloorHeightMm: 'thick' }, 'config.jsonc'), /"baseFloorHeightMm"/);
});
