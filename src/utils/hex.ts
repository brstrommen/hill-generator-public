import { Vec2, Vec3, Tri, Orientation, Chamfer, Socket, EdgeDovetail } from '../interfaces/types';
import { pushTri } from './vector';
import { connectorEdge, ConnectorGeom } from './dovetail';

// `size` is center-to-corner distance.
function hexCorner(cx: number, cy: number, size: number, i: number, orientation: Orientation): Vec2 {
  const deg = orientation === 'flat' ? 60 * i : 60 * i - 30;
  const a = (Math.PI / 180) * deg;
  return [cx + size * Math.cos(a), cy + size * Math.sin(a)];
}

function hexCenter(q: number, r: number, size: number, orientation: Orientation): Vec2 {
  if (orientation === 'flat') {
    // Negate Y so that increasing row (going south in the board-file convention) maps to
    // decreasing Y in 3D space, giving north a higher Y than south.
    return [size * 1.5 * q, -size * Math.sqrt(3) * (r + q / 2)];
  }
  return [size * Math.sqrt(3) * (q + r / 2), size * 1.5 * r];
}

// Ear-clipping triangulation of a simple polygon (convex or concave). Returns a list
// of vertex triples. Used for the base cap when a connector notches the outline.
function earClip(poly: Vec2[]): Array<[Vec2, Vec2, Vec2]> {
  const pts = poly.slice();
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (area < 0) pts.reverse(); // ensure CCW
  const cross = (o: Vec2, a: Vec2, b: Vec2): number =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const inTri = (p: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean => {
    const d1 = cross(a, b, p), d2 = cross(b, c, p), d3 = cross(c, a, p);
    const neg = d1 < 0 || d2 < 0 || d3 < 0;
    const pos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(neg && pos);
  };
  const idx = pts.map((_, i) => i);
  const out: Array<[Vec2, Vec2, Vec2]> = [];
  const droppedPts: Vec2[] = [];
  const triAt = (k: number): [Vec2, Vec2, Vec2] => [
    pts[idx[(k - 1 + idx.length) % idx.length]],
    pts[idx[k]],
    pts[idx[(k + 1) % idx.length]],
  ];
  let guard = 0;
  while (idx.length > 3 && guard++ < 2000) {
    // Drop zero-area (collinear or spike) vertices outright — shape-preserving, and they can
    // never be clipped as ears, so a region that reduces to a collinear chain (e.g. a connector's
    // throat corners, which sit exactly on the hex edge) would otherwise lock the fallback
    // and hole the cap. They are re-introduced by edge splitting below.
    let dropped = false;
    for (let k = 0; k < idx.length; k++) {
      const [a, b, c] = triAt(k);
      if (Math.abs(cross(a, b, c)) <= 1e-9) { droppedPts.push(pts[idx[k]]); idx.splice(k, 1); dropped = true; break; }
    }
    if (dropped) continue;
    let earK = -1;          // first true ear (convex + empty)
    let convexK = -1;       // fallback: any convex vertex
    let bestCross = 0;
    for (let k = 0; k < idx.length; k++) {
      const [a, b, c] = triAt(k);
      const cr = cross(a, b, c);
      if (cr <= 1e-9) continue; // reflex or collinear
      if (convexK === -1 || cr > bestCross) { convexK = k; bestCross = cr; }
      let empty = true;
      for (const j of idx) {
        const p = pts[j];
        if (p === a || p === b || p === c) continue;
        if (inTri(p, a, b, c)) { empty = false; break; }
      }
      if (empty) { earK = k; break; }
    }
    // Prefer a true ear; otherwise force progress on the most-convex vertex so we
    // never leave the polygon partially triangulated (which would punch a hole).
    const clip = earK !== -1 ? earK : convexK;
    if (clip === -1) break; // no convex vertex at all (non-simple polygon)
    out.push(triAt(clip));
    idx.splice(clip, 1);
  }
  if (idx.length === 3) {
    const a = pts[idx[0]], b = pts[idx[1]], c = pts[idx[2]];
    if (Math.abs(cross(a, b, c)) > 1e-9) {
      out.push([a, b, c]);
    } else {
      // everything reduced to a collinear chain — the input outline itself was degenerate
      console.warn(`earClip: failed to triangulate — ${idx.length} of ${poly.length} vertices dropped (degenerate or self-intersecting outline)`);
    }
  } else if (idx.length > 3) {
    // Only a degenerate/non-simple outline (no convex vertex left) can land here — the
    // most-convex-vertex fallback otherwise forces progress. Dropping the remaining
    // vertices punches a hole in the cap, so make the failure loud instead of silent.
    console.warn(`earClip: failed to triangulate — ${idx.length} of ${poly.length} vertices dropped (degenerate or self-intersecting outline)`);
  }
  // Re-introduce the dropped collinear vertices by splitting every triangle edge they lie on.
  // The walls sharing this boundary still carry those vertices, so a triangulation without
  // them leaves long chords that only cover the wall edges colinearly — topologically unpaired
  // edges that slicers report as open. Splitting EVERY edge containing the point (not just the
  // first found) keeps interior chords paired too: both triangles sharing a chord get split.
  // True spike vertices (zero-area but off the simplified boundary) match no edge and stay
  // dropped — the outline itself was degenerate there.
  const onEdge = (p: Vec2, a: Vec2, b: Vec2): boolean => {
    const abx = b[0] - a[0], aby = b[1] - a[1];
    const apx = p[0] - a[0], apy = p[1] - a[1];
    const len2 = abx * abx + aby * aby;
    if (len2 < 1e-18) return false;
    if (Math.abs(apx * aby - apy * abx) > 1e-7 * Math.sqrt(len2)) return false;
    const t = (apx * abx + apy * aby) / len2;
    return t > 1e-9 && t < 1 - 1e-9;
  };
  const splitAt = (p: Vec2): void => {
    for (let ti = 0; ti < out.length; ti++) {
      const [a, b, c] = out[ti];
      const split: Array<[Vec2, Vec2, Vec2]> | null =
        onEdge(p, a, b) ? [[a, p, c], [p, b, c]] :
        onEdge(p, b, c) ? [[a, b, p], [a, p, c]] :
        onEdge(p, c, a) ? [[b, c, p], [b, p, a]] : null;
      if (split) {
        out.splice(ti, 1, ...split);
        ti++; // skip past both halves — p is an endpoint of each
      }
    }
  };
  for (const p of droppedPts) splitAt(p);
  // The drop can also pick a vertex whose still-used NEIGHBOUR ends up interior to the
  // resulting chord (three boundary points collinear: dropping the middle one leaves a
  // chord through whichever of the others a later ear keeps). That neighbour is never in
  // droppedPts, so sweep every outline vertex too — on a correct triangulation no vertex
  // lies strictly inside an edge and this pass is a no-op.
  for (const p of pts) splitAt(p);
  return out;
}

// Female plug socket carved into the top cap: a rim ring (top hexagon → mouth), tapered
// inner walls (mouth → floor), and the floor fan.
function addSocketCut(
  tris: Tri[],
  cx: number,
  cy: number,
  top: Vec3[],
  socket: Socket,
  zTop: number,
  orientation: Orientation,
): void {
  const socketFloorZ = zTop - socket.depth;
  const mouth: Vec3[] = [];
  const floor: Vec3[] = [];
  for (let i = 0; i < 6; i++) {
    const [mx, my] = hexCorner(cx, cy, socket.mouthSize, i, orientation);
    mouth.push([mx, my, zTop]);
    const [lx, ly] = hexCorner(cx, cy, socket.floorSize, i, orientation);
    floor.push([lx, ly, socketFloorZ]);
  }
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    pushTri(tris, top[i], top[j], mouth[j], [0, 0, 1]);
    pushTri(tris, top[i], mouth[j], mouth[i], [0, 0, 1]);
  }
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    const inward: Vec3 = [
      cx - (mouth[i][0] + mouth[j][0]) / 2,
      cy - (mouth[i][1] + mouth[j][1]) / 2,
      0,
    ];
    pushTri(tris, mouth[i], mouth[j], floor[i], inward);
    pushTri(tris, mouth[j], floor[j], floor[i], inward);
  }
  for (let i = 1; i < 5; i++) pushTri(tris, floor[0], floor[i], floor[i + 1], [0, 0, 1]);
}

