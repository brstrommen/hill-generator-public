import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  segmentFormation,
  findCutFaces,
  buildDovetailMaps,
  genderFor,
  neighborDirToEdgeA,
  neighborDirToEdgeB,
  DOVETAIL_SHOULDER_CLEARANCE_MM,
} from '../../utils/segment';
import { hexCenter } from '../../utils/hex';
import {
  HEX_SIZE_MM,
  PRINT_VOLUME_WIDTH_MM,
  PRINT_VOLUME_LENGTH_MM,
  DOVETAIL_DEPTH_MM,
  DOVETAIL_HEIGHT_MM,
  LEVEL_HEIGHT_MM,
  CHAMFER_HEIGHT_MM,
  SOCKET_DEPTH_MM,
} from '../../utils/constants';
import { CleanedHex } from '../../utils/cleaned';

const hex = (q: number, r: number, level = 1, terrain?: string): CleanedHex => ({ q, r, level, terrain });

// Build a strip of hexes along the q axis, starting at q=0.
function hexStrip(count: number): CleanedHex[] {
  return Array.from({ length: count }, (_, i) => hex(i, 0));
}

// ---- segmentFormation -------------------------------------------------------

test('single hex — no split', () => {
  const segs = segmentFormation([hex(0, 0)]);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].hexes.length, 1);
});

test('formation that fits in print volume — 1 segment', () => {
  // A few adjacent hexes well within 250×210 mm.
  const segs = segmentFormation([hex(0, 0), hex(1, 0), hex(2, 0)]);
  assert.equal(segs.length, 1);
});

test('oversized strip along q axis — splits into ≥2 segments', () => {
  // Each hex column is HEX_SIZE_MM * 1.5 apart in X.
  // Need extentX > PRINT_VOLUME_WIDTH_MM (250 mm).
  const colPitch = HEX_SIZE_MM * 1.5;
  const needed   = Math.ceil(PRINT_VOLUME_WIDTH_MM / colPitch) + 2;
  const segs = segmentFormation(hexStrip(needed));
  assert.ok(segs.length >= 2, `expected ≥2 segments, got ${segs.length}`);
  // Every hex accounted for.
  const total = segs.reduce((s, seg) => s + seg.hexes.length, 0);
  assert.equal(total, needed);
});

test('segment indices are sequential from 0', () => {
  const colPitch = HEX_SIZE_MM * 1.5;
  const needed   = Math.ceil(PRINT_VOLUME_WIDTH_MM / colPitch) + 2;
  const segs = segmentFormation(hexStrip(needed));
  segs.forEach((s, i) => assert.equal(s.index, i));
});

test('each segment PHYSICALLY fits within print volume (hex bodies included)', () => {
  const colPitch = HEX_SIZE_MM * 1.5;
  const needed   = Math.ceil(PRINT_VOLUME_WIDTH_MM / colPitch) + 4;
  const segs = segmentFormation(hexStrip(needed));
  // physical reach beyond hex centres: the hex body (dovetail rails are handled at connector
  // placement — buildDovetailMaps only picks rail positions that stay inside the print window)
  const marginX = HEX_SIZE_MM;
  const marginY = (HEX_SIZE_MM * Math.sqrt(3)) / 2;
  for (const seg of segs) {
    const xs = seg.hexes.map((h) => hexCenter(h.q, h.r, HEX_SIZE_MM, 'flat')[0]);
    const ys = seg.hexes.map((h) => hexCenter(h.q, h.r, HEX_SIZE_MM, 'flat')[1]);
    const ex = Math.max(...xs) - Math.min(...xs) + 2 * marginX;
    const ey = Math.max(...ys) - Math.min(...ys) + 2 * marginY;
    assert.ok(ex <= PRINT_VOLUME_WIDTH_MM, `segment physical X extent ${ex} exceeds volume`);
    assert.ok(ey <= PRINT_VOLUME_LENGTH_MM, `segment physical Y extent ${ey} exceeds volume`);
  }
});

