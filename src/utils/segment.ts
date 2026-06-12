// Partition an oversized formation into printable segments and detect cut faces.
// A formation whose XY footprint exceeds the print volume is split by greedy
// contiguous bed-filling: each segment is a CONNECTED set of hexes whose physical
// footprint (hex bodies + dovetail rails) fits the print volume, grown to fill the
// bed before the next piece starts (near-minimal piece count). Cut faces are the
// hex edges shared between hexes in different segments — these are where dovetail
// connectors are placed.
import { CleanedHex } from './cleaned';
import { hexCenter } from './hex';
import {
  PRINT_VOLUME_WIDTH_MM,
  PRINT_VOLUME_LENGTH_MM,
  HEX_SIZE_MM,
  DOVETAIL_DEPTH_MM,
  DOVETAIL_HEIGHT_MM,
  LEVEL_HEIGHT_MM,
  terrainTakesSocket,
} from './constants';

// Flat-top orientation used throughout the project.
const ORIENTATION = 'flat' as const;

// Axial neighbor directions (same order as formations.ts).
const AXIAL_NEIGHBORS: ReadonlyArray<[number, number]> = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

// Direction d → edge index on hex A: edge = (d + 5) % 6
// Direction d → edge index on hex B (neighbor): edge = (d + 2) % 6
const neighborDirToEdgeA = (d: number): number => (d + 5) % 6;
const neighborDirToEdgeB = (d: number): number => (d + 2) % 6;

interface Segment {
  index: number;
  hexes: CleanedHex[];
}

// A cut face: the shared hex edge between two hexes in different segments.
// edgeOnA is the edge index (0–5) on hex A's prism that faces toward B.
// edgeOnB is the edge index on hex B's prism that faces toward A.
interface CutFace {
  segA: number;        // always < segB
  segB: number;
  hexAQ: number;
  hexAR: number;
  edgeOnA: number;     // edge index (0–5) on hex A facing B
  hexBQ: number;
  hexBR: number;
  edgeOnB: number;     // edge index (0–5) on hex B facing A
}

// 'male' | 'female' on a given segment's side of a cut face.
type DovetailGender = 'male' | 'female';

// Lower segment index is female toward a higher-index neighbour — deterministic,
// no circular chicken-and-egg dependencies possible.
function genderFor(thisSeg: number, otherSeg: number): DovetailGender {
  return thisSeg < otherSeg ? 'female' : 'male';
}

// Per-hex dovetail assignment: which edges get notches and their gender.
interface EdgeDovetail {
  edge: number;
  gender: DovetailGender;
  heightMm?: number; // vertical extent when clamped below the configured height
}

// Map from "q,r" → EdgeDovetail[] for a given segment's hexes.
type DovetailMap = Map<string, EdgeDovetail[]>;

const hexKey = (q: number, r: number): string => `${q},${r}`;

// Physical margins beyond hex CENTRES: a flat-top hex spans a full circumradius in X and an
// inradius in Y past its centre. The PRINTABLE budget for centre extents is the print volume
// minus these on both sides — judging by centre extents alone shipped segments up to ~38mm
// oversize (e.g. 265×230 on a 250×210 bed). Dovetail rails are NOT budgeted here: reserving
// their depth on every side cost a full hex row per piece; instead buildDovetailMaps places each
// connector on a cut face whose rail provably stays inside the male piece's print window.
const HEX_INRADIUS_MM = (HEX_SIZE_MM * Math.sqrt(3)) / 2;
const SEGMENT_MARGIN_X_MM = HEX_SIZE_MM;
const SEGMENT_MARGIN_Y_MM = HEX_INRADIUS_MM;
const USABLE_WIDTH_MM = PRINT_VOLUME_WIDTH_MM - 2 * SEGMENT_MARGIN_X_MM;
const USABLE_LENGTH_MM = PRINT_VOLUME_LENGTH_MM - 2 * SEGMENT_MARGIN_Y_MM;

