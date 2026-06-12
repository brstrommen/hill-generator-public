# hill-generator

Turn digital hex tactic game board files (`.board`) into 3D-printable STL terrain for your stompy robot game of choice: hex hills that match
the classic paper battlemats (33mm hexes, 22.5mm per elevation level), plus flat terrain tiles
for ground-level features like woods and rough, with the feature name stencil-cut through each
tile.

## Quick start

Run the bundled sample board end to end:

```
npm install
```

Copy `sample/test-desert.board` into `inputs/`, then:

```
npm run generate:hills
```

STLs land in `output/test-desert-hills/`: printable hill pieces (including a formation wide
enough to be split into dovetailed segments), stencil-cut terrain tiles, and an exploded
assembly preview.

For your own maps:

1. Drop one or more digital hex tactic game board files (`.board`) into `inputs/`.
2. Run the generator — `generate:hills` for hill terrain, `generate:base` for base plates
   (see below):

   ```
   npm run generate:hills
   ```

3. Collect your STLs from `output/<boardname>-hills/`. Each processed board moves to `completed/`,
   so `inputs/` only ever holds work still to do. Re-running a board (drop it in `inputs/`
   again) regenerates its output folder from scratch.

`.board` files ship with digital hex tactic game board tooling (`data/boards/`), or you can
write your own — the format is plain text, one `hex <label> <elevation> <terrain> <theme>`
line per hex.

## What you get per board

```
output/<boardname>-hills/
├── with-sockets/              hills with a plug socket in each feature hex (see below)
│   ├── <board>.stl            whole map at true heights
│   ├── <board>.norm.stl       whole map, height-normalized (lowest level becomes ground)
│   ├── <board>.exploded.stl   every printable piece spread apart — assembly preview
│   ├── formations/            each contiguous hill as one unsegmented mesh (largest = A;
│   │                          only when there are several — a lone one is the whole map)
│   └── split/                 the printable pieces: formations that exceed the print bed
│                              are segmented, with dovetail joints on the cut faces
├── solid/                     the same set of STLs with plain hex tops (no sockets)
└── tiles/                     flat terrain tiles for ground-level feature hexes
```

**Hills.** Every hex above ground level becomes a flat-topped hex column, 22.5mm per
elevation level, with a chamfered top rim so individual hexes stay readable. Contiguous
raised hexes form lettered formations; any formation larger than your print bed is split
into segments joined by drop-in dovetail connectors (male rail on one piece, female groove
with FDM clearance on the other).

**Sockets.** In the `with-sockets/` variants, hexes whose terrain marks a feature (woods,
rough, rubble, building) get a shallow tapered recess in the top — a female socket that
accepts swap-in terrain markers, so a woods hex can hold a removable tree stand. Print from
`solid/` instead if you want plain hills. When no printed hex would take a socket,
`with-sockets/` is skipped entirely — it would just duplicate `solid/`.

**Tiles.** Ground-level feature hexes become flat printable tiles with the feature name
(LIGHT, HEAVY, ROUGH, RUBBLE, RUINS) stencil-cut through the top into the same socket recess.
Contiguous features print as one multi-hex tile; identical arrangements are deduplicated with
the needed count in the filename (`7x Rough.stl`); arrangements larger than the print bed are
split just like hills.

## Base plates

```
npm run generate:base [-- [--raise <levels>] [--floor <mm>]]
```

Instead of hills, each board becomes a base plate: raised terrain is flattened to the
plate surface and depressions keep their depth. `--floor` pads that many millimetres of
material under every hex (`baseFloorHeightMm` in the config; `--floor` overrides). The
default is 0 — no floor, so the lowest level gets no material and the plate is exactly the
normalized whole-map STL, split into printable pieces. `--raise` adds whole elevation
levels under the plate — the default raises each board just enough that its deepest
depression reaches the floor; depressions deeper than the raise clamp to the floor with a
warning. Output lands in `output/<boardname>-base/` with the same `with-sockets/`, `solid/`,
and `tiles/` layout as hill mode (whole plate, dovetailed `split/` pieces, exploded
preview — no `.norm.stl`, and with a floor the whole plate is one formation, so no
`formations/` folder either). Features at or below ground level keep their sockets on the plate; flattened
hill hexes print plain — their features arrive with the hill pieces placed on top. A
non-zero floor no thicker than the socket depth drops the bare-floor sockets too, with a
warning naming the minimum `--floor`. Tiles cover only the at-or-below-ground features the
plate does NOT carry — a socketed plate hex takes its swap-in marker directly, so it gets
no independent tile; features the plate can't socket (a hex with no material at a zero
floor, a floor too thin, or a feature outside the socket keywords) still tile, one rigid
tile per depth. Raised-hex features never tile. Dovetail connectors on cut faces shrink to
the material available on both mating pieces when the plate is thin.

## Configuration

`config.jsonc` at the repo root — JSON with comments and trailing commas allowed. Every key
is optional (defaults apply for anything omitted) and documented inline in the file. Three
groups:

- **Printer / output** — print bed footprint, dovetail clearance, exploded view. Safe to
  tune per printer and preference.
- **Chamfer** — the top-edge bevel: on/off and its shape.
- **Physical dimensions** — hex size, level height, socket/dovetail shape, and the
  terrain keywords that earn a socket. The defaults match the classic paper battlemats and
  mate with already-printed reference parts; changing them changes the game scale, so pieces
  printed before and after will not fit together.

The standalone `scripts/tile-configurator.js` reads the same file, so tiles always match the
configured hill geometry.

## Code layout

```
src/scripts/generate.ts    the one-step pipeline (inputs/ → output/ + completed/)
src/utils/cli.ts           generate's command-line flag parsing (--base / --raise / --floor)
src/utils/base.ts          base-plate map transform (flatten terrain, keep depressions)
src/utils/board.ts         .board game board file parsing (CCRR labels → axial coordinates)
src/utils/hills.ts         STL variant orchestration per map
src/utils/hex.ts           hex prism geometry: caps, walls, chamfer, sockets, connectors
src/utils/segment.ts       print-volume splitting + dovetail placement
src/utils/dovetail.ts      dovetail connector geometry
src/utils/tokens.ts        terrain-tile planning (dedup under rotation) and emission
src/utils/meshcheck.ts     watertightness / fit auditing
src/utils/config.ts        config.jsonc loading, validation, and defaults
src/utils/constants/       geometry constants derived from the config (radii from widths)
scripts/tile-configurator.js  dependency-free tile mesh core (used by tokens.ts)
scripts/stencil-font.js       single-polygon stencil glyphs (A–Z) for tile labels
```

Development: `npm run typecheck` and `npm test` (Node's built-in test runner via ts-node;
the harness is `test.ts` at the root — new test files must be imported there).

## License

Copyright (c) 2026 brstrommen.

[PolyForm Noncommercial 1.0.0](LICENSE.md): free to use, modify, and share for
noncommercial purposes — personal and hobby use, plus charities, schools, and similar
organizations. Commercial use of the generator or its output (e.g. selling terrain
printed from generated STLs) requires a separate license from the author.
