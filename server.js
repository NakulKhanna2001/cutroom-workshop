// Local preview for native browser modules. Serve only the application's assets.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' };
const port = Number(process.env.PORT ?? 4173);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('PORT must be a whole number between 0 and 65535.');
  process.exit(1);
}
const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const path = (req.url ?? '').split('?')[0];
  const asset = path === '/' ? '/index.html' : path;
  if (asset !== '/index.html' && !/^\/src\/[A-Za-z0-9_-]+\.(?:js|css|svg)$/.test(asset)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const bytes = await readFile(new URL('.' + asset, import.meta.url));
    const ext = asset.split('.').pop();
    res.writeHead(200, { 'Content-Type': types[ext] + '; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch (error) {
    res.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
});
server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is busy. Choose another with PORT=4174 npm start.` : error.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => {
  console.log(`Sheet Cutting Planner: http://127.0.0.1:${server.address().port}/`);
});
