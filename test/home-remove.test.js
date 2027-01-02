// Removing a Home for good (deploy/beetle-home, `remove`): the one thing root deletes for Beetle. So mostly what it refuses.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('../deploy/beetle-home', import.meta.url));
// The host's own commands are written down instead of run, but rm's, which is what is tried here. `users`: the Linux users there are.
const PY = `
import importlib.machinery, importlib.util, json, os, sys, types
sys.dont_write_bytecode = True
loader = importlib.machinery.SourceFileLoader("helper", sys.argv[1])
m = importlib.util.module_from_spec(importlib.util.spec_from_loader("helper", loader)); loader.exec_module(m)
d = json.loads(sys.argv[2])
ran = []
m.C = {**m.DEFAULTS, "DATA": d["data"], "TMP": d["data"] + "/tmp"}
me = os.getuid()
def getpwnam(name):
    if name == m.C["BEETLE_USER"]: return types.SimpleNamespace(pw_uid=d.get("beetle", me), pw_gid=me, pw_name=name, pw_dir="/home/x")
    u = d["users"].get(name)
    if not u: raise KeyError(name)
    return types.SimpleNamespace(pw_uid=u.get("uid", me), pw_gid=u.get("uid", me), pw_name=name, pw_dir=u["dir"])
m.pwd = types.SimpleNamespace(getpwnam=getpwnam, getpwall=lambda: [], getpwuid=lambda u: types.SimpleNamespace(pw_gid=u))
m.uid_range = lambda: (me, me) if not d.get("range") else tuple(d["range"])
m.our_units = lambda: ["beetle-home-%d.service" % me, "beetle-si-%d-pebble.service" % me, "beetle-si-%d9-other.service" % me]
m.sh = lambda *a, **k: ran.append(list(a))
try: out = m.remove(d["args"])
except (m.Refused, OSError) as e: out = str(e) or "no"
print(json.dumps([out, ran]))
`;
const UUID = '11111111-2222-4333-8444-555555555555';
let data;
const at = (...p) => path.join(data, ...p);
const write = (file, x) => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), typeof x === 'string' ? x : JSON.stringify(x)); };
const ago = (days) => new Date(Date.now() - days * 86400e3).toISOString();
const leaving = (more = {}) => write(`trust/leaving/${UUID}.json`, { uuid: UUID, id: 'c:ana', why: 'asked', at: ago(15), on: ago(1), going: true, ...more });
const ask = (args = ['bh-ana', 'c_ana', UUID], more = {}) => {
  const r = spawnSync('python3', ['-c', PY, helper, JSON.stringify({ data, args, users: { 'bh-ana': { dir: at('homes/c_ana') }, 'bh-acme': { dir: at('homes/o_acme') }, 'www-data': { dir: at('homes/c_ana') } }, ...more })], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const [out, ran] = JSON.parse(r.stdout);
  return { out, ran };
};
const refused = (args, why, more) => { const { out, ran } = ask(args, more); assert.equal(typeof out, 'string', JSON.stringify(out)); assert.match(out, why); assert.deepEqual(ran, [], 'nothing was touched'); assert.ok(fs.existsSync(at('homes/c_ana/silicons/a/file'))); };
before(() => {
  data = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-home-remove-')));
  write('homes/c_ana/silicons/a/file', 'theirs');
  write('homes/c_bo/silicons/b/file', 'another’s');
  write('homes/o_acme/silicons/c/file', 'an organization’s');
  write('elsewhere/file', 'not in the Home');
  fs.symlinkSync(at('elsewhere'), at('homes/c_ana/out'));
  write(`tmp/${process.getuid()}/x`, 'its /tmp');
  write('tmp/9/x', 'another’s /tmp');
  leaving();
});
after(() => fs.rmSync(data, { recursive: true, force: true }));

test('only a Home’s own user, with its own folder below the Homes', () => {
  for (const user of ['ana', 'root', 'www-data', 'bh-', 'bh-ana/../x', '-rf']) refused([user, 'c_ana', UUID], /not a Home user’s name|not a Home user's name/);
  refused(['bh-bo', 'c_ana', UUID], /does not exist/);
  refused(['bh-ana', 'c_bo', UUID], /not a Beetle Home user/);
  refused(['bh-ana', 'c_ana', UUID], /not a Beetle Home user/, { users: { 'bh-ana': { dir: '/' } } });
  refused(['bh-ana', 'c_ana', UUID], /not a Beetle Home user/, { users: { 'bh-ana': { dir: at('homes/c_ana'), uid: 0 } } });
  for (const home of ['', '.', '..', '../elsewhere', 'c_ana/../c_bo', '/etc', 'records']) refused(['bh-ana', home, UUID], /only a person|not a Home/);
  refused(['bh-acme', 'o_acme', UUID], /only a person's Home/);
  refused(['bh-ana', 'c_ana'], /USER HOME UUID/);
  refused(['bh-ana', 'c_ana', UUID, 'x'], /USER HOME UUID/);
});

test('only once the time to change their mind is over', () => {
  refused(['bh-ana', 'c_ana', 'x'], /not an account/);
  refused(['bh-ana', 'c_ana', UUID.replace('1', '2')], /nobody asked/);
  leaving({ on: ago(-1) }); refused(undefined, /not over/);
  leaving({ going: false }); refused(undefined, /not over/);
  leaving({ on: 'soon' }); refused(undefined, /not a day/);
  leaving({ id: 'c:bo' }); refused(undefined, /not the Home of that account/);
  leaving({ uuid: 'other' }); refused(undefined, /nobody asked/);
  write(`trust/leaving/${UUID}.json`, '{'); refused(undefined, /can't be read/);
  leaving();
  write('trust/holds.json', { [UUID]: { at: ago(1), until: null } }); refused(undefined, /must be kept/);
  write('trust/holds.json', { [UUID]: { at: ago(1), until: ago(-3) } }); refused(undefined, /must be kept/);
  fs.rmSync(at('trust/holds.json'));
  refused(undefined, /not a file of Beetle's/, { beetle: 999999 });
});

test('no link is followed, neither to what it reads nor to what it deletes', () => {
  write('elsewhere/note.json', { uuid: UUID, id: 'c:ana', on: ago(1), going: true });
  fs.rmSync(at(`trust/leaving/${UUID}.json`));
  fs.symlinkSync(at('elsewhere/note.json'), at(`trust/leaving/${UUID}.json`));
  assert.equal(typeof ask().out, 'string');
  fs.rmSync(at(`trust/leaving/${UUID}.json`));
  leaving();
  fs.renameSync(at('homes/c_ana'), at('homes/kept'));
  fs.symlinkSync(at('elsewhere'), at('homes/c_ana'));
  assert.match(ask().out, /not a folder of this Home's/);
  assert.ok(fs.existsSync(at('elsewhere/file')));
  fs.rmSync(at('homes/c_ana'));
  fs.renameSync(at('homes/kept'), at('homes/c_ana'));
  fs.renameSync(at('homes'), at('real'));
  fs.symlinkSync(at('real'), at('homes'));
  assert.equal(typeof ask().out, 'string', 'nor one on the way there');
  assert.ok(fs.existsSync(at('real/c_ana/silicons/a/file')));
  fs.rmSync(at('homes'));
  fs.renameSync(at('real'), at('homes'));
});

test('then the folder, the network and the user go, and nobody else’s', () => {
  const { out, ran } = ask();
  assert.deepEqual(out, { removed: 'bh-ana', folder: true });
  assert.ok(!fs.existsSync(at('homes/c_ana')) && !fs.existsSync(at('tmp', String(process.getuid()))));
  for (const f of ['homes/c_bo/silicons/b/file', 'homes/o_acme/silicons/c/file', 'elsewhere/file', 'tmp/9/x']) assert.ok(fs.existsSync(at(f)), f);
  const uid = process.getuid();
  assert.deepEqual(ran[0], ['systemctl', 'stop', `beetle-home-${uid}.service`, `beetle-si-${uid}-pebble.service`], 'its own units only');
  assert.deepEqual(ran.find((c) => c[0] === 'pkill'), ['pkill', '-KILL', '-u', String(uid)]);
  assert.deepEqual(ran.slice(-2), [['userdel', 'bh-ana'], ['groupdel', 'bh-ana']]);
  assert.deepEqual(ask().out, { removed: 'bh-ana', folder: false }, 'a second try, after it stopped halfway, goes on');
});