test('buildDovetailMaps: chosen connector rails stay inside the male piece print window', () => {
  const colPitch = HEX_SIZE_MM * 1.5;
  const needed = Math.ceil(PRINT_VOLUME_WIDTH_MM / colPitch) + 6;
  const segs = segmentFormation(hexStrip(needed));
  const maps = buildDovetailMaps(segs, findCutFaces(segs));
  for (const seg of segs) {
    const map = maps[seg.index];
    let minX = Infinity, maxX = -Infinity;
    for (const h of seg.hexes) {
      const [x] = hexCenter(h.q, h.r, HEX_SIZE_MM, 'flat');
      minX = Math.min(minX, x - HEX_SIZE_MM);
      maxX = Math.max(maxX, x + HEX_SIZE_MM);
    }
    for (const [k, entries] of map) {
      const [q, r] = k.split(',').map(Number);
      for (const e of entries) {
        if (e.gender !== 'male') continue;
        // a male rail on a strip cut protrudes ±x toward the neighbour
        const [x] = hexCenter(q, r, HEX_SIZE_MM, 'flat');
        const tipX = x + Math.sign(x - (minX + maxX) / 2) * (HEX_SIZE_MM * 0.75 + DOVETAIL_DEPTH_MM);
        const w = Math.max(maxX, tipX) - Math.min(minX, tipX);
        assert.ok(w <= PRINT_VOLUME_WIDTH_MM + 1e-6, `male rail pushes piece to ${w}mm`);
      }
    }
  }
});

test('every segment is contiguous — no disconnected islands in one printable piece', () => {
  // An H-shaped formation wide enough to split: two long arms joined by a thin bridge. The old
  // grid partition could put two disconnected arm-pieces in one cell; every segment must be one
  // connected component over hex adjacency.
  const hexes: CleanedHex[] = [];
  const cols = Math.ceil(PRINT_VOLUME_WIDTH_MM / (HEX_SIZE_MM * 1.5)) + 6;
  for (let q = 0; q < cols; q++) {
    hexes.push(hex(q, 0));
    hexes.push(hex(q, 4));
  }
  hexes.push(hex(Math.floor(cols / 2), 1), hex(Math.floor(cols / 2), 2), hex(Math.floor(cols / 2), 3));
  const segs = segmentFormation(hexes);
  assert.ok(segs.length >= 2);
  const deltas: Array<[number, number]> = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  for (const seg of segs) {
    const keys = new Set(seg.hexes.map((h) => `${h.q},${h.r}`));
    const visited = new Set<string>();
    const stack = [seg.hexes[0]];
    visited.add(`${seg.hexes[0].q},${seg.hexes[0].r}`);
    while (stack.length) {
      const h = stack.pop()!;
      for (const [dq, dr] of deltas) {
        const k = `${h.q + dq},${h.r + dr}`;
        if (keys.has(k) && !visited.has(k)) {
          visited.add(k);
          stack.push({ q: h.q + dq, r: h.r + dr, level: 1 });
        }
      }
    }
    assert.equal(visited.size, seg.hexes.length, `segment ${seg.index} has disconnected islands`);
  }
});

// ---- findCutFaces -----------------------------------------------------------

test('two adjacent hexes in different segments → 1 cut face', () => {
  // Manually build two single-hex segments.
  const segs = [
    { index: 0, hexes: [hex(0, 0)] },
    { index: 1, hexes: [hex(1, 0)] },
  ];
  const faces = findCutFaces(segs);
  assert.equal(faces.length, 1);
  const f = faces[0];
  assert.equal(f.segA, 0);
  assert.equal(f.segB, 1);
});

