import { expandJob } from './model.js';

function orientations(piece, sheet) {
  const options = [];
  if (piece.width <= sheet.width && piece.height <= sheet.height) {
    options.push({ piece, width: piece.width, height: piece.height, rotated: false });
  }
  if (piece.canRotate && piece.width !== piece.height &&
      piece.height <= sheet.width && piece.width <= sheet.height) {
    options.push({ piece, width: piece.height, height: piece.width, rotated: true });
  }
  return options;
}

function partLeaf(box) {
  return { kind: 'part', id: box.piece.id, instance: box.piece.instance, rotated: box.rotated };
}

function cut(axis, at, first, second) {
  return { kind: 'cut', axis, at, first, second };
}

// Isolate a rectangle in the top left corner of this stock. When a final
// margin is at most one kerf thick, cutting it leaves no positive offcut.
function trim(stock, box, kerf, content, xFirst, free) {
  function offcut(width, height) {
    if (width <= 0 || height <= 0) return null;
    const node = { kind: 'offcut' };
    if (free) free.push({ width, height, node });
    return node;
  }
  const right = stock.width - box.width;
  const bottom = stock.height - box.height;
  if (xFirst) {
    if (bottom > 0) content = cut('y', box.height, content, offcut(box.width, bottom - kerf));
    if (right > 0) content = cut('x', box.width, content, offcut(right - kerf, stock.height));
  } else {
    if (right > 0) content = cut('x', box.width, content, offcut(right - kerf, box.height));
    if (bottom > 0) content = cut('y', box.height, content, offcut(stock.width, bottom - kerf));
  }
  return content;
}

function preserveLargestOffcut(stock, box, kerf) {
  const rightArea = Math.max(0, stock.width - box.width - kerf) * stock.height;
  const bottomArea = Math.max(0, stock.height - box.height - kerf) * stock.width;
  return rightArea >= bottomArea;
}

function buildTree(box, stock, kerf) {
  let content;
  if (box.piece) {
    content = partLeaf(box);
  } else if (box.axis === 'x') {
    content = cut('x', box.first.width,
      buildTree(box.first, { width: box.first.width, height: box.height }, kerf),
      buildTree(box.second, { width: box.second.width, height: box.height }, kerf));
  } else {
    content = cut('y', box.first.height,
      buildTree(box.first, { width: box.width, height: box.first.height }, kerf),
      buildTree(box.second, { width: box.width, height: box.second.height }, kerf));
  }
  return trim(stock, box, kerf, content, preserveLargestOffcut(stock, box, kerf));
}

// Every cut separating two nonempty groups places their tight bounding
// boxes side by side or one above the other, with a full kerf in between.
// Dropping pure-waste children only shrinks a box. Both combine operations
// are monotone in both dimensions, so dominated boxes can be discarded.
function frontier(mask, boxes, sheet, kerf) {
  const byWidth = new Map();
  function consider(axis, width, height, first, second) {
    if (width > sheet.width || height > sheet.height) return;
    const previous = byWidth.get(width);
    if (!previous || height < previous.height) {
      byWidth.set(width, { axis, width, height, first, second });
    }
  }
  const anchor = mask & -mask;
  for (let left = (mask - 1) & mask; left > 0; left = (left - 1) & mask) {
    if (!(left & anchor)) continue; // Mirrored group orders have identical dimensions.
    for (const a of boxes[left]) {
      for (const b of boxes[mask ^ left]) {
        consider('x', a.width + kerf + b.width, Math.max(a.height, b.height), a, b);
        consider('y', Math.max(a.width, b.width), a.height + kerf + b.height, a, b);
      }
    }
  }
  const result = [];
  let minHeight = Infinity;
  for (const box of [...byWidth.values()].sort((a, b) => a.width - b.width)) {
    if (box.height < minHeight) {
      result.push(box);
      minHeight = box.height;
    }
  }
  return result;
}

function solveExact(options, sheet, kerf) {
  const full = (1 << options.length) - 1;
  const boxes = [[]];
  const counts = [0];
  const choice = [0];
  for (let mask = 1; mask <= full; mask++) {
    const anchor = mask & -mask;
    boxes[mask] = mask === anchor ? options[Math.log2(mask)] : frontier(mask, boxes, sheet, kerf);
    if (boxes[mask].length > 0) {
      counts[mask] = 1;
      choice[mask] = mask;
      continue;
    }
    counts[mask] = Infinity;
    for (let group = (mask - 1) & mask; group > 0; group = (group - 1) & mask) {
      if (!(group & anchor) || !boxes[group].length) continue;
      const count = 1 + counts[mask ^ group];
      if (count < counts[mask]) {
        counts[mask] = count;
        choice[mask] = group;
      }
    }
  }
  const sheets = [];
  for (let rest = full; rest; rest ^= choice[rest]) {
    const fitting = boxes[choice[rest]];
    const compact = fitting.reduce((a, b) => a.width * a.height <= b.width * b.height ? a : b);
    sheets.push(buildTree(compact, sheet, kerf));
  }
  return { method: 'exact', lowerBound: counts[full], sheets };
}

