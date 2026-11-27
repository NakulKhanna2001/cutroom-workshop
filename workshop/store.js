import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expandWorkshopOrder, planInventory } from '../src/workshop-planner.js';

const schema = `
  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    material TEXT NOT NULL,
    thickness INTEGER NOT NULL CHECK (thickness BETWEEN 1 AND 200),
    orderJson TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft', 'completed')),
    revision INTEGER NOT NULL CHECK (revision >= 1),
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    receiptJson TEXT,
    CHECK ((status = 'completed') = (receiptJson IS NOT NULL))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS stock (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    material TEXT NOT NULL,
    thickness INTEGER NOT NULL CHECK (thickness BETWEEN 1 AND 200),
    width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 10000),
    height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 10000),
    kind TEXT NOT NULL CHECK (kind IN ('sheet', 'offcut')),
    status TEXT NOT NULL CHECK (status IN ('available', 'used')),
    sourceJobId TEXT REFERENCES jobs(id),
    usedByJobId TEXT REFERENCES jobs(id),
    CHECK ((status = 'used') = (usedByJobId IS NOT NULL))
  ) STRICT;
  CREATE INDEX IF NOT EXISTS stock_available ON stock(status, thickness);
  CREATE TABLE IF NOT EXISTS previews (
    token TEXT PRIMARY KEY,
    jobId TEXT NOT NULL REFERENCES jobs(id),
    revision INTEGER NOT NULL,
    planJson TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS previews_by_job ON previews(jobId, revision);
  CREATE TABLE IF NOT EXISTS creationRequests (
    requestId TEXT PRIMARY KEY,
    operation TEXT NOT NULL,
    payloadHash TEXT NOT NULL,
    responseJson TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS demo (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    jobId TEXT NOT NULL REFERENCES jobs(id),
    followUpJobId TEXT NOT NULL REFERENCES jobs(id)
  ) STRICT;
`;

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

function label(value, field) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > 100 || !trimmed.isWellFormed() || /[\u0000-\u001f\u007f\u2028\u2029]/u.test(trimmed)) {
    throw failure(400, `${field} needs a single-line name of 1 to 100 characters.`);
  }
  return trimmed;
}

function integer(value, field, max) {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw failure(400, `${field} must be a whole number from 1 to ${max}.`);
  }
  return value;
}

function jobFields(input) {
  const name = label(input?.name, 'Job');
  const material = label(input.material, 'Material');
  const thickness = integer(input.thickness, 'Thickness (mm)', 200);
  const { order } = input;
  try {
    expandWorkshopOrder(order);
  } catch (error) {
    throw failure(400, error.message);
  }
  // Store only the cutting order fields consumed by the workshop planner.
  const orderJson = JSON.stringify({
    sheet: { width: order.sheet.width, height: order.sheet.height },
    kerf: order.kerf,
    parts: order.parts.map(({ id, width, height, quantity, canRotate }) =>
      ({ id: id.trim(), width, height, quantity, canRotate })),
  });
  return { name, material, thickness, orderJson };
}

function requireDraft(job) {
  if (job.status !== 'draft') throw failure(409, 'This job has already been completed.');
}

function requireRevision(job, revision) {
  integer(revision, 'Revision', Number.MAX_SAFE_INTEGER);
  if (revision !== job.revision) throw failure(409, 'Another edit changed this job. Reload the saved revision.');
}

export class WorkshopStore {
  #db;
  #insertStockRow;