// Split a formation's hexes into printable segments, MINIMIZING the piece count: estimate the
// fewest pieces from bed capacity, spread that many seeds across the formation (k-centre), and
// grow them round-robin — one adjacent hex per piece per round, taking the least-bbox-growth
// candidate that still fits the usable bed area — so no piece can wall another off. If any hex
// strands (every neighbouring piece maxed out), retry with one more piece. Every piece is
// CONTIGUOUS by construction — the old uniform-grid partition shipped disconnected islands as one
// STL and fragmented bbox-edge cells into single-hex pieces. Deterministic throughout.
function segmentFormation(hexes: CleanedHex[]): Segment[] {
  if (hexes.length === 0) return [];

  const keyOf = (h: CleanedHex): string => hexKey(h.q, h.r);
  const pos = new Map<string, [number, number]>();
  const byKey = new Map<string, CleanedHex>();
  for (const h of hexes) {
    pos.set(keyOf(h), hexCenter(h.q, h.r, HEX_SIZE_MM, ORIENTATION));
    byKey.set(keyOf(h), h);
  }

  const xs = hexes.map((h) => pos.get(keyOf(h))![0]);
  const ys = hexes.map((h) => pos.get(keyOf(h))![1]);
  if (Math.max(...xs) - Math.min(...xs) <= USABLE_WIDTH_MM && Math.max(...ys) - Math.min(...ys) <= USABLE_LENGTH_MM) {
    return [{ index: 0, hexes }];
  }

  // Stable scan order (screen-space row-major; hexCenter's Y points north-up).
  const allKeys = [...byKey.keys()].sort((a, b) => {
    const pa = pos.get(a)!, pb = pos.get(b)!;
    return pb[1] - pa[1] || pa[0] - pb[0];
  });

  // How many hexes a full bed can hold (column pitch 1.5·size, row pitch √3·size).
  const capacityOf = (uw: number, ul: number): number => Math.max(
    1,
    (Math.floor(uw / (HEX_SIZE_MM * 1.5)) + 1) * (Math.floor(ul / (HEX_SIZE_MM * Math.sqrt(3))) + 1),
  );

  // k-centre seeds: top-left first, then repeatedly the hex farthest from all chosen seeds.
  const kCentreSeeds = (n: number): string[] => {
    const seeds: string[] = [allKeys[0]];
    while (seeds.length < n) {
      let far: string | undefined, farD = -1;
      for (const k of allKeys) {
        if (seeds.includes(k)) continue;
        const [x, y] = pos.get(k)!;
        let d = Infinity;
        for (const s of seeds) {
          const [sx2, sy2] = pos.get(s)!;
          d = Math.min(d, (x - sx2) * (x - sx2) + (y - sy2) * (y - sy2));
        }
        if (d > farD + 1e-9) { far = k; farD = d; }
      }
      if (far === undefined) break;
      seeds.push(far);
    }
    return seeds;
  };
  // Scanline seeds: evenly spaced through the row-major order — spreads by area share, which
  // suits concave/ragged formations where k-centre lands seeds badly.
  const scanSeeds = (n: number): string[] =>
    Array.from({ length: n }, (_, i) => allKeys[Math.min(allKeys.length - 1, Math.floor(((i + 0.5) * allKeys.length) / n))])
      .filter((k, i, arr) => arr.indexOf(k) === i);

  // One balanced-growth attempt from the given seeds; null if some hex strands.
  const tryPartition = (seeds: string[], uw: number, ul: number): string[][] | null => {
    const unassigned = new Set(allKeys);
    const pieces = seeds.map((s) => {
      unassigned.delete(s);
      const [x, y] = pos.get(s)!;
      return { keys: [s], seed: [x, y] as [number, number], minX: x, maxX: x, minY: y, maxY: y };
    });
    const neighborsOf = (k: string): string[] => {
      const h = byKey.get(k)!;
      return AXIAL_NEIGHBORS.map(([dq, dr]) => hexKey(h.q + dq, h.r + dr)).filter((nb) => unassigned.has(nb));
    };
    const frontiers = pieces.map((p) => new Set<string>(neighborsOf(p.keys[0])));

    while (unassigned.size > 0) {
      let progressed = false;
      // smallest piece grows first each round → balanced pieces, no early wall-off
      const order = pieces.map((_, i) => i).sort((a, b) => pieces[a].keys.length - pieces[b].keys.length || a - b);
      for (const pi of order) {
        const p = pieces[pi];
        let best: string | undefined;
        let bestArea = Infinity, bestDist = Infinity;
        for (const k of frontiers[pi]) {
          if (!unassigned.has(k)) { frontiers[pi].delete(k); continue; }
          const [x, y] = pos.get(k)!;
          const w = Math.max(p.maxX, x) - Math.min(p.minX, x);
          const l = Math.max(p.maxY, y) - Math.min(p.minY, y);
          if (w > uw || l > ul) continue;
          const area = w * l;
          const dist = (x - p.seed[0]) * (x - p.seed[0]) + (y - p.seed[1]) * (y - p.seed[1]);
          if (area < bestArea - 1e-9 || (Math.abs(area - bestArea) <= 1e-9 && (dist < bestDist - 1e-9 || (Math.abs(dist - bestDist) <= 1e-9 && (best === undefined || k < best))))) {
            best = k;
            bestArea = area;
            bestDist = dist;
          }
        }
        if (best === undefined) continue;
        unassigned.delete(best);
        frontiers[pi].delete(best);
        p.keys.push(best);
        const [bx, by] = pos.get(best)!;
        p.minX = Math.min(p.minX, bx); p.maxX = Math.max(p.maxX, bx);
        p.minY = Math.min(p.minY, by); p.maxY = Math.max(p.maxY, by);
        for (const nb of neighborsOf(best)) frontiers[pi].add(nb);
        progressed = true;
      }
      if (!progressed) return null; // stranded hexes — need more pieces
    }
    return pieces.map((p) => p.keys);
  };

  // Greedy baseline: grow one piece at a time to bed capacity, reseed at the next unassigned hex.
  // Always succeeds and handles ragged shapes well, but can strand fragments (tiny pieces) where
  // a maxed-out piece walls off a corner.
  const greedyPartition = (uw: number, ul: number): string[][] => {
    const unassigned = new Set(allKeys);
    const neighborsOf = (k: string): string[] => {
      const h = byKey.get(k)!;
      return AXIAL_NEIGHBORS.map(([dq, dr]) => hexKey(h.q + dq, h.r + dr)).filter((nb) => unassigned.has(nb));
    };
    const out: string[][] = [];
    for (const seedKey of allKeys) {
      if (!unassigned.has(seedKey)) continue;
      unassigned.delete(seedKey);
      const keys = [seedKey];
      const [sx2, sy2] = pos.get(seedKey)!;
      let minX = sx2, maxX = sx2, minY = sy2, maxY = sy2;
      const frontier = new Set<string>(neighborsOf(seedKey));
      for (;;) {
        let best: string | undefined;
        let bestArea = Infinity, bestDist = Infinity;
        for (const k of frontier) {
          if (!unassigned.has(k)) { frontier.delete(k); continue; }
          const [x, y] = pos.get(k)!;
          const w = Math.max(maxX, x) - Math.min(minX, x);
          const l = Math.max(maxY, y) - Math.min(minY, y);
          if (w > uw || l > ul) continue;
          const area = w * l;
          const dist = (x - sx2) * (x - sx2) + (y - sy2) * (y - sy2);
          if (area < bestArea - 1e-9 || (Math.abs(area - bestArea) <= 1e-9 && (dist < bestDist - 1e-9 || (Math.abs(dist - bestDist) <= 1e-9 && (best === undefined || k < best))))) {
            best = k;
            bestArea = area;
            bestDist = dist;
          }
        }
        if (best === undefined) break;
        unassigned.delete(best);
        frontier.delete(best);
        keys.push(best);
        const [bx, by] = pos.get(best)!;
        minX = Math.min(minX, bx); maxX = Math.max(maxX, bx);
        minY = Math.min(minY, by); maxY = Math.max(maxY, by);
        for (const nb of neighborsOf(best)) frontier.add(nb);
      }
      out.push(keys);
    }
    return out;
  };

  // Grid baseline: the bbox-grid partition (anchored on usable dims), with each cell split into
  // CONNECTED COMPONENTS — a cell that straddles two arms of a hill must not ship disconnected
  // islands as one piece. Ring/crater-shaped formations often pack better this way than by growth.
  const gridPartition = (uw: number, ul: number): string[][] => {
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const extentX = maxX - minX || 1, extentY = maxY - minY || 1;
    const gridW = Math.max(1, Math.ceil(extentX / uw));
    const gridH = Math.max(1, Math.ceil(extentY / ul));
    const cellMap = new Map<string, string[]>();
    for (const k of allKeys) {
      const [x, y] = pos.get(k)!;
      const cq = Math.min(gridW - 1, Math.floor(((x - minX) / extentX) * gridW));
      const cr = Math.min(gridH - 1, Math.floor(((y - minY) / extentY) * gridH));
      const ck = `${cq},${cr}`;
      const bucket = cellMap.get(ck);
      if (bucket) bucket.push(k);
      else cellMap.set(ck, [k]);
    }
    const cells = [...cellMap.entries()]
      .map(([ck, ks]) => { const [cq, cr] = ck.split(',').map(Number); return { cq, cr, ks }; })
      .sort((a, b) => a.cr - b.cr || a.cq - b.cq);
    const out: string[][] = [];
    for (const { ks } of cells) {
      const inCell = new Set(ks);
      for (const k of ks) {
        if (!inCell.has(k)) continue;
        inCell.delete(k);
        const comp = [k];
        for (let i = 0; i < comp.length; i++) {
          const h = byKey.get(comp[i])!;
          for (const [dq, dr] of AXIAL_NEIGHBORS) {
            const nb = hexKey(h.q + dq, h.r + dr);
            if (inCell.has(nb)) { inCell.delete(nb); comp.push(nb); }
          }
        }
        out.push(comp);
      }
    }
    return out;
  };

  // CANDIDATE ENSEMBLE. No single strategy wins on every formation shape, so run them all, post-
  // process each with the outlier rebalancer, and rank by the actual priorities: fewest OUTLIER
  // pieces first (stray fragments are worse than an extra piece), then fewest pieces. Two margin
  // levels are tried — hex-bodies-only, and rail-conservative — because packing quantises against
  // hex rows unpredictably; rail safety is guaranteed either way (buildDovetailMaps only places
  // rails that fit, and conservative margins make that trivial).
  const outliersOf = (p: string[][]): number => p.filter((keys) => keys.length < OUTLIER_HEXES).length;
  const betterThan = (a: string[][], b: string[][]): boolean =>
    outliersOf(a) < outliersOf(b) || (outliersOf(a) === outliersOf(b) && a.length < b.length);
  const marginLevels: Array<[number, number]> = [
    [USABLE_WIDTH_MM, USABLE_LENGTH_MM],
    [USABLE_WIDTH_MM - 2 * DOVETAIL_DEPTH_MM, USABLE_LENGTH_MM - 2 * DOVETAIL_DEPTH_MM],
  ];
  let best: string[][] | undefined;
  for (const [uw, ul] of marginLevels) {
    for (const candidate of [greedyPartition(uw, ul), gridPartition(uw, ul)]) {
      const r = rebalance(candidate, pos, byKey, uw, ul);
      if (!best || betterThan(r, best)) best = r;
    }
  }
  for (const [uw, ul] of marginLevels) {
    for (let n = Math.max(2, Math.ceil(hexes.length / capacityOf(uw, ul))); n < best!.length; n++) {
      const r = tryPartition(kCentreSeeds(n), uw, ul) ?? tryPartition(scanSeeds(n), uw, ul);
      if (r) {
        const rb = rebalance(r, pos, byKey, uw, ul);
        if (betterThan(rb, best!)) best = rb;
        break;
      }
    }
  }
  return best!.map((keys, i) => ({ index: i, hexes: keys.map((k) => byKey.get(k)!) }));
}

