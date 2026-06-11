// Cleaned map: the in-memory intermediate the pipeline passes around — generate
// builds it from a parsed .board, the hills and tiles builders consume it.

// A single hex in axial coordinates with its raw, pre-normalized board-file level.
interface CleanedHex {
  q: number;
  r: number;
  level: number;
  terrain?: string; // raw terrain text from the source map
}

// The same shape describes a whole map and a single isolated formation; a
// formation file simply contains fewer hexes (all level > 0) and sets `formation`
// to its id.
interface CleanedMap {
  version: 1;
  source: string;
  size: [number, number] | null;
  formation: number | null;
  hexes: CleanedHex[];
}

export { CleanedHex, CleanedMap };