test('cut face edge indices are consistent', () => {
  // hex(0,0) and hex(1,0): neighbor direction 0 ([1,0]) from hex A.
  // edgeOnA = (0+5)%6 = 5; edgeOnB = (0+2)%6 = 2.
  const segs = [
    { index: 0, hexes: [hex(0, 0)] },
    { index: 1, hexes: [hex(1, 0)] },
  ];
  const [f] = findCutFaces(segs);
  assert.equal(f.edgeOnA, neighborDirToEdgeA(0));
  assert.equal(f.edgeOnB, neighborDirToEdgeB(0));
});

test('non-adjacent hexes in different segments → no cut faces', () => {
  const segs = [
    { index: 0, hexes: [hex(0, 0)] },
    { index: 1, hexes: [hex(10, 10)] },
  ];
  assert.equal(findCutFaces(segs).length, 0);
});

test('three segments in a line → 2 cut faces', () => {
  const segs = [
    { index: 0, hexes: [hex(0, 0)] },
    { index: 1, hexes: [hex(1, 0)] },
    { index: 2, hexes: [hex(2, 0)] },
  ];
  assert.equal(findCutFaces(segs).length, 2);
});

test('cut faces are deduplicated (not reported twice)', () => {
  const segs = [
    { index: 0, hexes: [hex(0, 0), hex(0, 1)] },
    { index: 1, hexes: [hex(1, 0), hex(1, 1)] },
  ];
  const faces = findCutFaces(segs);
  // hex(0,0)→hex(1,0) [dir0], hex(0,1)→hex(1,1) [dir0], hex(0,1)→hex(1,0) [dir1] = 3 faces.
  // Each is reported exactly once (not doubled from both sides).
  assert.equal(faces.length, 3);
  // Confirm uniqueness: no (segA, segB, hexA, edgeOnA) duplicate.
  const keys = faces.map((f) => `${f.segA}:${f.segB}:${f.hexAQ},${f.hexAR}:${f.edgeOnA}`);
  assert.equal(new Set(keys).size, faces.length);
});

// ---- gender assignment ------------------------------------------------------

test('lower index is female toward higher', () => {
  assert.equal(genderFor(0, 1), 'female');
  assert.equal(genderFor(1, 0), 'male');
  assert.equal(genderFor(2, 5), 'female');
  assert.equal(genderFor(5, 2), 'male');
});

test('buildDovetailMaps assigns opposite genders per face', () => {
  const segs = [
    { index: 0, hexes: [hex(0, 0)] },
    { index: 1, hexes: [hex(1, 0)] },
  ];
  const faces = findCutFaces(segs);
  const maps  = buildDovetailMaps(segs, faces);
  const dvA   = maps[0].get('0,0');
  const dvB   = maps[1].get('1,0');
  assert.ok(dvA && dvA.length === 1);
  assert.ok(dvB && dvB.length === 1);
  assert.notEqual(dvA[0].gender, dvB[0].gender);
});

// ---- base-mode dovetail height clamp ------------------------------------------

test('buildDovetailMaps without baseCtx leaves entries unclamped (no heightMm)', () => {
  const segs = [
    { index: 0, hexes: [hex(0, 0)] },
    { index: 1, hexes: [hex(1, 0)] },
  ];
  const maps = buildDovetailMaps(segs, findCutFaces(segs));
  for (const entry of [...maps[0].get('0,0')!, ...maps[1].get('1,0')!]) {
    assert.equal(entry.heightMm, undefined);
  }
});

test('baseCtx clamps the connector to the material on BOTH mating sides', () => {
  // side A level 2 (plenty), side B level 0 (floor only): min(3 + 0·level − chamfer)
  const segs = [
    { index: 0, hexes: [hex(0, 0, 2)] },
    { index: 1, hexes: [hex(1, 0, 0)] },
  ];
  const maps = buildDovetailMaps(segs, findCutFaces(segs), { floorMm: 3, chamferMm: CHAMFER_HEIGHT_MM });
  // 0.3mm with the default 2.5mm chamfer: 0.5mm of material, minus the shoulder clearance
  const expected = 3 - CHAMFER_HEIGHT_MM - DOVETAIL_SHOULDER_CLEARANCE_MM;
  assert.equal(maps[0].get('0,0')![0].heightMm, expected);
  assert.equal(maps[1].get('1,0')![0].heightMm, expected);
});

