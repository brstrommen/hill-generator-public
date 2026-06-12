type Vec2 = [number, number];
type Vec3 = [number, number, number];
type Tri = [Vec3, Vec3, Vec3, Vec3];
type Orientation = 'flat' | 'pointy';

// Per-edge dovetail assignment for a hex in a split formation segment.
interface EdgeDovetail {
  edge: number;              // 0–5, matching addHexPrism's edge loop index
  gender: 'male' | 'female';
  heightMm?: number;         // vertical extent when clamped below the configured height
}

interface Cell {
  q: number;
  r: number;
  height: number;
  terrain?: string;
  socket?: boolean;
  dovetails?: EdgeDovetail[]; // set only for hexes on a cut face
}

interface TerrainOptions {
  size?: number;
  orientation?: Orientation;
  scale?: number;
  chamfer?: Chamfer;
  socket?: Socket;
  floorMm?: number; // solid floor thickness added beneath every column (base mode)
}

// A female plug socket carved into the top of a hex: a tapered hex hole `depth` mm
// deep, from `mouthSize` (center-to-corner) at the surface to `floorSize` at the bottom.
interface Socket {
  mouthSize: number;
  floorSize: number;
  depth: number;
}

// A flat-sided taper on the top of each hex: over `height` (mm) the cross-section
// shrinks from the full `size` to `topSize` (both center-to-corner).
interface Chamfer {
  height: number;
  topSize: number;
}

interface Board {
  cells: Cell[];
  size?: Vec2;
}

export { Vec2, Vec3, Tri, Orientation, Cell, EdgeDovetail, TerrainOptions, Socket, Chamfer, Board };
