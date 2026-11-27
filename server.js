import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorkshopServer } from './workshop/http.js';
import { WorkshopStore } from './workshop/store.js';

const port = Number(process.env.PORT ?? 4173);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('PORT must be a whole number between 0 and 65535.');
  process.exit(1);
}

const defaultFile = fileURLToPath(new URL('./.workshop/workshop.sqlite', import.meta.url));
const filename = resolve(process.env.WORKSHOP_DB || defaultFile);
const store = new WorkshopStore(filename);
const server = createWorkshopServer(store);
server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is busy. Choose another with PORT=4174 npm start.` : error.message);
  store.close();
  process.exitCode = 1;
});
server.on('close', () => store.close());
server.listen(port, '127.0.0.1', () => {
  console.log(`Cutting workshop: http://127.0.0.1:${server.address().port}/`);
  console.log(`Workshop database: ${filename}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close());
}
