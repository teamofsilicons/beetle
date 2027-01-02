// A name with a dot belongs to an organization, and is taken everywhere a name is taken: in Beetle's records, for its
// folders, its photo, its log, and by the root helper that makes its Linux user and its unit.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.BEETLE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-names-'));
test.after(() => fs.rmSync(process.env.BEETLE_DATA, { recursive: true, force: true }));
const records = await import('../server/records.js');
const orgs = await import('../server/orgs.js');
const logs = await import('../deploy/import-logs.js');

const GOOD = ['scout', 'a-b', 'my_bot-2', 'pebble.acme', 'pebble.a_b', 'p3b.acme-labs', `${'a'.repeat(30)}.${'b'.repeat(30)}`];
const BAD = ['', 'ab', '.acme', 'pebble.', 'pebble.ac', 'pebble.acme.x', '../pebble', 'pebble/acme', 'pebble..acme', 'Pebble.acme', 'pebble.acme\n', '-pebble.acme', 'pebble-.acme', `${'a'.repeat(31)}.acme`, `pebble.${'b'.repeat(31)}`];

test('a handle is taken with an organization after one dot, and nothing else with a dot', () => {
  for (const h of GOOD) assert.ok(records.FULL_HANDLE.test(h), h);
  for (const h of BAD) assert.ok(!records.FULL_HANDLE.test(h), JSON.stringify(h));
  assert.ok(!records.HANDLE.test('pebble.acme'), 'one typed by a person holds none');
});

test('each Home has a name of its own', () => {
  const names = ['c:acme', 'org:acme', 'org:acme-r1', 'c:o_acme', 'c:alex.acme', 'c:alex'].map(records.safe);
  assert.equal(new Set(names).size, names.length);
  assert.equal(records.safe('c:alex'), 'c_alex');
  assert.equal(records.safe('org:acme'), 'o_acme');
  for (const odd of ['org:', 'org:a', 'org:acme/../x', 'org:acme/r1', 'org:Acme', 'org:acme/', 'org:acme.x']) assert.match(records.safe(odd), /^x_[0-9a-f]{40}$/, odd);
});

test('the part after the dot says which organization', () => {
  for (const [id, org] of [['c:alex.acme', 'acme'], ['si:pebble.acme', 'acme'], ['c:alex', null], ['si:scout', null], ['org:acme', null], ['g:team.acme', null], ['c:a.b.c', null], ['', null], [null, null]]) assert.equal(orgs.orgOf(id), org, String(id));
  assert.equal(orgs.shortOf('c:alex.acme'), 'alex');
  assert.equal(orgs.shortOf('si:scout'), 'scout');
});

test('the root helper takes the same names, and no others', () => {
  const ask = `
import sys; sys.dont_write_bytecode = True
import importlib.machinery, importlib.util, json
l = importlib.machinery.SourceFileLoader("helper", ${JSON.stringify(path.join(root, 'deploy', 'beetle-home'))})
m = importlib.util.module_from_spec(importlib.util.spec_from_loader("helper", l)); l.exec_module(m)
d = json.load(sys.stdin)
print(json.dumps({"handle": [bool(m.HANDLE_RE.match(x)) for x in d["handles"]], "unit": [bool(m.UNIT_RE.match(f"beetle-si-20001-{x}.service")) for x in d["handles"]],
  "trash": [bool(m.TRASH_RE.match(f"{x}-1767312000000")) for x in d["handles"]], "home": [bool(m.HOME_RE.match(x)) for x in d["homes"]], "cpu": [bool(m.CPU_RE.match(x)) for x in d["cpu"]]}))`;
  const handles = [...GOOD, ...BAD];
  const got = JSON.parse(execFileSync('python3', ['-c', ask], { input: JSON.stringify({ handles, homes: ['o_acme', 'o_acme.r1', 'c_alex.acme', '../o_acme', ''], cpu: ['150%', '2G', '0%', '150'] }), encoding: 'utf8' }));
  assert.deepEqual(got.handle, handles.map((h) => records.FULL_HANDLE.test(h)));
  for (const [i, h] of GOOD.entries()) { assert.ok(got.unit[i], `unit ${h}`); assert.ok(got.trash[i], `trash ${h}`); }
  for (const h of ['../pebble', 'pebble/acme', 'pebble.acme.x', 'pebble..acme']) { const i = handles.indexOf(h); assert.ok(!got.unit[i], `unit ${h}`); assert.ok(!got.trash[i], `trash ${h}`); }
  assert.deepEqual(got.home, [true, true, true, false, false]);
  assert.deepEqual(got.cpu, [true, false, false, false]);
});

