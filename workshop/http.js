import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const publicPages = new Map([
  ['/', 'workshop.html'], ['/workshop', 'workshop.html'], ['/workshop.html', 'workshop.html'],
  ['/planner', 'index.html'], ['/index.html', 'index.html'],
]);
const mime = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' };

function problem(status, message) {
  return Object.assign(new Error(message), { status });
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function requestObject(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw problem(415, 'Send the request as application/json.');
  }
  const chunks = [];
  let length = 0;
  const limit = 128 * 1024;
  if (Number(req.headers['content-length']) > limit) {
    req.resume();
    throw problem(413, 'Request is too large.');
  }
  for await (const chunk of req) {
    length += chunk.length;
    if (length <= limit) chunks.push(chunk);
  }
  if (length > limit) throw problem(413, 'Request is too large.');
  let value;
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw problem(400, 'Request must contain valid JSON.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw problem(400, 'Send a JSON object.');
  return value;
}

async function api(req, res, path, store) {
  const method = req.method;
  const resource = path.match(/^\/api\/jobs\/([\w-]+)(?:\/(preview|complete))?$/);
  if (path === '/api/jobs' && method === 'GET') return json(res, 200, store.listJobs());
  if (path === '/api/stock' && method === 'GET') return json(res, 200, store.listStock());
  if (resource && !resource[2] && method === 'GET') return json(res, 200, store.getJob(resource[1]));
  const methods = resource ? (resource[2] ? ['POST'] : ['GET', 'PUT'])
    : ({ '/api/demo': ['POST'], '/api/jobs': ['GET', 'POST'], '/api/stock': ['GET', 'POST'] })[path];
  if (!methods) throw problem(404, 'Endpoint not found.');
  if (!methods.includes(method)) {
    res.setHeader('Allow', methods.join(', '));
    throw problem(405, 'Method not allowed.');
  }
  // A workstation can be visited from its own browser or a local CLI.
  const origin = req.headers.origin;
  if (origin && origin !== 'http://' + req.headers.host) throw problem(403, 'Open the workshop on its local address to make changes.');
  const body = await requestObject(req);
  if (path === '/api/stock') return json(res, 201, store.addStock(body));
  if (path === '/api/jobs') return json(res, 201, store.createJob(body));
  if (path === '/api/demo') return json(res, 200, store.ensureDemo());
  const [, id, action] = resource;
  if (action === 'preview') return json(res, 200, store.preview(id, body));
  if (action === 'complete') return json(res, 200, store.complete(id, body));
  return json(res, 200, store.updateJob(id, body));
}

export function createWorkshopServer(store) {
  return createServer(async (req, res) => {
    try {
      if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(req.headers.host ?? '')) {
        throw problem(403, 'Use the local workshop address.');
      }
      const path = (req.url ?? '').split('?')[0];
      if (path.startsWith('/api/')) { await api(req, res, path, store); return; }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        throw problem(405, 'Method not allowed.');
      }
      if (path === '/planner/' || path === '/workshop/') {
        res.writeHead(308, { Location: path.slice(0, -1) }).end(); return;
      }
      let asset = publicPages.get(path);
      if (!asset && /^\/src\/[A-Za-z0-9_-]+\.(?:js|css|svg)$/.test(path)) asset = path.slice(1);
      if (!asset) throw problem(404, 'Page not found.');
      const data = await readFile(new URL('../' + asset, import.meta.url));
      res.writeHead(200, { 'Content-Type': mime[asset.split('.').pop()] + '; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch (err) {
      const status = err.status ?? (err.code === 'ENOENT' ? 404 : 500);
      if (status === 500) console.error(err);
      json(res, status, status === 500 ? { error: 'The workshop could not complete this request.' } : { error: err.message });
    }
  });
}
