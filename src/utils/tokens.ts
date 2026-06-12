// Terrain TILES — flat-ground feature tiles (light/heavy woods, rough, rubble, ruins) with the
// feature name stencil-cut into each hex. This module PLANS deduplicated tile arrangements from
// a cleaned map's level-0 feature hexes (below-ground ones too in base mode, where markers sit
// in the plate's depressions) — contiguous same-level islands, deduplicated under translation +
// the 6 hex rotations (a flat tile can be placed in any rotation), named like formations — and
// emits them through the standalone tile-configurator core (scripts/tile-configurator.js).
// That script is deliberately dependency-free so it stays shareable: this module is only a
// CALLER; its geometry and duplicated constants stay put.
import * as fs from 'fs';
import * as path from 'path';
import { CleanedMap } from './cleaned';
import { segmentFormation } from './segment';
import { formationLetter } from './hills';

interface TokenCell {
  q: number;
  r: number;
  feature: string;
  level: number; // board level the tile sits at (always 0 in hill mode; <= 0 with sublevels)
}

interface TokenPlan {
  name: string; // filename stem without the count prefix ("Light Woods", "A")
  count: number; // how many copies of this arrangement the map needs
  cells: TokenCell[]; // one representative instance (the first encountered)
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const configurator = require('../../scripts/tile-configurator.js') as {
  generateTilePlate: (cells: TokenCell[]) => unknown[];
  recenterXY: (tris: unknown[]) => unknown[];
  checkManifold: (tris: unknown[]) => { ok: boolean; totalEdges: number; badEdges: number };
  writeBinarySTL: (filePath: string, tris: unknown[]) => void;
};

const FEATURE_NAMES: Record<string, string> = {
  LIGHT: 'Light Woods',
  HEAVY: 'Heavy Woods',
  ROUGH: 'Rough',
  RUBBLE: 'Rubble',
  RUINS: 'Ruins',
};

// Terrain → stencil keyword. BUILDINGS NEVER GET TOKENS (user decision — they get building minis
// instead); roads/bridges are flat and water is a depth, so none of those produce tiles either.
function tokenKeyword(terrain: string | undefined): string | undefined {
  if (!terrain) return undefined;
  const t = terrain.toLowerCase();
  if (t.includes('building')) return undefined;
  if (t.includes('heavy') || t.includes('woods:2')) return 'HEAVY';
  if (t.includes('light') || t.includes('woods')) return 'LIGHT';
  if (t.includes('rough')) return 'ROUGH';
  if (t.includes('rubble')) return 'RUBBLE';
  if (t.includes('ruins')) return 'RUINS';
  return undefined;
}

const ckey = (q: number, r: number): string => `${q},${r}`;
const AXIAL_NEIGHBORS: ReadonlyArray<[number, number]> = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

// Canonical signature of an arrangement under translation + the 6 hex rotations.
// Level is deliberately excluded: the printable tile is identical at any depth, so the
// same arrangement at different levels collapses into one plan with a higher count.
function canonical(cells: TokenCell[]): string {
  let best: string | undefined;
  let rotated = cells.map((c) => ({ ...c }));
  for (let rot = 0; rot < 6; rot++) {
    const minQ = Math.min(...rotated.map((c) => c.q));
    const minR = Math.min(...rotated.map((c) => c.r));
    const sig = rotated
      .map((c) => `${c.q - minQ},${c.r - minR}:${c.feature}`)
      .sort()
      .join('|');
    if (best === undefined || sig < best) best = sig;
    rotated = rotated.map((c) => ({ ...c, q: -c.r, r: c.q + c.r })); // rotate 60°
  }
  return best!;
}

// Plan the deduplicated token set: level-0 feature hexes → contiguous islands → dedup → names.
// Multi-hex arrangements take formation-style letters (largest = A); single-hex tokens are named
// by their feature ("Light Woods"); identical arrangements collapse into one plan with a count.
// With `includeSublevels` (base mode) feature hexes BELOW ground tile too — their markers sit in
// the plate's depressions — and only raised hexes are excluded (those features ride on the hill
// pieces placed on top).
function planTokens(cleaned: CleanedMap, includeSublevels = false): TokenPlan[] {
  const cells = new Map<string, TokenCell>();
  for (const h of cleaned.hexes) {
    if (includeSublevels ? h.level > 0 : h.level !== 0) continue;
    const feature = tokenKeyword(h.terrain);
    if (feature) cells.set(ckey(h.q, h.r), { q: h.q, r: h.r, feature, level: h.level });
  }
  const remaining = new Set(cells.keys());
  const islands: TokenCell[][] = [];
  for (const k of [...cells.keys()].sort()) {
    if (!remaining.has(k)) continue;
    remaining.delete(k);
    const island = [cells.get(k)!];
    for (let i = 0; i < island.length; i++) {
      for (const [dq, dr] of AXIAL_NEIGHBORS) {
        const nk = ckey(island[i].q + dq, island[i].r + dr);
        // A tile is one rigid flat piece, so an island never spans levels — a feature
        // running over a depression edge splits into one tile per depth.
        if (remaining.has(nk) && cells.get(nk)!.level === island[0].level) {
          remaining.delete(nk);
          island.push(cells.get(nk)!);
        }
      }
    }
    islands.push(island);
  }
  const byCanon = new Map<string, { canon: string; cells: TokenCell[]; count: number }>();
  for (const island of islands) {
    const c = canonical(island);
    const entry = byCanon.get(c);
    if (entry) entry.count++;
    else byCanon.set(c, { canon: c, cells: island, count: 1 });
  }
  const groups = [...byCanon.values()];
  const multi = groups
    .filter((g) => g.cells.length > 1)
    .sort((a, b) => b.cells.length - a.cells.length || (a.canon < b.canon ? -1 : 1));
  const singles = groups
    .filter((g) => g.cells.length === 1)
    .sort((a, b) => (a.cells[0].feature < b.cells[0].feature ? -1 : 1));
  const plans: TokenPlan[] = [];
  multi.forEach((g, i) => plans.push({ name: formationLetter(i), count: g.count, cells: g.cells }));
  for (const g of singles) {
    plans.push({ name: FEATURE_NAMES[g.cells[0].feature] ?? g.cells[0].feature, count: g.count, cells: g.cells });
  }
  return plans;
}

// Emit the tile STLs into <outDir>/tiles: one file per unique arrangement piece, the copy count
// in the filename ("<base> 6x Light Woods.stl"); arrangements larger than the bed split like
// formations ("<base> A 1-2.stl").
function buildTokens(
  cleaned: CleanedMap,
  base: string,
  outDir: string,
  includeSublevels = false,
  log: (line: string) => void = console.log,
): void {
  const plans = planTokens(cleaned, includeSublevels);
  if (plans.length === 0) return;
  const dir = path.join(outDir, 'tiles');
  fs.mkdirSync(dir, { recursive: true });
  let files = 0;
  for (const plan of plans) {
    const prefix = plan.count > 1 ? `${plan.count}x ` : '';
    const segments = segmentFormation(plan.cells.map((c) => ({ q: c.q, r: c.r, level: 0 })));
    const cellOf = new Map(plan.cells.map((c) => [ckey(c.q, c.r), c]));
    for (const seg of segments) {
      const segCells = seg.hexes.map((h) => cellOf.get(ckey(h.q, h.r))!);
      const stem = segments.length === 1 ? `${prefix}${plan.name}` : `${prefix}${plan.name} ${seg.index + 1}-${segments.length}`;
      const tris = configurator.recenterXY(configurator.generateTilePlate(segCells));
      const manifold = configurator.checkManifold(tris);
      configurator.writeBinarySTL(path.join(dir, `${base} ${stem}.stl`), tris);
      files++;
      log(
        `  tiles/${base} ${stem}.stl: ${segCells.length} hexes, ${tris.length} triangles` +
          (manifold.ok ? '' : ` — MANIFOLD CHECK FAILED (${manifold.badEdges}/${manifold.totalEdges} edges)`),
      );
    }
  }
  log(`  (${plans.length} unique tile arrangements, ${files} files)`);
}

export { TokenCell, TokenPlan, tokenKeyword, canonical, planTokens, buildTokens };