// How small a piece must be to count as an OUTLIER worth absorbing. Piece-size balance is a
// tertiary goal — cohesive pieces matter, stray 1–3 hex fragments don't deserve their own print.
const OUTLIER_HEXES = 4;

// LOCAL REBALANCING: absorb outlier pieces into a neighbour. Direct merge when the union still
// fits the bed; otherwise try SHEDDING — move boundary hexes of the blocking neighbour (those
// farthest from the outlier) to ITS other neighbours, keeping every piece contiguous and within
// the bed, until the union fits. Sheds that don't lead to a merge are kept anyway (they only move
// hexes between valid pieces). Deterministic; every merge reduces the piece count, so it ends.
function rebalance(
  parts: string[][],
  pos: Map<string, [number, number]>,
  byKey: Map<string, CleanedHex>,
  uw: number,
  ul: number,
): string[][] {
  const pieces = parts.map((p) => [...p]);
  const fits = (keys: string[]): boolean => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const k of keys) {
      const [x, y] = pos.get(k)!;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    return maxX - minX <= uw && maxY - minY <= ul;
  };
  const neighborKeys = (k: string): string[] => {
    const h = byKey.get(k)!;
    return AXIAL_NEIGHBORS.map(([dq, dr]) => hexKey(h.q + dq, h.r + dr));
  };
  const isContiguous = (keys: string[]): boolean => {
    if (keys.length <= 1) return true;
    const inSet = new Set(keys);
    const seen = new Set([keys[0]]);
    const stack = [keys[0]];
    while (stack.length) {
      for (const nb of neighborKeys(stack.pop()!)) {
        if (inSet.has(nb) && !seen.has(nb)) { seen.add(nb); stack.push(nb); }
      }
    }
    return seen.size === keys.length;
  };

  for (let guard = 0; guard < parts.length * 4; guard++) {
    const segOf = new Map<string, number>();
    pieces.forEach((p, i) => p.forEach((k) => segOf.set(k, i)));
    const adjacentPieces = (i: number): number[] => {
      const out = new Set<number>();
      for (const k of pieces[i]) for (const nb of neighborKeys(k)) {
        const o = segOf.get(nb);
        if (o !== undefined && o !== i) out.add(o);
      }
      return [...out].sort((a, b) => pieces[a].length - pieces[b].length || a - b);
    };

    const outliers = pieces
      .map((_, i) => i)
      .filter((i) => pieces[i].length < OUTLIER_HEXES)
      .sort((a, b) => pieces[a].length - pieces[b].length || a - b);

    let merged = false;
    for (const outlier of outliers) {
      for (const p of adjacentPieces(outlier)) {
        if (fits([...pieces[p], ...pieces[outlier]])) {
          pieces[p] = [...pieces[p], ...pieces[outlier]];
          pieces.splice(outlier, 1);
          merged = true;
          break;
        }
        // TRANSACTIONAL shed: move far-side boundary hexes of p to its other neighbours until the
        // union fits; if it never does, restore everything (partial sheds are pointless churn).
        const snapshot = pieces.map((keys) => [...keys]);
        const segOfSnapshot = new Map(segOf);
        const [ox, oy] = pos.get(pieces[outlier][0])!;
        for (let shed = 0; shed < 24 && !merged; shed++) {
          let bestHex: string | undefined, bestTo = -1, bestD = -1;
          for (const k of pieces[p]) {
            const tos = new Set<number>();
            for (const nb of neighborKeys(k)) {
              const o = segOf.get(nb);
              if (o !== undefined && o !== p && o !== outlier) tos.add(o);
            }
            if (tos.size === 0) continue;
            const [x, y] = pos.get(k)!;
            const d = (x - ox) * (x - ox) + (y - oy) * (y - oy);
            if (d <= bestD + 1e-9) continue; // shed the hex FARTHEST from the outlier first
            for (const to of [...tos].sort((a, b) => a - b)) {
              if (!fits([...pieces[to], k])) continue;
              const remaining = pieces[p].filter((kk) => kk !== k);
              if (!isContiguous(remaining)) continue;
              bestHex = k; bestTo = to; bestD = d;
              break;
            }
          }
          if (bestHex === undefined) break;
          pieces[p] = pieces[p].filter((kk) => kk !== bestHex);
          pieces[bestTo] = [...pieces[bestTo], bestHex];
          segOf.set(bestHex, bestTo);
          if (fits([...pieces[p], ...pieces[outlier]])) {
            pieces[p] = [...pieces[p], ...pieces[outlier]];
            pieces.splice(outlier, 1);
            merged = true;
          }
        }
        if (merged) break;
        // revert the failed shed attempt
        pieces.length = 0;
        pieces.push(...snapshot);
        segOf.clear();
        for (const [k, v] of segOfSnapshot) segOf.set(k, v);
      }
      if (merged) break; // indices shifted — recompute adjacency on the next pass
    }
    if (!merged) break; // no outlier absorbable — accept what remains
  }
  return pieces;
}