test('baseCtx without chamfer keeps the full floor as connector material', () => {
  const segs = [
    { index: 0, hexes: [hex(0, 0, 0)] },
    { index: 1, hexes: [hex(1, 0, 0)] },
  ];
  const maps = buildDovetailMaps(segs, findCutFaces(segs), { floorMm: 4, chamferMm: 0 });
  assert.equal(maps[0].get('0,0')![0].heightMm, 4 - DOVETAIL_SHOULDER_CLEARANCE_MM);
});

test('baseCtx with material exactly the configured height still clamps below the shoulder', () => {
  // A connector flush with the column top would leave a zero-height wall band above
  // its throat (degenerate triangles) — the clearance must apply even at exactly 9mm.
  const segs = [
    { index: 0, hexes: [hex(0, 0, 0)] },
    { index: 1, hexes: [hex(1, 0, 0)] },
  ];
  const maps = buildDovetailMaps(segs, findCutFaces(segs), { floorMm: DOVETAIL_HEIGHT_MM, chamferMm: 0 });
  assert.equal(maps[0].get('0,0')![0].heightMm, DOVETAIL_HEIGHT_MM - DOVETAIL_SHOULDER_CLEARANCE_MM);
});

test('baseCtx with tall hexes on both sides leaves the connector at full height (no heightMm)', () => {
  const segs = [
    { index: 0, hexes: [hex(0, 0, 1)] },
    { index: 1, hexes: [hex(1, 0, 1)] },
  ];
  assert.ok(3 + LEVEL_HEIGHT_MM - CHAMFER_HEIGHT_MM >= DOVETAIL_HEIGHT_MM);
  const maps = buildDovetailMaps(segs, findCutFaces(segs), { floorMm: 3, chamferMm: CHAMFER_HEIGHT_MM });
  assert.equal(maps[0].get('0,0')![0].heightMm, undefined);
});

test('baseCtx prefers a full-height cut face over a shorter one on the same boundary', () => {
  // Boundary q=0|q=1 with three cut faces; only (0,1)-(1,1) has full material on both
  // sides — the chooser must pick it even though it is not the middle face.
  const segs = [
    { index: 0, hexes: [hex(0, 0, 0), hex(0, 1, 1)] },
    { index: 1, hexes: [hex(1, 0, 0), hex(1, 1, 1)] },
  ];
  const maps = buildDovetailMaps(segs, findCutFaces(segs), { floorMm: 3, chamferMm: CHAMFER_HEIGHT_MM });
  assert.deepEqual([...maps[0].keys()], ['0,1']);
  assert.deepEqual([...maps[1].keys()], ['1,1']);
  assert.equal(maps[0].get('0,1')![0].heightMm, undefined);
});

test('baseCtx rejects faces with no vertical material at all (no connector placed)', () => {
  // floor 2mm − chamfer 2.5mm leaves nothing on level-0 hexes
  const segs = [
    { index: 0, hexes: [hex(0, 0, 0)] },
    { index: 1, hexes: [hex(1, 0, 0)] },
  ];
  assert.ok(2 - CHAMFER_HEIGHT_MM <= 0);
  const maps = buildDovetailMaps(segs, findCutFaces(segs), { floorMm: 2, chamferMm: CHAMFER_HEIGHT_MM });
  assert.equal(maps[0].size, 0);
  assert.equal(maps[1].size, 0);
});