  constructor(filename) {
    if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
    this.#db = new DatabaseSync(filename);
    try {
      this.#db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
      this.#write(() => this.#db.exec(schema));
      this.#insertStockRow = this.#db.prepare(`
        INSERT INTO stock (id, name, material, thickness, width, height, kind, status, sourceJobId)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'available', ?)
      `);
    } catch (error) {
      this.close();
      throw error;
    }
  }

  close() {
    this.#db?.close();
    this.#db = null;
  }

  #write(action) {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  #create(operation, requestId, fields, insert) {
    if (requestId === undefined) return this.#write(insert);
    if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 128) {
      throw failure(400, 'Request ID must be a nonempty string of up to 128 characters.');
    }
    // Both callers pass validated fields in a fixed order with defaults applied.
    const payloadHash = createHash('sha256').update(JSON.stringify(fields)).digest('hex');
    return this.#write(() => {
      const saved = this.#db.prepare('SELECT * FROM creationRequests WHERE requestId = ?').get(requestId);
      if (saved) {
        if (saved.operation !== operation || saved.payloadHash !== payloadHash) {
          throw failure(409, 'This request ID has already been used for a different creation request.');
        }
        return JSON.parse(saved.responseJson);
      }
      const response = insert();
      this.#db.prepare(`
        INSERT INTO creationRequests (requestId, operation, payloadHash, responseJson) VALUES (?, ?, ?, ?)
      `).run(requestId, operation, payloadHash, JSON.stringify(response));
      return response;
    });
  }

  listJobs() {
    return this.#db.prepare(`
      SELECT id, name, material, thickness, status, revision, createdAt, updatedAt
      FROM jobs ORDER BY updatedAt DESC, rowid DESC
    `).all().map((row) => ({ ...row }));
  }

  getJob(id) {
    if (typeof id !== 'string' || !id.trim()) throw failure(400, 'A job ID is required.');
    const row = this.#db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
    if (!row) throw failure(404, 'Job not found.');
    const { orderJson, receiptJson, ...job } = row;
    return { ...job, order: JSON.parse(orderJson), receipt: receiptJson && JSON.parse(receiptJson) };
  }

  #insertJob({ name, material, thickness, orderJson }) {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.#db.prepare(`
      INSERT INTO jobs (id, name, material, thickness, orderJson, status, revision, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, 'draft', 1, ?, ?)
    `).run(id, name, material, thickness, orderJson, now, now);
    return this.getJob(id);
  }

  createJob(input) {
    const fields = jobFields(input);
    return this.#create('createJob', input.requestId, fields, () => this.#insertJob(fields));
  }

  updateJob(id, input) {
    return this.#write(() => {
      const job = this.getJob(id);
      requireDraft(job);
      requireRevision(job, input?.revision);
      const { name, material, thickness, orderJson } = jobFields(input);
      this.#db.prepare(`
        UPDATE jobs SET name = ?, material = ?, thickness = ?, orderJson = ?,
          revision = revision + 1, updatedAt = ? WHERE id = ?
      `).run(name, material, thickness, orderJson, new Date().toISOString(), id);
      this.#db.prepare('DELETE FROM previews WHERE jobId = ?').run(id);
      return this.getJob(id);
    });
  }

  listStock() {
    return this.#db.prepare('SELECT * FROM stock ORDER BY rowid').all().map((row) => ({ ...row }));
  }

  #insertItem({ name, material, thickness, width, height, kind }, sourceJobId = null) {
    const id = randomUUID();
    this.#insertStockRow.run(id, name, material, thickness, width, height, kind, sourceJobId);
    return { id, name, material, thickness, width, height, kind, status: 'available', sourceJobId, usedByJobId: null };
  }

  addStock(input) {
    const name = label(input?.name, 'Stock');
    const material = label(input.material, 'Material');
    const thickness = integer(input.thickness, 'Thickness (mm)', 200);
    const width = integer(input.width, 'Stock width (mm)', 10000);
    const height = integer(input.height, 'Stock height (mm)', 10000);
    const { kind = 'sheet', quantity = 1 } = input;
    integer(quantity, 'Quantity', 50);
    if (kind !== 'sheet' && kind !== 'offcut') throw failure(400, 'Stock kind must be sheet or offcut.');
    const fields = { name, material, thickness, width, height, kind, quantity };
    return this.#create('addStock', input.requestId, fields, () =>
      Array.from({ length: quantity }, () => this.#insertItem(fields)));
  }

  #availableItem(job, sheet) {
    const item = this.#db.prepare("SELECT * FROM stock WHERE id = ? AND status = 'available'").get(sheet.stockId);
    if (!item || item.material.toLowerCase() !== job.material.toLowerCase() || item.thickness !== job.thickness ||
        item.width !== sheet.width || item.height !== sheet.height || item.kind !== sheet.kind || item.name !== sheet.name) {
      throw failure(409, 'Stock in this preview has changed. Plan the job again using available stock.');
    }
    return item;
  }

  preview(id, input = {}) {
    const job = this.getJob(id);
    requireDraft(job);
    if (input?.revision !== undefined) requireRevision(job, input.revision);
    const stock = this.#db.prepare(`
      SELECT * FROM stock WHERE status = 'available' AND thickness = ? ORDER BY rowid
    `).all(job.thickness);
    // Packing can take time. Recheck the job and its selected physical items
    // under the write lock before publishing the plan to another connection.
    const plan = planInventory(job, stock);
    const planJson = JSON.stringify(plan);
    return this.#write(() => {
      const current = this.getJob(id);
      requireDraft(current);
      if (current.revision !== job.revision) throw failure(409, 'This job changed while planning. Reload the saved revision.');
      for (const sheet of plan.sheets) this.#availableItem(current, sheet);
      const duplicate = this.#db.prepare(
        'SELECT token FROM previews WHERE jobId = ? AND revision = ? AND planJson = ?',
      ).get(id, current.revision, planJson);
      if (duplicate) return { token: duplicate.token, plan };
      const token = randomUUID();
      this.#db.prepare('INSERT INTO previews (token, jobId, revision, planJson) VALUES (?, ?, ?, ?)')
        .run(token, id, current.revision, planJson);
      return { token, plan };
    });
  }

  complete(id, input) {
    return this.#write(() => {
      const job = this.getJob(id);
      const token = input?.token;
      if (typeof token !== 'string' || !token.trim()) throw failure(400, 'A preview token is required.');
      if (job.receipt?.token === token) return job;
      requireDraft(job);
      const preview = this.#db.prepare(
        'SELECT planJson FROM previews WHERE token = ? AND jobId = ? AND revision = ?',
      ).get(token, id, job.revision);
      if (!preview) throw failure(409, 'This preview no longer applies to the job. Plan the current revision again.');
      const plan = JSON.parse(preview.planJson);
      const offcutsCreated = [];
      const consume = this.#db.prepare("UPDATE stock SET status = 'used', usedByJobId = ? WHERE id = ?");
      for (const [sheetIndex, sheet] of plan.sheets.entries()) {
        const item = this.#availableItem(job, sheet);
        consume.run(id, item.id);
        // Offcuts are rectangular leaves replayed by the planner. Read them
        // from the persisted plan, never from the completion request.
        for (const [index, { width, height }] of sheet.offcuts.entries()) {
          if (width < 100 || height < 100) continue;
          const suffix = ` · offcut ${sheetIndex + 1}.${index + 1}`;
          // Preserve complete Unicode characters at the length limit of a physical label.
          const prefix = job.name.slice(0, 100 - suffix.length).replace(/[\uD800-\uDBFF]$/u, '');
          const name = prefix.trimEnd() + suffix;
          offcutsCreated.push(this.#insertItem({ name, material: item.material,
            thickness: item.thickness, width, height, kind: 'offcut' }, id));
        }
      }
      const completedAt = new Date().toISOString();
      const receipt = { token, plan, offcutsCreated, completedAt };
      this.#db.prepare(`
        UPDATE jobs SET status = 'completed', revision = revision + 1, receiptJson = ?, updatedAt = ? WHERE id = ?
      `).run(JSON.stringify(receipt), completedAt, id);
      this.#db.prepare('DELETE FROM previews WHERE jobId = ?').run(id);
      return this.getJob(id);
    });
  }

  ensureDemo() {
    return this.#write(() => {
      const existing = this.#db.prepare('SELECT jobId, followUpJobId FROM demo WHERE singleton = 1').get();
      if (existing) return { ...existing };
      const stock = { material: 'Demo birch plywood', thickness: 18 };
      const sheet = { width: 1200, height: 600 };
      const order = { sheet, kerf: 3, parts: [
        { id: 'Cabinet side', width: 900, height: 500, quantity: 1, canRotate: false },
        { id: 'Shelf', width: 590, height: 270, quantity: 1, canRotate: false },
      ] };
      const cabinet = this.#insertJob(jobFields({ name: 'Entryway cabinet', ...stock, order }));
      const divider = this.#insertJob(jobFields({ name: 'Drawer divider', ...stock, order: {
        sheet, kerf: 3, parts: [{ id: 'Divider', width: 220, height: 160, quantity: 1, canRotate: false }],
      } }));
      this.#insertItem({ name: 'Demo full sheet', ...stock, ...sheet, kind: 'sheet' });
      this.#insertItem({ name: 'Demo shop remnant', ...stock, width: 640, height: 320, kind: 'offcut' });
      this.#db.prepare('INSERT INTO demo (singleton, jobId, followUpJobId) VALUES (1, ?, ?)').run(cabinet.id, divider.id);
      return { jobId: cabinet.id, followUpJobId: divider.id };
    });
  }
}
