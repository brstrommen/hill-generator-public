// Base-plate mode (--base) map transform: flatten raised terrain to ground level while
// keeping depressions, optionally lifted by a number of raise levels. Pure — generate
// transforms each board once and feeds the result to the hills builders.
import { CleanedHex, CleanedMap } from './cleaned';
import { LEVEL_HEIGHT_MM, SOCKET_DEPTH_MM, terrainTakesSocket } from './constants';

// The default --raise for a map: just enough levels to lift its deepest depression to
// the floor (max(0, -min level)), so no hex needs clamping.
function autoRaise(map: CleanedMap): number {
  let min = 0;
  for (const hex of map.hexes) min = Math.min(min, hex.level);
  return Math.max(0, -min);
}

interface BaseTransformResult {
  map: CleanedMap;
  clampedCount: number; // hexes whose effective level fell below 0 and was clamped
  raiseNeeded: number; // the --raise that would have kept every depression's full depth
}

// Flatten a map for base mode: effective level = min(level, 0) + raise, so raised terrain
// becomes flat plate (level = raise) and depressions sit `raise` levels up from their
// original depth. Depressions deeper than `raise` clamp to 0 (counted, not dropped).
// Raised hexes also lose their terrain: their features travel with the hill pieces placed
// on top of the plate, so the plate itself must not socket them. Features at or below
// ground keep theirs (they live on the plate).
function applyBaseTransform(map: CleanedMap, raise: number): BaseTransformResult {
  let clampedCount = 0;
  const hexes: CleanedHex[] = map.hexes.map((hex) => {
    const effective = Math.min(hex.level, 0) + raise;
    if (effective < 0) clampedCount++;
    const level = Math.max(0, effective);
    return hex.level > 0 || hex.terrain === undefined
      ? { q: hex.q, r: hex.r, level }
      : { q: hex.q, r: hex.r, level, terrain: hex.terrain };
  });
  return { map: { ...map, hexes }, clampedCount, raiseNeeded: autoRaise(map) };
}

// The map to plan base-mode tiles from. A feature hex whose plate column takes a socket
// plugs its swap-in marker directly into the plate — an independent tile would duplicate
// it — so those hexes lose their terrain here. Features the plate can NOT carry keep
// theirs and still tile: a hex with no material (zero floor), a floor too thin for the
// socket, or a feature outside the socket keywords. Levels stay ORIGINAL — tile planning
// groups islands by pre-normalization depth.
function baseTilesMap(map: CleanedMap, raise: number, floorMm: number): CleanedMap {
  const hexes: CleanedHex[] = map.hexes.map((hex) => {
    if (hex.terrain === undefined || !terrainTakesSocket(hex.terrain)) return hex;
    const effective = Math.max(0, Math.min(hex.level, 0) + raise);
    const socketedInPlate = floorMm + effective * LEVEL_HEIGHT_MM > SOCKET_DEPTH_MM;
    return socketedInPlate ? { q: hex.q, r: hex.r, level: hex.level } : hex;
  });
  return { ...map, hexes };
}

// Floor thickness for base mode: the --floor flag wins over the config default.
// Zero is valid — no floor pad, so level-0 hexes get no material (the plate is then
// exactly the normalized board, split). Throws on a negative result.
function resolveBaseFloorMm(cliFloorMm: number | undefined, configFloorMm: number): number {
  const floorMm = cliFloorMm ?? configFloorMm;
  if (!Number.isFinite(floorMm) || floorMm < 0) {
    throw new Error(`base floor thickness must be a non-negative number of millimetres (got ${floorMm})`);
  }
  return floorMm;
}

export { BaseTransformResult, autoRaise, applyBaseTransform, baseTilesMap, resolveBaseFloorMm };
