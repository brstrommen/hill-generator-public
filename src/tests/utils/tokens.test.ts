import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { tokenKeyword, canonical, planTokens } from '../../utils/tokens';
import { CleanedMap, CleanedHex } from '../../utils/cleaned';

const mapOf = (hexes: CleanedHex[]): CleanedMap => ({ version: 1, source: 'test', size: null, formation: null, hexes });

test('tokenKeyword: features map to stencil keywords; buildings/roads/water never tokenize', () => {
  assert.equal(tokenKeyword('light'), 'LIGHT');
  assert.equal(tokenKeyword('woods:1'), 'LIGHT');
  assert.equal(tokenKeyword('heavy'), 'HEAVY');
  assert.equal(tokenKeyword('woods:2'), 'HEAVY');
  assert.equal(tokenKeyword('rough'), 'ROUGH');
  assert.equal(tokenKeyword('rubble'), 'RUBBLE');
  assert.equal(tokenKeyword('ruins'), 'RUINS');
  assert.equal(tokenKeyword('building:M-2'), undefined); // buildings get minis, never tiles
  assert.equal(tokenKeyword('road'), undefined);
  assert.equal(tokenKeyword('bridge'), undefined);
  assert.equal(tokenKeyword('water'), undefined);
  assert.equal(tokenKeyword(undefined), undefined);
});

test('canonical: rotated and translated copies of an arrangement share one signature', () => {
  const a = [
    { q: 0, r: 0, feature: 'LIGHT', level: 0 },
    { q: 1, r: 0, feature: 'LIGHT', level: 0 },
    { q: 0, r: 1, feature: 'ROUGH', level: 0 },
  ];
  // translate by (5, -3)
  const b = a.map((c) => ({ ...c, q: c.q + 5, r: c.r - 3 }));
  // rotate 120° (apply 60° rotation twice: (q,r) → (-r, q+r)), then translate
  const rot = (c: typeof a[number]): typeof a[number] => ({ ...c, q: -c.r, r: c.q + c.r });
  const c2 = a.map((c) => rot(rot(c))).map((c) => ({ ...c, q: c.q + 2, r: c.r + 7 }));
  assert.equal(canonical(a), canonical(b));
  assert.equal(canonical(a), canonical(c2));
  // a different feature layout must NOT collide
  const d = a.map((c, i) => ({ ...c, feature: i === 2 ? 'LIGHT' : c.feature }));
  assert.notEqual(canonical(a), canonical(d));
  // the same printable tile at a different depth MUST collide (level is placement, not shape)
  const e = a.map((c) => ({ ...c, level: -1 }));
  assert.equal(canonical(a), canonical(e));
});

test('planTokens: only level-0 feature hexes; duplicates collapse with counts; islands get letters', () => {
  const hexes: CleanedHex[] = [
    // six scattered single light-woods (non-adjacent)
    { q: 0, r: 0, level: 0, terrain: 'light' },
    { q: 4, r: 0, level: 0, terrain: 'light' },
    { q: 8, r: 0, level: 0, terrain: 'light' },
    { q: 0, r: 4, level: 0, terrain: 'light' },
    { q: 4, r: 4, level: 0, terrain: 'light' },
    { q: 8, r: 4, level: 0, terrain: 'light' },
    // one rough single
    { q: 12, r: 0, level: 0, terrain: 'rough' },
    // a 3-hex arrangement…
    { q: 0, r: 10, level: 0, terrain: 'light' },
    { q: 1, r: 10, level: 0, terrain: 'light' },
    { q: 0, r: 11, level: 0, terrain: 'rough' },
    // …and the same arrangement rotated 60° elsewhere (q,r → -r, q+r, then shifted)
    { q: -10 + 20, r: 0 + 10 + 20, level: 0, terrain: 'light' },
    { q: -10 + 20, r: 1 + 10 + 20, level: 0, terrain: 'light' },
    { q: -11 + 20, r: 0 + 11 + 20, level: 0, terrain: 'rough' },
    // raised + building + road hexes must not produce tokens
    { q: 20, r: 0, level: 1, terrain: 'light' },
    { q: 22, r: 0, level: 0, terrain: 'building:M-2' },
    { q: 24, r: 0, level: 0, terrain: 'road' },
  ];
  const plans = planTokens(mapOf(hexes));
  const byName = new Map(plans.map((p) => [p.name, p]));
  assert.equal(byName.get('A')?.count, 2); // the two rotated-identical 3-hex arrangements
  assert.equal(byName.get('A')?.cells.length, 3);
  assert.equal(byName.get('Light Woods')?.count, 6);
  assert.equal(byName.get('Rough')?.count, 1);
  assert.equal(plans.length, 3);
});

test('planTokens with includeSublevels: below-ground features tile, raised ones still do not', () => {
  const hexes: CleanedHex[] = [
    { q: 0, r: 0, level: 0, terrain: 'light' },
    { q: 4, r: 0, level: -1, terrain: 'rough' }, // depression feature — tiles only in base mode
    { q: 8, r: 0, level: 1, terrain: 'rough' }, // raised feature — never tiles
  ];
  const hillPlans = planTokens(mapOf(hexes));
  assert.deepEqual(hillPlans.map((p) => p.name), ['Light Woods']);
  const basePlans = planTokens(mapOf(hexes), true);
  assert.deepEqual(basePlans.map((p) => p.name).sort(), ['Light Woods', 'Rough']);
});

test('planTokens with includeSublevels: islands never span levels (one rigid tile per depth)', () => {
  // two adjacent rough hexes at different depths: NOT one 2-hex tile but two singles,
  // which dedup into one single-hex plan needed twice
  const hexes: CleanedHex[] = [
    { q: 0, r: 0, level: 0, terrain: 'rough' },
    { q: 1, r: 0, level: -1, terrain: 'rough' },
  ];
  const plans = planTokens(mapOf(hexes), true);
  assert.equal(plans.length, 1);
  assert.equal(plans[0].name, 'Rough');
  assert.equal(plans[0].count, 2);
  assert.equal(plans[0].cells.length, 1);
});
