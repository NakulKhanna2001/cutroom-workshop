// Exercise a real browser and a temporary SQLite workshop; no user's jobs are touched.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { WorkshopStore } from '../workshop/store.js';
import { createWorkshopServer } from '../workshop/http.js';

const temporary = await mkdtemp(join(tmpdir(), 'cutroom-browser-'));
const store = new WorkshopStore(join(temporary, 'workshop.sqlite'));
const server = createWorkshopServer(store);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = 'http://127.0.0.1:' + server.address().port;
const capture = process.env.WORKSHOP_CAPTURE_DIR;
let browser;

async function measureLayout(page) {
  for (const width of [320, 390, 768, 1360]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `Page overflow at ${width} px on ${page.url()}`);
  }
}

async function signOff(page) {
  await page.getByRole('button', { name: 'Complete job', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm completion' }).click();
}

try {
  browser = await chromium.launch({ headless: true });
  const errors = [];
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
  const page = await context.newPage();
  await page.goto(address);
  await page.getByRole('button', { name: 'Try sample workshop' }).click();
  await page.getByRole('heading', { name: 'Entryway cabinet', exact: true }).waitFor();
  const cabinetUrl = page.url();
  await page.getByRole('button', { name: 'Preview cutting plan' }).click();
  await page.locator('.cut-sheet .cut-diagram').first().waitFor();
  assert.equal(await page.locator('.cut-sheet .cut-diagram').count(), 2);
  await page.locator('[data-cut="1"]').click();
  assert.equal(await page.locator('.highlight-label').first().textContent(), 'Cut 1');
  await measureLayout(page);
  if (capture) {
    await mkdir(capture, { recursive: true });
    await page.locator('.output').evaluate(el => el.scrollIntoView({block:'start'}));
    await page.screenshot({ path: join(capture, 'workshop-plan.png') });
  }

  // The drawer can use the existing shop remnant until the cabinet actually consumes it.
  const second = await context.newPage();
  await second.goto(address);
  await second.getByRole('link', { name: /Drawer divider/ }).click();
  await second.getByRole('button', { name: 'Preview cutting plan' }).click();
  await second.locator('.cut-diagram').first().waitFor();
  assert.equal(await second.locator('.sheet-head h3').first().textContent(), 'Demo shop remnant');
  await signOff(page);
  await page.getByRole('heading', { name: 'Cutting record' }).waitFor();
  await signOff(second);
  await second.getByRole('alert').filter({ hasText:/stock/i }).waitFor();
  assert.equal(await second.locator('[data-action=complete]').count(), 0);
  await second.getByRole('button', { name: 'Preview cutting plan' }).click();
  await second.locator('.cut-diagram').first().waitFor();
  assert.match(await second.locator('.sheet-head h3').first().textContent(), /Entryway cabinet/);
  await signOff(second);
  await second.getByRole('heading', { name: 'Cutting record' }).waitFor();
  await page.goto(cabinetUrl);
  await page.getByRole('heading', { name: 'Cutting record' }).waitFor();
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('.cut-sheet:visible').count(), 2);
  assert.equal(await page.locator('.topbar').isVisible(), false);
  const pdf = await page.pdf({ format:'A4', printBackground:true,
    ...(capture ? { path:join(capture, 'cabinet-workshop-receipt.pdf') } : {}) });
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  await page.emulateMedia({ media: 'screen' });

  await page.locator('nav').getByRole('link', { name: 'Stock', exact: true }).click();
  await page.locator('.stock-history').filter({ hasText: /Entryway cabinet/ }).first().waitFor();
  assert.ok(await page.locator('.stock-history').filter({ hasText:/Entryway cabinet/ }).filter({ hasText:/Drawer divider/ }).count());
  await measureLayout(page);
  if (capture) {
    await page.screenshot({ path:join(capture, 'workshop-stock.png') });
  }
  await page.getByRole('link', {name:'Add stock',exact:true}).click();
  const stockForm = page.locator('#stock-form');
  await stockForm.locator('[name=name]').fill('New rack');
  await stockForm.locator('[name=material]').fill('Maple');
  await stockForm.locator('[name=quantity]').fill('2');
  await stockForm.getByRole('button', {name:'Add to stock'}).click();
  await page.getByRole('heading', {name:'Stock register'}).waitFor();
  assert.equal(await page.locator('.stock-name').filter({hasText:'New rack'}).count(),2);

  await page.locator('nav').getByRole('link',{name:'Jobs',exact:true}).click();
  await page.getByRole('link',{name:'New job'}).click();
  const form=page.locator('#job-form');
  await form.locator('[name=name]').fill('Imported shelves');
  await form.locator('[name=material]').fill('Maple');
  const example=fileURLToPath(new URL('../examples/shelves.json',import.meta.url));
  await page.locator('#order-file').setInputFiles(example);
  await page.locator('#feedback').getByText(/Imported/).waitFor();
  await page.getByRole('button',{name:'Create job'}).click();
  await page.getByRole('heading',{name:'Imported shelves'}).waitFor();
  await page.getByRole('button',{name:'Preview cutting plan'}).click();
  await page.locator('.cut-diagram').first().waitFor();
  await page.locator('[name=part-quantity]').fill('3');
  assert.equal(await page.getByRole('button',{name:'Preview cutting plan'}).isDisabled(),true);
  assert.equal(await page.locator('[data-action=complete]').count(),0);
  await page.getByRole('button',{name:'Save changes'}).click();
  await page.locator('#feedback').getByText('Changes saved.').waitFor();
  await page.getByRole('link',{name:'Sheet calculator'}).click();
  await page.locator('#results:visible').waitFor();
  assert.deepEqual(await page.locator('#metrics dd').allTextContents(),['1','6','85.0%','10']);
  assert.deepEqual(errors, []);
  console.log('Browser workflow passed: inventory intake, job import/edit, two jobs sharing a remnant, stale preview recovery, printable receipt, mobile layouts and the original calculator.');
} finally {
  if (browser) await browser.close();
  await new Promise(done => server.close(done));
  store.close();
  await rm(temporary, { recursive:true, force:true });
}
