// Geometry constants derived from the user config (utils/config). All primitive values
// live in config.jsonc; this module only converts them into the forms the geometry code
// expects (center-to-corner radii from flat-to-flat widths) and re-exports the rest under
// their established names. All values are millimetres.
import { CONFIG } from '../config';

// For a flat-top hex the flat-to-flat span equals sqrt(3) * radius, so the
// center-to-corner radius is flat-to-flat / sqrt(3).
const flatToFlatToRadius = (flatToFlat: number): number => flatToFlat / Math.sqrt(3);

const HEX_FLAT_TO_FLAT_MM = CONFIG.hexFlatToFlatMm;
const HEX_SIZE_MM = flatToFlatToRadius(HEX_FLAT_TO_FLAT_MM);

const LEVEL_HEIGHT_MM = CONFIG.levelHeightMm;

// Formations larger than the print volume in X or Y are split into printable segments.
const PRINT_VOLUME_WIDTH_MM = CONFIG.printVolumeWidthMm;
const PRINT_VOLUME_LENGTH_MM = CONFIG.printVolumeLengthMm;

// Chamfer: each hex tapers from full size to the top size over this height, giving every
// hex a beveled rim (visible grooves between adjacent same-level hexes).
const CHAMFER_HEIGHT_MM = CONFIG.chamferHeightMm;
const HEX_TOP_FLAT_TO_FLAT_MM = CONFIG.hexTopFlatToFlatMm;
const HEX_TOP_SIZE_MM = flatToFlatToRadius(HEX_TOP_FLAT_TO_FLAT_MM);

// Female plug socket carved into the top of feature hexes; fit clearance lives on the
// printed male plugs, so these are reproduced exactly.
const SOCKET_MOUTH_SIZE_MM = flatToFlatToRadius(CONFIG.socketMouthFlatToFlatMm);
const SOCKET_FLOOR_SIZE_MM = flatToFlatToRadius(CONFIG.socketFloorFlatToFlatMm);
const SOCKET_DEPTH_MM = CONFIG.socketDepthMm;

// Vertical-dovetail connector placed on cut faces when an oversized formation is split.
// A constant horizontal cross-section (narrow throat at the wall widening to the tip)
// extruded from the floor (Z=0) to the dovetail height, open at the bottom so pieces
// assemble by dropping straight down.
const DOVETAIL_THROAT_MM = CONFIG.dovetailThroatMm;
const DOVETAIL_TIP_MM = CONFIG.dovetailTipMm;
const DOVETAIL_DEPTH_MM = CONFIG.dovetailDepthMm;
const DOVETAIL_HEIGHT_MM = CONFIG.dovetailHeightMm;
const DOVETAIL_CLEARANCE_MM = CONFIG.dovetailClearanceMm;

// Floor thickness padded under every hex in --base mode (--floor overrides).
const BASE_FLOOR_HEIGHT_MM = CONFIG.baseFloorHeightMm;

const SOCKET_TERRAIN_KEYWORDS = CONFIG.socketTerrainKeywords;

// True when the hex's terrain descriptor marks a feature that takes a top plug socket.
function terrainTakesSocket(terrain: string | undefined): boolean {
  if (!terrain) return false;
  const lower = terrain.toLowerCase();
  return SOCKET_TERRAIN_KEYWORDS.some((keyword) => lower.includes(keyword));
}

export {
  DOVETAIL_THROAT_MM,
  DOVETAIL_TIP_MM,
  DOVETAIL_DEPTH_MM,
  DOVETAIL_HEIGHT_MM,
  DOVETAIL_CLEARANCE_MM,
  HEX_FLAT_TO_FLAT_MM,
  HEX_SIZE_MM,
  LEVEL_HEIGHT_MM,
  PRINT_VOLUME_WIDTH_MM,
  PRINT_VOLUME_LENGTH_MM,
  CHAMFER_HEIGHT_MM,
  HEX_TOP_FLAT_TO_FLAT_MM,
  HEX_TOP_SIZE_MM,
  SOCKET_MOUTH_SIZE_MM,
  SOCKET_FLOOR_SIZE_MM,
  SOCKET_DEPTH_MM,
  BASE_FLOOR_HEIGHT_MM,
  SOCKET_TERRAIN_KEYWORDS,
  terrainTakesSocket,
};
