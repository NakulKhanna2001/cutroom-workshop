import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkshopServer } from '../workshop/http.js';
import { WorkshopStore } from '../workshop/store.js';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'workshop-api-'));
  const store = new WorkshopStore(join(dir, 'test.sqlite'));
  const server = createWorkshopServer(store);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(done => server.close(done));
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  const url = 'http://127.0.0.1:' + server.address().port;
  async function api(path, method = 'GET', body) {
    const res = await fetch(url + path, {
      method, headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, value: await res.json() };
  }
  return { url, api };
}

test('two workshop jobs consume real stock and transfer a reusable offcut through HTTP', async t => {
  const { api } = await fixture(t);
  assert.deepEqual((await api('/api/jobs')).value, []);
  assert.deepEqual((await api('/api/stock')).value, []);
  const demo = await api('/api/demo', 'POST', {});
  assert.equal(demo.status, 200);
  const { jobId, followUpJobId } = demo.value;
  assert.deepEqual((await api('/api/demo', 'POST', {})).value, demo.value);
  assert.equal((await api('/api/jobs')).value.length, 2);
  const first = '/api/jobs/' + jobId;
  const second = '/api/jobs/' + followUpJobId;
  const preview = await api(first + '/preview', 'POST', {});
  assert.equal(preview.status, 200, JSON.stringify(preview.value));
  assert.equal(preview.value.plan.totals.fullSheets, 1);
  assert.equal(preview.value.plan.totals.offcutsUsed, 1);
  assert.equal((await api('/api/stock')).value.filter(x => x.status === 'used').length, 0);
  const complete = await api(first + '/complete', 'POST', { token: preview.value.token });
  assert.equal(complete.status, 200, JSON.stringify(complete.value));
  assert.equal(complete.value.status, 'completed');
  assert.ok(complete.value.receipt.offcutsCreated.length > 0);
  assert.ok(complete.value.receipt.offcutsCreated.every(item => item.width >= 100 && item.height >= 100));
  assert.equal((await api(first + '/complete', 'POST', { token: preview.value.token })).status, 200);
  const again = await api(second + '/preview', 'POST', {});
  assert.equal(again.status, 200);
  assert.equal(again.value.plan.totals.fullSheets, 0);
  const recovered = complete.value.receipt.offcutsCreated.find(item => item.id === again.value.plan.sheets[0].stockId);
  assert.ok(recovered);
  const secondReceipt = await api(second + '/complete', 'POST', { token: again.value.token });
  assert.equal(secondReceipt.value.status, 'completed');
  const source = (await api('/api/stock')).value.find(item => item.id === recovered.id);
  assert.equal(source.sourceJobId, jobId);
  assert.equal(source.usedByJobId, followUpJobId);
});

test('workshop API provides actionable errors and serves the workshop and calculator separately', async t => {
  const { url, api } = await fixture(t);
  assert.equal((await api('/api/jobs/no-such-job')).status, 404);
  const invalid = await api('/api/jobs', 'POST', {});
  assert.ok([400, 422].includes(invalid.status));
  assert.equal(typeof invalid.value.error, 'string');
  for (const [options, status] of [
    [{ method:'POST', headers:{'Content-Type':'application/json'}, body:'{}{' },400],
    [{ method:'POST', headers:{'Content-Type':'application/json'}, body:'x'.repeat(131073) },413],
    [{ method:'POST', headers:{'Content-Type':'text/plain'}, body:'{}' },415],
    [{ method:'POST', headers:{'Content-Type':'application/json', Origin:'https://different.example'}, body:'{}' },403],
    [{ method:'DELETE' },405],
  ]) {
    assert.equal((await fetch(url + '/api/stock',options)).status,status);
  }
  for (const path of ['/', '/planner', '/src/workshop-ui.js', '/src/workshop.css']) {
    assert.equal((await fetch(url + path)).status, 200, path);
  }
  assert.equal((await fetch(url + '/.workshop/workshop.sqlite')).status, 404);
  assert.equal((await fetch(url + '/src/workshop-planner.js/../../workshop/store.js')).status,404);
});

test('previewing an out-of-date browser form does not allocate stock for a different revision', async t => {
  const { api } = await fixture(t);
  const { jobId } = (await api('/api/demo', 'POST', {})).value;
  const path = '/api/jobs/' + jobId;
  const first = (await api(path)).value;
  const changed = await api(path, 'PUT', { ...first, name:'Revised cabinet' });
  assert.equal(changed.status, 200);
  const old = await api(path + '/preview', 'POST', { revision:first.revision });
  assert.equal(old.status,409);
  assert.equal((await api(path + '/preview', 'POST', { revision:changed.value.revision })).status,200);
  assert.ok((await api('/api/stock')).value.every(item => item.status === 'available'));
});