// Find all cut faces: hex edges shared between hexes in different segments.
// Each cut face is reported once (segA < segB).
function findCutFaces(segments: Segment[]): CutFace[] {
  // Build a map from hex key to segment index.
  const segOf = new Map<string, number>();
  for (const seg of segments) {
    for (const h of seg.hexes) {
      segOf.set(hexKey(h.q, h.r), seg.index);
    }
  }

  const seen = new Set<string>();
  const faces: CutFace[] = [];

  for (const seg of segments) {
    for (const h of seg.hexes) {
      for (let d = 0; d < 6; d++) {
        const [dq, dr] = AXIAL_NEIGHBORS[d];
        const nq = h.q + dq;
        const nr = h.r + dr;
        const nSeg = segOf.get(hexKey(nq, nr));
        if (nSeg === undefined || nSeg === seg.index) continue;

        const sA = Math.min(seg.index, nSeg);
        const sB = Math.max(seg.index, nSeg);
        const isA = seg.index === sA;
        const faceKey = `${sA}:${sB}:${isA ? h.q : nq},${isA ? h.r : nr}:${isA ? neighborDirToEdgeA(d) : neighborDirToEdgeB(d)}`;
        if (seen.has(faceKey)) continue;
        seen.add(faceKey);

        // Canonical: segA is the one with the lower index.
        const [aq, ar, eA, bq, br, eB] = isA
          ? [h.q, h.r, neighborDirToEdgeA(d), nq, nr, neighborDirToEdgeB(d)]
          : [nq, nr, neighborDirToEdgeB(d), h.q, h.r, neighborDirToEdgeA(d)];

        faces.push({ segA: sA, segB: sB, hexAQ: aq, hexAR: ar, edgeOnA: eA, hexBQ: bq, hexBR: br, edgeOnB: eB });
      }
    }
  }

  return faces;
}

