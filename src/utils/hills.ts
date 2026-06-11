// Build STL hill variants from a CleanedMap. Per map it writes into outDir:
//   <base>.stl       — whole map, raw heights (negatives/zeros dropped)
//   <base>.norm.stl  — whole map, normalized (lowest level = ground plane)
//   formations/<base> A.stl …         — each whole formation as one unsegmented mesh (letter id, largest = A)
//   split/<base> A 1-1.stl …          — printable pieces per formation ("1-1" = part 1 of 1)
//   split/<base> A 1-7.stl, A 2-7.stl … — oversized formations, segmented (part N of total) with dovetails
//   <base>.exploded.stl — (opt-in) all pieces spread to map-resembling positions (see buildExploded)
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
}

const DEFAULT_EXPLODE_FACTOR = 1.35;

// Build a piece's triangles at its absolute board (map) position — no recenter, no file write.
function buildPieceTris(
  map: CleanedMap,
  chamfer: Chamfer | undefined,
  socket: Socket | undefined,
  normalize: boolean,
  dovetailMap?: DovetailMap,
): Tri[] {
  const cells: Cell[] = map.hexes.map((hex) => ({
    q: hex.q,
    r: hex.r,
    height: hex.level,
    terrain: hex.terrain,
    socket: terrainTakesSocket(hex.terrain),
    dovetails: dovetailMap?.get(`${hex.q},${hex.r}`),
  }));
  const columns = prepareColumns(cells, { normalize });
  if (columns.length === 0) return [];
  return buildTerrain(columns, {
    size: HEX_SIZE_MM,
    orientation: 'flat',
    scale: LEVEL_HEIGHT_MM,
    chamfer,
    socket,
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
): number {
  const built = buildPieceTris(map, chamfer, socket, normalize, dovetailMap);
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

// Fixed gap (mm) each split segment opens outward from its formation center — about one hex, enough
// to reveal the split/dovetail. A fixed gap (not a multiplier) is key: segments come from a grid
// partition, so scaling their offsets scatters them into a grid far from their map positions; a
// small fixed nudge opens the splits while keeping segments essentially where they are on the map.
const SEGMENT_GAP_MM = HEX_FLAT_TO_FLAT_MM;

// Two-level "exploded map" shift for one piece. The formation is pushed radially out from the MAP
// center by `factor` (a uniform expansion that preserves the battlefield layout). The segment is
// then nudged a fixed `gap` outward from its FORMATION center, opening the split without pulling it
// off its map position. Single-segment formations (segC === formC) get only the formation shift.
// Pure — testable.
function explodeShift(
  segC: [number, number],
  formC: [number, number],
  mapC: [number, number],
  factor: number,
  gap: number,
): [number, number] {
  const fdx = (factor - 1) * (formC[0] - mapC[0]);
  const fdy = (factor - 1) * (formC[1] - mapC[1]);
  const dx = segC[0] - formC[0], dy = segC[1] - formC[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return [fdx, fdy];
  return [fdx + (gap / len) * dx, fdy + (gap / len) * dy];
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
): number {
  const mapC = bboxCenter(buildPieceTris(cleaned, chamfer, socket, false));
  const out: Tri[] = [];
  for (const formation of findFormations(cleaned)) {
    const formTris = buildPieceTris(formation, chamfer, socket, false);
    if (formTris.length === 0) continue;
    const formC = bboxCenter(formTris);
    const segments = segmentFormation(formation.hexes);
    if (segments.length === 1) {
      const [dx, dy] = explodeShift(formC, formC, mapC, factor, SEGMENT_GAP_MM);
      // push one-by-one — spreading a whole formation's triangles overflows the call stack
      for (const t of shiftTris(formTris, dx, dy)) out.push(t);
    } else {
      const dovetailMaps = buildDovetailMaps(segments, findCutFaces(segments));
      for (const seg of segments) {
        const segMap: CleanedMap = { ...formation, formation: seg.index, hexes: seg.hexes };
        const segTris = buildPieceTris(segMap, chamfer, socket, false, dovetailMaps[seg.index]);
        if (segTris.length === 0) continue;
        const [dx, dy] = explodeShift(bboxCenter(segTris), formC, mapC, factor, SEGMENT_GAP_MM);
        for (const t of shiftTris(segTris, dx, dy)) out.push(t);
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

  // 1. Unified — raw heights, negatives dropped.
  const unifiedTris = buildStl(cleaned, path.join(outDir, `${base}.stl`), keepPosition, chamfer, socket, false);
  log(`  ${base}.stl: ${unifiedTris} triangles`);

  // 2. Split per formation, then per print-volume segment
  const formations = findFormations(cleaned);
  if (formations.length > 0) {
    fs.mkdirSync(splitDir, { recursive: true });
    fs.mkdirSync(formDir, { recursive: true });
    for (const formation of formations) {
      // Each formation gets an incrementing letter (largest = A); each printable piece embeds its
      // "part of total" count. Fields are space-separated, e.g. "Desert Craters A 1-7" = formation
      // A, part 1 of 7. ("1-7" is the filename-safe rendering of "1/7".)
      const letter = formationLetter(formation.formation ?? 0);
      const formStem = `${base} ${letter}`;

      // The whole formation as one unsegmented mesh (no dovetails) — for viewing, or single-piece
      // printing when it fits. May exceed the print volume; the printable pieces are in split/ below.
      const wholeTris = buildStl(formation, path.join(formDir, `${formStem}.stl`), keepPosition, chamfer, socket, false);
      log(`  formations/${formStem}.stl: ${formation.hexes.length} hexes, ${wholeTris} triangles`);

      const segments = segmentFormation(formation.hexes);
      const part = (i: number): string => `${formStem} ${i + 1}-${segments.length}`;
      if (segments.length === 1) {
        // Formation fits in the print volume — single piece (part 1 of 1), no dovetails.
        const stem = part(0);
        const tris = buildStl(formation, path.join(splitDir, `${stem}.stl`), keepPosition, chamfer, socket, false);
        log(`  split/${stem}.stl: ${formation.hexes.length} hexes, ${tris} triangles`);
      } else {
        // Oversized formation — emit one STL per segment with dovetail connectors.
        const cutFaces = findCutFaces(segments);
        const dovetailMaps = buildDovetailMaps(segments, cutFaces);
        for (const seg of segments) {
          const segStem = part(seg.index);
          const dovetailMap = dovetailMaps[seg.index];
          const segMap: CleanedMap = { ...formation, formation: seg.index, hexes: seg.hexes };
          const tris = buildStl(segMap, path.join(splitDir, `${segStem}.stl`), keepPosition, chamfer, socket, false, dovetailMap);
          log(`  split/${segStem}.stl: ${seg.hexes.length} hexes, ${tris} triangles`);
        }
        log(`  (${segments.length} segments, ${cutFaces.length} cut faces)`);
      }
    }
  } else {
    log('  (no raised formations)');
  }

  // 3. Unified normalized — lowest level raised to ground plane
  const normTris = buildStl(cleaned, path.join(outDir, `${base}.norm.stl`), keepPosition, chamfer, socket, true);
  log(`  ${base}.norm.stl: ${normTris} triangles`);

  // 4. Exploded map (opt-in) — formations + their split segments spread to positions that still
  // resemble the battlefield, so each piece and its dovetails are clearly visible in one model.
  if (options.exploded) {
    const factor = options.explodeFactor ?? DEFAULT_EXPLODE_FACTOR;
    const explodedTris = buildExploded(cleaned, path.join(outDir, `${base}.exploded.stl`), chamfer, socket, factor);
    log(`  ${base}.exploded.stl: ${explodedTris} triangles (explode ${factor})`);
  }
}

export { HillsOptions, buildStl, buildHills, buildPieceTris, explodeShift, bboxCenter, formationLetter };
