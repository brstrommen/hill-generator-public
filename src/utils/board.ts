import { Cell, Board } from '../interfaces/types';

// Board file convention: even columns (1-based) sit LOW — the offset formula
// uses floor((col-1)/2).
function offsetToAxial(col: number, row: number): { q: number; r: number } {
  const col0 = col - 1;
  const row0 = row - 1;
  return { q: col0, r: row0 - Math.floor(col0 / 2) };
}

function tokenizeLine(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}

function parseBoard(text: string): Board {
  const cells: Cell[] = [];
  let size: [number, number] | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const tokens = tokenizeLine(line);
    const kw = tokens[0]?.toLowerCase();
    if (kw === 'end') break;
    if (kw === 'size') {
      size = [parseInt(tokens[1], 10), parseInt(tokens[2], 10)];
    } else if (kw === 'hex') {
      const label = tokens[1] ?? '';
      const elevationToken = tokens[2] ?? '';
      // Digital hex tactic game board files format columns with %02d — for boards > 99 columns, 3 digits are used.
      const colDigits = size ? Math.max(2, size[0].toString().length) : 2;
      if (!/^\d+$/.test(label) || label.length <= colDigits || !/^-?\d+$/.test(elevationToken)) {
        throw new Error(`malformed hex line: "${line}"`);
      }
      const col = parseInt(label.slice(0, colDigits), 10);
      const row = parseInt(label.slice(colDigits), 10);
      const elevation = parseInt(elevationToken, 10);
      const { q, r } = offsetToAxial(col, row);
      const terrain = tokens[3];
      cells.push(terrain ? { q, r, height: elevation, terrain } : { q, r, height: elevation });
    }
  }
  return { cells, size };
}

export { parseBoard };