test('baseCtx warns once per clamped boundary', () => {
  const segs = [
    { index: 0, hexes: [hex(0, 0, 0)] },
    { index: 1, hexes: [hex(1, 0, 0)] },
  ];
  const warnings: string[] = [];
  buildDovetailMaps(segs, findCutFaces(segs), { floorMm: 3, chamferMm: CHAMFER_HEIGHT_MM, warn: (line) => warnings.push(line) });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], new RegExp(`clamped to ${(3 - CHAMFER_HEIGHT_MM - DOVETAIL_SHOULDER_CLEARANCE_MM).toFixed(1)}mm`));
});

test('baseCtx with sockets: a socketed hex subtracts the deeper of chamfer and socket', () => {
  // socket (4mm) deeper than chamfer (2.5mm): the socketed side offers floor − socket
  const segs = [
    { index: 0, hexes: [hex(0, 0, 0, 'rough')] },
    { index: 1, hexes: [hex(1, 0, 0)] },
  ];
  const maps = buildDovetailMaps(segs, findCutFaces(segs), { floorMm: 12, chamferMm: 2.5, socketDepthMm: 4 });
  assert.equal(maps[0].get('0,0')![0].heightMm, 12 - 4 - DOVETAIL_SHOULDER_CLEARANCE_MM);
  assert.equal(maps[1].get('1,0')![0].heightMm, 12 - 4 - DOVETAIL_SHOULDER_CLEARANCE_MM);
});

test('baseCtx with sockets: a face between non-socketed hexes is unaffected by socketDepthMm', () => {
  const segs = [
    { index: 0, hexes: [hex(0, 0, 0)] },
    { index: 1, hexes: [hex(1, 0, 0)] },
  ];
  const maps = buildDovetailMaps(segs, findCutFaces(segs), { floorMm: 5, chamferMm: 0, socketDepthMm: SOCKET_DEPTH_MM });
  assert.equal(maps[0].get('0,0')![0].heightMm, 5 - DOVETAIL_SHOULDER_CLEARANCE_MM);
});

test('baseCtx without socketDepthMm (solid variant) ignores socketed terrain', () => {
  const segs = [
    { index: 0, hexes: [hex(0, 0, 0, 'rough')] },
    { index: 1, hexes: [hex(1, 0, 0, 'rough')] },
  ];
  const maps = buildDovetailMaps(segs, findCutFaces(segs), { floorMm: 5, chamferMm: 0 });
  assert.equal(maps[0].get('0,0')![0].heightMm, 5 - DOVETAIL_SHOULDER_CLEARANCE_MM);
});

test('baseCtx chamfer-off: a socketed thin column clamps the groove below the socket floor', () => {
  // default 3mm floor, 2.2mm socket: the groove must stop at or below z = floor − socketDepth
  const segs = [
    { index: 0, hexes: [hex(0, 0, 0, 'rough')] },
    { index: 1, hexes: [hex(1, 0, 0, 'woods')] },
  ];
  assert.ok(3 < DOVETAIL_HEIGHT_MM + SOCKET_DEPTH_MM); // thin enough that an unclamped groove would breach
  const maps = buildDovetailMaps(segs, findCutFaces(segs), { floorMm: 3, chamferMm: 0, socketDepthMm: SOCKET_DEPTH_MM });
  const grooveTop = maps[0].get('0,0')![0].heightMm!;
  assert.ok(grooveTop > 0);
  assert.ok(grooveTop <= 3 - SOCKET_DEPTH_MM + 1e-9, `groove top ${grooveTop} reaches above the socket floor at ${3 - SOCKET_DEPTH_MM}`);
});

// ---- edge direction mapping -------------------------------------------------

test('neighbor direction → edge index (spot checks)', () => {
  // Direction 0 ([1,0]) → edgeA=5, edgeB=2
  assert.equal(neighborDirToEdgeA(0), 5);
  assert.equal(neighborDirToEdgeB(0), 2);
  // Direction 3 ([-1,0]) → edgeA=2, edgeB=5
  assert.equal(neighborDirToEdgeA(3), 2);
  assert.equal(neighborDirToEdgeB(3), 5);
});
