// What the admin panel needs of the host, as far as this machine can tell: which addresses it may have, and the one thing
// the root helper (deploy/beetle-home) does for it, a Home's limits, which never go above what root allowed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { addressFrom } from '../server/admin-settings.js';

test('the addresses a panel may have', () => {
  const at = (given, more = {}) => addressFrom(given, { publicUrl: 'https://beetle.example.com', local: false, ...more });
  assert.deepEqual(at('https://admin.beetle.example.com'), { origin: 'https://admin.beetle.example.com', host: 'admin.beetle.example.com', secure: true });
  assert.equal(at('https://admin.beetle.example.com/').origin, 'https://admin.beetle.example.com');
  for (const no of ['', undefined, 'admin.beetle.example.com', 'http://admin.beetle.example.com', 'https://beetle.example.com', 'https://BEETLE.example.com', 'ftp://admin.example.com', 'https://', 'javascript:alert(1)']) assert.equal(at(no), null, String(no));
  // Plain http only for this machine's own names, and only while nobody else can reach Beetle.
  assert.equal(at('http://admin.localhost:4870'), null);
  assert.deepEqual(at('http://admin.localhost:4870', { local: true }), { origin: 'http://admin.localhost:4870', host: 'admin.localhost:4870', secure: false });
  assert.equal(at('http://admin.example.com', { local: true }), null);
});

// The helper, with the host's own commands replaced by a note of what they were asked.
const helper = fileURLToPath(new URL('../deploy/beetle-home', import.meta.url));
const PY = `
import importlib.machinery, importlib.util, json, sys, types
sys.dont_write_bytecode = True
loader = importlib.machinery.SourceFileLoader("helper", sys.argv[1])
m = importlib.util.module_from_spec(importlib.util.spec_from_loader("helper", loader)); loader.exec_module(m)
ran = []
m.C = {**m.DEFAULTS, **json.loads(sys.argv[2])}
m.home_user = lambda user, home: types.SimpleNamespace(pw_uid=1001)
m.sh = lambda *a, **k: ran.append(list(a))
out = []
for memory, cpu in json.loads(sys.argv[3]):
    try: out.append(m.limit("bh-x", "/h", memory, cpu))
    except m.Refused as e: out.append(str(e))
print(json.dumps([out, ran]))
`;
const limit = (conf, asks) => { const r = spawnSync('python3', ['-c', PY, helper, JSON.stringify(conf), JSON.stringify(asks)], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };

test('the root helper takes a limit up to root’s own, and nothing else', () => {
  const conf = { HOME_MEMORY_MAX: '1280M', HOME_CPU: '100%', HOME_MEMORY_CEILING: '2G', HOME_CPU_CEILING: '150%' };
  const [out, ran] = limit(conf, [['512M', '50%'], ['usual', 'usual'], ['2048M', '150%'], ['2049M', 'usual'], ['usual', '151%'], ['255M', 'usual'], ['usual', '9%'], ['infinity', 'usual'], ['512M;reboot', 'usual'], ['512', 'usual'], ['512M\n', 'usual'], ['usual', '--help']]);
  assert.deepEqual(out.slice(0, 3).map((x) => [x.MemoryMax, x.CPUQuota]), [['512M', '50%'], [undefined, undefined], ['2048M', '150%']]);
  assert.match(out[3], /out of bounds: 2G at most/);
  assert.match(out[4], /out of bounds: 150% at most/);
  for (const x of out.slice(5)) assert.equal(typeof x, 'string', JSON.stringify(x));
  // Only what was good reached systemd, for that Home’s own slice and until the next start only. What is usual stays as
  // `ensure` gave it: an organization's Home has more than one person's.
  assert.equal(ran.length, 2);
  assert.deepEqual(ran[0], ['systemctl', 'set-property', '--runtime', 'beetle-homes-1001.slice', 'MemoryMax=512M', 'CPUQuota=50%']);
});
