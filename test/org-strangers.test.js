// Every address of a silicon there is in server/, asked by somebody who has nothing to do with it. A new address is in here by itself:
// it may say no, or that what was sent isn't right, and never anything of the silicon.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createWorld } from './standins/orgs-world.js';

const w = await createWorld();
test.after(() => w.close());
const server = new URL('../server/', import.meta.url);
const routes = fs.readdirSync(server).filter((n) => n.endsWith('.js')).flatMap((n) => [...fs.readFileSync(new URL(n, server), 'utf8').matchAll(/\bon\('([A-Z]+)', ?'(\/api\/silicons\/:h\b[^']*)'/g)].map((m) => [m[1], m[2]]));

// who asks, and of which: an individual and another organization of Acme's, a work account of an individual's, and a member and a guest of
// one of Acme's that isn't for them.
const STRANGERS = [['c:lee', 'pebble.acme'], ['c:dev.globex', 'pebble.acme'], ['c:dev', 'pebble.acme'], ['c:lee', 'scout'], ['c:dev.acme', 'scout'], ['c:bochen.acme', 'ledger.acme'], ['c:sam', 'atlas.acme']];

test('no address of a silicon tells somebody else anything', async () => {
  assert.ok(routes.length > 35, `${routes.length} addresses found`);
  const wrong = [];
  for (const [who, h] of STRANGERS) await Promise.all(routes.map(async ([method, route]) => {
    const url = route.replace(':h', h).replace(/:path\*/, 'x.txt').replace(/:[a-z]+\*?/gi, 'x');
    const late = new AbortController();
    const r = await Promise.race([w.as(who, method, url, ['GET', 'DELETE'].includes(method) ? undefined : {}), new Promise((done) => { const t = setTimeout(() => done({ status: 'a stream' }), 20000); late.signal.addEventListener('abort', () => clearTimeout(t)); })]);
    late.abort();
    if (![403, 404].includes(r.status) && !(r.status === 400 && r.body?.error?.code === 'invalid_input')) wrong.push(`${who} ${method} ${url}: ${r.status} ${JSON.stringify(r.body ?? '').slice(0, 200)}`);
  }));
  assert.deepEqual(wrong, []);
});
