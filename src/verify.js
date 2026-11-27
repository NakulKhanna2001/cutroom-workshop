import { expandJob } from "./model.js";

// Bounds replay time and the number and length of path strings in imported plans.
const MAX_TREE_NODES = 4096;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Replay a guillotine plan from its stock dimensions. All dimensions are whole mm.
 * Every cut splits the current rectangle along its full span. The first child
 * starts at its parent's origin and the blade consumes material on its far edge.
 * Paths start at S1, S2, ... and append .A or .B for the two children.
 *
 * Returns per-sheet pieces, offcuts and globally numbered preorder cuts. Each
 * cut records its parent rectangle and the actual kerf width inside the stock.
 * Totals cover all stock sheets, with areas in mm² and utilization in [0, 1].
 * Throws on invalid jobs, inconsistent witnesses, or plans above 4096 nodes.
 * Method and lower-bound fields get metadata checks. Feasibility follows from
 * replaying the tree, while the solver is responsible for claims of optimality.
 */
export function verifyPlan(job, plan) {
  const requested = expandJob(job);
  if (!isRecord(plan) || !["exact", "heuristic"].includes(plan.method)) {
    throw new Error("Plan method must be exact or heuristic.");
  }
  if (!Array.isArray(plan.sheets) || plan.sheets.length < 1 || plan.sheets.length > requested.length) {
    throw new Error("Plan needs at least one sheet and at most one sheet per requested piece.");
  }
  if (!Number.isSafeInteger(plan.lowerBound) || plan.lowerBound < 1 || plan.lowerBound > plan.sheets.length) {
    throw new Error("The lower bound must be a positive integer at most the number of sheets.");
  }

  const byId = new Map();
  for (const part of requested) {
    if (!byId.has(part.id)) byId.set(part.id, new Map());
    byId.get(part.id).set(part.instance, part);
  }
  const placed = new Set();
  const visited = new WeakSet();
  const sheets = [];
  const totals = {
    sheetArea: job.sheet.width * job.sheet.height * plan.sheets.length,
    partArea: 0,
    offcutArea: 0,
    kerfArea: 0,
    cutCount: 0,
    utilization: 0,
  };
  let nodeCount = 0;

  for (let index = 0; index < plan.sheets.length; index++) {
    const sheet = { pieces: [], offcuts: [], cuts: [] };
    const rootPath = `S${index + 1}`;
    const stack = [{
      node: plan.sheets[index], x: 0, y: 0,
      width: job.sheet.width, height: job.sheet.height, path: rootPath,
    }];

    while (stack.length) {
      const { node, x, y, width, height, path } = stack.pop();
      if (++nodeCount > MAX_TREE_NODES) throw new Error(`Plan exceeds the ${MAX_TREE_NODES}-node replay limit.`);
      if (!isRecord(node)) throw new Error(`${path} needs a cut, part, or offcut node.`);
      if (visited.has(node)) throw new Error(`${path} reuses a previous tree node or forms a cycle.`);
      visited.add(node);

      const rect = { x, y, width, height, path };
      if (node.kind === "cut") {
        const { axis, at } = node;
        if (axis !== "x" && axis !== "y") throw new Error(`${path} has an invalid cut axis.`);
        const alongX = axis === "x";
        const dimension = alongX ? width : height;
        if (!Number.isSafeInteger(at) || at <= 0 || at >= dimension) {
          throw new Error(`${path} needs a whole-number cut position strictly inside its rectangle.`);
        }
        const kerfUsed = Math.min(job.kerf, dimension - at);
        const remaining = dimension - at - kerfUsed;
        if (remaining === 0 && node.second !== null) {
          throw new Error(`${path}.B must be null because the blade consumes the remaining material.`);
        }
        if (remaining > 0 && !isRecord(node.second)) {
          throw new Error(`${path}.B needs a node for the remaining material.`);
        }
        sheet.cuts.push({ ...rect, number: ++totals.cutCount, axis, at, kerfUsed });
        totals.kerfArea += kerfUsed * (alongX ? height : width);

        // Push B first so cut order and numbering always follow A before B.
        if (remaining > 0) {
          stack.push({
            node: node.second, path: path + ".B",
            x: alongX ? x + at + kerfUsed : x,
            y: alongX ? y : y + at + kerfUsed,
            width: alongX ? remaining : width, height: alongX ? height : remaining,
          });
        }
        stack.push({
          node: node.first, path: path + ".A", x, y,
          width: alongX ? at : width, height: alongX ? height : at,
        });
        continue;
      }

      if ("first" in node || "second" in node) throw new Error(`${path} has children on a leaf node.`);
      if (node.kind === "offcut") {
        sheet.offcuts.push(rect);
        totals.offcutArea += width * height;
        continue;
      }
      if (node.kind !== "part") throw new Error(`${path} has an unknown node kind.`);

      const part = byId.get(node.id)?.get(node.instance);
      if (!part) throw new Error(`${path} identifies an unknown part or instance.`);
      if (placed.has(part)) throw new Error(`${path} duplicates an already placed part instance.`);
      if (typeof node.rotated !== "boolean" || (node.rotated && !part.canRotate)) {
        throw new Error(`${path} has an invalid rotation for this part.`);
      }
      const expectedWidth = node.rotated ? part.height : part.width;
      const expectedHeight = node.rotated ? part.width : part.height;
      if (width !== expectedWidth || height !== expectedHeight) {
        throw new Error(`${path} measures ${width} × ${height} mm. Its part requires ${expectedWidth} × ${expectedHeight} mm.`);
      }
      placed.add(part);
      sheet.pieces.push({ ...rect, id: part.id, instance: part.instance, rotated: node.rotated });
      totals.partArea += width * height;
    }
    if (sheet.pieces.length === 0) throw new Error(`${rootPath} contains no requested pieces.`);
    sheets.push(sheet);
  }

  if (placed.size !== requested.length) {
    const missing = requested.find((part) => !placed.has(part));
    throw new Error(`Plan is missing part ${JSON.stringify(missing.id)} instance ${missing.instance}.`);
  }
  if (totals.partArea + totals.offcutArea + totals.kerfArea !== totals.sheetArea) {
    throw new Error("Piece area, offcut area, and kerf area must account for all stock.");
  }
  totals.utilization = totals.partArea / totals.sheetArea;
  return { sheets, totals };
}
