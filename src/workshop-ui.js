import { expandJob } from './model.js';
import { makeDiagram } from './diagram.js';
import {
  esc,
  jobUrl,
  plural,
  jobsScreen,
  jobRows,
  stockScreen,
  stockRows,
  addStockScreen,
  partRow,
  jobEditor,
  completedScreen,
  planView,
  panelInfo
} from './workshop-view.js';

const main = document.querySelector('main');
const dialog = document.querySelector('#complete-dialog');
const announcement = document.querySelector('#announcement');
let routeVersion = 0;
let editVersion = 0;
let importVersion = 0;
let currentHash = '';
let page = '';
let jobs = [];
let stock = [];
let job = null;
let preview = null;
let dirty = false;
let busy = false;
let staleJob = false;
let filter = 'all';
let search = '';
let notice = '';
let pendingCreation = null;

function creationPayload(payload) {
  const signature = JSON.stringify(payload);
  if (pendingCreation?.signature !== signature) {
    pendingCreation = { signature, requestId: crypto.randomUUID() };
  }
  return { ...payload, requestId: pendingCreation.requestId };
}

async function api(path, method = 'GET', body) {
  let response;
  try {
    response = await fetch('/api/' + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    });
  } catch {
    throw new Error('Could not reach the workshop. Check the connection and try again.');
  }
  let value;
  try {
    value = await response.json();
  } catch {
    throw new Error('The workshop returned an unreadable response. Try again.');
  }
  if (!response.ok) {
    const error = new Error(
      typeof value.error === 'string' ? value.error : `The request failed (${response.status}).`
    );
    error.status = response.status;
    throw error;
  }
  return value;
}
const endpoint = () => 'jobs/' + encodeURIComponent(job.id);
function report(message, type = 'info', action = '') {
  const slot = document.querySelector('#feedback');
  if (slot)
    slot.innerHTML = message
      ? `<div class="feedback ${type}" role="${type === 'error' ? 'alert' : 'status'}"><span>${esc(message)}</span>${action}</div>`
      : '';
}
function go(hash, message = '') {
  notice = message;
  dirty = false;
  if (location.hash === hash) route();
  else location.hash = hash;
}
function clearPlan() {
  preview = null;
  if (dialog.open) dialog.close();
  document.querySelector('#plan-area')?.replaceChildren();
}
function syncControls() {
  const save = document.querySelector('#save-job');
  if (save) save.disabled = busy || (job && (!dirty || staleJob));
  const next = document.querySelector('[data-action="preview"]');
  if (next) {
    next.disabled = busy || dirty || staleJob;
    next.title = dirty ? 'Save changes before previewing the job.' : '';
  }
  document
    .querySelectorAll(
      '[data-action="complete"], [data-action="confirm-complete"], [data-action="demo"], #stock-form button[type="submit"]'
    )
    .forEach((el) => {
      el.disabled = busy;
    });
  for (const form of main.querySelectorAll('form')) form.inert = busy;
}
function markDirty() {
  editVersion++;
  if (!dirty) {
    dirty = true;
    if (page === 'edit') {
      clearPlan();
      const state = document.querySelector('#save-state');
      if (state) state.textContent = 'Unsaved changes';
    }
    if (!staleJob) report('');
    syncControls();
  }
}
function updatePanels() {
  const rows = main.querySelectorAll('.part-row');
  rows.forEach((row, i) => {
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', `Panel ${i + 1}`);
    const remove = row.querySelector('[data-action="remove-panel"]');
    remove.setAttribute('aria-label', `Remove panel ${i + 1}`);
    remove.disabled = rows.length === 1;
  });
  const add = document.querySelector('[data-action="add-panel"]');
  if (add) add.disabled = rows.length >= 60;
}
function readJob(form) {
  const value = (name) => form.elements.namedItem(name).value.trim();
  const partNames = new Set();
  const parts = [...form.querySelectorAll('.part-row')].map((row) => {
    const read = (name) => row.querySelector(`[name="part-${name}"]`);
    const part = {
      id: read('name').value.trim(),
      width: read('width').valueAsNumber,
      height: read('height').valueAsNumber,
      quantity: read('quantity').valueAsNumber,
      canRotate: read('rotation').checked
    };
    if (!part.id) throw new Error('Enter a name for each panel.');
    if (partNames.has(part.id))
      throw new Error(
        `The panel name “${part.id}” appears twice. Use the quantity field for identical panels.`
      );
    partNames.add(part.id);
    return part;
  });
  if (parts.reduce((n, p) => n + p.quantity, 0) > 60)
    throw new Error('A job can contain up to 60 panel pieces.');
  return {
    name: value('name'),
    material: value('material'),
    thickness: Number(value('thickness')),
    order: {
      sheet: { width: Number(value('sheet-width')), height: Number(value('sheet-height')) },
      kerf: Number(value('kerf')),
      parts
    }
  };
}
function renderJob() {
  const completed = job?.status === 'completed';
  main.innerHTML = completed ? completedScreen(job) : jobEditor(job);
  if (completed) showPlan(job.receipt.plan, true);
  else updatePanels();
  syncControls();
}
function drawSheet(index, plan, selected = null) {
  const container = document.querySelector(`[data-diagram="${index}"]`);
  const info = panelInfo(job.order.parts);
  const sheet = plan.sheets[index];
  container.replaceChildren(
    makeDiagram(sheet, sheet, info, `workshop-sheet-${index}`, index, selected, container.clientWidth || 900)
  );
}
function showPlan(plan, completed) {
  document.querySelector('#plan-area').innerHTML = planView(job, plan, completed);
  plan.sheets.forEach((_, index) => drawSheet(index, plan));
}
function visibleList() {
  const list = document.querySelector('#list-content');
  if (list)
    list.innerHTML =
      page === 'stock' ? stockRows(stock, jobs, filter, search) : jobRows(jobs, filter, search);
  main
    .querySelectorAll('[data-filter]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
}
async function route() {
  const next = location.hash || '#/jobs';
  if (
    dirty &&
    currentHash &&
    next !== currentHash &&
    !window.confirm('Discard unsaved changes and leave this page?')
  ) {
    history.replaceState(null, '', currentHash);
    return;
  }
  const version = ++routeVersion;
  currentHash = next;
  pendingCreation = null;
  dirty = busy = staleJob = false;
  filter = 'all';
  search = '';
  job = preview = null;
  if (dialog.open) dialog.close();
  let parts;
  try {
    parts = next.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    parts = ['missing'];
  }
  const [section = 'jobs', id] = parts;
  page =
    parts.length > 2
      ? 'missing'
      : section === 'stock'
        ? id
          ? id === 'new'
            ? 'addStock'
            : 'missing'
          : 'stock'
        : section === 'jobs'
          ? id
            ? id === 'new'
              ? 'new'
              : 'edit'
            : 'jobs'
          : 'missing';
  document.querySelectorAll('[data-nav]').forEach((link) => {
    if (link.dataset.nav === section) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  main.innerHTML = '<p class="loading" role="status">Loading workshop…</p>';
  try {
    if (page === 'jobs' || page === 'stock') {
      const [allJobs, allStock] = await Promise.all([api('jobs'), api('stock')]);
      if (version !== routeVersion) return;
      jobs = allJobs;
      stock = allStock;
      main.innerHTML = page === 'jobs' ? jobsScreen(jobs, stock) : stockScreen(stock, jobs);
    } else if (page === 'edit') {
      const found = await api('jobs/' + encodeURIComponent(id));
      if (version !== routeVersion) return;
      job = found;
      renderJob();
    } else if (page === 'new') renderJob();
    else if (page === 'addStock') main.innerHTML = addStockScreen();
    else throw new Error('This workshop page could not be found.');
    if (notice) {
      report(notice, 'success');
      notice = '';
    }
    document.title = `${main.querySelector('h1')?.textContent || 'Workshop'} | Cutroom Workshop`;
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  } catch (error) {
    if (version !== routeVersion) return;
    main.innerHTML = /* HTML */ `
      <div class="surface load-error">
        <h1>Could not open this page</h1>
        <p role="alert">${esc(error.message)}</p>
        <div class="head-actions">
          <button type="button" class="button" data-action="retry">Try again</button>
          <a href="#/jobs" class="button">Back to jobs</a>
        </div>
      </div>
    `;
  }
}
async function run(task, onError) {
  if (busy) return;
  busy = true;
  syncControls();
  const version = routeVersion;
  const active = () => version === routeVersion && (location.hash || '#/jobs') === currentHash;
  try {
    await task(active);
  } catch (error) {
    if (active()) {
      if (onError) onError(error);
      else report(error.message, 'error');
    }
  } finally {
    if (active()) {
      busy = false;
      syncControls();
    }
  }
}
const reloadButton =
  '<button type="button" class="button small" data-action="reload-job">Reload saved job</button>';
function failedJobRequest(error, saving = false) {
  clearPlan();
  if (error.status === 409 && saving) staleJob = true;
  report(error.message, 'error', error.status === 409 ? reloadButton : '');
}
main.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  if (busy) return;
  if (form.id === 'stock-form') {
    const data = new FormData(form);
    const item = Object.fromEntries(data);
    for (const field of ['thickness', 'width', 'height', 'quantity']) item[field] = Number(item[field]);
    run(async (active) => {
      const created = await api('stock', 'POST', creationPayload(item));
      if (active()) go('#/stock', `Added ${plural(created.length, 'stock item')}.`);
    });
  } else if (form.id === 'job-form' && !staleJob) {
    let payload;
    try {
      payload = readJob(form);
    } catch (error) {
      report(error.message, 'error');
      return;
    }
    if (job && !dirty) return;
    run(
      async (active) => {
        const saved = job
          ? await api(endpoint(), 'PUT', { ...payload, revision: job.revision })
          : await api('jobs', 'POST', creationPayload(payload));
        if (!active()) return;
        if (!job) {
          go(jobUrl(saved.id), 'Job created.');
          return;
        }
        job = saved;
        dirty = false;
        clearPlan();
        renderJob();
        document.title = `${job.name} | Cutroom Workshop`;
        report('Changes saved.', 'success');
      },
      (error) => failedJobRequest(error, true)
    );
  }
});
main.addEventListener('change', async (event) => {
  if (event.target.id !== 'order-file') return;
  const input = event.target;
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const version = routeVersion;
  const edits = editVersion;
  const request = ++importVersion;
  try {
    if (file.size > 128 * 1024) throw new Error('Choose an order file smaller than 128 KB.');
    const contents = await file.text();
    if (request !== importVersion || version !== routeVersion || busy || !input.isConnected) return;
    if (edits !== editVersion)
      throw new Error('The job changed while the file was opening. Select the order again to import it.');
    let order;
    try {
      order = JSON.parse(contents.replace(/^\uFEFF/u, ''));
    } catch {
      throw new Error('Choose a valid JSON order exported from the sheet calculator.');
    }
    for (const axis of ['width', 'height']) {
      const dimension = order?.sheet?.[axis];
      if (!Number.isSafeInteger(dimension) || dimension < 1 || dimension > 10000) {
        throw new Error(`Reference sheet ${axis} must be a whole number from 1 to 10000 mm.`);
      }
    }
    // The inventory planner can use physical stock larger than the reference sheet.
    expandJob({ ...order, sheet: { width: 10000, height: 10000 } });
    const form = document.querySelector('#job-form');
    form.elements.namedItem('sheet-width').value = order.sheet.width;
    form.elements.namedItem('sheet-height').value = order.sheet.height;
    form.elements.namedItem('kerf').value = order.kerf;
    document.querySelector('#panel-rows').innerHTML = order.parts.map(partRow).join('');
    updatePanels();
    markDirty();
    report(
      `Imported ${plural(order.parts.length, 'panel row')} from ${file.name}. Save the job to keep this order.`,
      'success'
    );
  } catch (error) {
    if (request === importVersion && version === routeVersion && input.isConnected)
      report(error.message, 'error');
  }
});
main.addEventListener('input', (event) => {
  if (event.target.id === 'list-search') {
    search = event.target.value;
    visibleList();
  } else if (event.target.id !== 'order-file' && event.target.closest('form')) markDirty();
});
main.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target || target.disabled) return;
  if (target.dataset.filter) {
    filter = target.dataset.filter;
    visibleList();
    return;
  }
  if (target.dataset.cut) {
    const cutSheet = target.closest('[data-sheet]');
    const pressed = target.getAttribute('aria-pressed') !== 'true';
    cutSheet
      .querySelectorAll('[data-cut]')
      .forEach((b) => b.setAttribute('aria-pressed', String(pressed && b === target)));
    drawSheet(
      Number(cutSheet.dataset.sheet),
      job.receipt?.plan || preview.plan,
      pressed ? Number(target.dataset.cut) : null
    );
    announcement.textContent = pressed ? `Highlighted cut ${target.dataset.cut}.` : 'Showing all cuts.';
    return;
  }
  switch (target.dataset.action) {
    case 'retry':
      route();
      break;
    case 'reload-job':
      if (!dirty || window.confirm('Discard these edits and reload the saved job?')) {
        dirty = false;
        route();
      }
      break;
    case 'demo':
      run(async (active) => {
        const sample = await api('demo', 'POST', {});
        if (active()) go(jobUrl(sample.jobId), 'Sample workshop opened.');
      });
      break;
    case 'import-order':
      document.querySelector('#order-file').click();
      break;
    case 'add-panel': {
      const rows = document.querySelector('#panel-rows');
      if (rows.children.length >= 60) break;
      rows.insertAdjacentHTML('beforeend', partRow());
      updatePanels();
      markDirty();
      rows.lastElementChild.querySelector('input').focus();
      break;
    }
    case 'remove-panel': {
      const row = target.closest('.part-row');
      const next = row.nextElementSibling || row.previousElementSibling;
      if (next) {
        row.remove();
        updatePanels();
        markDirty();
        next.querySelector('input').focus();
      }
      break;
    }
    case 'preview':
      if (!job || dirty || staleJob || job.status !== 'draft') break;
      clearPlan();
      report('Planning against available stock…');
      run(
        async (active) => {
          const result = await api(endpoint() + '/preview', 'POST', { revision: job.revision });
          if (!active() || dirty) return;
          preview = result;
          showPlan(result.plan, false);
          report('');
          const output = document.querySelector('.output');
          output.setAttribute('tabindex', '-1');
          output.focus({ preventScroll: true });
          output.scrollIntoView({ block: 'start' });
          announcement.textContent = 'Cutting plan ready.';
        },
        (error) => failedJobRequest(error, true)
      );
      break;
    case 'print':
      if (!dirty && (preview || job?.receipt)) window.print();
      break;
    case 'complete': {
      if (!preview || dirty || busy || job.status !== 'draft') break;
      const sheets = preview.plan.sheets;
      const reusable = sheets.reduce(
        (n, s) => n + s.offcuts.filter((o) => o.width >= 100 && o.height >= 100).length,
        0
      );
      document.querySelector('#confirm-text').textContent =
        `Completing “${job.name}” will mark ${plural(sheets.length, 'stock item')} as used, add ${plural(reusable, 'reusable offcut')} to stock, and lock the job. Both dimensions of an offcut must be at least 100 mm to save it.`;
      dialog.showModal();
      break;
    }
  }
});
dialog.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (button?.dataset.action === 'cancel-complete') {
    dialog.close();
    return;
  }
  if (button?.dataset.action !== 'confirm-complete' || !preview || dirty || busy || job.status !== 'draft')
    return;
  const token = preview.token;
  dialog.close();
  run(
    async (active) => {
      const saved = await api(endpoint() + '/complete', 'POST', { token });
      if (!active()) return;
      preview = null;
      job = saved;
      renderJob();
      window.scrollTo(0, 0);
      main.focus({ preventScroll: true });
    },
    (error) => failedJobRequest(error)
  );
});
document.querySelector('.skip-link').addEventListener('click', (event) => {
  event.preventDefault();
  main.focus();
});
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', (event) => {
  if (dirty) {
    event.preventDefault();
    event.returnValue = '';
  }
});
const openedForPrint = [];
window.addEventListener('beforeprint', () => {
  const plan = job?.receipt?.plan || preview?.plan;
  if (plan) plan.sheets.forEach((_, index) => drawSheet(index, plan));
  for (const item of main.querySelectorAll('.placements:not([open])')) {
    item.open = true;
    openedForPrint.push(item);
  }
});
window.addEventListener('afterprint', () => {
  while (openedForPrint.length) openedForPrint.pop().open = false;
  const plan = job?.receipt?.plan || preview?.plan;
  if (plan) {
    for (const button of main.querySelectorAll('[data-cut][aria-pressed="true"]')) {
      drawSheet(Number(button.closest('[data-sheet]').dataset.sheet), plan, Number(button.dataset.cut));
    }
  }
});
route();
