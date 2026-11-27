import { expandJob } from './model.js';
import { solve } from './solver.js';
import { verifyPlan } from './verify.js';

const MAX_DIMENSION = 10000;

function validDimension(value) {
  return Number.isInteger(value) && value >= 1 && value <= MAX_DIMENSION;
}

// The nominal sheet stays part of a saved order. Physical inventory supplies
// the rectangles for packing, which may be larger or smaller than that sheet.
export function expandWorkshopOrder(order) {
  if (!validDimension(order?.sheet?.width) || !validDimension(order?.sheet?.height)) {
    throw new Error('Nominal sheet dimensions must be whole numbers from 1 to 10000 mm.');
  }
  return expandJob({ ...order, sheet: { width: MAX_DIMENSION, height: MAX_DIMENSION } });
}

function materialKey(material) {
  return typeof material === 'string' ? material.trim().toLowerCase() : '';
}

function matchingStock(job, stock) {
  const material = materialKey(job.material);
  if (!material || !Number.isInteger(job.thickness) || job.thickness <= 0) {
    throw new Error('The job needs a material and a positive whole-number thickness.');
  }
  if (!Array.isArray(stock)) throw new Error('Stock must be an array of physical items.');
  const seen = new Set();
  const matching = [];
  for (const item of stock) {
    if (item?.status !== 'available' || item.thickness !== job.thickness ||
        materialKey(item.material) !== material) continue;
    if (typeof item.id !== 'string' || !item.id.trim() || seen.has(item.id)) {
      throw new Error('Every available stock item must have a unique physical ID.');
    }
    if (typeof item.name !== 'string' || !item.name.trim() ||
        !['sheet', 'offcut'].includes(item.kind) ||
        !validDimension(item.width) || !validDimension(item.height)) {
      throw new Error('Each stock item needs a name, type and dimensions from 1 to 10000 mm.');
    }
    seen.add(item.id);
    matching.push(item);
  }
  return matching;
}

function area(rect) {
  return rect.width * rect.height;
}

function fits(part, sheet) {
  return (part.width <= sheet.width && part.height <= sheet.height) ||
    (part.canRotate && part.height <= sheet.width && part.width <= sheet.height);
}

// The existing guillotine solver builds both exact and heuristic cut trees.
// Accept a group only when the resulting tree uses exactly one physical item.
function oneSheet(sheet, parts, kerf) {
  let paddedArea = 0;
  for (const part of parts) paddedArea += (part.width + kerf) * (part.height + kerf);
  if (paddedArea > (sheet.width + kerf) * (sheet.height + kerf)) return null;
  const plan = solve({ sheet, kerf, parts });
  return plan.sheets.length === 1 ? plan.sheets[0] : null;
}

function better(a, b) {
  if (!b) return true;
  if (a.fullSheets !== b.fullSheets) return a.fullSheets < b.fullSheets;
  if (a.sheetArea !== b.sheetArea) return a.sheetArea < b.sheetArea;
  return a.itemCount < b.itemCount;
}

const emptyCost = { fullSheets: 0, sheetArea: 0, itemCount: 0 };

function addStock(cost, item) {
  return {
    fullSheets: cost.fullSheets + Number(item.kind === 'sheet'),
    sheetArea: cost.sheetArea + area(item),
    itemCount: cost.itemCount + 1,
  };
}

function assignExact(parts, stock, kerf) {
  const full = (1 << parts.length) - 1;
  const groups = Array.from({ length: full + 1 }, (_, mask) =>
    parts.filter((_, index) => mask & (1 << index)));
  const shapes = new Map();
  let states = new Array(full + 1);
  states[0] = emptyCost;

  // After each item, states[mask] is the cheapest way to make exactly
  // those parts using the processed prefix of the physical inventory.
  for (const item of stock) {
    const shape = `${item.width}x${item.height}`;
    if (!shapes.has(shape)) shapes.set(shape, new Map());
    const trees = shapes.get(shape);
    const fitMask = parts.reduce((mask, part, i) => fits(part, item) ? mask | (1 << i) : mask, 0);
    const next = states.slice(); // Leaving this stock item unused is always an option.
    for (let placed = 0; placed < full; placed++) {
      const previous = states[placed];
      if (!previous) continue;
      const cost = addStock(previous, item);
      const remaining = fitMask & ~placed;
      for (let group = remaining; group; group = (group - 1) & remaining) {
        const target = placed | group;
        if (!better(cost, next[target])) continue;
        if (!trees.has(group)) trees.set(group, oneSheet(item, groups[group], kerf));
        const tree = trees.get(group);
        if (tree) next[target] = { ...cost, previous, item, parts: groups[group], tree };
      }
    }
    states = next;
  }
  if (!states[full]) return null;
  const selected = [];
  for (let state = states[full]; state.previous; state = state.previous) selected.push(state);
  return selected.reverse();
}

