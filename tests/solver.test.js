import assert from 'node:assert/strict';
import test from 'node:test';
import { solve } from '../src/solver.js';

function job(width, height, kerf, rows) {
  const parts = rows.map(([w, h, quantity = 1, canRotate = false], i) => ({
    id: String.fromCharCode(65 + i), width: w, height: h, quantity, canRotate,
  }));
  return { sheet: { width, height }, kerf, parts };
}

// Follow each full-span cut through the original stock. Require each part
// to occupy its entire leaf and each instance to appear exactly once.
function checkPlan(input, plan) {
  const remaining = new Set(input.parts.flatMap(part =>
    Array.from({ length: part.quantity }, (_, i) => JSON.stringify([part.id, i + 1]))));
  function visit(node, w, h) {
    assert.ok(w > 0 && h > 0);
    if (node.kind === 'offcut') return;
    if (node.kind === 'part') {
      assert.ok(remaining.delete(JSON.stringify([node.id, node.instance])));
      const part = input.parts.find(part => part.id === node.id);
      assert.equal(typeof node.rotated, 'boolean');
      assert.ok(!node.rotated || part.canRotate);
      assert.deepEqual([w, h], node.rotated ? [part.height, part.width] : [part.width, part.height]);
      return;
    }
    assert.equal(node.kind, 'cut');
    assert.ok(['x', 'y'].includes(node.axis));
    const x = node.axis === 'x';
    const span = x ? w : h;
    assert.ok(Number.isInteger(node.at) && node.at > 0 && node.at < span);
    const farSpan = Math.max(0, span - node.at - input.kerf);
    visit(node.first, x ? node.at : w, x ? h : node.at);
    if (farSpan > 0) visit(node.second, x ? farSpan : w, x ? h : farSpan);
    else assert.equal(node.second, null);
  }
  for (const sheet of plan.sheets) visit(sheet, input.sheet.width, input.sheet.height);
  assert.equal(remaining.size, 0);
  assert.ok(Number.isInteger(plan.lowerBound) && plan.lowerBound >= 1 && plan.lowerBound <= plan.sheets.length);
}

// Tiny oracle. Enumerate every integer cut through the current stock and
// every assignment of pieces to its children, including cuts that trim waste.
// A breadth-first search then assigns the feasible groups to stock sheets.
function bruteMinimum(input) {
  const pieces = input.parts.flatMap(part => Array(part.quantity).fill(part));
  const full = (1 << pieces.length) - 1;
  const memo = new Map();
  function fits(mask, w, h) {
    if (mask === 0) return true;
    if (w <= 0 || h <= 0) return false;
    const key = [mask, w, h].join(',');
    if (memo.has(key)) return memo.get(key);
    if ((mask & (mask - 1)) === 0) {
      const p = pieces[Math.log2(mask)];
      if ((p.width === w && p.height === h) || (p.canRotate && p.height === w && p.width === h)) {
        memo.set(key, true);
        return true;
      }
    }
    for (const vertical of [true, false]) {
      const span = vertical ? w : h;
      for (let at = 1; at < span; at++) {
        const rest = Math.max(0, span - at - input.kerf);
        let left = mask;
        for (;;) {
          if (fits(left, vertical ? at : w, vertical ? h : at) &&
              fits(mask ^ left, vertical ? rest : w, vertical ? h : rest)) {
            memo.set(key, true);
            return true;
          }
          if (left === 0) break;
          left = (left - 1) & mask;
        }
      }
    }
    memo.set(key, false);
    return false;
  }
  const feasible = [];
  for (let mask = 1; mask <= full; mask++) {
    if (fits(mask, input.sheet.width, input.sheet.height)) feasible.push(mask);
  }
  let reached = new Set([0]);
  for (let count = 1; count <= pieces.length; count++) {
    const next = new Set();
    for (const used of reached) {
      for (const group of feasible) {
        if (used & group) continue;
        if ((used | group) === full) return count;
        next.add(used | group);
      }
    }
    reached = next;
  }
  throw new Error('Oracle found a piece that cannot fit any sheet');
}

