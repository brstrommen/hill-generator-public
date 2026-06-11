import { Board } from '../interfaces/types';

function validateBoard(board: Board): void {
  if (!board.size) {
    throw new Error('board has no `size` directive');
  }
  if (board.cells.length === 0) {
    throw new Error('board has no hexes');
  }
  const seen = new Set<string>();
  for (const cell of board.cells) {
    const key = `${cell.q},${cell.r}`;
    if (seen.has(key)) {
      throw new Error(`duplicate hex at axial ${key}`);
    }
    seen.add(key);
  }
}

export { validateBoard };
