const paths = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back: '<path d="m14 5-7 7 7 7"/>',
  jobs: '<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 3h6v5H9zM9 12h6m-6 4h4"/>',
  stock: '<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  sheet: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M7 10c3-2 6 1 10-1M7 14c3-2 5 1 8 0"/>',
  offcut: '<path d="M4 5h16v7h-8v7H4z"/>',
  print: '<path d="M7 8V3h10v5M6 17H4V9h16v8h-2M7 14h10v7H7zM17 11h.1"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  plan: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M11 4v16m0-9h10"/>'
};
export function icon(name) {
  return /* HTML */ `
    <svg
      class="icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      ${paths[name]}
    </svg>
  `;
}
export function esc(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}
export const jobUrl = (id) => '#/jobs/' + encodeURIComponent(id);
export const plural = (n, label) => `${n} ${label}${n === 1 ? '' : 's'}`;
const size = (item) => `${esc(item.width)} × ${esc(item.height)} mm`;
const day = (stamp) => {
  const date = new Date(stamp);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};
export const badge = (status) => /* HTML */ `
  <span class="badge ${status === 'completed' || status === 'available' ? 'positive' : ''}">
    <i></i>
    ${esc({ draft: 'Draft', completed: 'Completed', available: 'Available', used: 'Used' }[status] || status)}
  </span>
`;
const actionLink = (url, text, symbol) => /* HTML */ `
  <a class="button primary" href="${esc(url)}">${icon(symbol)}${esc(text)}</a>
`;
const backLink = (url, text) => /* HTML */ `
  <a class="back-link" href="${esc(url)}">${icon('back')}${esc(text)}</a>
`;
function header(title, subtitle, actions = '', back = '') {
  return /* HTML */ `
    <div class="page-head">
      ${back}
      <div class="head-line">
        <div>
          <h1>${esc(title)}</h1>
          ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
        </div>
        <div class="head-actions">${actions}</div>
      </div>
    </div>
  `;
}
function illustration(type) {
  return /* HTML */ `
    <div class="work-illustration ${type === 'stock' ? 'stock-illustration' : ''}" aria-hidden="true">
      <div class="board back-board"></div>
      <div class="board middle-board"></div>
      <div class="board top-board">
        <i></i>
        <i></i>
        <i></i>
      </div>
    </div>
  `;
}
const alertSlot = '<div id="feedback" aria-live="polite"></div>';
function filterbar(options, filter, placeholder) {
  return /* HTML */ `
    <div class="list-tools">
      <div class="filter-group" aria-label="Filter by status">
        ${options
          .map(
            ([key, label]) => /* HTML */ `
              <button type="button" data-filter="${key}" aria-pressed="${key === filter}">
                ${esc(label)}
              </button>
            `
          )
          .join('')}
      </div>
      <label class="search-box">
        ${icon('search')}
        <input
          id="list-search"
          type="search"
          placeholder="${esc(placeholder)}"
          aria-label="${esc(placeholder)}"
        />
      </label>
    </div>
  `;
}
export function jobsScreen(jobs, stock) {
  const available = stock.filter((item) => item.status === 'available');
  const counts = [
    ['sheet', 'Full sheets', available.filter((x) => x.kind === 'sheet').length],
    ['offcut', 'Offcuts', available.filter((x) => x.kind === 'offcut').length]
  ];
  return /* HTML */ `
    ${header(
      'Jobs',
      'Plan cuts and keep a record of workshop jobs.',
      actionLink('#/jobs/new', 'New job', 'plus')
    )}${alertSlot}
    <div class="dashboard">
      <section class="surface queue">
        <div class="section-head">
          <h2>Job queue</h2>
          <span class="count">${jobs.length}</span>
        </div>
        ${jobs.length
          ? filterbar(
              [
                ['all', 'All'],
                ['draft', 'Draft'],
                ['completed', 'Completed']
              ],
              'all',
              'Find a job'
            )
          : ''}
        <div id="list-content">${jobRows(jobs, 'all', '')}</div>
        ${jobs.length
          ? '<div class="queue-footer"><button type="button" class="button small" data-action="demo">Try sample workshop</button></div>'
          : ''}
      </section>
      <aside class="stock-summary">
        <div class="summary-heading">
          <span class="stock-icon">${icon('stock')}</span>
          <h2>Stock on hand</h2>
        </div>
        <div class="summary-grid">
          ${counts
            .map(
              ([kind, label, count]) => /* HTML */ `
                <div>
                  ${icon(kind)}
                  <strong>${count}</strong>
                  <span>${label}</span>
                </div>
              `
            )
            .join('')}
        </div>
        <a href="#/stock" class="summary-link">View stock ${icon('arrow')}</a>
      </aside>
    </div>
  `;
}
export function jobRows(jobs, filter, search) {
  if (!jobs.length)
    return /* HTML */ `
      <div class="empty-work">
        ${illustration('jobs')}
        <h3>No jobs yet</h3>
        <p>Create a job with your panel dimensions, or try a sample with matching stock.</p>
        <button type="button" class="button subtle" data-action="demo">
          Try sample workshop ${icon('arrow')}
        </button>
      </div>
    `;
  const visible = jobs.filter(
    (job) =>
      (filter === 'all' || filter === job.status) &&
      `${job.name} ${job.material}`.toLowerCase().includes(search.toLowerCase())
  );
  if (!visible.length) return '<p class="empty-filter">No jobs match these filters.</p>';
  return /* HTML */ `
    <div class="job-list">
      ${visible
        .map(
          (job) => /* HTML */ `
            <a class="job-line" href="${esc(jobUrl(job.id))}">
              <span class="list-icon">${icon('jobs')}</span>
              <div class="job-description">
                <strong>${esc(job.name)}</strong>
                <small>
                  ${esc(job.material)}
                  <span class="muted-dot">/</span>
                  ${esc(job.thickness)} mm
                </small>
              </div>
              ${badge(job.status)}
              <span class="date">${esc(day(job.updatedAt))}</span>
              <span class="row-arrow" aria-hidden="true">›</span>
            </a>
          `
        )
        .join('')}
    </div>
  `;
}
export function stockScreen(stock, jobs) {
  return /* HTML */ `
    ${header(
      'Stock',
      'Track physical sheets and reusable offcuts.',
      actionLink('#/stock/new', 'Add stock', 'plus')
    )}${alertSlot}
    <section class="surface">
      <div class="section-head">
        <h2>Stock register</h2>
        <span class="count">${stock.length}</span>
      </div>
      ${stock.length
        ? filterbar(
            [
              ['all', 'All'],
              ['available', 'Available'],
              ['used', 'Used']
            ],
            'all',
            'Find stock'
          )
        : ''}
      <div id="list-content">${stockRows(stock, jobs, 'all', '')}</div>
    </section>
  `;
}
function stockReference(id) {
  return /* HTML */ `
    <details class="stock-ref">
      <summary title="${esc(id)}">Ref ${esc(id.slice(0, 8))}</summary>
      <code>${esc(id)}</code>
    </details>
  `;
}
function stockOrigin(item, jobs) {
  const link = (id, verb) =>
    `${verb} <a href="${esc(jobUrl(id))}">${esc(jobs.find((j) => j.id === id)?.name || 'job record')}</a>`;
  const parts = [];
  if (item.sourceJobId) parts.push(link(item.sourceJobId, 'From'));
  if (item.usedByJobId) parts.push(link(item.usedByJobId, 'Used in'));
  return parts.length ? parts.join('<br>') : 'Added to stock';
}
export function stockRows(stock, jobs, filter, search) {
  if (!stock.length)
    return /* HTML */ `
      <div class="empty-work">
        ${illustration('stock')}
        <h3>No stock yet</h3>
        <p>Add the sheets and offcuts on your rack so jobs can use their actual dimensions.</p>
        <a href="#/stock/new" class="text-link">Add your first stock item ${icon('arrow')}</a>
      </div>
    `;
  const visible = stock.filter(
    (s) =>
      (filter === 'all' || s.status === filter) &&
      `${s.name} ${s.material} ${s.kind} ${s.width} ${s.height} ${s.id}`
        .toLowerCase()
        .includes(search.toLowerCase())
  );
  if (!visible.length) return '<p class="empty-filter">No stock matches these filters.</p>';
  return /* HTML */ `
    <div class="table-scroll">
      <table class="stock-table">
        <thead>
          <tr>
            <th>Item</th>
            <th>Material</th>
            <th>Dimensions</th>
            <th>Status</th>
            <th>History</th>
          </tr>
        </thead>
        <tbody>
          ${visible
            .map(
              (s) => /* HTML */ `
                <tr>
                  <td>
                    <div class="stock-name">
                      ${icon(s.kind === 'offcut' ? 'offcut' : 'sheet')}
                      <span>
                        <strong>${esc(s.name)}</strong>
                        <small>${s.kind === 'offcut' ? 'Offcut' : 'Full sheet'}</small>
                        ${stockReference(s.id)}
                      </span>
                    </div>
                  </td>
                  <td>
                    ${esc(s.material)}
                    <small>${esc(s.thickness)} mm thick</small>
                  </td>
                  <td class="nowrap">${size(s)}</td>
                  <td>${badge(s.status)}</td>
                  <td class="stock-history">${stockOrigin(s, jobs)}</td>
                </tr>
              `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}
function field(name, label, value, { max, min, type = 'text', placeholder = '', required = true } = {}) {
  return /* HTML */ `
    <label class="field">
      <span>${esc(label)}</span>
      <input
        type="${type}"
        name="${esc(name)}"
        ${required ? 'required' : ''}
        ${type === 'number'
          ? `step="1" min="${min ?? 1}" max="${max ?? 10000}" inputmode="numeric"`
          : `maxlength="${max || 100}"`}
        value="${esc(value)}"
        placeholder="${esc(placeholder)}"
      />
    </label>
  `;
}
export function addStockScreen() {
  return /* HTML */ `
    ${header(
      'Add stock',
      'Register each physical sheet or offcut in the workshop.',
      '',
      backLink('#/stock', 'Stock')
    )}${alertSlot}
    <form id="stock-form" class="surface entry-form">
      <div class="section-head"><h2>Stock details</h2></div>
      <div class="form-body">
        <div class="form-grid">
          <label class="field">
            <span>Stock type</span>
            <select name="kind">
              <option value="sheet">Full sheet</option>
              <option value="offcut">Offcut</option>
            </select>
          </label>
          ${field('name', 'Stock name', '', { placeholder: 'e.g. Birch sheet A' })}${field(
            'material',
            'Material',
            '',
            { placeholder: 'e.g. Birch plywood' }
          )}${field('thickness', 'Thickness (mm)', 18, { type: 'number', max: 200 })}${field(
            'width',
            'Width along grain (mm)',
            2440,
            { type: 'number' }
          )}${field('height', 'Height (mm)', 1220, { type: 'number' })}${field('quantity', 'Quantity', 1, {
            type: 'number',
            max: 50
          })}
        </div>
      </div>
      <div class="form-footer">
        <a class="button" href="#/stock">Cancel</a>
        <button class="button primary" type="submit">${icon('plus')}Add to stock</button>
      </div>
    </form>
  `;
}
const newPanel = { id: '', width: '', height: '', quantity: 1, canRotate: false };
export function partRow(part = newPanel) {
  return /* HTML */ `
    <div class="part-row">
      <label class="panel-name field">
        <span>Panel name</span>
        <input
          name="part-name"
          required
          maxlength="60"
          value="${esc(part.id)}"
          placeholder="e.g. Cabinet side"
        />
      </label>
      ${field('part-width', 'Width (mm)', part.width, { type: 'number' })}${field(
        'part-height',
        'Height (mm)',
        part.height,
        { type: 'number' }
      )}${field('part-quantity', 'Qty', part.quantity, { type: 'number', max: 60 })}
      <label class="turn">
        <span>Rotate 90°</span>
        <input type="checkbox" name="part-rotation" ${part.canRotate ? 'checked' : ''} />
      </label>
      <button
        type="button"
        class="icon-button"
        data-action="remove-panel"
        aria-label="Remove panel row"
        title="Remove panel row"
      >
        ${icon('trash')}
      </button>
    </div>
  `;
}
export function jobEditor(job) {
  const order = job?.order || { sheet: { width: 2440, height: 1220 }, kerf: 3, parts: [newPanel] };
  const title = job ? job.name : 'New job';
  const actions = /* HTML */ `
    <button
      type="submit"
      form="job-form"
      id="save-job"
      class="button ${job ? '' : 'primary'}"
      ${job ? 'disabled' : ''}
    >
      ${job ? 'Save changes' : 'Create job'}
    </button>
    ${job
      ? `<button type="button" class="button primary" data-action="preview">${icon('plan')}Preview cutting plan</button>`
      : ''}
  `;
  return /* HTML */ `
    ${header(
      title,
      job ? '' : 'Specify the material and panels for this cutting job.',
      actions,
      backLink('#/jobs', 'Jobs')
    )}${job
      ? `<div class="job-state">${badge(job.status)}<span id="save-state">Saved ${esc(day(job.updatedAt))}</span></div>`
      : ''}${alertSlot}
    <form id="job-form" class="editor-grid">
      <section class="surface">
        <div class="section-head"><h2>Job details</h2></div>
        <div class="form-body">
          <div class="form-grid">
            <div class="span-two">
              ${field('name', 'Job name', job?.name || '', { placeholder: 'e.g. Entryway cabinet' })}
            </div>
            ${field('material', 'Material', job?.material || '', {
              placeholder: 'e.g. Birch plywood'
            })}${field('thickness', 'Thickness (mm)', job?.thickness ?? 18, {
              type: 'number',
              max: 200
            })}${field('kerf', 'Blade kerf (mm)', order.kerf, { type: 'number', min: 0, max: 100 })}
          </div>
          <details class="reference">
            <summary>Reference sheet size</summary>
            <p>Inventory previews use the dimensions of each matching stock item.</p>
            <div class="form-grid">
              ${field('sheet-width', 'Reference width (mm)', order.sheet.width, { type: 'number' })}${field(
                'sheet-height',
                'Reference height (mm)',
                order.sheet.height,
                { type: 'number' }
              )}
            </div>
          </details>
        </div>
      </section>
      <section class="surface panel-editor">
        <div class="section-head">
          <h2>Panel list</h2>
          <div class="panel-actions">
            <input id="order-file" type="file" accept="application/json,.json" hidden />
            <button
              class="button small"
              data-action="import-order"
              type="button"
              title="Import panel rows, kerf, and reference dimensions from a JSON order"
            >
              Import order
            </button>
            <button class="button small" data-action="add-panel" type="button">
              ${icon('plus')}Add panel
            </button>
          </div>
        </div>
        <p class="panel-hint">Width follows the stock grain. Allow rotation for panels that can turn 90°.</p>
        <div id="panel-rows">${order.parts.map(partRow).join('')}</div>
      </section>
    </form>
    <div id="plan-area"></div>
  `;
}
export function completedScreen(job) {
  const receipt = job.receipt;
  return /* HTML */ `
    ${header(
      job.name,
      '',
      `<button type="button" data-action="print" class="button">${icon('print')}Print cut sheet</button>`,
      backLink('#/jobs', 'Jobs')
    )}
    <div class="job-state">
      ${badge('completed')}
      <span>Completed ${esc(day(receipt.completedAt))}</span>
    </div>
    ${alertSlot}
    <section class="completed-summary">
      <span class="completed-mark">${icon('check')}</span>
      <div>
        <strong>Job completed</strong>
        <p>
          ${plural(receipt.plan.sheets.length, 'stock item')} consumed.
          ${plural(receipt.offcutsCreated.length, 'reusable offcut')} returned to
          <a href="#/stock">stock</a>
          .
        </p>
      </div>
    </section>
    ${receipt.offcutsCreated.length
      ? /* HTML */ `
          <section class="surface returned-stock">
            <div class="section-head"><h2>Returned offcuts</h2></div>
            ${dataTable(
              ['Stock label', 'Dimensions', 'Reference'],
              receipt.offcutsCreated.map((item) => [esc(item.name), size(item), stockReference(item.id)])
            )}
          </section>
        `
      : ''}
    <details class="surface frozen-order">
      <summary>Job details and panel list</summary>
      <div class="form-body">
        <p>${esc(job.material)}, ${esc(job.thickness)} mm thick, ${esc(job.order.kerf)} mm blade kerf</p>
        ${dataTable(
          ['Panel', 'Size', 'Quantity', 'Rotation'],
          job.order.parts.map((p) => [
            esc(p.id),
            size(p),
            esc(p.quantity),
            p.canRotate ? 'Allowed' : 'Grain locked'
          ])
        )}
      </div>
    </details>
    <div id="plan-area"></div>
  `;
}
function dataTable(headers, rows) {
  return /* HTML */ `
    <div class="table-scroll">
      <table>
        <thead>
          <tr>
            ${headers
              .map(
                (h) => /* HTML */ `
                  <th scope="col">${esc(h)}</th>
                `
              )
              .join('')}
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (row) => /* HTML */ `
                <tr>
                  ${row
                    .map(
                      (v) => /* HTML */ `
                        <td>${v}</td>
                      `
                    )
                    .join('')}
                </tr>
              `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}
