import { exampleJob, expandJob } from './model.js';
import { solve } from './solver.js';
import { verifyPlan } from './verify.js';
import { makeDiagram } from './diagram.js';

function calculate(job) {
  const plan = solve(job);
  return {method: plan.method, lowerBound: plan.lowerBound, ...verifyPlan(job, plan)};
}

if (typeof document === 'undefined') {
  self.onmessage = ({data}) => {
    try {
      self.postMessage({result: calculate(data)});
    } catch (error) {
      self.postMessage({error: error.message});
    }
  };
} else {
  startPlanner();
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const graphic = document.createElementNS(ns, 'svg');
  graphic.setAttribute('class', 'icon');
  graphic.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#i-' + name);
  graphic.append(use);
  return graphic;
}

function codeFor(index) {
  const last = String.fromCharCode(65 + index % 26);
  return index < 26 ? last : codeFor(Math.floor(index / 26) - 1) + last;
}

function panelField(name, type, value) {
  const input = element('input');
  input.type = type;
  input.name = name;
  input.dataset.field = name;
  if (name === 'canRotate') {
    input.checked = value;
  } else {
    input.required = true;
    input.value = value;
  }
  if (type === 'number') {
    input.step = 1;
    input.min = 1;
    input.max = name === 'quantity' ? 60 : 10000;
    input.inputMode = 'numeric';
  }
  if (name === 'id') input.maxLength = 60;
  return input;
}

function createRow(part) {
  const row = element('div', 'part-row');
  row.setAttribute('role', 'group');
  const top = element('div', 'row-heading');
  const code = element('span', 'part-code');
  code.setAttribute('aria-hidden', 'true');
  const name = panelField('id', 'text', part.id);
  const remove = element('button', 'remove-button');
  remove.type = 'button';
  remove.dataset.remove = '';
  remove.append(icon('remove'));
  top.append(code, name, remove);
  const fields = element('div', 'part-fields');
  for (const [key, caption] of [['width', 'Width (mm)'], ['height', 'Height (mm)'], ['quantity', 'Qty']]) {
    const label = element('label', '', caption);
    label.append(panelField(key, 'number', part[key]));
    fields.append(label);
  }
  const rotation = element('label', 'rotation');
  rotation.append(panelField('canRotate', 'checkbox', part.canRotate), document.createTextNode('Allow 90°'));
  rotation.title = 'Allow a quarter-turn from the entered orientation. Width follows the stock grain.';
  row.append(top, fields, rotation);
  return row;
}

function readRow(row) {
  const input = field => row.querySelector('[data-field="' + field + '"]');
  return {
    id: input('id').value.trim(),
    width: input('width').valueAsNumber,
    height: input('height').valueAsNumber,
    quantity: input('quantity').valueAsNumber,
    canRotate: input('canRotate').checked
  };
}

function plural(count, singular, multiple = singular + 's') {
  return count + ' ' + (count === 1 ? singular : multiple);
}

function table(headers, rows, className = '') {
  const grid = element('table', className);
  const header = grid.createTHead().insertRow();
  for (const text of headers) {
    const th = element('th', '', text);
    th.scope = 'col';
    header.append(th);
  }
  const body = grid.createTBody();
  for (const values of rows) {
    const tr = body.insertRow();
    for (const value of values) {
      const cell = tr.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value;
    }
  }
  const wrap = element('div', 'table-wrap');
  wrap.append(grid);
  return wrap;
}

function cutTable(sheet, interactive, selectedCut) {
  if (!sheet.cuts.length) return element('p', 'empty-cuts', 'The panel uses the full sheet. No cuts are required.');
  const rows = sheet.cuts.map(cut => {
    const number = element(interactive ? 'button' : 'span', 'cut-number', cut.number);
    if (interactive) {
      number.type = 'button';
      number.dataset.cut = cut.number;
      number.setAttribute('aria-label', 'Highlight cut ' + cut.number + ' on the sheet');
      number.setAttribute('aria-pressed', String(cut.number === selectedCut));
      number.title = 'Highlight cut ' + cut.number;
    }
    const path = element('span', 'piece-path', cut.path);
    const size = element('small', 'workpiece-size', cut.width + ' × ' + cut.height + ' mm');
    const workpiece = element('span', 'workpiece');
    workpiece.append(path, size);
    const edge = cut.axis === 'x' ? 'left' : 'top';
    const measure = element('span', 'measure');
    measure.append(element('strong', '', cut.at + ' mm'), document.createTextNode(' from ' + edge));
    const direction = element('span', 'direction');
    direction.append(element('i', 'axis axis-' + cut.axis), document.createTextNode(cut.axis === 'x' ? 'Vertical' : 'Horizontal'));
    return [number, workpiece, direction, measure];
  });
  return table(['Cut', 'Workpiece', 'Direction', 'Measure'], rows, 'cut-table');
}

