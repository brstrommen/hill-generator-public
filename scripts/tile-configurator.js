// Terrain tile mesh core — builds a single manifold STL of fused 0-level terrain tokens, with the
// feature name stencil-cut through each tile. Consumed by the pipeline (src/utils/tokens.ts); kept
// dependency-free (Node built-ins only) so the core can be lifted into a web tool later.
//
// The geometry helpers (hexCenter / pushTri / writeBinarySTL) are duplicated from src/utils/* (this
// plain-JS module can't import the TS modules) — that file tree is the source of truth; keep these
// in sync. Hex/socket dimensions are read from config.jsonc when present (same defaults as
// src/utils/config.ts) so tiles match the configured hills.

'use strict';

const fs = require('fs');
const path = require('path');
const { textPolygons } = require('./stencil-font');

// ---- configuration ----
// Strip a leading BOM, // and /* */ comments, and trailing commas, preserving string contents
// (mirrors parseJsonc in src/utils/config.ts).
function parseJsonc(text) {
  let out = '';
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      out += ch;
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') {
          out += text[i];
          i++;
        }
        out += text[i];
        i++;
      }
      out += text[i] === undefined ? '' : text[i];
      i++;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (ch === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i += 2;
    } else {
      out += ch;
      i++;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

function loadConfig() {
  for (const name of ['config.jsonc', 'config.json']) {
    const file = path.resolve(process.cwd(), name);
    if (fs.existsSync(file)) return parseJsonc(fs.readFileSync(file, 'utf8'));
  }
  return {};
}

const config = loadConfig();

// ---- geometry constants (mm) — defaults mirror src/utils/config.ts ----
const HEX_FLAT_TO_FLAT_MM = config.hexFlatToFlatMm === undefined ? 33 : config.hexFlatToFlatMm;
const HEX_SIZE_MM = HEX_FLAT_TO_FLAT_MM / Math.sqrt(3); // center-to-corner
const HEX_TOP_FLAT_TO_FLAT_MM = config.hexTopFlatToFlatMm === undefined ? 31 : config.hexTopFlatToFlatMm;
const HEX_TOP_SIZE_MM = HEX_TOP_FLAT_TO_FLAT_MM / Math.sqrt(3);
const CHAMFER_HEIGHT_MM = config.chamferHeightMm === undefined ? 2.5 : config.chamferHeightMm;
const TILE_DEPTH_MM = 3.5; // the project's reference terrain tile thickness
const Z_BOTTOM = 0;
const Z_TOP = TILE_DEPTH_MM;
const SHOULDER_Z = TILE_DEPTH_MM - CHAMFER_HEIGHT_MM; // chamfer starts here; vertical wall below

// Female plug socket (the terrain tile relief cut) recessed into the top face — receives a printed
// feature plug.
const SOCKET_MOUTH_SIZE_MM = (config.socketMouthFlatToFlatMm === undefined ? 23.12 : config.socketMouthFlatToFlatMm) / Math.sqrt(3);
const SOCKET_FLOOR_SIZE_MM = (config.socketFloorFlatToFlatMm === undefined ? 21.06 : config.socketFloorFlatToFlatMm) / Math.sqrt(3);
const SOCKET_DEPTH_MM = config.socketDepthMm === undefined ? 2.2 : config.socketDepthMm;
const SOCKET_FLOOR_Z = TILE_DEPTH_MM - SOCKET_DEPTH_MM;

// Feature text is cut as stencil letters straight through the base into the socket cavity (read from
// the top, so no mirroring). Sized to sit within the socket floor.
const TEXT_CAP_MM = config.tileTextCapMm === undefined ? 4.5 : config.tileTextCapMm; // letter cap height
const TEXT_MAX_WIDTH_MM = 18; // clamp word width to fit the socket floor

// Axial neighbour per edge index (edge i runs between corner i and corner i+1).
const EDGE_NEIGHBORS = [[1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1], [1, 0]];

// ---- vector helpers (mirror src/utils/vector.ts) ----
const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function normalize(v) {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}
const faceNormal = (v1, v2, v3) => normalize(cross(subtract(v2, v1), subtract(v3, v1)));

// Append a triangle, flipping its winding if needed so the stored normal points along `outward`.
function pushTri(triangles, v1, v2, v3, outward) {
  let normal = faceNormal(v1, v2, v3);
  if (dot(normal, outward) < 0) {
    [v2, v3] = [v3, v2];
    normal = faceNormal(v1, v2, v3);
  }
  triangles.push([normal, v1, v2, v3]);
}

// ---- hex math (mirror src/utils/hex.ts) ----
function hexCorner(centerX, centerY, size, index) {
  const angle = (Math.PI / 180) * (60 * index); // flat-top orientation
  return [centerX + size * Math.cos(angle), centerY + size * Math.sin(angle)];
}

function hexCenter(q, r, size) {
  // Negate Y so increasing row (south in the board-file convention) maps to lower Y, matching the hills build.
  return [size * 1.5 * q, -size * Math.sqrt(3) * (r + q / 2)];
}

// ---- geometry generation ----

// --- stencil-cutout triangulation ---

function signedArea(poly) {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  return area / 2;
}
const ensureCCW = (poly) => (signedArea(poly) < 0 ? poly.slice().reverse() : poly);
const ensureCW = (poly) => (signedArea(poly) > 0 ? poly.slice().reverse() : poly);

const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

// True only when segments ab and cd cross in their interiors (shared endpoints / collinear touch = false).
function segmentsCross(a, b, c, d) {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  return o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0 && (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0);
}

// Ear-clipping triangulation of a simple polygon (any winding). Returns Vec2 triples. Skips the
// triangle's own vertices by index and uses a strict inside test, so the coincident vertices a hole
// bridge introduces don't falsely block an ear.
function earClip(poly) {
  const pts = poly.map((p) => p.slice());
  if (signedArea(pts) < 0) pts.reverse();
  const idx = pts.map((_, i) => i);
  const strictlyInside = (p, a, b, c) => {
    const d1 = orient(a, b, p), d2 = orient(b, c, p), d3 = orient(c, a, p);
    return (d1 > 0 && d2 > 0 && d3 > 0) || (d1 < 0 && d2 < 0 && d3 < 0);
  };
  const out = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 5000) {
    let earK = -1, convexK = -1, bestCross = 0;
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k - 1 + idx.length) % idx.length], ib = idx[k], ic = idx[(k + 1) % idx.length];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      const cross = orient(a, b, c);
      if (cross <= 1e-9) continue; // reflex or collinear
      if (convexK === -1 || cross > bestCross) { convexK = k; bestCross = cross; }
      let empty = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        if (strictlyInside(pts[j], a, b, c)) { empty = false; break; }
      }
      if (empty) { earK = k; break; }
    }
    const k = earK !== -1 ? earK : convexK;
    if (k === -1) break;
    const ia = idx[(k - 1 + idx.length) % idx.length], ib = idx[k], ic = idx[(k + 1) % idx.length];
    out.push([pts[ia], pts[ib], pts[ic]]);
    idx.splice(k, 1);
  }
  if (idx.length === 3) out.push([pts[idx[0]], pts[idx[1]], pts[idx[2]]]);
  return out;
}

