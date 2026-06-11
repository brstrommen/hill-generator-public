import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { recenterXY, buildTerrain } from '../../utils/terrain';
import { hexCenter } from '../../utils/hex';
import { Tri } from '../../interfaces/types';

const xs = (tris: Tri[]): number[] => tris.flatMap((t) => [t[1][0], t[2][0], t[3][0]]);
const ys = (tris: Tri[]): number[] => tris.flatMap((t) => [t[1][1], t[2][1], t[3][1]]);
const mid = (values: number[]): number => (Math.min(...values) + Math.max(...values)) / 2;

test('recenters the XY bounding box on the origin', () => {
  const normal: Tri[0] = [0, 0, 1];
  const tris: Tri[] = [
    [normal, [10, 20, 0], [14, 20, 0], [10, 26, 5]],
    [normal, [14, 20, 0], [14, 26, 0], [10, 26, 5]],
  ];
  const out = recenterXY(tris);
  assert.equal(mid(xs(out)), 0);
  assert.equal(mid(ys(out)), 0);
});

test('leaves Z (height) untouched', () => {
  const normal: Tri[0] = [0, 0, 1];
  const tris: Tri[] = [[normal, [10, 20, 0], [14, 20, 0], [10, 26, 5]]];
  const out = recenterXY(tris);
  assert.deepEqual(
    out.flatMap((t) => [t[1][2], t[2][2], t[3][2]]),
    [0, 0, 5],
  );
});

test('returns empty for empty input', () => {
  assert.deepEqual(recenterXY([]), []);
});

// hexCenter orientation: north (low row → low r) must have HIGHER Y than south (high
// row → high r). Without this, the STL appears north-south flipped in +Y-up viewers.
test('hexCenter flat-top: north (row 1) has higher Y than south (row N)', () => {
  const size = 10;
  // col=1 → q=0; row=1 → r=0 (north), row=10 → r=9 (south)
  const [, yNorth] = hexCenter(0, 0, size, 'flat'); // row 1
  const [, ySouth] = hexCenter(0, 9, size, 'flat'); // row 10
  assert.ok(yNorth > ySouth, `expected north Y (${yNorth}) > south Y (${ySouth})`);
});

test('hexCenter flat-top: east (higher q) has higher X than west', () => {
  const size = 10;
  const [xWest] = hexCenter(0, 0, size, 'flat');
  const [xEast] = hexCenter(5, 0, size, 'flat');
  assert.ok(xEast > xWest, `expected east X (${xEast}) > west X (${xWest})`);
});

test('buildTerrain north-south orientation: north hex centroid Y > south hex centroid Y', () => {
  // Two raised cells: north (row 1, q=0 r=0) and south (row 10, q=0 r=9).
  const tris = buildTerrain([
    { q: 0, r: 0, height: 1 }, // north
    { q: 0, r: 9, height: 1 }, // south
  ], { size: 10, orientation: 'flat', scale: 3 });
  const northTris = tris.filter(([, v1]) => v1[1] > 0); // north tris have positive Y
  const southTris = tris.filter(([, v1]) => v1[1] < 0); // south tris have negative Y
  const avgY = (ts: Tri[]) => ts.reduce((s, [, v1, v2, v3]) => s + (v1[1]+v2[1]+v3[1])/3, 0) / ts.length;
  assert.ok(avgY(northTris) > avgY(southTris));
});