function locationTables(sheet, info) {
  const block = element('div', 'locations');
  const panelSection = element('section', 'panel-locations');
  const offcutSection = element('section', 'offcut-locations');
  const panels = sheet.pieces.map(piece => [
    info.get(piece.id).code + ' · ' + piece.id + ' #' + piece.instance,
    element('span', 'piece-path', piece.path),
    piece.width + ' × ' + piece.height,
    piece.x + ', ' + piece.y,
    piece.rotated ? '90°' : '0°'
  ]);
  panelSection.append(
    element('h3', '', 'Panel placements'),
    element('p', 'location-note', 'Positions are measured from the top-left corner of the sheet, in millimetres.'),
    table(['Panel', 'Workpiece', 'Size (mm)', 'X, Y (mm)', 'Turn'], panels)
  );
  offcutSection.append(element('h3', '', 'Offcuts'));
  if (sheet.offcuts.length) {
    offcutSection.append(table(['Workpiece', 'Size (mm)', 'X, Y (mm)'], sheet.offcuts.map(piece => [
      element('span', 'piece-path', piece.path),
      piece.width + ' × ' + piece.height,
      piece.x + ', ' + piece.y
    ])));
  } else offcutSection.append(element('p', 'location-note', 'This sheet has no offcuts.'));
  block.append(panelSection, offcutSection);
  return block;
}

function makeLegend() {
  const legend = element('div', 'legend');
  for (const [key, label] of [['panel', 'Panel'], ['offcut', 'Offcut'], ['cut', 'Saw cut']]) {
    const item = element('span');
    item.append(element('i', 'swatch ' + key + '-swatch'), document.createTextNode(label));
    legend.append(item);
  }
  return legend;
}

function buildPrintPages(result, job, info) {
  const pages = document.createDocumentFragment();
  result.sheets.forEach((sheet, i) => {
    const page = element('article', 'print-sheet');
    if (sheet.cuts.length <= 14 && sheet.pieces.length <= 9 && sheet.offcuts.length <= 10) {
      page.classList.add('compact-sheet');
    }
    const head = element('header', 'print-head');
    head.append(element('strong', '', 'Sheet Cutting Planner'), element('span', '', 'Sheet ' + (i + 1) + ' of ' + result.sheets.length));
    const method = result.method === 'exact' ? 'Exact minimum sheet count' : 'Heuristic layout, lower bound ' + result.lowerBound;
    const metadata = job.sheet.width + ' × ' + job.sheet.height + ' mm stock  ·  ' + job.kerf + ' mm blade kerf  ·  ' + method;
    const diagram = element('div', 'print-diagram');
    diagram.append(makeDiagram(sheet, job.sheet, info, 'print-' + i, i));
    page.append(head, element('h1', '', 'Sheet ' + (i + 1)), element('p', 'print-meta', metadata), diagram, makeLegend());
    page.append(
      element('h2', '', 'Cut sequence'),
      element('p', 'location-note', 'Measure on the named workpiece. A is the left or top piece. B is the right or bottom piece. Keep the blade on the right or bottom side of the mark.'),
      cutTable(sheet, false, null),
      locationTables(sheet, info)
    );
    pages.append(page);
  });
  return pages;
}

