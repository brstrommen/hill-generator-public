import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { autoRaise, applyBaseTransform, baseTilesMap, resolveBaseFloorMm } from '../../utils/base';
import { SOCKET_DEPTH_MM } from '../../utils/constants';
import { CleanedMap } from '../../utils/cleaned';

const mapOf = (...levels: number[]): CleanedMap => ({
  version: 1,
  source: 'test.board',
  size: null,
  formation: null,
  hexes: levels.map((level, index) => ({ q: index, r: 0, level })),
});

// ---- autoRaise --------------------------------------------------------------

test('autoRaise: no depressions → 0', () => {
  assert.equal(autoRaise(mapOf(0, 1, 3)), 0);
});

test('autoRaise: deepest depression sets the raise', () => {
  assert.equal(autoRaise(mapOf(2, -1, -3, 0)), 3);
});

test('autoRaise: empty map → 0', () => {
  assert.equal(autoRaise(mapOf()), 0);
});

// ---- applyBaseTransform -----------------------------------------------------

test('applyBaseTransform flattens raised hexes to the raise level, keeps depressions', () => {
  // effective = min(level, 0) + raise: levels [3, 0, -1, -2] with raise 2 → [2, 2, 1, 0]
  const { map, clampedCount } = applyBaseTransform(mapOf(3, 0, -1, -2), 2);
  assert.deepEqual(map.hexes.map((h) => h.level), [2, 2, 1, 0]);
  assert.equal(clampedCount, 0);
});

test('applyBaseTransform clamps depressions deeper than the raise and counts them', () => {
  // raise 1: [-2, -3] → effective [-1, -2] → clamped to [0, 0]; raiseNeeded = 3
  const { map, clampedCount, raiseNeeded } = applyBaseTransform(mapOf(1, -2, -3), 1);
  assert.deepEqual(map.hexes.map((h) => h.level), [1, 0, 0]);
  assert.equal(clampedCount, 2);
  assert.equal(raiseNeeded, 3);
});

test('applyBaseTransform with raise 0 flattens everything at or above ground to level 0', () => {
  const { map, clampedCount } = applyBaseTransform(mapOf(4, 1, 0), 0);
  assert.deepEqual(map.hexes.map((h) => h.level), [0, 0, 0]);
  assert.equal(clampedCount, 0);
});

test('applyBaseTransform keeps terrain at or below ground but strips it from raised hexes', () => {
  // Raised features ride on the hill pieces placed on the plate, so the plate must not
  // socket or tile them; ground and depression features live on the plate and keep theirs.
  const original = mapOf(2, 0, -1);
  original.hexes[0].terrain = 'rough'; // raised — stripped
  original.hexes[1].terrain = 'light'; // ground — kept
  original.hexes[2].terrain = 'woods'; // depression — kept
  const { map } = applyBaseTransform(original, 1);
  assert.equal(map.hexes[0].terrain, undefined);
  assert.equal(map.hexes[1].terrain, 'light');
  assert.equal(map.hexes[2].terrain, 'woods');
  assert.deepEqual(map.hexes.map((h) => [h.q, h.r]), [[0, 0], [1, 0], [2, 0]]);
  // the input map is untouched
  assert.deepEqual(original.hexes.map((h) => h.level), [2, 0, -1]);
  assert.equal(original.hexes[0].terrain, 'rough');
});

// ---- baseTilesMap -----------------------------------------------------------

test('baseTilesMap strips features the plate sockets (marker plugs into the plate, no tile)', () => {
  // ground feature on a 3mm floor: socketed in the plate → terrain stripped
  const ground = mapOf(0);
  ground.hexes[0].terrain = 'rough';
  assert.equal(baseTilesMap(ground, 0, 3).hexes[0].terrain, undefined);
  // ground feature raised one level on a zero floor: 22.5mm column sockets too
  const raised = mapOf(0);
  raised.hexes[0].terrain = 'light';
  assert.equal(baseTilesMap(raised, 1, 0).hexes[0].terrain, undefined);
});

test('baseTilesMap keeps features the plate cannot carry', () => {
  // sublevel at the very bottom of a zero floor: no material — the tile is its only home
  const hole = mapOf(-1);
  hole.hexes[0].terrain = 'rough';
  assert.equal(baseTilesMap(hole, 1, 0).hexes[0].terrain, 'rough');
  // floor thinner than the socket: column exists but takes no socket
  assert.ok(2 <= SOCKET_DEPTH_MM + 1e-9);
  const thin = mapOf(0);
  thin.hexes[0].terrain = 'rough';
  assert.equal(baseTilesMap(thin, 0, 2).hexes[0].terrain, 'rough');
  // a feature outside the socket keywords never sockets, so it always tiles
  const ruins = mapOf(0);
  ruins.hexes[0].terrain = 'ruins';
  assert.equal(baseTilesMap(ruins, 0, 3).hexes[0].terrain, 'ruins');
});

test('baseTilesMap preserves original levels (tile islands group by pre-normalization depth)', () => {
  const map = mapOf(-2, 0, 1);
  map.hexes[0].terrain = 'rough';
  const out = baseTilesMap(map, 2, 3);
  assert.deepEqual(out.hexes.map((h) => h.level), [-2, 0, 1]);
});

// ---- resolveBaseFloorMm -----------------------------------------------------

test('resolveBaseFloorMm: --floor wins over the config default; zero (= no floor) is valid', () => {
  assert.equal(resolveBaseFloorMm(4.5, 3), 4.5);
  assert.equal(resolveBaseFloorMm(undefined, 3), 3);
  assert.equal(resolveBaseFloorMm(0, 3), 0);
  assert.equal(resolveBaseFloorMm(undefined, 0), 0);
});

test('resolveBaseFloorMm rejects a negative floor', () => {
  assert.throws(() => resolveBaseFloorMm(-1, 3), /non-negative/);
  assert.throws(() => resolveBaseFloorMm(undefined, -3), /non-negative/);
});
