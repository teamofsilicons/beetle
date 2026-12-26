// Beetle's pages on a machine of one's own, next to the server or away from it:
//
//   node pages/index.js                                      http://127.0.0.1:4748
//   BEETLE_PAGES_PORT=8080 node pages/index.js --beetle-url https://beetle.example.com --beetle-backend-url https://backend.beetle.example.com
//
// With BEETLE_DEV=1 the server is taken to be the one `npm run dev` starts on this computer.
import http from 'node:http';
import path from 'node:path';
import { onThisComputer, read, savedIn } from '../server/endpoints.js';
import { buildOf, pages, settled, WEB } from './serve.js';

const env = process.env;
const dev = env.BEETLE_DEV === '1';
const beetle = Number(env.BEETLE_PORT) || 4747;
const port = Number(env.BEETLE_PAGES_PORT) || beetle + 1;
const bind = env.BEETLE_PAGES_BIND || '127.0.0.1';
const { addresses, given } = read({
  args: process.argv.slice(2), env, saved: savedIn(path.resolve(env.BEETLE_DATA || path.join(WEB, '../data'))),
  usual: dev ? onThisComputer(beetle, port) : {},
});

const answer = pages({ addresses, given, build: settled(buildOf), dev });
http.createServer((req, res) => {
  answer(req, res).catch((e) => { console.error(`[beetle pages] ${req.url}: ${e.stack || e}`); if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end('Something went wrong.'); });
}).listen(port, bind, () => console.log(`[beetle pages] http://${bind}:${port}  for ${addresses.beetle.page}, with the server at ${addresses.beetle.backend}`));