function packInOrder(parts, stock, kerf) {
  const selected = [];
  const used = new Set();
  for (const part of parts) {
    // Repack a sheet with its proposed new member. This permits earlier cuts
    // to move when the extra part makes a different cut sequence worthwhile.
    const candidates = selected
      .filter(group => group.spare >= area(part) && fits(part, group.item))
      .sort((a, b) => a.spare - b.spare);
    let placed = false;
    for (const group of candidates) {
      const proposed = [...group.parts, part];
      const tree = oneSheet(group.item, proposed, kerf);
      if (tree) {
        group.parts = proposed;
        group.tree = tree;
        group.spare -= area(part);
        placed = true;
        break;
      }
    }
    if (placed) continue;
    const item = stock.find(candidate => !used.has(candidate.id) && fits(part, candidate));
    if (!item) return null;
    used.add(item.id);
    selected.push({ item, parts: [part], tree: oneSheet(item, [part], kerf), spare: area(item) - area(part) });
  }
  return selected;
}

function distinctOrders(first, second) {
  return first.every((entry, i) => entry === second[i]) ? [first] : [first, second];
}

function assignHeuristic(parts, stock, kerf) {
  // Count compatible physical items once per panel shape. This gives panels
  // with a single possible home first choice, even in a large stock catalog.
  const byShape = new Map();
  const options = new Map();
  for (const part of parts) {
    const shape = `${part.width}x${part.height}/${part.canRotate}`;
    if (!byShape.has(shape)) {
      byShape.set(shape, stock.reduce((count, item) => count + Number(fits(part, item)), 0));
    }
    if (byShape.get(shape) === 0) return null;
    options.set(part, byShape.get(shape));
  }
  const byArea = (a, b) => area(b) - area(a) || Math.max(b.width, b.height) - Math.max(a.width, a.height);
  const pieceOrders = distinctOrders(
    [...parts].sort((a, b) => options.get(a) - options.get(b) || byArea(a, b)),
    [...parts].sort(byArea),
  );
  const offcutsFirst = (a, b) => Number(a.kind === 'sheet') - Number(b.kind === 'sheet');
  const stockOrders = distinctOrders(
    [...stock].sort((a, b) => offcutsFirst(a, b) || area(a) - area(b)),
    [...stock].sort((a, b) => offcutsFirst(a, b) || area(b) - area(a)),
  );
  let best = null;
  let bestCost;
  for (const order of pieceOrders) {
    for (const inventory of stockOrders) {
      const selected = packInOrder(order, inventory, kerf);
      if (!selected) continue;
      const cost = selected.reduce((sum, group) => addStock(sum, group.item), emptyCost);
      if (better(cost, bestCost)) {
        best = selected;
        bestCost = cost;
      }
    }
  }
  return best;
}

function verifySelection(selected, pieces, kerf, method) {
  const totals = {
    sheetArea: 0, partArea: 0, kerfArea: 0, offcutArea: 0, cutCount: 0,
    utilization: 0, fullSheets: 0, offcutsUsed: 0,
  };
  const placed = new Set();
  const sheets = selected.map(({ item, parts, tree }, index) => {
    const replay = verifyPlan({ sheet: item, kerf, parts }, { method, lowerBound: 1, sheets: [tree] });
    const geometry = replay.sheets[0];
    const withPath = rect => ({ ...rect, path: `S${index + 1}${rect.path.slice(2)}` });
    const sheet = {
      stockId: item.id, name: item.name, kind: item.kind, width: item.width, height: item.height,
      pieces: geometry.pieces.map(rect => {
        if (placed.has(rect.id)) throw new Error('The plan allocated a panel instance twice.');
        placed.add(rect.id);
        const original = pieces[Number(rect.id) - 1];
        return { ...withPath(rect), id: original.id, instance: original.instance };
      }),
      offcuts: geometry.offcuts.map(withPath),
      cuts: geometry.cuts.map(cut => ({ ...withPath(cut), number: totals.cutCount + cut.number })),
    };
    for (const key of ['sheetArea', 'partArea', 'kerfArea', 'offcutArea', 'cutCount']) {
      totals[key] += replay.totals[key];
    }
    if (item.kind === 'sheet') totals.fullSheets++;
    else totals.offcutsUsed++;
    return sheet;
  });
  if (placed.size !== pieces.length) throw new Error('The plan is missing requested panel instances.');
  totals.utilization = totals.partArea / totals.sheetArea;
  return { method, sheets, totals };
}

/** Plan a single-material order against individual available inventory items. */
export function planInventory(job, stock) {
  const pieces = expandWorkshopOrder(job?.order);
  const matching = matchingStock(job, stock);
  // Unique internal row IDs keep original instance numbers intact when a
  // quantity is split across several independently replayed cut trees.
  const parts = pieces.map((piece, i) => ({
    id: String(i + 1), width: piece.width, height: piece.height, quantity: 1, canRotate: piece.canRotate,
  }));
  const method = parts.length <= 7 && matching.length <= 12 ? 'exact' : 'heuristic';
  const selected = method === 'exact' ? assignExact(parts, matching, job.order.kerf) :
    assignHeuristic(parts, matching, job.order.kerf);
  if (!selected) {
    const detail = method === 'exact' ? 'The available matching stock cannot fit the order.' :
      'The heuristic could not fit the order into the available matching stock.';
    const error = new Error(detail);
    error.status = 422;
    throw error;
  }
  return verifySelection(selected, pieces, job.order.kerf, method);
}
