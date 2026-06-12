// Vertical-dovetail connector geometry for cut faces between formation segments.
//
// The connector is a trapezoidal cross-section (narrow THROAT at the wall, wider TIP
// at depth) extruded vertically from the floor (Z=0) to DOVETAIL_HEIGHT, open at the
// bottom. Tiles assemble by dropping straight down: the male rail slides into the
// female groove, the dovetail resists horizontal pull, lifting releases it.
//
// connectorEdge() returns BOTH:
//   - walls: the wall-with-throat-hole plus the rail/groove side faces and top cap.
//   - bottomOutline: the XY points to splice into the hex's base-cap outline between
//     pA and pB, so the base is watertight (male bulges out, female notches in / open).
import { Vec2, Vec3, Tri } from '../interfaces/types';
import { pushTri } from './vector';
import {
  DOVETAIL_THROAT_MM,
  DOVETAIL_TIP_MM,
  DOVETAIL_DEPTH_MM,
  DOVETAIL_HEIGHT_MM,
  DOVETAIL_CLEARANCE_MM,
} from './constants';
import { DovetailGender } from './segment';

const norm2 = (v: Vec2): Vec2 => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
// 90° CW rotation → outward normal of a CCW hex edge.
const perp = (v: Vec2): Vec2 => [v[1], -v[0]];

interface ConnectorGeom {
  bottomOutline: Vec2[]; // points to insert into the base-cap outline (pA → … → pB)
  walls: Tri[];          // wall-with-hole + rail/groove faces for [zBottom, zShoulder]
}