// Merge holes into an outer polygon by cutting bridge slits, yielding one simple polygon for ear
// clipping. Outer must be CCW, holes CW; each hole's rightmost vertex bridges to the nearest visible
// polygon vertex.
function bridgeHoles(outer, holes) {
  let poly = outer.map((p) => p.slice());
  const remaining = holes.map((h) => h.map((p) => p.slice()));
  while (remaining.length > 0) {
    let hi = 0, mi = 0, maxX = -Infinity;
    for (let h = 0; h < remaining.length; h++) {
      for (let i = 0; i < remaining[h].length; i++) {
        if (remaining[h][i][0] > maxX) { maxX = remaining[h][i][0]; hi = h; mi = i; }
      }
    }
    const hole = remaining[hi];
    const M = hole[mi];
    let best = -1, bestDist = Infinity;
    for (let p = 0; p < poly.length; p++) {
      if (!bridgeVisible(M, poly[p], poly, p, remaining)) continue;
      const dist = (poly[p][0] - M[0]) ** 2 + (poly[p][1] - M[1]) ** 2;
      if (dist < bestDist) { bestDist = dist; best = p; }
    }
    if (best < 0) throw new Error('failed to triangulate a stencil cutout (letters too dense for the tile)');
    const run = [];
    for (let k = 0; k < hole.length; k++) run.push(hole[(mi + k) % hole.length].slice());
    run.push(hole[mi].slice()); // back to M to close the hole loop
    poly = poly.slice(0, best).concat([poly[best].slice(), ...run, poly[best].slice()], poly.slice(best + 1));
    remaining.splice(hi, 1);
  }
  return poly;
}