// Wall kept between a clamped connector's top and the recess shoulder above it, so the
// wall band over the throat never degenerates to zero height.
const DOVETAIL_SHOULDER_CLEARANCE_MM = 0.2;

// Vertical material available to a connector, per cut-face side, in base mode: the
// column's solid height minus its deepest top recess — the chamfer band, or the plug
// socket on socketed feature hexes, whichever reaches lower (a connector into either
// would breach the recess). Both mating sides must host the full connector, so the
// caller takes the min of the two.
interface DovetailBaseContext {
  floorMm: number;
  chamferMm: number; // chamfer band height cut from every column top (0 = chamfer off)
  socketDepthMm?: number; // socket recess depth on feature hexes; set only when the variant has sockets
  warn?: (line: string) => void;
}

// Build a DovetailMap for each segment: maps "q,r" → EdgeDovetail[].
// Only ONE connector pair is placed per (segA, segB) boundary — the middle cut face
// of the shared boundary. Using one connector per formation connection matches the
// reference tile design; putting one on every hex face is unnecessary and clutters
// the model.
// With `baseCtx` (base mode) the connector's vertical extent is clamped to the material
// available on BOTH mating sides: faces at full configured height are preferred, then the
// tallest clamped face; faces with no material at all are rejected like conflicts.
function buildDovetailMaps(segments: Segment[], cutFaces: CutFace[], baseCtx?: DovetailBaseContext): DovetailMap[] {
  const maps: DovetailMap[] = segments.map(() => new Map());

  // In base mode every hex's available material is known per segment: solid column height
  // minus its deepest top recess (chamfer band, or the socket on socketed feature hexes).
  // The connector height on a face is min(material on side A, material on side B,
  // configured height). Without ctx, faces are always full height and the geometry stays
  // byte-identical to hill mode.
  const availableOf = new Map<string, number>();
  if (baseCtx) {
    for (const seg of segments) {
      for (const h of seg.hexes) {
        const socketed = baseCtx.socketDepthMm !== undefined && terrainTakesSocket(h.terrain);
        const topRecessMm = socketed ? Math.max(baseCtx.chamferMm, baseCtx.socketDepthMm!) : baseCtx.chamferMm;
        availableOf.set(hexKey(h.q, h.r), baseCtx.floorMm + h.level * LEVEL_HEIGHT_MM - topRecessMm);
      }
    }
  }
  const faceHeight = (f: CutFace): number => {
    if (!baseCtx) return DOVETAIL_HEIGHT_MM;
    const fallbackMm = baseCtx.floorMm - baseCtx.chamferMm;
    const sideA = availableOf.get(hexKey(f.hexAQ, f.hexAR)) ?? fallbackMm;
    const sideB = availableOf.get(hexKey(f.hexBQ, f.hexBR)) ?? fallbackMm;
    // Stop short of the shallower side's recess: a connector that tops out EXACTLY at the
    // shoulder leaves the wall band above its throat with zero height — degenerate
    // (zero-area) triangles — so the clamp always keeps a little wall below the recess.
    return Math.min(
      sideA - DOVETAIL_SHOULDER_CLEARANCE_MM,
      sideB - DOVETAIL_SHOULDER_CLEARANCE_MM,
      DOVETAIL_HEIGHT_MM,
    );
  };

  // Group cut faces by (segA, segB) pair.
  const byPair = new Map<string, CutFace[]>();
  for (const face of cutFaces) {
    const key = `${face.segA}:${face.segB}`;
    const bucket = byPair.get(key);
    if (bucket) bucket.push(face);
    else byPair.set(key, [face]);
  }

  const addEntry = (mapIdx: number, q: number, r: number, edge: number, gender: DovetailGender, heightMm?: number): void => {
    const m = maps[mapIdx];
    const k = hexKey(q, r);
    const existing = m.get(k);
    const entry: EdgeDovetail = heightMm !== undefined ? { edge, gender, heightMm } : { edge, gender };
    if (existing) existing.push(entry);
    else m.set(k, [entry]);
  };

  // Edges already carrying a connector, per hex (`${segIdx}:${q},${r}` -> edge set).
  // Two connectors on the SAME or ADJACENT edges of one hex make the base outline
  // self-intersect (their bulges/notches collide near the shared corner). For each
  // boundary, pick — scanning outward from the middle — a cut face that conflicts
  // with no existing connector on either side. If none exists, skip this boundary's
  // connector rather than emit broken geometry.
  const usedEdges = new Map<string, Set<number>>();
  const uk = (seg: number, q: number, r: number): string => `${seg}:${q},${r}`;
  const conflicts = (seg: number, q: number, r: number, edge: number): boolean => {
    const s = usedEdges.get(uk(seg, q, r));
    return s ? s.has(edge) || s.has((edge + 1) % 6) || s.has((edge + 5) % 6) : false;
  };
  const mark = (seg: number, q: number, r: number, edge: number): void => {
    const k = uk(seg, q, r);
    const s = usedEdges.get(k) ?? new Set<number>();
    s.add(edge);
    usedEdges.set(k, s);
  };

  // The MALE rail protrudes DOVETAIL_DEPTH_MM beyond the cut wall, toward the female piece —
  // outside the male piece's hex bodies. Segmentation budgets only hex bodies, so the chooser
  // must pick a face whose rail keeps the male piece inside its print window.
  const physBox = segments.map((seg) => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const h of seg.hexes) {
      const [x, y] = hexCenter(h.q, h.r, HEX_SIZE_MM, ORIENTATION);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    return { minX: minX - HEX_SIZE_MM, maxX: maxX + HEX_SIZE_MM, minY: minY - HEX_INRADIUS_MM, maxY: maxY + HEX_INRADIUS_MM };
  });
  const railFits = (f: CutFace): boolean => {
    const maleIsA = genderFor(f.segA, f.segB) === 'male';
    const male = maleIsA ? f.segA : f.segB;
    const [mq, mr] = maleIsA ? [f.hexAQ, f.hexAR] : [f.hexBQ, f.hexBR];
    const [fq, fr] = maleIsA ? [f.hexBQ, f.hexBR] : [f.hexAQ, f.hexAR];
    const [mx, my] = hexCenter(mq, mr, HEX_SIZE_MM, ORIENTATION);
    const [fx, fy] = hexCenter(fq, fr, HEX_SIZE_MM, ORIENTATION);
    const len = Math.hypot(fx - mx, fy - my) || 1;
    const tipX = (mx + fx) / 2 + ((fx - mx) / len) * DOVETAIL_DEPTH_MM;
    const tipY = (my + fy) / 2 + ((fy - my) / len) * DOVETAIL_DEPTH_MM;
    const b = physBox[male];
    return (
      Math.max(b.maxX, tipX) - Math.min(b.minX, tipX) <= PRINT_VOLUME_WIDTH_MM &&
      Math.max(b.maxY, tipY) - Math.min(b.minY, tipY) <= PRINT_VOLUME_LENGTH_MM
    );
  };

  for (const faces of byPair.values()) {
    const mid = Math.floor(faces.length / 2);
    const order = faces.map((_, i) => i).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
    let chosen: CutFace | null = null;
    let clamped: CutFace | null = null; // tallest rail-fitting face below the configured height
    let clampedHeight = 0;
    let fallback: CutFace | null = null;
    for (const i of order) {
      const f = faces[i];
      if (conflicts(f.segA, f.hexAQ, f.hexAR, f.edgeOnA) || conflicts(f.segB, f.hexBQ, f.hexBR, f.edgeOnB)) continue;
      const height = faceHeight(f);
      if (baseCtx && height <= 0) continue; // no vertical material on this face — reject like a conflict
      if (!railFits(f)) {
        fallback = fallback ?? f; // non-conflicting but rail-oversize — last resort
        continue;
      }
      if (height >= DOVETAIL_HEIGHT_MM - 1e-9) { chosen = f; break; }
      if (height > clampedHeight) { clamped = f; clampedHeight = height; }
    }
    chosen = chosen ?? clamped ?? fallback;
    if (!chosen) continue; // no non-conflicting cut face on this boundary — skip its connector
    const chosenHeight = faceHeight(chosen);
    const heightMm = baseCtx && chosenHeight < DOVETAIL_HEIGHT_MM - 1e-9 ? chosenHeight : undefined;
    if (heightMm !== undefined) {
      baseCtx?.warn?.(
        `dovetail between segments ${chosen.segA + 1} and ${chosen.segB + 1} clamped to ${heightMm.toFixed(1)}mm (configured ${DOVETAIL_HEIGHT_MM}mm — thin material at the cut)`,
      );
    }
    mark(chosen.segA, chosen.hexAQ, chosen.hexAR, chosen.edgeOnA);
    mark(chosen.segB, chosen.hexBQ, chosen.hexBR, chosen.edgeOnB);
    addEntry(chosen.segA, chosen.hexAQ, chosen.hexAR, chosen.edgeOnA, genderFor(chosen.segA, chosen.segB), heightMm);
    addEntry(chosen.segB, chosen.hexBQ, chosen.hexBR, chosen.edgeOnB, genderFor(chosen.segB, chosen.segA), heightMm);
  }

  return maps;
}

export {
  Segment,
  CutFace,
  DovetailGender,
  EdgeDovetail,
  DovetailMap,
  DovetailBaseContext,
  DOVETAIL_SHOULDER_CLEARANCE_MM,
  segmentFormation,
  findCutFaces,
  buildDovetailMaps,
  genderFor,
  neighborDirToEdgeA,
  neighborDirToEdgeB,
};