// Precompute connector geometry per dovetail edge (used for both the base-cap outline
// and the side walls).
function buildConnectorGeoms(
  bot: Vec3[],
  dovetails: EdgeDovetail[] | undefined,
  zBottom: number,
  shoulderZ: number,
): Map<number, ConnectorGeom> {
  const geoms = new Map<number, ConnectorGeom>();
  if (dovetails && shoulderZ > zBottom) {
    for (const d of dovetails) {
      const j = (d.edge + 1) % 6;
      const pA: Vec2 = [bot[d.edge][0], bot[d.edge][1]];
      const pB: Vec2 = [bot[j][0], bot[j][1]];
      geoms.set(d.edge, connectorEdge(pA, pB, d.gender, zBottom, shoulderZ, d.heightMm));
    }
  }
  return geoms;
}

// Base cap. Plain hexes keep the simple corner fan (unchanged triangle count).
// When a connector is present the outline gains a bulge (male, convex) or a notch
// (female, concave). A centre fan overlaps itself across a concave notch, so
// triangulate by ear clipping, which is correct for either winding.
function addBaseCap(tris: Tri[], bot: Vec3[], geoms: Map<number, ConnectorGeom>, zBottom: number): void {
  if (geoms.size === 0) {
    for (let i = 1; i < 5; i++) pushTri(tris, bot[0], bot[i], bot[i + 1], [0, 0, -1]);
    return;
  }
  const outline: Vec2[] = [];
  for (let i = 0; i < 6; i++) {
    outline.push([bot[i][0], bot[i][1]]);
    const g = geoms.get(i);
    if (g) outline.push(...g.bottomOutline);
  }
  for (const [a, b, c] of earClip(outline)) {
    pushTri(tris, [a[0], a[1], zBottom], [b[0], b[1], zBottom], [c[0], c[1], zBottom], [0, 0, -1]);
  }
}

