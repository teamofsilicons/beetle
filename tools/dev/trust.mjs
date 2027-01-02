// A Beetle that already asks for the age and the terms, takes reports, blocks, copies and deletes: for whoever builds the
// screens, until server/index.js has the lines for it (docs/trust.md, "The hooks"). It starts Beetle in dev mode, here in
// this process, and stands in front of it: the new addresses and the door are answered by the real modules, the rest by Beetle.
//
//   npm run dev:trust          http://127.0.0.1:4747, signed in as c:dev. BEETLE_PORT, BEETLE_DATA and the rest as ever
//
// Put the account where you want to see something (the whole list: POST it without `to`):
//   curl -XPOST localhost:4747/api/dev/trust -H 'content-type: application/json' -d '{"to":"new"}'
// To report messages between people, run tools/dev/fakedm.mjs beside it, as tools/dev/README.md says.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const env = process.env;
const port = Number(env.BEETLE_PORT || env.PORT || 4747);
Object.assign(env, { BEETLE_DEV: '1', BEETLE_FAKE_OMNI: env.BEETLE_FAKE_OMNI || '1', BEETLE_DATA: env.BEETLE_DATA || path.join(root, '.claude/dev-data/trust'), BEETLE_PORT: '0' });

// Beetle's own server is made as it always is; only its listening place is another.
let beetle;
const create = http.createServer;
http.createServer = (...args) => { const s = create.call(http, ...args); beetle ||= s; return s; };
await import('../../server/index.js');
http.createServer = create;
const { front } = await import('./trust-front.mjs');
const server = http.createServer({ requestTimeout: 3600e3 }, front(beetle));
server.on('upgrade', (req, socket, head) => beetle.emit('upgrade', req, socket, head));
server.listen(port, '127.0.0.1', () => console.log(`[trust] http://127.0.0.1:${port}   use this address: it has the age step, terms, reports and the rest`));
