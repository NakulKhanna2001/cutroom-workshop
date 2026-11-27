import assert from 'node:assert/strict';
import test from 'node:test';
import { expandWorkshopOrder, planInventory } from '../src/workshop-planner.js';

function panel(id, width, height, quantity = 1, canRotate = false) {
  return { id, width, height, quantity, canRotate };
}

function job(parts, kerf = 0) {
  return { material: 'Birch', thickness: 18, order: { sheet: { width: 20, height: 20 }, parts, kerf } };
}

function item(id, width, height, kind = 'sheet') {
  return { id, name: 'Stock ' + id, kind, width, height, status: 'available', material: 'Birch', thickness: 18 };
}

function costs(plan) {
  return [plan.totals.fullSheets, plan.totals.sheetArea, plan.sheets.length];
}

// Independently reconstruct each cut's two child rectangles using just
// the public cut list, following sheet-specific paths and global cut numbers.
function checkReplay(plan, input, stock) {
  const byPiece = new Map(input.order.parts.map(part => [part.id, part]));
  const instances = new Set();
  const used = new Set();
  let number = 0;
  let partArea = 0;
  let kerfArea = 0;
  let offcutArea = 0;
  let sheetArea = 0;
  for (const [i, sheet] of plan.sheets.entries()) {
    const physical = stock.find(entry => entry.id === sheet.stockId);
    assert.ok(physical);
    assert.ok(!used.has(physical.id));
    used.add(physical.id);
    assert.deepEqual([sheet.width, sheet.height, sheet.kind, sheet.name],
      [physical.width, physical.height, physical.kind, physical.name]);
    sheetArea += sheet.width * sheet.height;
    const nodes = new Map([...sheet.cuts, ...sheet.offcuts, ...sheet.pieces].map(rect => [rect.path, rect]));
    assert.equal(nodes.size, sheet.cuts.length + sheet.offcuts.length + sheet.pieces.length);
    function replay(path, x, y, width, height) {
      const rect = nodes.get(path);
      assert.ok(rect, path);
      nodes.delete(path);
      assert.deepEqual([rect.x, rect.y, rect.width, rect.height], [x, y, width, height], path);
      if ('number' in rect) {
        assert.equal(rect.number, ++number);
        assert.ok(['x', 'y'].includes(rect.axis));
        const alongX = rect.axis === 'x';
        const span = alongX ? width : height;
        assert.ok(rect.at > 0 && rect.at < span);
        const blade = Math.min(input.order.kerf, span - rect.at);
        assert.equal(rect.kerfUsed, blade);
        kerfArea += blade * (alongX ? height : width);
        replay(path + '.A', x, y, alongX ? rect.at : width, alongX ? height : rect.at);
        const rest = span - rect.at - blade;
        if (rest > 0) {
          replay(path + '.B', alongX ? x + rect.at + blade : x, alongX ? y : y + rect.at + blade,
            alongX ? rest : width, alongX ? height : rest);
        }
      } else if ('id' in rect) {
        const part = byPiece.get(rect.id);
        assert.ok(part);
        assert.ok(!rect.rotated || part.canRotate);
        assert.deepEqual([width, height], rect.rotated ? [part.height, part.width] : [part.width, part.height]);
        assert.ok(Number.isInteger(rect.instance) && rect.instance >= 1 && rect.instance <= part.quantity);
        const key = JSON.stringify([rect.id, rect.instance]);
        assert.ok(!instances.has(key), 'duplicate ' + key);
        instances.add(key);
        partArea += width * height;
      } else {
        offcutArea += width * height;
      }
    }
    replay('S' + (i + 1), 0, 0, sheet.width, sheet.height);
    assert.equal(nodes.size, 0);
  }
  assert.equal(instances.size, input.order.parts.reduce((sum, p) => sum + p.quantity, 0));
  assert.equal(partArea + kerfArea + offcutArea, sheetArea);
  const fullSheets = plan.sheets.filter(sheet => sheet.kind === 'sheet').length;
  assert.deepEqual(plan.totals, {
    partArea, kerfArea, offcutArea, sheetArea, cutCount: number, utilization: partArea / sheetArea,
    fullSheets, offcutsUsed: plan.sheets.length - fullSheets,
  });
}

