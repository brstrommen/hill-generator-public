// Build STL hill variants from a CleanedMap. Per map it writes into outDir:
//   <base>.stl       — whole map, raw heights (negatives/zeros dropped)
//   <base>.norm.stl  — whole map, normalized (lowest level = ground plane)
//   formations/<base> A.stl …         — each whole formation as one unsegmented mesh (letter id,
//                                        largest = A; only when the map has more than one)
//   split/<base> A 1-1.stl …          — printable pieces per formation ("1-1" = part 1 of 1)
//   split/<base> A 1-7.stl, A 2-7.stl … — oversized formations, segmented (part N of total) with dovetails
//   <base>.exploded.stl — (opt-in) all pieces spread to map-resembling positions (see buildExploded)
// With options.base (base-plate mode) the whole map is one formation when a floor pads
// every hex (floorMm > 0; with a zero floor only raised hexes have material, so they form
// formations as usual), dovetail heights clamp to the material on both sides of each cut,
// and no .norm.stl is written.
import * as fs from 'fs';
import * as path from 'path';
import { buildTerrain, prepareColumns, recenterXY } from './terrain';
import { writeBinarySTL } from './stl';
import { CleanedMap } from './cleaned';
import { findFormations } from './formations';
import { segmentFormation, findCutFaces, buildDovetailMaps, DovetailMap } from './segment';
import { Cell, Chamfer, Socket, Tri } from '../interfaces/types';
import {
  HEX_SIZE_MM,
  HEX_FLAT_TO_FLAT_MM,
  LEVEL_HEIGHT_MM,
  terrainTakesSocket,
} from './constants';

interface HillsOptions {
  keepPosition: boolean; // keep absolute board coordinates (default recenters)
  chamfer: Chamfer | undefined; // bevel each hex's top edge (undefined = square tops)
  socket: Socket | undefined; // plug sockets on feature hexes (undefined = none)
  exploded?: boolean; // also emit <base>.exploded.stl — pieces spread to map-resembling positions
  explodeFactor?: number; // explode strength (radial distance multiplier); default 1.35
  base?: { floorMm: number }; // base-plate mode: floor under every hex (0 = none), no .norm.stl
}

const DEFAULT_EXPLODE_FACTOR = 1.35;

// Build a piece's triangles at its absolute board (map) position — no recenter, no file write.
// A non-zero floorMm pads a solid floor under every column and keeps level-0 hexes (base mode).
function buildPieceTris(
  map: CleanedMap,
  chamfer: Chamfer | undefined,
  socket: Socket | undefined,
  normalize: boolean,
  dovetailMap?: DovetailMap,
  floorMm: number = 0,
): Tri[] {
  const cells: Cell[] = map.hexes.map((hex) => ({
    q: hex.q,
    r: hex.r,
    height: hex.level,
    terrain: hex.terrain,
    socket: terrainTakesSocket(hex.terrain),
    dovetails: dovetailMap?.get(`${hex.q},${hex.r}`),
  }));
  const columns = prepareColumns(cells, { normalize, includeZero: floorMm > 0 });
  if (columns.length === 0) return [];
  return buildTerrain(columns, {
    size: HEX_SIZE_MM,
    orientation: 'flat',
    scale: LEVEL_HEIGHT_MM,
    chamfer,
    socket,
    floorMm,
  });
}

function buildStl(
  map: CleanedMap,
  outPath: string,
  keepPosition: boolean,
  chamfer: Chamfer | undefined,
  socket: Socket | undefined,
  normalize: boolean,
  dovetailMap?: DovetailMap,
  floorMm: number = 0,
): number {
  const built = buildPieceTris(map, chamfer, socket, normalize, dovetailMap, floorMm);
  if (built.length === 0) return 0;
  const tris = keepPosition ? built : recenterXY(built);
  writeBinarySTL(outPath, tris);
  return tris.length;
}

