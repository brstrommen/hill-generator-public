// CLI: mesh QA for generated STLs — print-volume fit, zero-area triangles, and boundary-edge
// analysis (colinear T-junctions vs genuine LEAKS — slicers report BOTH as open edges, and the
// generator produces neither). Logic lives in utils/meshcheck.ts.
//
//   npm run verify -- <file.stl | directory> [...more]
//
// Directories are scanned (non-recursively) for *.stl. Exits non-zero if any file has boundary
// edges (T-junctions or leaks), zero-area triangles, or exceeds the print volume — usable as a
// post-build gate.
import * as fs from 'fs';
import * as path from 'path';
import { readBinarySTL } from '../utils/stl';
import { auditMesh } from '../utils/meshcheck';

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('usage: npm run verify -- <file.stl | directory> [...more]');
  process.exit(2);
}

const files: string[] = [];
for (const arg of args) {
  const stat = fs.statSync(arg);
  if (stat.isDirectory()) {
    for (const f of fs.readdirSync(arg).filter((f) => f.toLowerCase().endsWith('.stl')).sort()) {
      files.push(path.join(arg, f));
    }
  } else {
    files.push(arg);
  }
}

let failures = 0;
for (const file of files) {
  const r = auditMesh(readBinarySTL(file));
  const bad = r.boundaryEdges > 0 || r.zeroArea > 0 || !r.fitsPrintVolume;
  if (bad) failures++;
  const size = `${r.widthMm.toFixed(1)}x${r.lengthMm.toFixed(1)}x${r.heightMm.toFixed(1)}`;
  console.log(
    `${bad ? 'FAIL' : 'ok  '} ${path.basename(file)}: ${r.tris} tris, ${size}` +
      `${r.fitsPrintVolume ? '' : ' OVERSIZE'}` +
      `${r.zeroArea ? ` zeroArea=${r.zeroArea}` : ''}` +
      `, tJunctions=${r.tJunctions}, leaks=${r.leaks}`,
  );
  for (const [p, q] of r.leakSamples) {
    console.log(`       leak: (${p[0].toFixed(2)},${p[1].toFixed(2)},${p[2].toFixed(2)}) -> (${q[0].toFixed(2)},${q[1].toFixed(2)},${q[2].toFixed(2)})`);
  }
}
console.log(failures ? `${failures} of ${files.length} files FAILED` : `all ${files.length} files clean`);
process.exit(failures ? 1 : 0);
