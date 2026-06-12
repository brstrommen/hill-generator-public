// Command-line argument parsing for the generate pipeline. Pure — no process access;
// callers pass process.argv.slice(2) and decide how to surface a UsageError.

const USAGE = [
  'usage: npm run generate:hills',
  '       npm run generate:base [-- [--raise <levels>] [--floor <mm>]]',
  '  (no flags)        hill mode: hill pieces + terrain tiles per board, in output/<board>-hills/',
  '  --base            base mode (what generate:base passes): one base plate per board (raised',
  '                    terrain flattened, depressions kept); output lands in output/<board>-base/',
  '  --raise <levels>  extra elevation levels under the whole plate (integer >= 0);',
  '                    default: just enough per board to lift its deepest depression to the floor',
  '  --floor <mm>      floor thickness under every hex (>= 0; 0 = no floor, so the',
  '                    lowest level gets no material); default: baseFloorHeightMm from config.jsonc',
].join('\n');

// A rejected command line. `message` names the specific problem; `usage` is the full help text.
class UsageError extends Error {
  readonly usage = USAGE;
}

interface GenerateArgs {
  base: boolean;
  raise?: number; // extra levels under the plate (--base only); undefined = auto per board
  floorMm?: number; // floor thickness override (--base only); undefined = config default
}

// Parse generate's CLI flags, throwing UsageError on anything unknown or malformed.
function parseGenerateArgs(argv: string[]): GenerateArgs {
  const args: GenerateArgs = { base: false };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--base') {
      args.base = true;
    } else if (flag === '--raise') {
      const value = argv[++i];
      if (value === undefined || value.trim() === '') throw new UsageError('--raise requires a value');
      const levels = Number(value);
      if (!Number.isInteger(levels) || levels < 0) {
        throw new UsageError(`--raise must be a non-negative integer number of levels (got ${value})`);
      }
      args.raise = levels;
    } else if (flag === '--floor') {
      const value = argv[++i];
      if (value === undefined || value.trim() === '') throw new UsageError('--floor requires a value');
      const mm = Number(value);
      if (!Number.isFinite(mm) || mm < 0) {
        throw new UsageError(`--floor must be a non-negative number of millimetres (got ${value})`);
      }
      args.floorMm = mm;
    } else {
      throw new UsageError(`unknown argument: ${flag}`);
    }
  }
  if (!args.base && (args.raise !== undefined || args.floorMm !== undefined)) {
    throw new UsageError('--raise and --floor only apply in base mode (npm run generate:base)');
  }
  return args;
}

export { GenerateArgs, UsageError, parseGenerateArgs };
