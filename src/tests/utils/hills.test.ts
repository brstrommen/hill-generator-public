import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { buildHills, buildPieceTris, explodeShift, minCentroidPitch, formationLetter, mapTakesSockets } from '../../utils/hills';
import { LEVEL_HEIGHT_MM, SOCKET_DEPTH_MM } from '../../utils/constants';
import { CleanedMap } from '../../utils/cleaned';
import { Tri } from '../../interfaces/types';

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

// explodeShift pushes a formation radially out from the map center by `factor`, then spreads a
// segment proportionally to its offset from the formation center (spread = gap / nearest pitch),
// so every pair of segments separates along the axis joining them.
test('explodeShift: factor 1 + spread 0 is a no-op', () => {
  assert.deepEqual(explodeShift([12, 3], [10, 0], [0, 0], 1, 0), [0, 0]);
});

test('explodeShift: single-segment (segC===formC) applies only the formation radial shift', () => {
  // formation at (10,0), map center (0,0), factor 1.5 → (0.5)·(10,0) = (5,0); zero offset to spread
  assert.deepEqual(explodeShift([10, 0], [10, 0], [0, 0], 1.5, 5), [5, 0]);
});

test('explodeShift: segment displacement is proportional to its offset, atop the formation shift', () => {
  // formation (10,0): (1.5−1)·10 = 5 ; segment offset (3,4), spread 0.5 → +(1.5,2)
  assert.deepEqual(explodeShift([13, 4], [10, 0], [0, 0], 1.5, 0.5), [6.5, 2]);
});

test('explodeShift: radially aligned segments separate (a fixed nudge moved them identically)', () => {
  // two segments due east of the formation centre at different radii — the cut between them
  // must open: proportional spread shifts the farther one farther
  const near = explodeShift([5, 0], [0, 0], [0, 0], 1, 0.4);
  const far = explodeShift([15, 0], [0, 0], [0, 0], 1, 0.4);
  assert.deepEqual(near, [2, 0]);
  assert.deepEqual(far, [6, 0]);
  assert.ok(far[0] - near[0] > 0, 'the gap between radially aligned segments must open');
});

test('minCentroidPitch: smallest pairwise distance; Infinity below two centres', () => {
  assert.equal(minCentroidPitch([]), Infinity);
  assert.equal(minCentroidPitch([[3, 4]]), Infinity);
  assert.equal(minCentroidPitch([[0, 0], [3, 4]]), 5);
  assert.equal(minCentroidPitch([[0, 0], [10, 0], [0, 6], [40, 40]]), 6);
});

test('spread = gap / nearest pitch opens the closest pair by exactly the gap', () => {
  // two pieces at (±5, 0): pitch 10; with gap 33 → spread 3.3; relative separation grows by 33
  const centers: Array<[number, number]> = [[-5, 0], [5, 0]];
  const spread = 33 / minCentroidPitch(centers);
  const a = explodeShift(centers[0], [0, 0], [0, 0], 1, spread);
  const b = explodeShift(centers[1], [0, 0], [0, 0], 1, spread);
  assert.ok(Math.abs((b[0] - a[0]) - 33) < 1e-9);
});

// ---- base mode ----------------------------------------------------------------

const baseMap = (): CleanedMap => ({
  version: 1,
  source: 'test.board',
  size: null,
  formation: null,
  // already base-transformed: a flat plate (level 0) with one raised hex kept
  hexes: [
    { q: 0, r: 0, level: 0, terrain: 'rough' },
    { q: 1, r: 0, level: 1 },
    { q: 0, r: 1, level: 0 },
  ],
});

const zs = (tris: Tri[]): number[] => tris.flatMap((t) => [t[1][2], t[2][2], t[3][2]]);

test('buildPieceTris threads floorMm: level-0 hexes kept, slab spans 0..floor + max level', () => {
  const tris = buildPieceTris(baseMap(), undefined, undefined, false, undefined, 3);
  assert.ok(tris.length > 0);
  assert.equal(Math.min(...zs(tris)), 0);
  assert.equal(Math.max(...zs(tris)), 3 + LEVEL_HEIGHT_MM);
});

