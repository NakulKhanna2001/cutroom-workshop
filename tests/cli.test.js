import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
const example = name => fileURLToPath(new URL('../examples/' + name, import.meta.url));
const call = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8' });
function result(...args) {
  const run = call(...args);
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

test('bundled cabinet order round-trips completely through the command line', t => {
  const folder = mkdtempSync(join(tmpdir(), 'sheet-plan-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const jobFile = join(folder, 'cabinet order.json');
  const planFile = join(folder, 'cabinet plan.json');
  writeFileSync(jobFile, '\uFEFF' + JSON.stringify(result('example')));
  const plan = result('plan');
  assert.equal(plan.method, 'exact');
  assert.equal(plan.sheets.length, 1);
  writeFileSync(planFile, JSON.stringify(plan));
  const replay = result('verify', jobFile, planFile);
  assert.equal(replay.sheets[0].pieces.length, 6);
  const { sheetArea, partArea, kerfArea, offcutArea } = replay.totals;
  assert.equal(sheetArea, partArea + kerfArea + offcutArea);
});

test('compares a hand-authored, independently replayed two-sheet layout with the optimum', () => {
  const comparison = result('compare', example('shelves.json'), example('separate-sheets.json'));
  assert.equal(comparison.supplied.sheets, 2);
  assert.equal(comparison.planner.sheets, 1);
  assert.equal(comparison.sheetDifference, 1);
});

test('invalid jobs, invalid plans, and incorrect invocations fail without printing a result', () => {
  for (const args of [
    ['verify', example('shelves.json'), example('shelves.json')],
    ['plan', example('separate-sheets.json')], ['unknown']
  ]) {
    const run = call(...args);
    assert.notEqual(run.status, 0);
    assert.equal(run.stdout, '');
    assert.ok(run.stderr.trim().length > 0);
  }
});