// XY bounding-box center of a triangle set (skips the normal in each Tri).
function bboxCenter(tris: Tri[]): [number, number] {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [, ...verts] of tris) {
    for (const [x, y] of verts) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

function shiftTris(tris: Tri[], dx: number, dy: number): Tri[] {
  const s = (v: [number, number, number]): [number, number, number] => [v[0] + dx, v[1] + dy, v[2]];
  return tris.map(([n, a, b, c]): Tri => [n, s(a), s(b), s(c)]);
}

// Gap (mm) the CLOSEST pair of split segments opens between their centres — about one hex,
// enough to reveal the split/dovetail. The spread scale derives from it: gap / nearest pitch.
const SEGMENT_GAP_MM = HEX_FLAT_TO_FLAT_MM;

// Smallest distance between any two segment centroids — the layout's neighbour pitch, which
// SEGMENT_GAP_MM is measured against. Infinity for fewer than two centres.
function minCentroidPitch(centers: Array<[number, number]>): number {
  let min = Infinity;
  for (let i = 0; i < centers.length; i++) {
    for (let j = i + 1; j < centers.length; j++) {
      min = Math.min(min, Math.hypot(centers[i][0] - centers[j][0], centers[i][1] - centers[j][1]));
    }
  }
  return min;
}

// Two-level "exploded map" shift for one piece. The formation is pushed radially out from the MAP
// center by `factor` (a uniform expansion that preserves the battlefield layout). The segment is
// then spread PROPORTIONALLY to its offset from the FORMATION center: displacement =
// spread × (segC − formC), so every pair of segments separates along the axis joining them.
// (A fixed-length radial nudge does not do that: segments whose directions from the centre are
// similar — interior pieces of a grid-partitioned plate, or radially aligned ones — get nearly
// identical shifts and stay touching.) Callers set spread = SEGMENT_GAP_MM / nearest pitch, so
// the closest pair opens by about one hex and the layout stays map-resembling.
// Single-segment formations (segC === formC) get only the formation shift. Pure — testable.
function explodeShift(
  segC: [number, number],
  formC: [number, number],
  mapC: [number, number],
  factor: number,
  spread: number,
): [number, number] {
  const fdx = (factor - 1) * (formC[0] - mapC[0]);
  const fdy = (factor - 1) * (formC[1] - mapC[1]);
  return [fdx + spread * (segC[0] - formC[0]), fdy + spread * (segC[1] - formC[1])];
}

// Whether building this map would cut at least one socket in any emitted variant — used by
// generate to skip the with-sockets/ pass entirely when its output would duplicate solid/.
// Mirrors addHexPrism's guard (socket strictly shallower than the column) against the tallest
// height each hex reaches across the variants: hill mode's .norm.stl lifts every level by
// -min, base mode pads the floor under the (already transformed) levels.
function mapTakesSockets(map: CleanedMap, socketDepthMm: number, base?: { floorMm: number }): boolean {
  if (base) {
    return map.hexes.some(
      (h) => terrainTakesSocket(h.terrain) && base.floorMm + h.level * LEVEL_HEIGHT_MM > socketDepthMm,
    );
  }
  const min = Math.min(0, ...map.hexes.map((h) => h.level));
  return map.hexes.some(
    (h) => terrainTakesSocket(h.terrain) && (h.level - min) * LEVEL_HEIGHT_MM > socketDepthMm,
  );
}

// The formation sources for a map: each raised hill in hill mode, the whole map as a
// single formation (id 0 = letter A) in base mode with a floor — level-0 hexes included,
// sidestepping findFormations' level > 0 predicate. A zero floor leaves level-0 hexes
// with no material, so they must not steer segmentation either: fall back to the raised
// formations, which on a base-transformed map are the normalized board's contiguous regions.
function mapFormations(cleaned: CleanedMap, base: { floorMm: number } | undefined): CleanedMap[] {
  return base && base.floorMm > 0 ? [{ ...cleaned, formation: 0 }] : findFormations(cleaned);
}

// Exploded map: every printable piece (formation / print-segment, dovetails included) placed at its
// map position pushed out per explodeShift, merged into one STL. The layout stays recognizable while
// pieces and their split faces separate enough to see. Returns the triangle count.
function buildExploded(
  cleaned: CleanedMap,
  outPath: string,
  chamfer: Chamfer | undefined,
  socket: Socket | undefined,
  factor: number,
  base?: { floorMm: number },
): number {
  const floorMm = base?.floorMm ?? 0;
  const mapC = bboxCenter(buildPieceTris(cleaned, chamfer, socket, false, undefined, floorMm));
  const out: Tri[] = [];
  for (const formation of mapFormations(cleaned, base)) {
    const formTris = buildPieceTris(formation, chamfer, socket, false, undefined, floorMm);
    if (formTris.length === 0) continue;
    const formC = bboxCenter(formTris);
    const segments = segmentFormation(formation.hexes);
    if (segments.length === 1) {
      const [dx, dy] = explodeShift(formC, formC, mapC, factor, 0);
      // push one-by-one — spreading a whole formation's triangles overflows the call stack
      for (const t of shiftTris(formTris, dx, dy)) out.push(t);
    } else {
      // base ctx without warn — the split/ pass already reported any clamped boundaries
      const dovetailMaps = buildDovetailMaps(
        segments,
        findCutFaces(segments),
        base ? { floorMm, chamferMm: chamfer?.height ?? 0, socketDepthMm: socket?.depth } : undefined,
      );
      // Build every piece first — the spread scale needs all centroids before any piece moves.
      const pieces: Array<{ tris: Tri[]; c: [number, number] }> = [];
      for (const seg of segments) {
        const segMap: CleanedMap = { ...formation, formation: seg.index, hexes: seg.hexes };
        const segTris = buildPieceTris(segMap, chamfer, socket, false, dovetailMaps[seg.index], floorMm);
        if (segTris.length === 0) continue;
        pieces.push({ tris: segTris, c: bboxCenter(segTris) });
      }
      const pitch = minCentroidPitch(pieces.map((p) => p.c));
      const spread = Number.isFinite(pitch) && pitch > 1e-6 ? SEGMENT_GAP_MM / pitch : 0;
      for (const piece of pieces) {
        const [dx, dy] = explodeShift(piece.c, formC, mapC, factor, spread);
        for (const t of shiftTris(piece.tris, dx, dy)) out.push(t);
      }
    }
  }
  if (out.length === 0) return 0;
  writeBinarySTL(outPath, recenterXY(out));
  return out.length;
}

// Formation identifier letters, largest hill first: 0→A, 1→B … 25→Z, 26→AA … (Excel-style, so the
// scheme never runs out on maps with many formations).
function formationLetter(id: number): string {
  let s = '';
  for (let n = id; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
}

// Render a CleanedMap's STL variants into outDir (created if needed). Logging goes through `log`
// so callers can route it to a console or a stage log; lines are indented to nest under a header.
function buildHills(
  cleaned: CleanedMap,
  base: string,
  outDir: string,
  options: HillsOptions,
  log: (line: string) => void = console.log,
): void {
  const splitDir = path.join(outDir, 'split');
  const formDir = path.join(outDir, 'formations');
  fs.mkdirSync(outDir, { recursive: true });

  const { keepPosition, chamfer, socket } = options;
  const floorMm = options.base?.floorMm ?? 0;

  // 1. Unified — raw heights, negatives dropped (base mode: every hex on a solid floor).
  const unifiedTris = buildStl(cleaned, path.join(outDir, `${base}.stl`), keepPosition, chamfer, socket, false, undefined, floorMm);
  log(`  ${base}.stl: ${unifiedTris} triangles`);

  // 2. Split per formation, then per print-volume segment. formations/ holds each whole
  // formation as one unsegmented mesh (no dovetails) — for viewing, or single-piece printing
  // when it fits — but only when there are SEVERAL: a lone formation is the whole map, which
  // <base>.stl above already is.
  const formations = mapFormations(cleaned, options.base);
  if (formations.length > 0) {
    fs.mkdirSync(splitDir, { recursive: true });
    if (formations.length > 1) fs.mkdirSync(formDir, { recursive: true });
    for (const formation of formations) {
      // Each formation gets an incrementing letter (largest = A); each printable piece embeds its
      // "part of total" count. Fields are space-separated, e.g. "Desert Craters A 1-7" = formation
      // A, part 1 of 7. ("1-7" is the filename-safe rendering of "1/7".)
      const letter = formationLetter(formation.formation ?? 0);
      const formStem = `${base} ${letter}`;

      if (formations.length > 1) {
        // May exceed the print volume; the printable pieces are in split/ below.
        const wholeTris = buildStl(formation, path.join(formDir, `${formStem}.stl`), keepPosition, chamfer, socket, false, undefined, floorMm);
        log(`  formations/${formStem}.stl: ${formation.hexes.length} hexes, ${wholeTris} triangles`);
      }

      const segments = segmentFormation(formation.hexes);
      const part = (i: number): string => `${formStem} ${i + 1}-${segments.length}`;
      if (segments.length === 1) {
        // Formation fits in the print volume — single piece (part 1 of 1), no dovetails.
        const stem = part(0);
        const tris = buildStl(formation, path.join(splitDir, `${stem}.stl`), keepPosition, chamfer, socket, false, undefined, floorMm);
        log(`  split/${stem}.stl: ${formation.hexes.length} hexes, ${tris} triangles`);
      } else {
        // Oversized formation — emit one STL per segment with dovetail connectors.
        const cutFaces = findCutFaces(segments);
        const dovetailMaps = buildDovetailMaps(
          segments,
          cutFaces,
          options.base
            ? { floorMm, chamferMm: chamfer?.height ?? 0, socketDepthMm: socket?.depth, warn: (line) => log(`  ${line}`) }
            : undefined,
        );
        for (const seg of segments) {
          const segStem = part(seg.index);
          const dovetailMap = dovetailMaps[seg.index];
          const segMap: CleanedMap = { ...formation, formation: seg.index, hexes: seg.hexes };
          const tris = buildStl(segMap, path.join(splitDir, `${segStem}.stl`), keepPosition, chamfer, socket, false, dovetailMap, floorMm);
          log(`  split/${segStem}.stl: ${seg.hexes.length} hexes, ${tris} triangles`);
        }
        log(`  (${segments.length} segments, ${cutFaces.length} cut faces)`);
      }
    }
  } else {
    log('  (no raised formations)');
  }

  // 3. Unified normalized — lowest level raised to ground plane (meaningless for a base
  // plate, whose floor already IS the ground plane — skipped in base mode).
  if (!options.base) {
    const normTris = buildStl(cleaned, path.join(outDir, `${base}.norm.stl`), keepPosition, chamfer, socket, true);
    log(`  ${base}.norm.stl: ${normTris} triangles`);
  }

  // 4. Exploded map (opt-in) — formations + their split segments spread to positions that still
  // resemble the battlefield, so each piece and its dovetails are clearly visible in one model.
  if (options.exploded) {
    const factor = options.explodeFactor ?? DEFAULT_EXPLODE_FACTOR;
    const explodedTris = buildExploded(cleaned, path.join(outDir, `${base}.exploded.stl`), chamfer, socket, factor, options.base);
    log(`  ${base}.exploded.stl: ${explodedTris} triangles (explode ${factor})`);
  }
}

export { HillsOptions, buildStl, buildHills, buildPieceTris, explodeShift, minCentroidPitch, bboxCenter, formationLetter, mapTakesSockets };
