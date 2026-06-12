// generate: the one-step pipeline. Every .board in inputs/ becomes a full set of printable
// STLs in output/<board>-hills/ (or -base/), and the processed .board moves to completed/.
// Per board:
//   with-sockets/  hill variants with plug sockets on feature hexes (for terrain-tile inserts)
//   solid/         the same hill variants with plain tops
//   tiles/         flat terrain tiles for level-0 feature hexes, names stencil-cut through
// (each hills folder holds the whole-map, normalized, formations/, split/, and exploded STLs —
// see utils/hills.ts). Behaviour knobs (print volume, chamfer, exploded view, dovetail
// clearance) live in config.jsonc; see utils/config.ts for the defaults.
// Usage: npm run generate:hills | npm run generate:base [-- [--raise <levels>] [--floor <mm>]]
// In base mode (the --base flag, baked into generate:base) each board becomes a base
// plate instead (raised terrain flattened,
// depressions kept, --floor mm of material under every hex — 0, the default, gives the
// lowest level no material, like the normalized STL) in output/<board>-base/ — same
// with-sockets/, solid/, and tiles/ layout, but no .norm.stl. Raised hexes lose their
// features on the plate (those ride on the hill pieces placed on top); tiles cover only
// the at-or-below-ground features the plate does NOT socket — a socketed plate hex takes
// its swap-in marker directly, so an independent tile would duplicate it. In either mode
// with-sockets/ is skipped when no hex would take a socket (it would duplicate solid/).
import * as fs from 'fs';
import * as path from 'path';
import { parseBoard } from '../utils/board';
import { validateBoard } from '../utils/validate';
import { CleanedMap } from '../utils/cleaned';
import { HillsOptions, buildHills, mapTakesSockets } from '../utils/hills';
import { buildTokens } from '../utils/tokens';
import { CONFIG } from '../utils/config';
import { GenerateArgs, UsageError, parseGenerateArgs } from '../utils/cli';
import { autoRaise, applyBaseTransform, baseTilesMap, resolveBaseFloorMm } from '../utils/base';
import {
  CHAMFER_HEIGHT_MM,
  HEX_TOP_SIZE_MM,
  SOCKET_MOUTH_SIZE_MM,
  SOCKET_FLOOR_SIZE_MM,
  SOCKET_DEPTH_MM,
  terrainTakesSocket,
} from '../utils/constants';

const INPUTS_DIR = 'inputs';
const OUTPUT_DIR = 'output';
const COMPLETED_DIR = 'completed';

