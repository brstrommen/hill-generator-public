// Split a cleaned map into its distinct hill formations.
// A formation is a connected component of hexes whose pre-normalized level is
// > 0, using flat-top hex adjacency. Surrounding level-0/negative hexes act as
// the boundaries between formations.
import { CleanedHex, CleanedMap } from './cleaned';

// The six axial neighbour directions (orientation-independent for axial coords).
const AXIAL_NEIGHBORS: ReadonlyArray<[number, number]> = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

const key = (hex: { q: number; r: number }): string => `${hex.q},${hex.r}`;

// Returns one cleaned map per formation, sorted by descending hex count so the
// largest hill is formation 0.
function findFormations(map: CleanedMap): CleanedMap[] {
  const raised = map.hexes.filter((hex) => hex.level > 0);
  const byCoord = new Map<string, CleanedHex>();
  for (const hex of raised) byCoord.set(key(hex), hex);

  const visited = new Set<string>();
  const components: CleanedHex[][] = [];
  for (const start of raised) {
    if (visited.has(key(start))) continue;
    const component: CleanedHex[] = [];
    const stack: CleanedHex[] = [start];
    visited.add(key(start));
    while (stack.length > 0) {
      const hex = stack.pop() as CleanedHex;
      component.push(hex);
      for (const [dq, dr] of AXIAL_NEIGHBORS) {
        const neighborKey = `${hex.q + dq},${hex.r + dr}`;
        const neighbor = byCoord.get(neighborKey);
        if (neighbor && !visited.has(neighborKey)) {
          visited.add(neighborKey);
          stack.push(neighbor);
        }
      }
    }
    components.push(component);
  }

  components.sort((a, b) => b.length - a.length);
  return components.map((hexes, id) => ({
    version: 1,
    source: map.source,
    size: map.size,
    formation: id,
    hexes,
  }));
}

export { findFormations };