test('an organization’s own limits are held to what root allows one Home', () => {
  const ask = `import importlib.util, importlib.machinery, json, sys
l = importlib.machinery.SourceFileLoader("helper", ${JSON.stringify(path.join(root, 'deploy', 'beetle-home'))})
m = importlib.util.module_from_spec(importlib.util.spec_from_loader("helper", l)); l.exec_module(m)
out = []
for top, cpu_top, memory, cpu in json.load(sys.stdin):
    m.C = {"HOME_MEMORY_CEILING": top, "HOME_CPU_CEILING": cpu_top}
    try: out.append(list(m.own_limits(memory, cpu)))
    except m.Refused as e: out.append(str(e))
print(json.dumps(out))`;
  const of = (...rows) => JSON.parse(execFileSync('python3', ['-c', ask], { input: JSON.stringify(rows), encoding: 'utf8' }));
  const [fits, less, more, none, ...wrong] = of(['2G', '150%', '2G', '150%'], ['2G', '150%', '1280M', '100%'], ['1280M', '100%', '2G', '150%'], ['infinity', '200%', '3G', '150%'],
    ['2G', '150%', 'infinity', '150%'], ['2G', '150%', '0', '150%'], ['2G', '150%', '2G', '2G'], ['2G', '150%', '150%', '150%'], ['2G', '150%', '2G --x', '150%']);
  assert.deepEqual(fits, ['2G', '150%', []]);
  assert.deepEqual(less.slice(0, 2), ['1280M', '100%']);
  assert.deepEqual(more, ['1280M', '100%', ['memory 2G, held to 1280M', 'cpu 150%, held to 100%']]);
  assert.deepEqual(none.slice(0, 2), ['3G', '150%']);
  for (const w of wrong) assert.match(w, /limits are a size/);
});

test('logs of a silicon with a dot are read from its own unit alone', () => {
  const at = { __REALTIME_TIMESTAMP: '1767312000000000', MESSAGE: 'hello', PRIORITY: '6' };
  assert.ok(logs.lineOf({ ...at, _SYSTEMD_UNIT: 'beetle-si-20001-pebble.acme.service' }, 'pebble.acme'));
  assert.equal(logs.lineOf({ ...at, _SYSTEMD_UNIT: 'beetle-si-20001-pebbleXacme.service' }, 'pebble.acme'), null);
  assert.equal(logs.lineOf({ ...at, _SYSTEMD_UNIT: 'beetle-si-20001-pebble.acme.service' }, 'pebble'), null);
});

// One place says whose a silicon is (may.js). Somewhere else comparing owners or reading the guests would be right for a
// person's silicons and wrong for an organization's, and nobody would notice.
test('nothing but may.js decides by who owns a silicon', () => {
  const dir = path.join(root, 'server');
  // Where one person's own silicons are meant, and an organization's are not: each with why.
  const KNOWN = {
    'may.js': 'the place itself', 'records.js': 'the Home’s key', 'silicons.js': 'the lists, by the Home’s key', 'social.js': 'keeps the list of guests',
    'making.js': 'the Home’s key', 'minds.js': 'the silicons of one Home, by its key', 'blocked.js': 'asks may.js for an organization’s',
    'phone.js': 'nothing of a phone is open to an organization’s by itself: comparing says no', 'silicon-requests.js': 'whom a silicon may ask', 'explored.js': 'what one person uses', 'index.js': 'photos, by the Home’s key',
    'supervisor.js': 'which Home a runner was started in', 'computer.js': 'after an organization’s has said whose', 'org-settings.js': 'the setting, not a silicon’s list', 'people.js': 'who was here before, once', 'routes-orgs.js': 'the silicons of one organization, by its key', 'admin-people.js': 'Beetle’s own team sees how many people a silicon was shared with',
    'measure-people.js': 'for counting, whether it is their own Home’s, by the key may.js gives; it decides no right', 'my-data.js': 'a person’s copy of their own things', 'door.js': 'the list of guests, for the runner',
  };
  const found = new Set();
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    if (/\b(spec|s|sil|silicon|first|cur|local|there|x)\??\.owner\s*[!=]==|[!=]==\s*\b(spec|s|sil|silicon)\??\.owner\b|\b(spec|s|sil|silicon|cur)\??\.guests\b/.test(text)) found.add(f);
  }
  assert.deepEqual([...found].filter((f) => !KNOWN[f]), [], 'ask may.js instead');
});