test('kerf applies between parts and may overhang when trimming the last edge', () => {
  const fixtures = [
    [job(10, 5, 1, [[5, 5, 2]]), 2],
    [job(10, 5, 0, [[5, 5, 2]]), 1],
    [job(11, 5, 1, [[5, 5, 2]]), 1],
    [job(5, 3, 3, [[4, 2]]), 1],
    [job(5, 3, 100, [[5, 3]]), 1],
  ];
  for (const [input, expected] of fixtures) {
    const plan = solve(input);
    assert.equal(plan.method, 'exact');
    assert.equal(plan.lowerBound, expected);
    assert.equal(plan.sheets.length, expected);
    checkPlan(input, plan);
  }
});

test('exact solver combines perpendicular cuts, rotation and identical part instances', () => {
  const input = job(8, 6, 0, [[6, 2, 1, true], [3, 2, 6]]);
  const plan = solve(input);
  assert.equal(plan.method, 'exact');
  assert.equal(plan.sheets.length, 1);
  checkPlan(input, plan);
});

test('exact sheet count agrees with exhaustive coordinate and assignment search', () => {
  let seed = 743813;
  function random(limit) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * limit);
  }
  for (let trial = 0; trial < 120; trial++) {
    const width = 3 + random(5);
    const height = 3 + random(5);
    const rows = Array.from({ length: 1 + random(5) }, () =>
      [1 + random(width), 1 + random(height), 1, Boolean(random(2))]);
    const input = job(width, height, random(4), rows);
    const expected = bruteMinimum(input);
    const plan = solve(input);
    assert.equal(plan.sheets.length, expected, JSON.stringify(input));
    assert.equal(plan.lowerBound, expected);
    checkPlan(input, plan);
  }
});

test('six- and seven-piece multi-sheet jobs agree with the coordinate oracle', () => {
  for (const input of [
    job(4, 3, 0, [[3, 2, 2, true], [2, 1, 3], [1, 3, 1]]),
    job(4, 4, 1, [[1, 3, 3, true], [2, 2, 2], [3, 1, 2]]),
    job(3, 4, 2, [[1, 4, 2], [2, 2, 3, true], [1, 3, 2, true]]),
  ]) {
    const minimum = bruteMinimum(input);
    const plan = solve(input);
    assert.equal(plan.lowerBound, minimum);
    assert.equal(plan.sheets.length, minimum);
    checkPlan(input, plan);
  }
});

test('heuristic handles the 60-piece limit deterministically with locked and rotatable parts', () => {
  const input = job(97, 71, 3, [
    [8, 44, 10, true], [32, 15, 10], [29, 12, 10, true],
    [35, 9, 10], [8, 7, 10, true], [19, 20, 10, true],
  ]);
  const plan = solve(input);
  assert.equal(plan.method, 'heuristic');
  assert.deepEqual(plan, solve(input));
  assert.ok(plan.sheets.length <= 6);
  checkPlan(input, plan);
});

test('incompatible large parts yield a certified lower bound in heuristic mode', () => {
  const input = job(100, 100, 1, [[50, 50, 8, true]]);
  const plan = solve(input);
  assert.equal(plan.method, 'heuristic');
  assert.equal(plan.lowerBound, 8);
  assert.equal(plan.sheets.length, 8);
  checkPlan(input, plan);
});

test('the heuristic lower bound stays below an independently feasible optimum', () => {
  for (const input of [
    job(4, 3, 1, [[2, 1, 4, true], [1, 2, 4]]),
    job(3, 4, 0, [[3, 2, 3, true], [1, 4, 2], [2, 1, 3]]),
    job(4, 4, 2, [[3, 1, 2, true], [2, 2, 3], [1, 2, 3, true]]),
  ]) {
    const optimum = bruteMinimum(input);
    const plan = solve(input);
    assert.equal(plan.method, 'heuristic');
    assert.ok(plan.lowerBound <= optimum && optimum <= plan.sheets.length);
    checkPlan(input, plan);
  }
});

test('solve rejects a locked orientation which cannot fit a sheet', () => {
  assert.throws(() => solve(job(5, 10, 1, [[8, 4]])));
  checkPlan(job(5, 10, 1, [[8, 4, 1, true]]), solve(job(5, 10, 1, [[8, 4, 1, true]])));
});