test('buildHills base mode: one slab formation, no .norm.stl, no formations/ duplicate, exploded emitted', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hills-base-'));
  try {
    buildHills(
      baseMap(),
      'plate',
      dir,
      { keepPosition: false, chamfer: undefined, socket: undefined, exploded: true, base: { floorMm: 3 } },
      () => {},
    );
    assert.ok(fs.existsSync(path.join(dir, 'plate.stl')));
    assert.ok(!fs.existsSync(path.join(dir, 'plate.norm.stl')), 'base mode must not write a .norm.stl');
    // the whole slab is the lone formation — formations/ would just duplicate plate.stl
    assert.ok(!fs.existsSync(path.join(dir, 'formations')), 'a lone formation must not get a formations/ dir');
    assert.ok(fs.existsSync(path.join(dir, 'split', 'plate A 1-1.stl')));
    assert.ok(fs.existsSync(path.join(dir, 'plate.exploded.stl')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildHills writes formations/ only when the map has more than one formation', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hills-multi-'));
  try {
    // two raised hexes far apart — two formations
    const map: CleanedMap = { ...baseMap(), hexes: [
      { q: 0, r: 0, level: 1 },
      { q: 5, r: 0, level: 2 },
    ] };
    buildHills(map, 'plate', dir, { keepPosition: false, chamfer: undefined, socket: undefined }, () => {});
    assert.ok(fs.existsSync(path.join(dir, 'formations', 'plate A.stl')));
    assert.ok(fs.existsSync(path.join(dir, 'formations', 'plate B.stl')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildHills base mode with a zero floor: only raised hexes form (normalized-board) formations', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hills-base0-'));
  try {
    buildHills(
      baseMap(),
      'plate',
      dir,
      { keepPosition: false, chamfer: undefined, socket: undefined, base: { floorMm: 0 } },
      () => {},
    );
    // level-0 hexes have no material, so the single raised hex is the whole formation —
    // segmentation never sees the zero-height hexes, and the lone formation writes no
    // formations/ duplicate
    assert.ok(!fs.existsSync(path.join(dir, 'formations')));
    assert.ok(fs.existsSync(path.join(dir, 'split', 'plate A 1-1.stl')));
    assert.ok(!fs.existsSync(path.join(dir, 'plate.norm.stl')), 'base mode must not write a .norm.stl');
    const tris = buildPieceTris(baseMap(), undefined, undefined, false, undefined, 0);
    assert.equal(Math.max(...zs(tris)), LEVEL_HEIGHT_MM);
    assert.equal(Math.min(...zs(tris)), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- mapTakesSockets (with-sockets/ variant gating) ----------------------------

const sockMap = (hexes: CleanedMap['hexes']): CleanedMap => ({ ...baseMap(), hexes });

test('mapTakesSockets hill mode: needs a feature hex that prints tall enough for a socket', () => {
  // feature only at level 0, no depressions: never printed as a hill — no sockets anywhere
  assert.equal(mapTakesSockets(sockMap([{ q: 0, r: 0, level: 0, terrain: 'rough' }, { q: 1, r: 0, level: 2 }]), SOCKET_DEPTH_MM), false);
  // raised feature hex — socket cut in every hill variant
  assert.equal(mapTakesSockets(sockMap([{ q: 0, r: 0, level: 1, terrain: 'rough' }]), SOCKET_DEPTH_MM), true);
  // non-feature terrain never sockets
  assert.equal(mapTakesSockets(sockMap([{ q: 0, r: 0, level: 3, terrain: 'road' }]), SOCKET_DEPTH_MM), false);
  assert.equal(mapTakesSockets(sockMap([]), SOCKET_DEPTH_MM), false);
});

test('mapTakesSockets hill mode: a depression lifts a ground feature into the .norm.stl', () => {
  // level-0 feature + min level -1: the normalized variant prints that hex one level tall,
  // so with-sockets/ differs from solid/ even though the raw map sockets nothing
  const map = sockMap([
    { q: 0, r: 0, level: 0, terrain: 'rough' },
    { q: 1, r: 0, level: -1 },
  ]);
  assert.equal(mapTakesSockets(map, SOCKET_DEPTH_MM), true);
});

test('mapTakesSockets base mode: column must outreach the socket depth', () => {
  const ground = sockMap([{ q: 0, r: 0, level: 0, terrain: 'rough' }]);
  assert.equal(mapTakesSockets(ground, SOCKET_DEPTH_MM, { floorMm: 3 }), true); // 3mm floor > 2.2mm socket
  assert.equal(mapTakesSockets(ground, SOCKET_DEPTH_MM, { floorMm: 2 }), false); // too thin
  assert.equal(mapTakesSockets(ground, SOCKET_DEPTH_MM, { floorMm: 0 }), false); // no column at all
  // a raised (post-transform) feature column sockets even with no floor
  assert.equal(mapTakesSockets(sockMap([{ q: 0, r: 0, level: 1, terrain: 'rough' }]), SOCKET_DEPTH_MM, { floorMm: 0 }), true);
});

test('buildHills without base is unchanged: .norm.stl written, level-0 hexes dropped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hills-hill-'));
  try {
    buildHills(
      baseMap(),
      'plate',
      dir,
      { keepPosition: false, chamfer: undefined, socket: undefined },
      () => {},
    );
    assert.ok(fs.existsSync(path.join(dir, 'plate.norm.stl')));
    // only the single level-1 hex renders — its formation is one hex tall, floor at z=0
    const tris = buildPieceTris(baseMap(), undefined, undefined, false);
    assert.equal(Math.max(...zs(tris)), LEVEL_HEIGHT_MM);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
