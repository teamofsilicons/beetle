// The apps a new silicon gets: what its carbon picked on Review, with none of its base's put back,
// and how a deploy installs them: any store app, for any custodian.
// Run from the project folder: node --test test/
//
// Starts a Home's agent (python3, as a dev Beetle does) to write the silicons' files into a
// throwaway data folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ACCOUNT = { id: 'c:apps-test', uuid: '00000000-0000-4000-8000-0000000000a1' };
const ON_PATH = 'apps-test-here';            // an app this host already has, on the PATH
const NOWHERE = 'apps-test-nowhere';         // one it has nowhere

let silicons;
let sandbox;
let config;
let data = '';
let LOG = '';
before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-apps-test-'));
  const bin = path.join(data, 'bin-on-path');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, ON_PATH), '#!/bin/sh\n', { mode: 0o755 });
  // A stand-in for the store's installer, first on the PATH: it puts the app where the real one
  // does ($SILICON_HOME/.apps/bin) and notes what it was asked.
  LOG = path.join(data, 'installer.log');
  fs.writeFileSync(path.join(bin, 'silicon-apps'), `#!/bin/sh
echo "$@" >> "${LOG}"
mkdir -p "$SILICON_HOME/.apps/bin"
printf '#!/bin/sh\\n' > "$SILICON_HOME/.apps/bin/$2"
chmod +x "$SILICON_HOME/.apps/bin/$2"
`, { mode: 0o755 });
  Object.assign(process.env, { BEETLE_DATA: data, SILICON_HOME: path.join(data, 'silicon-home'), PATH: `${bin}${path.delimiter}${process.env.PATH || ''}` });
  config = await import('../server/config.js');
  silicons = await import('../server/silicons.js');
  sandbox = await import('../server/sandbox.js');
});
after(() => {
  sandbox?.stopAll();
  fs.rmSync(data, { recursive: true, force: true });
});

let made = 0;
const draft = (handle) => silicons.draft({ handle, account: ACCOUNT, silicon: { uuid: `00000000-0000-4000-8000-${String(made += 1).padStart(12, '0')}` } });
// Deployed as Beetle deploys it: its base comes in now if it never did, then its file is written.
const deploy = (spec) => silicons.materialize(spec, { serverUrl: 'http://beetle.test' });
// The apps its .silicon file names, in order.
const fileApps = (handle) => /^apps\s*=\s*\[([^\]]*)\]/m.exec(fs.readFileSync(silicons.fileOf(handle), 'utf8'))[1].split(',').map((a) => a.trim()).filter(Boolean);
const core = () => config.CORE_APPS.filter((a) => a.inFile).map((a) => a.id);

// ---------- where a deploy installs its apps ----------

test('an app already on this host is not installed again', async () => {
  const spec = draft('apps-here');
  const got = await silicons.installApps({ ...spec, apps: [ON_PATH] });
  assert.deepEqual(got.find((r) => r.app === ON_PATH), { app: ON_PATH, ok: true, already: true });
  assert.doesNotMatch(fs.readFileSync(LOG, 'utf8'), new RegExp(`install ${ON_PATH} `));      // (the core apps it lacked were)
});

test('any custodian\'s deploy installs any store app: nobody has to own this host', async () => {
  const spec = draft('apps-any');                              // ACCOUNT owns nothing here
  const lines = [];
  const got = await silicons.installApps({ ...spec, apps: [NOWHERE] }, (l) => lines.push(l));
  const r = got.find((x) => x.app === NOWHERE);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.where, 'host');                               // no walls here: everything goes on the host
  assert.deepEqual(lines, [`Installing ${NOWHERE}…`]);
  assert.match(fs.readFileSync(LOG, 'utf8'), new RegExp(`^install ${NOWHERE} --yes$`, 'm'));
});

test('an id that is not an app\'s is never handed to the installer', async () => {
  const spec = draft('apps-odd');
  const got = await silicons.installApps({ ...spec, apps: ['../../etc'] });
  assert.ok(!got.some((r) => r.app === '../../etc' && r.ok));
  assert.doesNotMatch(fs.readFileSync(LOG, 'utf8'), /etc/);
});

// ---------- what its base adds ----------

test('with no pick, its base brings the apps its prompts are written around', async () => {
  const spec = draft('apps-unpicked');
  await silicons.applyBase(spec, 'beetle:classic');
  assert.ok(spec.baseApps.length > 0);
  for (const app of spec.baseApps) assert.ok(spec.apps.includes(app), app);
});

test('a pick made before its base comes in stands: none of the base\'s apps come back', async () => {
  const spec = draft('apps-early');
  await silicons.update(spec, { apps: ['dm', 'briefcase', 'write', 'calc', 'write', 'Not An App'] });
  assert.deepEqual(spec.apps, ['write', 'calc']);              // no core app, no repeat, nothing malformed
  await deploy(spec);
  assert.equal(spec.base, 'beetle:classic');
  assert.ok(spec.baseApps.some((a) => !['write', 'calc'].includes(a)), 'the base has apps that were not picked');
  assert.deepEqual(silicons.load('apps-early').apps, ['write', 'calc']);
  assert.deepEqual(fileApps('apps-early'), [...core(), 'write', 'calc']);
  assert.equal(fileApps('apps-early').filter((app) => app === 'briefcase').length, 1);
});

test('a pick made after its base came in is what its file names', async () => {
  const spec = draft('apps-later');
  await silicons.applyBase(spec, 'beetle:classic');            // as making it does
  silicons.save(spec);
  const off = spec.baseApps.find((a) => !config.SUGGESTED_APPS.includes(a));
  const picked = [...spec.apps.filter((a) => a !== off), 'diary'];
  await silicons.update(spec, { apps: picked });
  await deploy(spec);
  assert.deepEqual(silicons.load('apps-later').apps, picked);
  assert.deepEqual(fileApps('apps-later'), [...core(), ...picked]);
  assert.ok(!fileApps('apps-later').includes(off), off);
});