test('minimizes factory sheets, then stock area, then physical items', () => {
  const two = job([panel('Panel', 3, 2, 2)]);
  const factory = item('factory', 6, 2);
  const small = [item('r1', 3, 2, 'offcut'), item('r2', 3, 2, 'offcut')];
  const large = item('large', 7, 2, 'offcut');
  assert.deepEqual(costs(planInventory(two, [factory, large])), [0, 14, 1]);
  assert.deepEqual(costs(planInventory(two, [factory, large, ...small])), [0, 12, 2]);
  const equalArea = item('equal', 6, 2, 'offcut');
  assert.deepEqual(costs(planInventory(two, [factory, ...small, equalArea])), [0, 12, 1]);
  assert.deepEqual(costs(planInventory(two, [item('wide', 8, 2), factory])), [1, 12, 1]);
});

test('matches material and thickness, allows only available items and keeps physical grain', () => {
  const input = job([panel('Veneer', 9, 4)]);
  const suitable = item('right', 9, 4, 'offcut');
  const others = [
    { ...suitable, id: 'oak', material: 'Oak' },
    { ...suitable, id: 'thin', thickness: 17 },
    { ...suitable, id: 'spent', status: 'used' },
    item('across-grain', 4, 9, 'offcut'),
  ];
  assert.throws(() => planInventory(input, others), { status: 422 });
  const catalog = [...others, { ...suitable, material: '  birCH  ' }];
  const matched = planInventory(input, catalog);
  assert.equal(matched.sheets[0].stockId, 'right');
  assert.equal(matched.sheets[0].pieces[0].rotated, false);
  input.order.parts[0].canRotate = true;
  const turned = planInventory(input, others);
  assert.equal(turned.sheets[0].stockId, 'across-grain');
  assert.equal(turned.sheets[0].pieces[0].rotated, true);
  checkReplay(turned, input, others);
});

test('each physical sheet has its own axis, path prefix and globally identified original instances', () => {
  const input = job([panel('A #2 / "left"', 9, 8, 3), panel('1', 2, 15)], 3);
  const catalog = [item('narrow', 4, 17), item('a', 11, 9), item('b', 10, 11), item('c', 12, 12, 'offcut')];
  const plan = planInventory(input, catalog);
  assert.equal(plan.method, 'exact');
  assert.equal(plan.sheets.length, 4);
  checkReplay(plan, input, catalog);
  assert.ok(plan.sheets.some(sheet => sheet.cuts.some(cut => cut.kerfUsed < 3)));
  assert.throws(() => planInventory(input, catalog.slice(0, 3)), { status: 422 });
  assert.throws(() => planInventory(input, []), { status: 422 });
});

test('stock can exceed the saved nominal sheet, and a later job can use the measured offcut', () => {
  const first = job([panel('Face', 21, 10)], 2);
  const sheet = item('new', 33, 10);
  const issued = planInventory(first, [sheet]);
  checkReplay(issued, first, [sheet]);
  const [remainder] = issued.sheets[0].offcuts;
  assert.deepEqual([remainder.width, remainder.height], [10, 10]);
  const available = [item('recovered', remainder.width, remainder.height, 'offcut'), { ...sheet, status: 'used' }];
  const second = job([panel('Spacer', 10, 10)]);
  const reuse = planInventory(second, available);
  assert.equal(reuse.sheets[0].stockId, 'recovered');
  assert.deepEqual(costs(reuse), [0, 100, 1]);
  checkReplay(reuse, second, available);
  assert.throws(() => expandWorkshopOrder({ ...first.order, sheet: { width: 0, height: 10 } }));
});

test('larger inventories and jobs use deterministic, finite stock with all 60 part identities', () => {
  const catalog = Array.from({ length: 13 }, (_, i) => item(String(i), 21, 22, i < 8 ? 'offcut' : 'sheet'));
  const small = job([panel('Hinge block', 10, 10)]);
  assert.equal(planInventory(small, catalog).method, 'heuristic');
  const large = job([panel('Rail', 10, 2, 60)], 1);
  const plan = planInventory(large, catalog);
  assert.equal(plan.method, 'heuristic');
  assert.deepEqual(plan, planInventory(large, catalog));
  checkReplay(plan, large, catalog);
  assert.throws(() => planInventory(large, [catalog[0]]), { status: 422 });
  assert.throws(() => planInventory(small, [catalog[0], catalog[0]]), /unique physical ID/);
  assert.throws(() => planInventory(job([panel('Rail', 1, 1, 61)]), catalog));
});