// Build the connector for one hex edge. pA, pB are the edge's bottom corners (XY).
// `heightMm` caps the connector's vertical extent (clamped further to zShoulder);
// callers pass a reduced value when the mating side has less material than the default.
function connectorEdge(
  pA: Vec2,
  pB: Vec2,
  gender: DovetailGender,
  zBottom: number,
  zShoulder: number,
  heightMm: number = DOVETAIL_HEIGHT_MM,
): ConnectorGeom {
  const edgeDir = norm2([pB[0] - pA[0], pB[1] - pA[1]]);
  const out2 = perp(edgeDir);
  const out3: Vec3 = [out2[0], out2[1], 0];
  const mid: Vec2 = [(pA[0] + pB[0]) / 2, (pA[1] + pB[1]) / 2];

  const clr   = gender === 'female' ? DOVETAIL_CLEARANCE_MM : 0;
  const wThroat = DOVETAIL_THROAT_MM + 2 * clr;
  const wTip    = DOVETAIL_TIP_MM    + 2 * clr;
  const depth   = DOVETAIL_DEPTH_MM;
  const sign    = gender === 'male' ? 1 : -1;          // rail out (+) / groove in (−)
  const H = Math.min(zShoulder, zBottom + heightMm);

  // Local-frame points: `a` along edge from midpoint, `o` out from wall (+ outward), `z`.
  const P = (a: number, o: number, z: number): Vec3 => [
    mid[0] + edgeDir[0] * a + out2[0] * o,
    mid[1] + edgeDir[1] * a + out2[1] * o,
    z,
  ];
  const P2 = (a: number, o: number): Vec2 => [mid[0] + edgeDir[0] * a + out2[0] * o, mid[1] + edgeDir[1] * a + out2[1] * o];
  const cA = (z: number): Vec3 => [pA[0], pA[1], z];
  const cB = (z: number): Vec3 => [pB[0], pB[1], z];

  const tipO = sign * depth;
  // Throat (wall) and tip corners as functions of Z.
  const TLw = (z: number): Vec3 => P(-wThroat / 2, 0, z);
  const TRw = (z: number): Vec3 => P( wThroat / 2, 0, z);
  const TLt = (z: number): Vec3 => P(-wTip / 2, tipO, z);
  const TRt = (z: number): Vec3 => P( wTip / 2, tipO, z);

  const walls: Tri[] = [];

  // ---- wall with throat hole: rectangle [pA..pB]×[zBottom..zShoulder] minus the
  //      throat rectangle [−wThroat/2..+wThroat/2]×[zBottom..H]. Inverted-U shape,
  //      fanned from A0 so the corner verticals pA and pB stay single whole edges. ----
  const A0 = cA(zBottom), A1 = cA(zShoulder), B0 = cB(zBottom), B1 = cB(zShoulder);
  const WLb = TLw(zBottom), WLt = TLw(H), WRt = TRw(H), WRb = TRw(zBottom);
  // Triangulate the ∏-shaped wall (rectangle minus the bottom-centre throat) as three
  // panels that never cross the open throat — symmetric, no overlap, throat edges left
  // whole. A single-corner fan would dip through the throat (the ∏ isn't star-shaped
  // from any corner), causing overlapping coplanar triangles (z-fighting) and
  // left/right asymmetry.
  const zsCol: number[] = [zBottom, zShoulder];
  pushTri(walls, A0,  WLb, WLt, out3);  // left panel
  for (let k = 0; k + 1 < zsCol.length; k++) {
    pushTri(walls, cA(zsCol[k]), WLt, cA(zsCol[k + 1]), out3);
  }
  for (let k = 0; k + 1 < zsCol.length; k++) {  // right panel — corner column fanned from the throat
    pushTri(walls, WRb, cB(zsCol[k]), cB(zsCol[k + 1]), out3);
  }
  pushTri(walls, WRb, B1,  WRt, out3);
  pushTri(walls, A1,  WLt, WRt, out3);  // top-middle panel (above the throat)
  pushTri(walls, A1,  WRt, B1,  out3);

  // ---- rail (male) / groove (female) faces ----
  // Outward hint via the prism centroid: male faces point away, female toward.
  const cen: Vec3 = [
    mid[0] + out2[0] * (tipO / 2),
    mid[1] + out2[1] * (tipO / 2),
    (zBottom + H) / 2,
  ];
  const hint = (a: Vec3, b: Vec3, c: Vec3): Vec3 => {
    const m: Vec3 = [(a[0]+b[0]+c[0])/3, (a[1]+b[1]+c[1])/3, (a[2]+b[2]+c[2])/3];
    const away: Vec3 = [m[0]-cen[0], m[1]-cen[1], m[2]-cen[2]];
    return gender === 'male' ? away : [-away[0], -away[1], -away[2]];
  };
  const quad = (v0: Vec3, v1: Vec3, v2: Vec3, v3: Vec3): void => {
    pushTri(walls, v0, v1, v2, hint(v0, v1, v2));
    pushTri(walls, v0, v2, v3, hint(v0, v2, v3));
  };

  // Left flank (throat → tip), right flank, tip face — all from zBottom to H.
  quad(TLw(zBottom), TLt(zBottom), TLt(H), TLw(H));
  quad(TRt(zBottom), TRw(zBottom), TRw(H), TRt(H));
  quad(TLt(zBottom), TRt(zBottom), TRt(H), TLt(H));
  // Top cap of the connector at Z=H (closes rail top / groove ceiling).
  pushTri(walls, TLw(H), TRw(H), TRt(H), gender === 'male' ? [0,0,1] : [0,0,-1]);
  pushTri(walls, TLw(H), TRt(H), TLt(H), gender === 'male' ? [0,0,1] : [0,0,-1]);

  // ---- base-cap outline insert: pA → throat-L → tip-L → tip-R → throat-R → pB ----
  // Male bulges outward (tipO>0) so the cap covers the rail footprint; female notches
  // inward (tipO<0) so the groove is open at the bottom.
  const bottomOutline: Vec2[] = [
    P2(-wThroat / 2, 0),
    P2(-wTip / 2, tipO),
    P2( wTip / 2, tipO),
    P2( wThroat / 2, 0),
  ];

  return { bottomOutline, walls };
}

export { connectorEdge, ConnectorGeom };
