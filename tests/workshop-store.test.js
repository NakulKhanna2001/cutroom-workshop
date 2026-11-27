import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorkshopStore } from '../workshop/store.js';

function workshop(t) {
  const directory = mkdtempSync(join(tmpdir(), 'cut-workshop-'));
  const connections = [];
  t.after(() => {
    for (const store of connections) store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return () => {
    const store = new WorkshopStore(join(directory, 'workshop.sqlite'));
    connections.push(store);
    return store;
  };
}

function panel(id, width, height) {
  return { id, width, height, quantity: 1, canRotate: false };
}

function job(name, ...parts) {
  return {
    name, material: 'Birch', thickness: 18,
    order: { sheet: { width: 2400, height: 1200 }, kerf: 3, parts },
  };
}

test('a long Unicode job name produces the same printable offcut label in stock and on its receipt', t => {
  const store = workshop(t)();
  const suffix = ' · offcut 1.1';
  const name = 'A'.repeat(100 - suffix.length - 1) + '🪵 cabinet';
  const saved = store.createJob(job(name, panel('Side', 700, 600)));
  store.addStock({ name: 'Stock', material: 'Birch', thickness: 18, width: 1000, height: 600 });
  const [item] = store.complete(saved.id, store.preview(saved.id)).receipt.offcutsCreated;
  assert.ok(item.name.isWellFormed());
  assert.ok(item.name.length <= 100);
  assert.equal(store.listStock().find(row => row.id === item.id).name, item.name);
});

test('saved jobs, physical stock and an uncompleted preview survive a restart', (t) => {
  const connect = workshop(t);
  const first = connect();
  const draft = first.createJob(job('Cabinet', panel('Side', 700, 600)));
  const [sheet] = first.addStock({
    name: 'Rack A', material: 'BIRCH', thickness: 18, width: 1000, height: 600,
  });
  const preview = first.preview(draft.id);
  assert.equal(first.getJob(draft.id).status, 'draft');
  assert.equal(first.listStock()[0].status, 'available');
  first.close();

  const second = connect();
  assert.deepEqual(second.getJob(draft.id), draft);
  const signed = second.complete(draft.id, { token: preview.token, plan: { sheets: [] } });
  assert.equal(signed.status, 'completed');
  assert.equal(signed.revision, draft.revision + 1);
  assert.deepEqual(signed.receipt.plan, preview.plan);
  assert.equal(signed.receipt.token, preview.token);
  assert.equal(signed.updatedAt, signed.receipt.completedAt);
  const [offcut] = signed.receipt.offcutsCreated;
  assert.deepEqual(
    [offcut.width, offcut.height, offcut.material, offcut.thickness, offcut.sourceJobId],
    [297, 600, 'BIRCH', 18, draft.id],
  );
  const stock = second.listStock();
  assert.equal(stock.find((item) => item.id === sheet.id).usedByJobId, draft.id);
  assert.deepEqual(stock.find((item) => item.id === offcut.id), offcut);
  second.close();

  const third = connect();
  assert.deepEqual(third.complete(draft.id, { token: preview.token }), signed);
  assert.deepEqual(third.listStock(), stock);
  assert.throws(() => third.complete(draft.id, { token: 'different' }), { status: 409 });
  assert.throws(() => third.preview(draft.id), { status: 409 });
});

test('job and stock intake requests replay their original responses after a lost response and restart', (t) => {
  const connect = workshop(t);
  const first = connect();
  const order = { ...job('Door', panel('Panel', 800, 600)), requestId: 'order-intake' };
  const batch = {
    name: 'Rack B', material: 'Birch', width: 800, height: 600, thickness: 18,
    quantity: 2, requestId: 'stock-intake',
  };
  const draft = first.createJob(order);
  const physicalItems = first.addStock(batch);
  first.close();

  const reopened = connect();
  assert.deepEqual(reopened.createJob(order), draft);
  assert.deepEqual(reopened.addStock({ kind: 'sheet', ...batch }), physicalItems);
  assert.throws(() => reopened.createJob({ ...order, name: 'New door' }), { status: 409 });
  assert.throws(() => reopened.addStock({ ...batch, quantity: 1 }), { status: 409 });
  assert.throws(() => reopened.addStock({ ...batch, requestId: order.requestId }), { status: 409 });
  assert.equal(reopened.listJobs().length, 1);
  assert.equal(reopened.listStock().length, 2);
  reopened.complete(draft.id, reopened.preview(draft.id));
  reopened.close();

  const afterCut = connect();
  assert.deepEqual(afterCut.createJob(order), draft);
  assert.deepEqual(afterCut.addStock(batch), physicalItems);
  assert.equal(afterCut.getJob(draft.id).status, 'completed');
  assert.equal(afterCut.listStock().filter((item) => item.status === 'used').length, 1);
  assert.equal(afterCut.listStock().length, 2);
});

test('edits use the displayed revision and invalidate previews across database handles', (t) => {
  const connect = workshop(t);
  const a = connect();
  const b = connect();
  const fields = job('Cabinet', panel('Side', 700, 600));
  const draft = a.createJob(fields);
  a.addStock({ name: 'Stock', material: 'Birch', thickness: 18, width: 1000, height: 600 });
  const old = b.preview(draft.id);
  const edited = a.updateJob(draft.id, { ...fields, name: 'Cabinet B', revision: draft.revision });
  assert.equal(edited.revision, draft.revision + 1);
  assert.throws(() => b.updateJob(draft.id, { ...fields, revision: draft.revision }), { status: 409 });
  assert.throws(() => b.preview(draft.id, { revision: draft.revision }), { status: 409 });
  assert.throws(() => b.complete(draft.id, { token: old.token }), { status: 409 });
  assert.equal(b.listStock()[0].status, 'available');
  const next = b.preview(draft.id, { revision: edited.revision });
  assert.notEqual(next.token, old.token);
  const other = a.createJob(fields);
  assert.throws(() => a.complete(other.id, { token: next.token }), { status: 409 });
  const completed = b.complete(draft.id, next);
  assert.throws(() => a.updateJob(draft.id, { ...fields, revision: completed.revision }), { status: 409 });
});

test('a competing cut on the last physical sheet rolls back every change to the losing order', (t) => {
  const connect = workshop(t);
  const a = connect();
  const b = connect();
  a.addStock({ name: 'Wide', material: 'Birch', thickness: 18, width: 1200, height: 400 });
  a.addStock({ name: 'Tall', material: 'Birch', thickness: 18, width: 600, height: 900 });
  const losingJob = a.createJob(job('Rails', panel('Rail', 1000, 400), panel('Stile', 600, 700)));
  const losingPlan = a.preview(losingJob.id);
  assert.equal(losingPlan.plan.sheets.length, 2);
  const last = losingPlan.plan.sheets[1];
  const winner = b.createJob(job('Counter order', panel('Panel', last.width, last.height)));
  const winnerPlan = b.preview(winner.id);
  assert.equal(winnerPlan.plan.sheets[0].stockId, last.stockId);
  b.complete(winner.id, winnerPlan);
  const afterWinner = b.listStock();
  assert.throws(() => a.complete(losingJob.id, losingPlan), { status: 409 });
  assert.deepEqual(a.listStock(), afterWinner);
  assert.deepEqual(a.getJob(losingJob.id), losingJob);
});

test('only material-matched, thickness-matched stock is used and both offcut sides must reach 100 mm', (t) => {
  const store = workshop(t)();
  const draft = store.createJob(job('Trim', panel('Panel', 400, 400)));
  const sheet = { name: 'Sheet', material: 'Birch', thickness: 18, width: 503, height: 503 };
  store.addStock({ ...sheet, material: 'Oak' });
  store.addStock({ ...sheet, thickness: 19 });
  assert.throws(() => store.preview(draft.id), { status: 422 });
  store.addStock({ ...sheet, height: 502 });
  const preview = store.preview(draft.id);
  const expected = preview.plan.sheets.flatMap((s) => s.offcuts)
    .filter((r) => r.width >= 100 && r.height >= 100)
    .map((r) => [r.width, r.height]);
  assert.equal(expected.length, 1);
  const done = store.complete(draft.id, preview);
  assert.deepEqual(done.receipt.offcutsCreated.map((r) => [r.width, r.height]), expected);
});

test('sample setup is persistent and the follow-up order uses the remnant from the first', (t) => {
  const connect = workshop(t);
  const a = connect();
  const personal = a.createJob(job('Client project', panel('Panel', 100, 100)));
  const [personalStock] = a.addStock({ name: 'Rack D', material: 'Maple', thickness: 18, width: 850, height: 400 });
  const demo = a.ensureDemo();
  const initial = a.listStock();
  assert.equal(initial.length, 3);
  const b = connect();
  assert.deepEqual(b.ensureDemo(), demo);
  assert.deepEqual(b.listStock(), initial);
  assert.equal(b.listJobs().length, 3);
  assert.equal(b.getJob(demo.jobId).name, 'Entryway cabinet');
  assert.equal(b.getJob(demo.followUpJobId).name, 'Drawer divider');
  const signed = b.complete(demo.jobId, a.preview(demo.jobId));
  assert.equal(signed.receipt.plan.sheets.length, 2);
  const divider = a.preview(demo.followUpJobId);
  const [used] = divider.plan.sheets;
  assert.equal(used.kind, 'offcut');
  assert.ok(signed.receipt.offcutsCreated.some((item) => item.id === used.stockId));
  a.complete(demo.followUpJobId, divider);
  assert.deepEqual(b.getJob(demo.jobId).receipt, signed.receipt);
  assert.deepEqual(b.getJob(personal.id), personal);
  const finalStock = b.listStock();
  assert.deepEqual(finalStock.find((item) => item.id === personalStock.id), personalStock);
  assert.equal(finalStock.find((item) => item.id === used.stockId).usedByJobId, demo.followUpJobId);
  assert.deepEqual(connect().ensureDemo(), demo);
  assert.deepEqual(b.listStock(), finalStock);
});

test('validates orders, stock and quantities while allowing panels larger than the nominal sheet', (t) => {
  const store = workshop(t)();
  const fields = job('Cabinet', panel('Side', 700, 600));
  const shelf = { name: 'Stock', material: 'Birch', thickness: 18, width: 1000, height: 600 };
  for (const change of [{ quantity: 51 }, { quantity: 0 }, { width: -1 }, { height: 10001 },
    { thickness: 1.5 }, { thickness: 201 }, { material: ' ' }, { name: 'A\nB' }, { kind: 'used' }]) {
    assert.throws(() => store.addStock({ ...shelf, ...change }), { status: 400 });
  }
  assert.deepEqual(store.listStock(), []);
  for (const change of [{ name: '' }, { thickness: 0 }, { order: {} },
    { order: { ...fields.order, sheet: { width: 0, height: 600 } } }]) {
    assert.throws(() => store.createJob({ ...fields, ...change }), { status: 400 });
  }
  const draft = store.createJob({ ...fields, order: { ...fields.order, sheet: { width: 500, height: 500 } } });
  const added = store.addStock({ ...shelf, quantity: 2, kind: 'offcut' });
  assert.equal(new Set(added.map((item) => item.id)).size, 2);
  assert.equal(store.preview(draft.id).plan.sheets[0].kind, 'offcut');
  assert.throws(() => store.getJob(undefined), { status: 400 });
  assert.throws(() => store.getJob('missing'), { status: 404 });
  assert.throws(() => store.complete('missing', { token: 'abc' }), { status: 404 });
  assert.throws(() => store.complete(draft.id, {}), { status: 400 });
});