function bridgeVisible(M, P, poly, pIndex, remaining) {
  for (let i = 0; i < poly.length; i++) {
    if (i === pIndex || (i + 1) % poly.length === pIndex) continue;
    if (segmentsCross(M, P, poly[i], poly[(i + 1) % poly.length])) return false;
  }
  for (const hole of remaining) {
    for (let i = 0; i < hole.length; i++) {
      if (segmentsCross(M, P, hole[i], hole[(i + 1) % hole.length])) return false;
    }
  }
  return true;
}

function triangulateWithHoles(outer2D, holes2D) {
  if (holes2D.length === 0) return earClip(outer2D);
  return earClip(bridgeHoles(ensureCCW(outer2D), holes2D.map(ensureCW)));
}

// Emit a flat cap at height z over outer2D with the letter polygons cut out as holes.
function addCapWithHoles(triangles, outer2D, holes2D, z, normalHint) {
  for (const [a, b, c] of triangulateWithHoles(outer2D, holes2D)) {
    pushTri(triangles, [a[0], a[1], z], [b[0], b[1], z], [c[0], c[1], z], normalHint);
  }
}

// Emit the vertical walls of one letter cutout, joining its base edge (zLow) to its socket-floor edge
// (zHigh); wall normals face into the cutout cavity (interior of the CCW letter).
function addLetterWalls(triangles, letter, zLow, zHigh) {
  for (let i = 0; i < letter.length; i++) {
    const a = letter[i], b = letter[(i + 1) % letter.length];
    const inward = [-(b[1] - a[1]), b[0] - a[0], 0];
    pushTri(triangles, [a[0], a[1], zLow], [b[0], b[1], zLow], [b[0], b[1], zHigh], inward);
    pushTri(triangles, [a[0], a[1], zLow], [b[0], b[1], zHigh], [a[0], a[1], zHigh], inward);
  }
}

// Lay a feature's stencil letters out as world-XY polygons centered on a hex, at TEXT_CAP_MM letter
// height shrunk to fit the socket floor. Read from the top → no mirroring. Empty/space-only text or
// a non-positive cap height → no cutouts.
function layoutFeature(feature, centerX, centerY) {
  const text = feature.toUpperCase().trim();
  if (!text || !(TEXT_CAP_MM > 0)) return [];
  const laid = textPolygons(text);
  if (laid.polygons.length === 0) return [];
  const scale = Math.min(TEXT_CAP_MM / laid.height, TEXT_MAX_WIDTH_MM / laid.width);
  return laid.polygons.map((poly) =>
    ensureCCW(poly.map(([px, py]) => [centerX + (px - laid.width / 2) * scale, centerY + (py - laid.height / 2) * scale])),
  );
}

// Carve the female plug socket into a hex top, replacing the flat top cap: a flat annulus from the
// chamfered top ring inward to the mouth, walls down to the floor, and the floor cap. `top` is the
// six chamfered-top-ring corners (at Z_TOP).
function pushSocket(triangles, centerX, centerY, top, letters) {
  const mouth = [];
  const floor = [];
  for (let i = 0; i < 6; i++) {
    const [mx, my] = hexCorner(centerX, centerY, SOCKET_MOUTH_SIZE_MM, i);
    mouth.push([mx, my, Z_TOP]);
    const [fx, fy] = hexCorner(centerX, centerY, SOCKET_FLOOR_SIZE_MM, i);
    floor.push([fx, fy, SOCKET_FLOOR_Z]);
  }
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    pushTri(triangles, top[i], top[j], mouth[j], [0, 0, 1]); // flat annulus around the mouth
    pushTri(triangles, top[i], mouth[j], mouth[i], [0, 0, 1]);
  }
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    const inward = [centerX - (mouth[i][0] + mouth[j][0]) / 2, centerY - (mouth[i][1] + mouth[j][1]) / 2, 0];
    pushTri(triangles, mouth[i], mouth[j], floor[j], inward); // socket walls
    pushTri(triangles, mouth[i], floor[j], floor[i], inward);
  }
  addCapWithHoles(triangles, floor.map((v) => [v[0], v[1]]), letters, SOCKET_FLOOR_Z, [0, 0, 1]); // floor cap, letters cut through
}

