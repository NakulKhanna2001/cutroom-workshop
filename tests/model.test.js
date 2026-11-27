import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleJob, expandJob } from '../src/model.js';

function sample() {
  return { sheet: { width: 100, height: 50 }, kerf: 2,
    parts: [{ id: 'Side', width: 45, height: 90, quantity: 2, canRotate: true }] };
}

test('expands quantities without mutating source rows, including an orientation-only fit', () => {
  const job = sample();
  job.parts[0].id = '  Side  ';
  assert.deepEqual(expandJob(job), [1, 2].map(instance =>
    ({ id: 'Side', instance, width: 45, height: 90, canRotate: true })));
  assert.equal(job.parts[0].id, '  Side  ');
  job.parts[0].canRotate = false;
  assert.throws(() => expandJob(job), /fit/i);
});

test('blade width may be zero, IDs may be object property names, and a job may contain 60 pieces', () => {
  const job = sample();
  job.kerf = 0;
  job.parts[0].id = '__proto__';
  job.parts[0].quantity = 60;
  assert.equal(expandJob(job).length, 60);
});

test('rejects malformed dimensions, ambiguous IDs, impossible pieces, and oversized batches', () => {
  const changes = [
    job => { job.sheet.width = 0; }, job => { job.sheet.height = 10001; },
    job => { job.kerf = -1; }, job => { job.kerf = 101; },
    job => { job.parts = []; }, job => { job.parts[0].width = 2.5; },
    job => { job.parts[0].quantity = '2'; }, job => { job.parts[0].quantity = 61; },
    job => { job.parts[0].height = 101; }, job => { job.parts[0].id = ' '; },
    job => { job.parts[0].id = 'X'.repeat(61); }, job => { job.parts[0].id = 'A\nB'; },
    job => { job.parts[0].canRotate = 'false'; },
    job => { job.parts.push({ ...job.parts[0], id: ' Side ' }); },
    job => { job.parts.push({ ...job.parts[0], id: 'Base', quantity: 60 }); }
  ];
  for (const change of changes) {
    const job = sample();
    change(job);
    assert.throws(() => expandJob(job));
  }
});

test('each new example is an independent usable six-piece cabinet order', () => {
  const one = exampleJob();
  const two = exampleJob();
  assert.equal(expandJob(two).length, 6);
  one.parts[0].width = 9;
  assert.notEqual(one.parts[0].width, two.parts[0].width);
});
