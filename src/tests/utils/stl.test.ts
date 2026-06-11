import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { writeBinarySTL } from '../../utils/stl';
import { Tri } from '../../interfaces/types';

const tri: Tri = [[0, 0, 1], [0, 0, 0], [1, 0, 0], [0, 1, 0]];
const tmpFile = (name: string): string => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'stl-')), name);

test('binary STL: 84-byte header + 50 bytes per triangle, count at offset 80', () => {
  const file = tmpFile('one.stl');
  writeBinarySTL(file, [tri]);
  const buf = fs.readFileSync(file);
  assert.equal(buf.length, 84 + 50);
  assert.equal(buf.readUInt32LE(80), 1);
  // normal (3 floats), then v1/v2/v3 (9 floats), then the 2-byte attribute word
  assert.equal(buf.readFloatLE(84 + 8), 1); // normal z
  assert.equal(buf.readFloatLE(84 + 12 + 12), 1); // v2 x
  assert.equal(buf.readUInt16LE(84 + 48), 0);
});

test('a failed write names the artifact and path', () => {
  const bad = path.join(os.tmpdir(), 'no-such-dir-hillgen', 'out.stl');
  assert.throws(() => writeBinarySTL(bad, [tri]), /failed to write binary STL to .*out\.stl/);
});
