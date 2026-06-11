// Block stencil font for the terrain tile configurator. Each glyph is ONE simple polygon (no holes,
// counters left open) so it recesses into a clean manifold and 3D-prints with no free-floating parts.
// Units: x in [0, advance], y in [0, CAP_HEIGHT], origin bottom-left.

'use strict';

const CAP_HEIGHT = 7;
// Letters cut clean through the tile, so this gap is the ONLY material between adjacent letters —
// kept wide so that wall prints robustly rather than as a single fragile bead.
const LETTER_SPACING = 1.8;
const SPACE_ADVANCE = 3;

const GLYPHS = {
  A: { advance: 5, polygon: [[0, 0], [1.7, 0], [2.1, 2.5], [2.9, 2.5], [3.3, 0], [5, 0], [3.5, 7], [1.5, 7]] },
  B: { advance: 5.5, polygon: [[0, 0], [5, 0], [5, 2.6], [4, 2.6], [4, 1.5], [1.5, 1.5], [1.5, 3.2], [4.5, 3.2], [4.5, 3.8], [1.5, 3.8], [1.5, 5.5], [4, 5.5], [4, 4.4], [5, 4.4], [5, 7], [0, 7]] },
  C: { advance: 5.5, polygon: [[0, 0], [5.5, 0], [5.5, 1.5], [1.5, 1.5], [1.5, 5.5], [5.5, 5.5], [5.5, 7], [0, 7]] },
  D: { advance: 5.5, polygon: [[0, 0], [5.5, 0], [5.5, 3], [4, 3], [4, 1.5], [1.5, 1.5], [1.5, 5.5], [4, 5.5], [4, 4], [5.5, 4], [5.5, 7], [0, 7]] },
  E: { advance: 4.5, polygon: [[0, 0], [4.5, 0], [4.5, 1.5], [1.5, 1.5], [1.5, 2.75], [3.8, 2.75], [3.8, 4.25], [1.5, 4.25], [1.5, 5.5], [4.5, 5.5], [4.5, 7], [0, 7]] },
  F: { advance: 4.5, polygon: [[0, 0], [1.5, 0], [1.5, 2.75], [3.8, 2.75], [3.8, 4.25], [1.5, 4.25], [1.5, 5.5], [4.5, 5.5], [4.5, 7], [0, 7]] },
  G: { advance: 5.5, polygon: [[0, 0], [5.5, 0], [5.5, 3.3], [4, 3.3], [4, 1.5], [1.5, 1.5], [1.5, 5.5], [5.5, 5.5], [5.5, 7], [0, 7]] },
  H: { advance: 5, polygon: [[0, 0], [1.5, 0], [1.5, 2.75], [3.5, 2.75], [3.5, 0], [5, 0], [5, 7], [3.5, 7], [3.5, 4.25], [1.5, 4.25], [1.5, 7], [0, 7]] },
  I: { advance: 1.5, polygon: [[0, 0], [1.5, 0], [1.5, 7], [0, 7]] },
  J: { advance: 4.5, polygon: [[0, 1.5], [0, 3], [1.5, 3], [1.5, 1.5], [3, 1.5], [3, 7], [4.5, 7], [4.5, 0], [0, 0]] },
  K: { advance: 5, polygon: [[0, 0], [1.5, 0], [1.5, 2.5], [3.5, 0], [5, 0], [2.5, 3.5], [5, 7], [3.5, 7], [1.5, 4.5], [1.5, 7], [0, 7]] },
  L: { advance: 4, polygon: [[0, 0], [4, 0], [4, 1.5], [1.5, 1.5], [1.5, 7], [0, 7]] },
  M: { advance: 6, polygon: [[0, 0], [1.5, 0], [1.5, 4.5], [3, 2.5], [4.5, 4.5], [4.5, 0], [6, 0], [6, 7], [4.5, 7], [3, 5], [1.5, 7], [0, 7]] },
  N: { advance: 5.5, polygon: [[0, 0], [1.5, 0], [1.5, 4.3], [4, 0], [5.5, 0], [5.5, 7], [4, 7], [4, 2.7], [1.5, 7], [0, 7]] },
  O: { advance: 5.5, polygon: [[1.3, 0], [4.2, 0], [5.5, 1.3], [5.5, 3], [4, 3], [4, 1.5], [1.5, 1.5], [1.5, 5.5], [4, 5.5], [4, 4], [5.5, 4], [5.5, 5.7], [4.2, 7], [1.3, 7], [0, 5.7], [0, 1.3]] },
  P: { advance: 5, polygon: [[0, 0], [1.5, 0], [1.5, 3.5], [5, 3.5], [5, 4.5], [3.5, 4.5], [3.5, 6], [5, 6], [5, 7], [0, 7]] },
  Q: { advance: 5.5, polygon: [[1.3, 0], [3, 0], [4.5, 1.5], [5.5, 1.5], [5.5, 3], [4, 3], [4, 1.5], [1.5, 1.5], [1.5, 5.5], [4, 5.5], [4, 4], [5.5, 4], [5.5, 5.7], [4.2, 7], [1.3, 7], [0, 5.7], [0, 1.3]] },
  R: { advance: 5, polygon: [[0, 0], [1.5, 0], [1.5, 2.5], [3.3, 0], [5, 0], [3, 3.5], [1.5, 3.5], [1.5, 5.5], [3.3, 5.5], [3.3, 4], [5, 4], [5, 7], [0, 7]] },
  S: { advance: 5, polygon: [[0, 0], [5, 0], [5, 4.25], [1.5, 4.25], [1.5, 5.5], [5, 5.5], [5, 7], [0, 7], [0, 2.75], [3.5, 2.75], [3.5, 1.5], [0, 1.5]] },
  T: { advance: 5, polygon: [[0, 5.5], [0, 7], [5, 7], [5, 5.5], [3.25, 5.5], [3.25, 0], [1.75, 0], [1.75, 5.5]] },
  U: { advance: 5, polygon: [[0, 7], [1.5, 7], [1.5, 1.5], [3.5, 1.5], [3.5, 7], [5, 7], [5, 0], [0, 0]] },
  V: { advance: 5, polygon: [[0, 7], [1.5, 7], [2.5, 2], [3.5, 7], [5, 7], [2.5, 0]] },
  W: { advance: 6, polygon: [[0, 7], [1.5, 7], [1.5, 2.5], [3, 4.5], [4.5, 2.5], [4.5, 7], [6, 7], [6, 0], [4.5, 0], [3, 2], [1.5, 0], [0, 0]] },
  X: { advance: 5, polygon: [[0, 0], [1.7, 0], [2.5, 2.8], [3.3, 0], [5, 0], [3.2, 3.5], [5, 7], [3.3, 7], [2.5, 4.2], [1.7, 7], [0, 7], [1.8, 3.5]] },
  Y: { advance: 5, polygon: [[1.7, 0], [3.3, 0], [3.3, 3], [5, 7], [3.5, 7], [2.5, 4], [1.5, 7], [0, 7], [1.7, 3]] },
  Z: { advance: 5, polygon: [[0, 0], [5, 0], [5, 1.5], [2, 1.5], [5, 5.5], [5, 7], [0, 7], [0, 5.5], [3, 5.5], [0, 1.5]] },
};

// Lay a string left-to-right; returns positioned simple polygons (font units) + overall width/height.
// Throws on a character the font doesn't define (so unsupported text fails loudly, not silently).
function textPolygons(text) {
  const polygons = [];
  let x = 0;
  for (const ch of text) {
    if (ch === ' ') {
      x += SPACE_ADVANCE + LETTER_SPACING;
      continue;
    }
    const glyph = GLYPHS[ch];
    if (!glyph) {
      throw new Error(`character "${ch}" is not in the stencil font (have: ${Object.keys(GLYPHS).join('')} and space)`);
    }
    polygons.push(glyph.polygon.map(([px, py]) => [px + x, py]));
    x += glyph.advance + LETTER_SPACING;
  }
  return { polygons, width: x > 0 ? x - LETTER_SPACING : 0, height: CAP_HEIGHT };
}

module.exports = { CAP_HEIGHT, GLYPHS, textPolygons };