// Side walls (straight or connector per edge) plus the chamfer band.
function addWalls(
  tris: Tri[],
  cx: number,
  cy: number,
  bot: Vec3[],
  shoulder: Vec3[],
  top: Vec3[],
  geoms: Map<number, ConnectorGeom>,
  zBottom: number,
  shoulderZ: number,
  zTop: number,
): void {
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    const outward: Vec3 = [
      (shoulder[i][0] + shoulder[j][0]) / 2 - cx,
      (shoulder[i][1] + shoulder[j][1]) / 2 - cy,
      0,
    ];
    const g = geoms.get(i);
    if (g) {
      // Straight-wall section replaced by the connector (wall-with-hole + rail/groove).
      tris.push(...g.walls);
    } else if (shoulderZ > zBottom) {
      pushTri(tris, bot[i], bot[j], shoulder[j], outward);
      pushTri(tris, bot[i], shoulder[j], shoulder[i], outward);
    }
    // Chamfer band: flat quad from the shoulder ring to the inset top ring.
    if (shoulderZ < zTop) {
      pushTri(tris, shoulder[i], shoulder[j], top[j], outward);
      pushTri(tris, shoulder[i], top[j], top[i], outward);
    }
  }
}

// One hex column: top cap (socketed or plain), base cap, and walls, with optional
// chamfer band and dovetail connectors. Orchestrates the pieces above.
function addHexPrism(
  tris: Tri[],
  cx: number,
  cy: number,
  size: number,
  zBottom: number,
  zTop: number,
  orientation: Orientation,
  chamfer?: Chamfer,
  socket?: Socket,
  dovetails?: EdgeDovetail[],
): void {
  const hasChamfer = chamfer !== undefined && chamfer.height > 0 && zTop > zBottom;
  const shoulderZ = hasChamfer ? Math.max(zBottom, zTop - chamfer.height) : zTop;
  const topSize = hasChamfer ? chamfer.topSize : size;

  const bot: Vec3[] = [];
  const shoulder: Vec3[] = [];
  const top: Vec3[] = [];
  for (let i = 0; i < 6; i++) {
    const [fx, fy] = hexCorner(cx, cy, size, i, orientation);
    bot.push([fx, fy, zBottom]);
    shoulder.push([fx, fy, shoulderZ]);
    const [tx, ty] = hexCorner(cx, cy, topSize, i, orientation);
    top.push([tx, ty, zTop]);
  }

  const hasSocket =
    socket !== undefined &&
    socket.depth > 0 &&
    socket.depth < zTop - zBottom &&
    socket.mouthSize < topSize;

  const geoms = buildConnectorGeoms(bot, dovetails, zBottom, shoulderZ);

  if (hasSocket) {
    addSocketCut(tris, cx, cy, top, socket, zTop, orientation);
  } else {
    for (let i = 1; i < 5; i++) pushTri(tris, top[0], top[i], top[i + 1], [0, 0, 1]);
  }

  addBaseCap(tris, bot, geoms, zBottom);
  addWalls(tris, cx, cy, bot, shoulder, top, geoms, zBottom, shoulderZ, zTop);
}

export { hexCorner, hexCenter, addHexPrism, earClip };

