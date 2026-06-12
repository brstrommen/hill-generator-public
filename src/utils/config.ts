// User configuration: a config.jsonc (or config.json) at the repo root overrides the
// defaults below — printer/output knobs and the physical dimensions the geometry derives
// from. Keys may be omitted; defaults shown in DEFAULT_CONFIG apply. The shipped
// config.jsonc documents every key.
import * as fs from 'fs';
import * as path from 'path';

interface GeneratorConfig {
  // Printer / output
  printVolumeWidthMm: number; // printer bed X footprint; formations wider split into segments
  printVolumeLengthMm: number; // printer bed Y footprint
  dovetailClearanceMm: number; // FDM clearance added to the female dovetail groove
  chamfer: boolean; // bevel each hex's top edge (grooves between same-level hexes)
  exploded: boolean; // also emit <board>.exploded.stl — all pieces spread apart, dovetails visible
  explodeFactor: number; // explode strength (radial distance multiplier)
  tileTextCapMm: number; // letter height of the stencil text on terrain tiles (0 = no text)
  baseFloorHeightMm: number; // floor thickness under every hex in --base mode (0 = no floor; --floor overrides)
  // Physical dimensions (mm) — defaults are canonical / mate with printed reference parts
  hexFlatToFlatMm: number; // hex width across the flats
  hexTopFlatToFlatMm: number; // hex width across the flats at the top of the chamfer
  chamferHeightMm: number; // height over which the hex tapers to its top size
  levelHeightMm: number; // printed height contributed by each elevation level
  socketMouthFlatToFlatMm: number; // plug socket opening, across the flats
  socketFloorFlatToFlatMm: number; // plug socket floor, across the flats
  socketDepthMm: number; // plug socket recess depth
  dovetailThroatMm: number; // dovetail width at the wall face
  dovetailTipMm: number; // dovetail width at full protrusion (wider than throat = locks)
  dovetailDepthMm: number; // dovetail protrusion/recess depth from the wall
  dovetailHeightMm: number; // dovetail vertical extent from the floor
  socketTerrainKeywords: string[]; // terrain substrings whose hexes get a plug socket
}

const DEFAULT_CONFIG: GeneratorConfig = {
  printVolumeWidthMm: 250,
  printVolumeLengthMm: 210,
  dovetailClearanceMm: 0.3,
  chamfer: true,
  exploded: true,
  explodeFactor: 1.35,
  tileTextCapMm: 4.5,
  baseFloorHeightMm: 0,
  hexFlatToFlatMm: 33,
  hexTopFlatToFlatMm: 31,
  chamferHeightMm: 2.5,
  levelHeightMm: 22.5,
  socketMouthFlatToFlatMm: 23.12,
  socketFloorFlatToFlatMm: 21.06,
  socketDepthMm: 2.2,
  dovetailThroatMm: 9.0,
  dovetailTipMm: 11.5,
  dovetailDepthMm: 6.5,
  dovetailHeightMm: 9.0,
  socketTerrainKeywords: ['woods', 'light', 'rough', 'heavy', 'rubble', 'building'],
};

const NUMBER_KEYS = [
  'printVolumeWidthMm',
  'printVolumeLengthMm',
  'dovetailClearanceMm',
  'explodeFactor',
  'tileTextCapMm',
  'baseFloorHeightMm',
  'hexFlatToFlatMm',
  'hexTopFlatToFlatMm',
  'chamferHeightMm',
  'levelHeightMm',
  'socketMouthFlatToFlatMm',
  'socketFloorFlatToFlatMm',
  'socketDepthMm',
  'dovetailThroatMm',
  'dovetailTipMm',
  'dovetailDepthMm',
  'dovetailHeightMm',
] as const;
const BOOLEAN_KEYS = ['chamfer', 'exploded'] as const;

// Strip a leading BOM, // and /* */ comments, and trailing commas, preserving string
// contents, so the result parses as strict JSON.
function parseJsonc(text: string): unknown {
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
      out += text[i] ?? '';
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
  out = out.replace(/,(\s*[}\]])/g, '$1');
  return JSON.parse(out);
}

// Merge a parsed config object over the defaults, validating each known key's type.
// `name` is the file name used in error messages.
function resolveConfig(parsed: Record<string, unknown>, name: string): GeneratorConfig {
  const config = { ...DEFAULT_CONFIG };
  for (const key of NUMBER_KEYS) {
    const value = parsed[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new Error(`${name}: "${key}" must be a non-negative number (got ${JSON.stringify(value)})`);
    }
    config[key] = value;
  }
  for (const key of BOOLEAN_KEYS) {
    const value = parsed[key];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') {
      throw new Error(`${name}: "${key}" must be true or false (got ${JSON.stringify(value)})`);
    }
    config[key] = value;
  }
  const keywords = parsed['socketTerrainKeywords'];
  if (keywords !== undefined) {
    if (!Array.isArray(keywords) || keywords.some((entry) => typeof entry !== 'string')) {
      throw new Error(`${name}: "socketTerrainKeywords" must be an array of strings (got ${JSON.stringify(keywords)})`);
    }
    config.socketTerrainKeywords = keywords;
  }
  return config;
}

function loadConfig(): GeneratorConfig {
  for (const name of ['config.jsonc', 'config.json']) {
    const file = path.resolve(process.cwd(), name);
    if (!fs.existsSync(file)) continue;
    let parsed: unknown;
    try {
      parsed = parseJsonc(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`${name} is not valid JSONC: ${error instanceof Error ? error.message : String(error)}`);
    }
    return resolveConfig(parsed as Record<string, unknown>, name);
  }
  return { ...DEFAULT_CONFIG };
}

// Read once at module load — utils/constants derives its geometry constants from these
// values, so everything downstream sees one consistent config.
const CONFIG = loadConfig();

export { GeneratorConfig, DEFAULT_CONFIG, CONFIG, parseJsonc, resolveConfig };