function processBoard(boardPath: string, args: GenerateArgs, baseFloorMm: number | undefined): void {
  const base = path.basename(boardPath, path.extname(boardPath));
  const board = parseBoard(fs.readFileSync(boardPath, 'utf8'));
  validateBoard(board);

  const cleaned: CleanedMap = {
    version: 1,
    source: path.basename(boardPath),
    size: board.size ?? null,
    formation: null,
    hexes: board.cells.map((cell) =>
      cell.terrain
        ? { q: cell.q, r: cell.r, level: cell.height, terrain: cell.terrain }
        : { q: cell.q, r: cell.r, level: cell.height },
    ),
  };

  // Re-running a board overwrites its output folder wholesale, so stale files from a previous
  // run (e.g. a formation that no longer exists) can't linger; the source .board survives in
  // completed/.
  const boardDir = path.join(OUTPUT_DIR, args.base ? `${base}-base` : `${base}-hills`);
  fs.rmSync(boardDir, { recursive: true, force: true });

  const options: HillsOptions = {
    keepPosition: false,
    chamfer: CONFIG.chamfer ? { height: CHAMFER_HEIGHT_MM, topSize: HEX_TOP_SIZE_MM } : undefined,
    socket: { mouthSize: SOCKET_MOUTH_SIZE_MM, floorSize: SOCKET_FLOOR_SIZE_MM, depth: SOCKET_DEPTH_MM },
    exploded: CONFIG.exploded,
    explodeFactor: CONFIG.explodeFactor,
  };
  const nested = (line: string): void => console.log(`  ${line}`);

  // Base mode: flatten the map once and feed the SAME transformed map to both hill passes.
  // Tiles below come from the original map minus the features the plate itself carries —
  // a socketed plate hex takes its marker directly, so it gets no independent tile.
  let hillsMap = cleaned;
  let tokensMap = cleaned;
  if (args.base && baseFloorMm !== undefined) {
    const raise = args.raise ?? autoRaise(cleaned);
    const { map, clampedCount, raiseNeeded } = applyBaseTransform(cleaned, raise);
    hillsMap = map;
    tokensMap = baseTilesMap(cleaned, raise, baseFloorMm);
    options.base = { floorMm: baseFloorMm };
    if (clampedCount > 0) {
      console.warn(`  warning: ${clampedCount} hex(es) deeper than --raise ${raise} clamped to the floor — use --raise ${raiseNeeded} to keep their full depth`);
    }
    // Floor 0 + every hex at effective level 0 (a board with nothing below ground and no
    // raise) leaves the plate with no material at all — say so instead of writing nothing.
    if (baseFloorMm === 0 && map.hexes.every((hex) => hex.level === 0)) {
      console.warn('  warning: base plate is empty — the floor is 0 and no hex sits above it; use --raise or --floor to add material');
    }
    // A zero floor means level-0 hexes have no column at all (their features get tiles
    // instead), so the thin-floor socket warning only applies to a floor that exists.
    if (baseFloorMm > 0 && baseFloorMm <= SOCKET_DEPTH_MM) {
      const thinSocketHexes = map.hexes.filter((hex) => hex.level === 0 && terrainTakesSocket(hex.terrain)).length;
      if (thinSocketHexes > 0) {
        console.warn(`  warning: ${thinSocketHexes} feature hex(es) on the bare floor get no socket (floor ${baseFloorMm}mm <= socket depth ${SOCKET_DEPTH_MM}mm) — use --floor above ${SOCKET_DEPTH_MM} to fit them`);
      }
    }
  }

  // with-sockets/ exists only to host swap-in terrain markers — when no hex would take a
  // socket it would be byte-identical to solid/, so it is skipped entirely.
  if (mapTakesSockets(hillsMap, SOCKET_DEPTH_MM, options.base)) {
    console.log('  with-sockets/');
    buildHills(hillsMap, base, path.join(boardDir, 'with-sockets'), options, nested);
  } else {
    console.log('  (no hexes take sockets — skipping with-sockets/)');
  }
  console.log('  solid/');
  buildHills(hillsMap, base, path.join(boardDir, 'solid'), { ...options, socket: undefined }, nested);
  buildTokens(tokensMap, base, boardDir, args.base);

  fs.mkdirSync(COMPLETED_DIR, { recursive: true });
  const completedPath = path.join(COMPLETED_DIR, path.basename(boardPath));
  fs.copyFileSync(boardPath, completedPath);
  fs.unlinkSync(boardPath);
  console.log(`  -> ${boardDir} (board archived to ${completedPath})`);
}

function main(): void {
  let args: GenerateArgs;
  try {
    args = parseGenerateArgs(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(error.message);
      console.error(error.usage);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
  // Resolve the base floor up front so a bad --floor/config value aborts before any board.
  const baseFloorMm = args.base ? resolveBaseFloorMm(args.floorMm, CONFIG.baseFloorHeightMm) : undefined;

  if (!fs.existsSync(INPUTS_DIR)) {
    console.error(`No ${INPUTS_DIR}/ directory found`);
    process.exitCode = 1;
    return;
  }

  const boards = fs.readdirSync(INPUTS_DIR).filter((name) => name.toLowerCase().endsWith('.board'));
  if (boards.length === 0) {
    console.log(`No .board files in ${INPUTS_DIR}/`);
    return;
  }

  let failures = 0;
  for (const name of boards) {
    console.log(`${name}:`);
    try {
      processBoard(path.join(INPUTS_DIR, name), args, baseFloorMm);
    } catch (error) {
      failures++;
      console.error(`  error: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  console.log(`Done — ${boards.length - failures}/${boards.length} board(s) processed into ${OUTPUT_DIR}/`);
  if (failures > 0) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