function codeFor(index) {
  const last = String.fromCharCode(65 + (index % 26));
  return index < 26 ? last : codeFor(Math.floor(index / 26) - 1) + last;
}
export function panelInfo(parts) {
  return new Map(parts.map((part, index) => [part.id, { code: codeFor(index), index }]));
}
export function planView(job, plan, completed) {
  const t = plan.totals;
  const info = panelInfo(job.order.parts);
  const metrics = [
    ['Full sheets', t.fullSheets],
    ['Stock offcuts', t.offcutsUsed],
    ['Material yield', `${(t.utilization * 100).toFixed(1)}%`],
    ['Saw cuts', t.cutCount]
  ];
  return /* HTML */ `
    <section class="output" aria-label="Cutting plan">
      <div class="print-title">
        <h1>${esc(job.name)}</h1>
        <p>${esc(job.material)} / ${esc(job.thickness)} mm / ${esc(job.order.kerf)} mm blade kerf</p>
      </div>
      <div class="output-head">
        <div>
          <h2>${completed ? 'Cutting record' : 'Cutting plan'}</h2>
          <p>${plan.method === 'exact' ? 'Exact stock allocation' : 'Heuristic stock allocation'}</p>
        </div>
        ${completed
          ? ''
          : /* HTML */ `
              <div class="head-actions">
                <button class="button" data-action="print" type="button">
                  ${icon('print')}Print cut sheet
                </button>
                <button class="button primary" type="button" data-action="complete">
                  ${icon('check')}Complete job
                </button>
              </div>
            `}
      </div>
      <dl class="metrics">
        ${metrics
          .map(
            ([label, value]) => /* HTML */ `
              <div>
                <dt>${esc(label)}</dt>
                <dd>${esc(value)}</dd>
              </div>
            `
          )
          .join('')}
      </dl>
      ${plan.sheets.map((sheet, index) => sheetView(sheet, index, info)).join('')}
    </section>
  `;
}
function sheetView(sheet, index, info) {
  const placements = sheet.pieces.map((p) => [
    `${esc(info.get(p.id).code)} · ${esc(p.id)} #${esc(p.instance)}`,
    esc(p.path),
    size(p),
    `${esc(p.x)}, ${esc(p.y)}`,
    p.rotated ? '90°' : '0°'
  ]);
  const cuts = sheet.cuts.map((c) => [
    `<button type="button" class="cut-number" data-cut="${esc(c.number)}" aria-label="Highlight cut ${esc(c.number)}" aria-pressed="false">${esc(c.number)}</button>`,
    esc(c.path),
    `${esc(c.width)} × ${esc(c.height)}`,
    c.axis === 'x' ? 'Vertical' : 'Horizontal',
    `<strong>${esc(c.at)} mm</strong> from ${c.axis === 'x' ? 'left' : 'top'}`
  ]);
  return /* HTML */ `
    <article class="cut-sheet surface" data-sheet="${index}">
      <div class="sheet-head">
        <div>
          <p>
            Stock item ${index + 1}
            <span>/</span>
            ${sheet.kind === 'offcut' ? 'Offcut' : 'Full sheet'}
          </p>
          <h3>${esc(sheet.name)}</h3>
          ${stockReference(sheet.stockId)}
        </div>
        <span>${size(sheet)}</span>
      </div>
      <div class="drawing" data-diagram="${index}"></div>
      <div class="legend">
        <span>
          <i class="part-key"></i>
          Panel
        </span>
        <span>
          <i class="offcut-key"></i>
          Offcut
        </span>
        <span>
          <i class="kerf-key"></i>
          Saw cut
        </span>
      </div>
      <section class="cut-sequence">
        <h4>Cut sequence</h4>
        ${cuts.length
          ? /* HTML */ `
              <p>
                Measure on the named workpiece. A is the left or top piece. B is the right or bottom piece.
                Keep the blade beyond the mark.
              </p>
              ${dataTable(['Cut', 'Workpiece', 'Size (mm)', 'Direction', 'Measure'], cuts)}
            `
          : '<p>This panel uses the full stock item. No cuts required.</p>'}
      </section>
      <details class="placements">
        <summary>Panel placements and offcuts</summary>
        <div>
          <h4>Panel placements</h4>
          ${dataTable(['Panel', 'Workpiece', 'Size', 'X, Y (mm)', 'Turn'], placements)}
          <h4>Offcuts</h4>
          ${sheet.offcuts.length
            ? dataTable(
                ['Workpiece', 'Size', 'X, Y (mm)', 'Return to stock'],
                sheet.offcuts.map((o) => [
                  esc(o.path),
                  size(o),
                  `${esc(o.x)}, ${esc(o.y)}`,
                  o.width >= 100 && o.height >= 100 ? 'Yes' : 'Too small'
                ])
              )
            : '<p>No offcuts remain.</p>'}
        </div>
      </details>
    </article>
  `;
}
