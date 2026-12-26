// Beetle's pages (pages/serve.js) on a port of their own, for a test. `addresses`, by the setting's name, as in
// addresses.json: { 'beetle-backend-url': host.url }.
import { once } from 'node:events';
import http from 'node:http';
import { read } from '../../server/endpoints.js';
import { pages } from '../../pages/serve.js';

export async function createPages(addresses = {}, more = {}) {
  const server = http.createServer((req, res) => { answer(req, res).catch((e) => { res.writeHead(500); res.end(String(e.stack)); }); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  const answer = pages({ ...read({ saved: { 'beetle-url': url, ...addresses } }), ...more });
  return { url, close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }) };
}
