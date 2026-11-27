import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyPlan } from '../src/verify.js';

const part = (id, instance = 1, rotated = false) => ({ kind: 'part', id, instance, rotated });
const offcut = () => ({ kind: 'offcut' });
const cut = (axis, at, first, second) => ({ kind: 'cut', axis, at, first, second });
const plan = (...sheets) => ({ method: 'heuristic', lowerBound: 1, sheets });

function fixture() {
  const job = {
    sheet: { width: 12, height: 10 }, kerf: 2,
    parts: [
      { id: '__proto__', width: 5, height: 6, quantity: 1, canRotate: false },
      { id: 'constructor', width: 4, height: 5, quantity: 1, canRotate: true },
      { id: 'S1.A/部#1', width: 4, height: 4, quantity: 1, canRotate: false },
    ],
  };
  const witness = plan(cut('x', 5,
    cut('y', 6, part('__proto__'), offcut()),
    cut('y', 4, part('constructor', 1, true), cut('x', 4, part('S1.A/部#1'), null))));
  return { job, witness };
}

test('replays every rectangle, local cut position, rotation, and clipped kerf from stock', () => {
  const { job, witness } = fixture();
  assert.deepEqual(verifyPlan(job, witness), {
    sheets: [{
      pieces: [
        { id: '__proto__', instance: 1, rotated: false, x: 0, y: 0, width: 5, height: 6, path: 'S1.A.A' },
        { id: 'constructor', instance: 1, rotated: true, x: 7, y: 0, width: 5, height: 4, path: 'S1.B.A' },
        { id: 'S1.A/部#1', instance: 1, rotated: false, x: 7, y: 6, width: 4, height: 4, path: 'S1.B.B.A' },
      ],
      offcuts: [{ x: 0, y: 8, width: 5, height: 2, path: 'S1.A.B' }],
      cuts: [
        { number: 1, path: 'S1', axis: 'x', at: 5, x: 0, y: 0, width: 12, height: 10, kerfUsed: 2 },
        { number: 2, path: 'S1.A', axis: 'y', at: 6, x: 0, y: 0, width: 5, height: 10, kerfUsed: 2 },
        { number: 3, path: 'S1.B', axis: 'y', at: 4, x: 7, y: 0, width: 5, height: 10, kerfUsed: 2 },
        { number: 4, path: 'S1.B.B', axis: 'x', at: 4, x: 7, y: 6, width: 5, height: 4, kerfUsed: 1 },
      ],
    }],
    totals: { sheetArea: 120, partArea: 66, offcutArea: 10, kerfArea: 44, cutCount: 4, utilization: 0.55 },
  });
});

test('zero-kerf cuts can tile multiple sheets with consecutive global cut numbers', () => {
  const job = {
    sheet: { width: 4, height: 4 }, kerf: 0,
    parts: [{ id: 'A', width: 4, height: 2, quantity: 4, canRotate: false }],
  };
  const witness = plan(cut('y', 2, part('A', 1), part('A', 2)), cut('y', 2, part('A', 3), part('A', 4)));
  const { totals, sheets } = verifyPlan(job, witness);
  assert.deepEqual(totals, { sheetArea: 32, partArea: 32, offcutArea: 0, kerfArea: 0, cutCount: 2, utilization: 1 });
  assert.deepEqual(sheets.map(sheet => sheet.cuts.map(c => [c.number, c.path, c.kerfUsed])),
    [[[1, 'S1', 0]], [[2, 'S2', 0]]]);
  assert.equal(sheets[1].pieces[1].y, 2);
  witness.sheets[1].first.instance = 1;
  assert.throws(() => verifyPlan(job, witness), /duplicates/);
});

