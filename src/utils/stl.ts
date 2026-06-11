import * as fs from 'fs';
import { Tri } from '../interfaces/types';

// Raw fs errors carry no hint of which artifact was being written — name it.
function writeOrThrow(path: string, data: Buffer | string, what: string): void {
  try {
    fs.writeFileSync(path, data);
  } catch (error) {
    throw new Error(`failed to write ${what} to ${path}: ${error instanceof Error ? error.message : error}`);
  }
}

function writeBinarySTL(path: string, tris: Tri[]): void {
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.write('hex-terrain (binary STL)', 0);
  buf.writeUInt32LE(tris.length, 80);
  let o = 84;
  for (const [n, v1, v2, v3] of tris) {
    for (const val of [...n, ...v1, ...v2, ...v3]) {
      buf.writeFloatLE(val, o);
      o += 4;
    }
    buf.writeUInt16LE(0, o);
    o += 2;
  }
  writeOrThrow(path, buf, 'binary STL');
}

// Read a binary STL back into triangles (normal + 3 vertices) — used by the mesh QA tooling.
function readBinarySTL(path: string): Tri[] {
  const buf = fs.readFileSync(path);
  if (buf.length < 84) throw new Error(`not a binary STL (too short): ${path}`);
  const n = buf.readUInt32LE(80);
  if (buf.length < 84 + n * 50) throw new Error(`truncated binary STL: ${path}`);
  const tris: Tri[] = [];
  for (let i = 0; i < n; i++) {
    const o = 84 + i * 50;
    const v = (off: number): [number, number, number] => [buf.readFloatLE(off), buf.readFloatLE(off + 4), buf.readFloatLE(off + 8)];
    tris.push([v(o), v(o + 12), v(o + 24), v(o + 36)]);
  }
  return tris;
}

export { writeBinarySTL, readBinarySTL };