// Build the fused, manifold triangle set for a contiguous group of hex cells. Walls are emitted only
// on edges with no neighbour in the group (internal walls culled), so neighbours fuse into one solid;
// the chamfer is drawn on every edge, forming the grooves between adjacent tokens.
function generateTilePlate(cells) {
  const present = new Set(cells.map((cell) => `${cell.q},${cell.r}`));
  const triangles = [];
  for (const cell of cells) {
    const [centerX, centerY] = hexCenter(cell.q, cell.r, HEX_SIZE_MM);
    const bottom = [];
    const shoulder = [];
    const top = [];
    for (let i = 0; i < 6; i++) {
      const [bx, by] = hexCorner(centerX, centerY, HEX_SIZE_MM, i);
      bottom.push([bx, by, Z_BOTTOM]);
      shoulder.push([bx, by, SHOULDER_Z]);
      const [tx, ty] = hexCorner(centerX, centerY, HEX_TOP_SIZE_MM, i);
      top.push([tx, ty, Z_TOP]);
    }

    // Bottom cap + socket floor, both cut by the feature's stencil letters (cutouts run from the base
    // through to the socket floor), joined by through-walls. No letters → plain caps.
    const letters = layoutFeature(cell.feature, centerX, centerY);
    addCapWithHoles(triangles, bottom.map((v) => [v[0], v[1]]), letters, Z_BOTTOM, [0, 0, -1]);
    pushSocket(triangles, centerX, centerY, top, letters);
    for (const letter of letters) addLetterWalls(triangles, letter, Z_BOTTOM, SOCKET_FLOOR_Z);

    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      const outward = [
        (shoulder[i][0] + shoulder[j][0]) / 2 - centerX,
        (shoulder[i][1] + shoulder[j][1]) / 2 - centerY,
        0,
      ];
      // Chamfer on every edge — shared edges become the inter-hex grooves.
      pushTri(triangles, shoulder[i], shoulder[j], top[j], outward);
      pushTri(triangles, shoulder[i], top[j], top[i], outward);
      // Vertical wall only where this edge is on the group's outer boundary.
      const [dq, dr] = EDGE_NEIGHBORS[i];
      if (!present.has(`${cell.q + dq},${cell.r + dr}`)) {
        pushTri(triangles, bottom[i], bottom[j], shoulder[j], outward);
        pushTri(triangles, bottom[i], shoulder[j], shoulder[i], outward);
      }
    }
  }
  return triangles;
}

// Recenter the model on the XY origin (Z untouched), so output is centered regardless of the input's
// starting hex labels.
function recenterXY(triangles) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [, ...verts] of triangles) {
    for (const [x, y] of verts) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const shift = (v) => [v[0] - cx, v[1] - cy, v[2]];
  return triangles.map(([n, a, b, c]) => [n, shift(a), shift(b), shift(c)]);
}

// Topological manifold check: with vertices snapped to a tolerance grid, every edge must be shared by
// exactly two triangles. Returns the count of offending edges (0 = closed 2-manifold).
function checkManifold(triangles) {
  const SNAP = 1e4; // 0.0001mm grid for welding coincident vertices
  const key = (v) => `${Math.round(v[0] * SNAP)},${Math.round(v[1] * SNAP)},${Math.round(v[2] * SNAP)}`;
  const edgeCounts = new Map();
  const bump = (a, b) => {
    const edge = a < b ? `${a}|${b}` : `${b}|${a}`;
    edgeCounts.set(edge, (edgeCounts.get(edge) || 0) + 1);
  };
  for (const [, v1, v2, v3] of triangles) {
    const k1 = key(v1), k2 = key(v2), k3 = key(v3);
    bump(k1, k2);
    bump(k2, k3);
    bump(k3, k1);
  }
  let badEdges = 0;
  for (const count of edgeCounts.values()) if (count !== 2) badEdges++;
  return { ok: badEdges === 0, badEdges, totalEdges: edgeCounts.size };
}

// ---- STL output (mirror src/utils/stl.ts) ----
function writeBinarySTL(filePath, triangles) {
  const buffer = Buffer.alloc(84 + triangles.length * 50);
  buffer.write('terrain-tile-configurator (binary STL)', 0);
  buffer.writeUInt32LE(triangles.length, 80);
  let offset = 84;
  for (const [normal, v1, v2, v3] of triangles) {
    for (const value of [...normal, ...v1, ...v2, ...v3]) {
      buffer.writeFloatLE(value, offset);
      offset += 4;
    }
    buffer.writeUInt16LE(0, offset);
    offset += 2;
  }
  fs.writeFileSync(filePath, buffer);
}

module.exports = {
  generateTilePlate,
  recenterXY,
  checkManifold,
  writeBinarySTL,
};