// Independent small-grid oracle. Assign each panel to every physical item,
// then try every integer blade position on both axes and every division of
// the assigned parts between its two children, including pure edge trims.
function exhaustiveCost(input, stock) {
  const parts = input.order.parts.flatMap(part => Array(part.quantity).fill(part));
  const memo = new Map();
  function fitsRectangle(mask, width, height) {
    if (!mask) return true;
    if (!width || !height) return false;
    const key = [mask, width, height].join('/');
    if (memo.has(key)) return memo.get(key);
    function search() {
      if ((mask & (mask - 1)) === 0) {
        const p = parts[Math.log2(mask)];
        return (p.width <= width && p.height <= height) || (p.canRotate && p.height <= width && p.width <= height);
      }
      for (const alongX of [true, false]) {
        const span = alongX ? width : height;
        for (let at = 1; at < span; at++) {
          const rest = Math.max(0, span - at - input.order.kerf);
          let group = mask;
          for (;;) {
            if (fitsRectangle(group, alongX ? at : width, alongX ? height : at) &&
                fitsRectangle(mask ^ group, alongX ? rest : width, alongX ? height : rest)) return true;
            if (group === 0) break;
            group = (group - 1) & mask;
          }
        }
      }
      return false;
    }
    const result = search();
    memo.set(key, result);
    return result;
  }
  const assignments = stock.map(() => 0);
  let best;
  function place(index) {
    if (index < parts.length) {
      const bit = 1 << index;
      for (let i = 0; i < stock.length; i++) {
        assignments[i] |= bit;
        place(index + 1);
        assignments[i] ^= bit;
      }
      return;
    }
    if (!stock.every((s, i) => fitsRectangle(assignments[i], s.width, s.height))) return;
    const used = stock.filter((_, i) => assignments[i]);
    const c = [used.filter(s => s.kind === 'sheet').length, used.reduce((a, s) => a + s.width * s.height, 0), used.length];
    const firstDifference = best ? c.findIndex((n, i) => n !== best[i]) : -1;
    if (!best || (firstDifference >= 0 && c[firstDifference] < best[firstDifference])) best = c;
  }
  place(0);
  return best;
}

test('finite-stock exact costs agree with independent exhaustive assignment and integer cuts', () => {
  let seed = 58304;
  function random(n) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * n);
  }
  let feasible = 0;
  for (let trial = 0; trial < 120; trial++) {
    const input = job(Array.from({ length: 1 + random(4) }, (_, i) =>
      panel(String(i), 1 + random(5), 1 + random(5), 1, Boolean(random(2)))), random(3));
    const stock = Array.from({ length: 1 + random(4) }, (_, i) =>
      item('S' + i, 2 + random(5), 2 + random(5), random(2) ? 'sheet' : 'offcut'));
    const expected = exhaustiveCost(input, stock);
    if (expected) {
      const actual = planInventory(input, stock);
      assert.equal(actual.method, 'exact');
      assert.deepEqual(costs(actual), expected, JSON.stringify({ input, stock }));
      checkReplay(actual, input, stock);
      feasible++;
    } else {
      assert.throws(() => planInventory(input, stock), { status: 422 });
    }
  }
  assert.ok(feasible > 20 && feasible < 100);
});

test('the exact search includes seven individual pieces and twelve matching physical items', () => {
  const input = job([panel('A', 3, 2, 3), panel('B', 2, 2, 2), panel('C', 2, 3, 2, true)], 1);
  const usable = [item('new', 8, 7), item('tall', 4, 8, 'offcut'), item('wide', 8, 4, 'offcut')];
  const tiny = Array.from({ length: 9 }, (_, i) => item('scrap-' + i, 1, 1, 'offcut'));
  const catalog = [...usable, ...tiny];
  const actual = planInventory(input, catalog);
  assert.equal(actual.method, 'exact');
  assert.deepEqual(costs(actual), exhaustiveCost(input, usable));
  checkReplay(actual, input, catalog);
});
