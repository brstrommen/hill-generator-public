// generate: the one-step pipeline. Every .board in inputs/ becomes a full set of printable
// STLs in output/<board>/, and the processed .board moves to completed/. Per board:
//   with-sockets/  hill variants with plug sockets on feature hexes (for terrain-tile inserts)
//   solid/         the same hill variants with plain tops
//   tiles/         flat terrain tiles for level-0 feature hexes, names stencil-cut through
// (each hills folder holds the whole-map, normalized, formations/, split/, and exploded STLs —
// see utils/hills.ts). Behaviour knobs (print volume, chamfer, exploded view, dovetail
// clearance) live in config.jsonc; see utils/config.ts for the defaults.
// Usage: npm run generate
import * as fs from 'fs';
import * as path from 'path';
import { parseBoard } from '../utils/board';
import { validateBoard } from '../utils/validate';
import { CleanedMap } from '../utils/cleaned';
import { HillsOptions, buildHills } from '../utils/hills';
import { buildTokens } from '../utils/tokens';
import { CONFIG } from '../utils/config';
import {
  CHAMFER_HEIGHT_MM,
  HEX_TOP_SIZE_MM,
  SOCKET_MOUTH_SIZE_MM,
  SOCKET_FLOOR_SIZE_MM,
  SOCKET_DEPTH_MM,
} from '../utils/constants';

const INPUTS_DIR = 'inputs';
const OUTPUT_DIR = 'output';
const COMPLETED_DIR = 'completed';

function processBoard(boardPath: string): void {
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
  const boardDir = path.join(OUTPUT_DIR, base);
  fs.rmSync(boardDir, { recursive: true, force: true });

  const options: HillsOptions = {
    keepPosition: false,
    chamfer: CONFIG.chamfer ? { height: CHAMFER_HEIGHT_MM, topSize: HEX_TOP_SIZE_MM } : undefined,
    socket: { mouthSize: SOCKET_MOUTH_SIZE_MM, floorSize: SOCKET_FLOOR_SIZE_MM, depth: SOCKET_DEPTH_MM },
    exploded: CONFIG.exploded,
    explodeFactor: CONFIG.explodeFactor,
  };
  const nested = (line: string): void => console.log(`  ${line}`);

  console.log('  with-sockets/');
  buildHills(cleaned, base, path.join(boardDir, 'with-sockets'), options, nested);
  console.log('  solid/');
  buildHills(cleaned, base, path.join(boardDir, 'solid'), { ...options, socket: undefined }, nested);
  buildTokens(cleaned, base, boardDir);

  fs.mkdirSync(COMPLETED_DIR, { recursive: true });
  const completedPath = path.join(COMPLETED_DIR, path.basename(boardPath));
  fs.copyFileSync(boardPath, completedPath);
  fs.unlinkSync(boardPath);
  console.log(`  -> ${boardDir} (board archived to ${completedPath})`);
}

function main(): void {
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
      processBoard(path.join(INPUTS_DIR, name));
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