function sheetLowerBound(options, sheet, kerf) {
  // Giving every part and sheet an extra kerf on the right and bottom
  // preserves non-overlap: every pair already has a separating cut. This
  // yields a second area bound valid even for blade-overhang edge trims.
  let area = 0;
  let paddedArea = 0;
  for (const [part] of options) {
    area += part.width * part.height;
    paddedArea += (part.width + kerf) * (part.height + kerf);
  }
  const areaBound = Math.ceil(Math.max(area / (sheet.width * sheet.height),
    paddedArea / ((sheet.width + kerf) * (sheet.height + kerf))));

  // A set of pairwise incompatible pieces needs one sheet per member. A
  // greedy clique gives a valid bound without requiring a maximum clique.
  const incompatible = options.map(() => new Set());
  for (let i = 0; i < options.length; i++) {
    for (let j = 0; j < i; j++) {
      const share = options[i].some(a => options[j].some(b =>
        a.width + b.width + kerf <= sheet.width || a.height + b.height + kerf <= sheet.height));
      if (!share) {
        incompatible[i].add(j);
        incompatible[j].add(i);
      }
    }
  }
  const indices = options.map((_, i) => i).sort((a, b) => incompatible[b].size - incompatible[a].size);
  let bound = areaBound;
  for (const first of indices) {
    if (incompatible[first].size + 1 <= bound) break;
    const clique = [first];
    for (const candidate of indices) {
      if (clique.every(member => incompatible[member].has(candidate))) clique.push(candidate);
    }
    bound = Math.max(bound, clique.length);
  }
  return bound;
}

const priorities = [
  p => p.width * p.height,
  p => Math.max(p.width, p.height),
  p => Math.min(p.width, p.height),
  p => p.width,
  p => p.height,
];

// Pack into actual offcuts. Each insertion replaces a known free leaf with
// a part and up to two guillotine cuts. All existing sheet trees stay valid.
function greedyPack(order, sheet, kerf, bestShortSide, keepLargeOffcut) {
  const sheets = [];
  const free = [];
  let cutCount = 0;
  for (const options of order) {
    let selected = -1;
    let chosen;
    let score = Infinity;
    let tie = Infinity;
    function consider(space, index) {
      for (const box of options) {
        const dx = space.width - box.width;
        const dy = space.height - box.height;
        if (dx < 0 || dy < 0) continue;
        const spareArea = space.width * space.height - box.width * box.height;
        const shortSide = Math.min(dx, dy);
        const primary = bestShortSide ? shortSide : spareArea;
        const secondary = bestShortSide ? spareArea : shortSide;
        if (primary < score || (primary === score && secondary < tie)) {
          selected = index;
          chosen = box;
          score = primary;
          tie = secondary;
        }
      }
    }
    for (let i = 0; i < free.length; i++) consider(free[i], i);
    if (selected < 0) {
      const node = { kind: 'offcut' };
      sheets.push(node);
      const space = { width: sheet.width, height: sheet.height, node };
      free.push(space);
      consider(space, free.length - 1);
    }
    const [space] = free.splice(selected, 1);
    const dx = space.width - chosen.width;
    const dy = space.height - chosen.height;
    const xFirst = keepLargeOffcut ? preserveLargestOffcut(space, chosen, kerf) : dx <= dy;
    const branch = trim(space, chosen, kerf, partLeaf(chosen), xFirst, free);
    Object.assign(space.node, branch);
    cutCount += Number(dx > 0) + Number(dy > 0);
  }
  return { sheets, cutCount };
}

function solveHeuristic(options, sheet, kerf) {
  const lowerBound = sheetLowerBound(options, sheet, kerf);
  let best;
  for (const priority of priorities) {
    const order = options.slice().sort((a, b) => priority(b[0].piece) - priority(a[0].piece));
    for (const bestShortSide of [false, true]) {
      for (const keepLargeOffcut of [true, false]) {
        const plan = greedyPack(order, sheet, kerf, bestShortSide, keepLargeOffcut);
        if (!best || plan.sheets.length < best.sheets.length ||
            (plan.sheets.length === best.sheets.length && plan.cutCount < best.cutCount)) {
          best = plan;
        }
      }
    }
  }
  return { method: 'heuristic', lowerBound, sheets: best.sheets };
}

export function solve(job) {
  const pieces = expandJob(job);
  const options = pieces.map(piece => orientations(piece, job.sheet));
  return pieces.length <= 7
    ? solveExact(options, job.sheet, job.kerf)
    : solveHeuristic(options, job.sheet, job.kerf);
}