test('an exact stock-sized part needs no cut and extra supplied geometry cannot affect replay', () => {
  const job = {
    sheet: { width: 7, height: 7, x: 77, y: 88, node: offcut() }, kerf: 99,
    parts: [{ id: 'Square', width: 7, height: 7, quantity: 1, canRotate: false }],
  };
  const leaf = { ...part('Square'), width: 42, x: -10 };
  const result = verifyPlan(job, plan(leaf));
  assert.deepEqual(result.sheets[0].pieces[0], {
    id: 'Square', instance: 1, rotated: false, x: 0, y: 0, width: 7, height: 7, path: 'S1',
  });
  assert.deepEqual(result.sheets[0].cuts, []);
  leaf.rotated = true;
  assert.throws(() => verifyPlan(job, plan(leaf)), /rotation/);
});

test('checks tree shape, material, exact leaf dimensions, and all demanded identities', () => {
  const mutations = [
    [root => { root.kind = 'placed'; }, /children on a leaf|unknown node/],
    [root => { root.axis = 'z'; }, /axis/],
    [root => { root.at = 0; }, /position/],
    [root => { root.at = 12; }, /position/],
    [root => { root.at = 5.5; }, /position/],
    [root => { root.at = '5'; }, /position/],
    [root => { root.second = null; }, /remaining material/],
    [root => { root.first = null; }, /needs a cut/],
    [root => { root.second.second.second = offcut(); }, /must be null/],
    [root => { delete root.second.second.second; }, /must be null/],
    [root => { root.first.at = 5; }, /measures/],
    [root => { root.first.first.id = 'ghost'; }, /unknown part/],
    [root => { root.first.first.instance = '1'; }, /unknown part/],
    [root => { root.first.first.instance = 0; }, /unknown part/],
    [root => { root.first.first.rotated = true; }, /rotation/],
    [root => { root.first.first.rotated = 0; }, /rotation/],
    [root => { root.second.first.rotated = false; }, /measures/],
    [root => { root.first.first = offcut(); }, /missing part/],
    [root => { root.first.second.second = root; }, /children on a leaf/],
  ];
  for (const [mutate, message] of mutations) {
    const { job, witness } = fixture();
    mutate(witness.sheets[0]);
    assert.throws(() => verifyPlan(job, witness), message);
  }
  const { job, witness } = fixture();
  witness.sheets.push(offcut());
  assert.throws(() => verifyPlan(job, witness), /contains no requested pieces/);
  witness.sheets[1] = cut('x', 2, offcut(), offcut());
  assert.throws(() => verifyPlan(job, witness), /contains no requested pieces/);
});

test('rejects shared leaf objects across sheets and cycles within a sheet', () => {
  const { job, witness } = fixture();
  witness.sheets.push(witness.sheets[0].first.second);
  assert.throws(() => verifyPlan(job, witness), /reuses|cycle/);
  witness.sheets.pop();
  witness.sheets[0].first = witness.sheets[0];
  assert.throws(() => verifyPlan(job, witness), /reuses|cycle/);
});

test('validates job limits and plan metadata before replaying malformed data', () => {
  const { job, witness } = fixture();
  for (const invalid of [undefined, {}, [], { ...witness, method: 'estimate' },
    { ...witness, sheets: [] }, { ...witness, sheets: Array(1) }, { ...witness, sheets: 'x' },
    { ...witness, lowerBound: 0 }, { ...witness, lowerBound: 0.5 }, { ...witness, lowerBound: 2 },
    { ...witness, lowerBound: '1' }]) {
    assert.throws(() => verifyPlan(job, invalid));
  }
  for (const kerf of [-1, 101, NaN, Infinity, 0.5]) {
    assert.throws(() => verifyPlan({ ...job, kerf }, witness));
  }
});

test('bounds pathological trees without relying on the JavaScript recursion limit', () => {
  const job = {
    sheet: { width: 5000, height: 1 }, kerf: 1,
    parts: [{ id: 'A', width: 1, height: 1, quantity: 1, canRotate: false }],
  };
  let node = part('A');
  for (let dimension = 1; dimension < 5000; dimension++) node = cut('x', dimension, node, null);
  assert.throws(() => verifyPlan(job, plan(node)), /4096-node replay limit/);
});