function startPlanner() {
  const get = id => document.getElementById(id);
  if (location.protocol === 'http:' && ['/planner', '/index.html'].includes(location.pathname)) {
    get('workshop-home').hidden = false;
  }
  const rows = get('part-rows');
  let version = 0;
  let timer;
  let worker;
  let current;
  let sheetIndex = 0;
  let selectedCut = null;
  let pendingPanelNumber = 1;
  let importRequest = 0;

  function rowLabels() {
    [...rows.children].forEach((row, index) => {
      const code = codeFor(index);
      row.querySelector('.part-code').textContent = code;
      row.setAttribute('aria-label', 'Panel ' + code);
      row.querySelector('[data-field="id"]').setAttribute('aria-label', 'Panel ' + code + ' name');
      const remove = row.querySelector('[data-remove]');
      remove.setAttribute('aria-label', 'Remove panel ' + code);
      remove.title = 'Remove panel ' + code;
    });
    get('type-count').textContent = plural(rows.children.length, 'type');
    get('add-panel').disabled = rows.children.length >= 60;
  }

  function readJob() {
    return {
      sheet: {width: get('sheet-width').valueAsNumber, height: get('sheet-height').valueAsNumber},
      kerf: get('kerf').valueAsNumber,
      parts: [...rows.children].map(readRow)
    };
  }

  function fillJob(job) {
    get('sheet-width').value = job.sheet.width;
    get('sheet-height').value = job.sheet.height;
    get('kerf').value = job.kerf;
    rows.replaceChildren(...job.parts.map(createRow));
    sheetIndex = 0;
    rowLabels();
  }

  function orderFeedback(message, isError = false) {
    const note = get('order-feedback');
    note.hidden = !message;
    note.classList.toggle('order-error', isError);
    note.textContent = message;
  }

  function showMessage(title, detail, error = false) {
    const box = get('plan-message');
    box.classList.toggle('message-error', error);
    box.hidden = false;
    const contents = element('div');
    contents.append(element('h2', '', title));
    if (detail) contents.append(element('p', '', detail));
    box.replaceChildren(icon(error ? 'alert' : 'panels'), contents);
    get('plan-status').textContent = title + (detail ? '. ' + detail : '');
    get('print-pages').replaceChildren(element('p', '', title + (detail ? '. ' + detail : '')));
  }

  function paintDiagram() {
    const sheet = current.result.sheets[sheetIndex];
    const container = get('sheet-diagram');
    const width = container.clientWidth || get('plan').clientWidth;
    container.replaceChildren(makeDiagram(sheet, current.job.sheet, current.info, 'active-drawing', sheetIndex, selectedCut, width));
  }

  function showSheet(index) {
    sheetIndex = index;
    selectedCut = null;
    const {result, job, info} = current;
    const sheet = result.sheets[index];
    get('sheet-heading').textContent = 'Sheet ' + (index + 1);
    get('stock-dims').textContent = job.sheet.width + ' × ' + job.sheet.height + ' mm';
    get('sheet-select').value = String(index);
    get('prev-sheet').disabled = index === 0;
    get('next-sheet').disabled = index === result.sheets.length - 1;
    get('sequence-count').textContent = plural(sheet.cuts.length, 'cut');
    get('cut-list').replaceChildren(cutTable(sheet, true, null));
    get('placements').replaceChildren(locationTables(sheet, info));
    const materialArea = element('p', 'area-totals');
    const fmt = number => number.toLocaleString('en-US') + ' mm²';
    materialArea.textContent = 'Whole job totals · Panels ' + fmt(result.totals.partArea) + ' · Offcuts ' + fmt(result.totals.offcutArea) + ' · Saw kerf ' + fmt(result.totals.kerfArea) + '.';
    get('placements').append(materialArea);
    paintDiagram();
  }

  function displayResult(job, result) {
    const info = new Map(job.parts.map((part, i) => [part.id, {index: i, code: codeFor(i)}]));
    current = {job, result, info};
    const method = get('method');
    const exact = result.method === 'exact';
    method.replaceChildren(icon(exact ? 'check' : 'panels'), document.createTextNode(exact ? 'Exact sheet minimum' : 'Heuristic layout'));
    method.title = exact ? 'Minimum sheet count for full-span guillotine cuts.' : 'Feasible layout found by a heuristic. Sheet-count lower bound ' + result.lowerBound + '.';
    method.hidden = false;
    method.classList.toggle('is-heuristic', !exact);
    const panelCount = result.sheets.reduce((sum, sheet) => sum + sheet.pieces.length, 0);
    const values = [
      [exact ? 'Stock sheets' : 'Stock sheets (bound ' + result.lowerBound + ')', result.sheets.length],
      ['Panels placed', panelCount],
      ['Material yield', (result.totals.utilization * 100).toFixed(1) + '%'],
      ['Saw cuts', result.totals.cutCount]
    ];
    const metrics = values.map(([label, value]) => {
      const item = element('div');
      item.append(element('dt', '', label), element('dd', '', value));
      return item;
    });
    get('metrics').replaceChildren(...metrics);
    get('sheet-select').replaceChildren(...result.sheets.map((sheet, i) => new Option((i + 1) + ' of ' + result.sheets.length, i)));
    get('sheet-navigation').hidden = result.sheets.length === 1;
    showSheet(Math.min(sheetIndex, result.sheets.length - 1));
    get('results').hidden = false;
    get('plan-message').hidden = true;
    get('print-pages').replaceChildren(buildPrintPages(result, job, info));
    get('print-plan').disabled = false;
    get('plan-status').textContent = 'Cutting plan ready. ' + plural(result.sheets.length, 'sheet') + ', ' + plural(panelCount, 'panel') + ', ' + plural(result.totals.cutCount, 'cut') + '.';
  }

  function recalculate(delay = 180) {
    const revision = ++version;
    clearTimeout(timer);
    if (worker) {
      worker.terminate();
      worker = undefined;
    }
    current = undefined;
    get('results').hidden = true;
    get('method').hidden = true;
    get('print-plan').disabled = true;
    get('save-order').disabled = true;
    const job = readJob();
    try {
      expandJob(job);
    } catch (error) {
      showMessage('Check the job inputs', error.message, true);
      return;
    }
    get('save-order').disabled = false;
    showMessage('Calculating cutting plan…', '');
    timer = setTimeout(() => {
      function receive(data) {
        if (revision !== version) return;
        if (worker) worker.terminate();
        worker = undefined;
        if (data.error) showMessage('Could not calculate the plan', data.error, true);
        else displayResult(job, data.result);
      }
      function onMainThread() {
        if (revision !== version) return;
        try {
          receive({result: calculate(job)});
        } catch (error) {
          receive({error: error.message});
        }
      }
      const workerUrl = document.querySelector('script[src="./src/app.js"]')?.src;
      if (!workerUrl) {
        onMainThread();
        return;
      }
      try {
        worker = new Worker(workerUrl, {type: 'module'});
        worker.onmessage = ({data}) => receive(data);
        worker.onerror = event => {
          event.preventDefault();
          onMainThread();
        };
        worker.postMessage(job);
      } catch {
        onMainThread();
      }
    }, delay);
  }

  get('sheet-width').max = get('sheet-height').max = 10000;
  get('kerf').max = 100;
  fillJob(exampleJob());

  get('open-order').addEventListener('click', () => get('order-file').click());
  get('order-file').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const request = ++importRequest;
    const startVersion = version;
    try {
      const text = await file.text();
      if (request !== importRequest) return;
      let job;
      try { job = JSON.parse(text.replace(/^\uFEFF/, '')); }
      catch { throw new Error('Choose a valid JSON order file.'); }
      expandJob(job);
      if (startVersion !== version) {
        orderFeedback('The inputs changed while the file was opening. Open the order again to replace them.', true);
        return;
      }
      fillJob(job);
      recalculate(0);
      orderFeedback('Opened ' + file.name + '.');
    } catch (error) {
      if (request === importRequest) orderFeedback('Could not open ' + file.name + '. ' + error.message, true);
    }
  });
  get('save-order').addEventListener('click', () => {
    const job = readJob();
    try { expandJob(job); } catch (error) {
      orderFeedback(error.message, true);
      return;
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(job, null, 2) + '\n'], {type: 'application/json'}));
    const link = element('a');
    link.href = url;
    link.download = 'cutting-order.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    orderFeedback('Downloaded cutting-order.json.');
  });
  let planWidth = get('plan').clientWidth;
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      if (width !== planWidth && current) paintDiagram();
      planWidth = width;
    }).observe(get('plan'));
  }

  get('job-form').addEventListener('submit', event => event.preventDefault());
  get('job-form').addEventListener('input', () => {
    orderFeedback('');
    recalculate();
  });
  get('add-panel').addEventListener('click', () => {
    const job = readJob();
    const ids = new Set(job.parts.map(part => part.id));
    let id;
    do { id = 'Panel ' + pendingPanelNumber++; } while (ids.has(id));
    const row = createRow({id, width: Math.min(600, job.sheet.width || 600), height: Math.min(300, job.sheet.height || 300), quantity: 1, canRotate: true});
    rows.append(row);
    rowLabels();
    const nameInput = row.querySelector('[data-field="id"]');
    nameInput.focus();
    nameInput.select();
    recalculate();
  });
  rows.addEventListener('click', event => {
    const remove = event.target.closest('[data-remove]');
    if (!remove) return;
    const row = remove.closest('.part-row');
    const next = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    rowLabels();
    (next?.querySelector('[data-field="id"]') || get('add-panel')).focus();
    recalculate();
  });
  function selectSheet(index) {
    if (!current || index < 0 || index >= current.result.sheets.length) return;
    showSheet(index);
    get('plan-status').textContent = 'Showing sheet ' + (index + 1) + ' of ' + current.result.sheets.length + '.';
  }
  get('sheet-select').addEventListener('change', event => selectSheet(Number(event.target.value)));
  get('prev-sheet').addEventListener('click', () => selectSheet(sheetIndex - 1));
  get('next-sheet').addEventListener('click', () => selectSheet(sheetIndex + 1));
  get('cut-list').addEventListener('click', event => {
    const button = event.target.closest('[data-cut]');
    if (!button || !current) return;
    const number = Number(button.dataset.cut);
    selectedCut = selectedCut === number ? null : number;
    for (const control of get('cut-list').querySelectorAll('[data-cut]')) {
      control.setAttribute('aria-pressed', String(Number(control.dataset.cut) === selectedCut));
    }
    paintDiagram();
    get('plan-status').textContent = selectedCut === null ? 'Showing all cuts.' : 'Highlighted cut ' + selectedCut + ' on sheet ' + (sheetIndex + 1) + '.';
  });
  get('print-plan').addEventListener('click', () => { if (current) window.print(); });
  recalculate(0);
}
