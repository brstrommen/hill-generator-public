import { Cell, TerrainOptions, Tri } from '../interfaces/types';
import { hexCenter, addHexPrism } from './hex';

function buildTerrain(cells: Cell[], opts: TerrainOptions = {}): Tri[] {
  const { size = 10, orientation = 'flat', scale = 1, chamfer, socket, floorMm = 0 } = opts;
  const tris: Tri[] = [];
  for (const c of cells) {
    const [cx, cy] = hexCenter(c.q, c.r, size, orientation);
    const cellSocket = socket && c.socket ? socket : undefined;
    addHexPrism(tris, cx, cy, size, 0, floorMm + c.height * scale, orientation, chamfer, cellSocket, c.dovetails);
  }
  return tris;
}

function prepareColumns(cells: Cell[], opts: { normalize?: boolean; includeZero?: boolean } = {}): Cell[] {
  let leveled = cells;
  if (opts.normalize && cells.length > 0) {
    const min = Math.min(...cells.map((c) => c.height));
    if (min <= 0) {
      leveled = cells.map((c) => ({ ...c, height: c.height - min }));
    }
  }
  // includeZero keeps height-0 columns (base mode renders them as bare floor).
  return leveled.filter((c) => (opts.includeZero ? c.height >= 0 : c.height > 0));
}

function recenterXY(tris: Tri[]): Tri[] {
  if (tris.length === 0) return tris;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [, ...verts] of tris) {
    for (const [x, y] of verts) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const shift = (v: [number, number, number]): [number, number, number] => [v[0] - cx, v[1] - cy, v[2]];
  return tris.map(([n, v1, v2, v3]): Tri => [n, shift(v1), shift(v2), shift(v3)]);
}

export { buildTerrain, prepareColumns, recenterXY };
