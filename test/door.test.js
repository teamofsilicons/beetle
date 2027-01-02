// Who an organization's silicon listens to on Silicon DM and Ring: what Beetle tells its runner (server/door.js), and what the
// runner does with it (runner/door.py), in the silicon's own runtime. The apps' commands are stand-ins that write down what they
// were asked.
//   node --test test/door.test.js
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-door-'));
const bin = path.join(data, 'bin');
const said = path.join(bin, 'said');
const put = (file, v) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof v === 'string' ? v : JSON.stringify(v)); };
const script = (name, text) => { put(path.join(bin, name), `#!/bin/sh\n${text}\n`); fs.chmodSync(path.join(bin, name), 0o755); };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { const got = await fn(); if (got) return got; await wait(30); } return fn(); };

for (const app of ['dm', 'ring']) script(app, `printf '%s\\n' "${app} $*" >> '${said}'`);
// Beetle's own python: a runner it starts only writes down what Beetle tells it. Everything else is the real one.
script('python', `case "$*" in *beetle_runner*) exec cat > '${data}/told';; *) exec python3 "$@";; esac`);
Object.assign(process.env, {
  PATH: `${bin}:${process.env.PATH}`, BEETLE_DATA: data, BEETLE_DEV: '0', BEETLE_FAKE_OMNI: '1', BEETLE_ISOLATE: '0', BEETLE_PYTHON: path.join(bin, 'python'),
  ACCOUNTS_API_URL: 'http://127.0.0.1:1', DM_API_URL: 'http://127.0.0.1:1', ORGANIZATIONS_API_URL: 'http://127.0.0.1:1',
});

const person = (name, more = {}) => ({ uuid: `u-${name}`, id: `c:${name}.acme`, name, owner: false, admin: false, manage_admins: false, ...more });
const spec = (handle, more = {}) => ({ version: 1, handle, id: `si:${handle}`, uuid: `s-${handle}`, displayName: handle[0].toUpperCase() + handle.slice(1).split('.')[0], owner: 'org:acme', dir: path.join('homes', 'o_acme', 'silicons', handle), stage: 'deployed', desired: 'running', models: [], isis: [], use: { who: null, teams: [], people: [] }, ...more });

let door; let sup; let silicons; let config; let orgs;
before(async () => {
  const people = Object.fromEntries([person('dev', { owner: true, admin: true }), person('ines'), person('theo'), person('bea')].map((p) => [p.uuid, p]));
  put(path.join(data, 'org-copies.json'), { standings: {}, looks: { acme: { org_id: 'acme', name: 'Acme', people, teams: { t1: { id: 't1', name: 'Support', members: ['u-ines'], admins: [] } } } } });
  put(path.join(data, 'records', 'silicons', 'pebble.acme', 'spec.json'), spec('pebble.acme'));
  put(path.join(data, 'homes', 'o_acme', 'silicons', 'pebble.acme', 'pebble.acme.silicon'), 'id = si:pebble.acme\n');
  config = (await import('../server/config.js')).config;
  silicons = await import('../server/silicons.js');
  orgs = await import('../server/orgs.js');
  sup = await import('../server/supervisor.js');
  door = await import('../server/door.js');
});
after(() => { fs.rmSync(data, { recursive: true, force: true }); setTimeout(() => process.exit(), 50).unref(); });

const SAYS = 'Hi, I’m Pebble. I can only talk with people Acme has let in. Whoever gave you my name can help with that.';

test('what a silicon’s runner goes by: everyone, or who was chosen with whoever runs the organization', () => {
  assert.deepEqual(door.doorOf(spec('pebble.acme')), { org: 'acme', open: false, guests: [], people: 'everyone', says: SAYS });
  const chosen = door.doorOf(spec('pebble.acme', { use: { who: 'chosen', teams: ['t1'], people: ['u-bea', 'u-new'] }, guests: ['c:sam'] }));
  assert.deepEqual(chosen.people, ['c:bea.acme', 'c:dev.acme', 'c:ines.acme', 'u-bea', 'u-dev', 'u-ines', 'u-new']);
  assert.deepEqual(chosen.guests, ['c:sam']);
  assert.equal(door.doorOf(spec('pebble.acme', { open: true })).open, true);
  assert.equal(door.doorOf(spec('scout', { owner: 'c:dev' })), null, 'an individual’s silicon has none');
});

test('a running silicon is told as it starts, and again when it changed, and not when it didn’t', async () => {
  const told = () => { try { return fs.readFileSync(path.join(data, 'told'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
  sup.start('pebble.acme');
  assert.ok(await until(() => told().length === 1), JSON.stringify(sup.logs('pebble.acme')));
  assert.equal(told()[0].door.people, 'everyone');
  const cur = silicons.load('pebble.acme');
  silicons.save({ ...cur, description: 'Looks after the shop' });
  silicons.save({ ...cur, guests: ['c:sam'] });
  assert.ok(await until(() => told().length === 2));
  assert.deepEqual(told()[1].door.guests, ['c:sam']);
  silicons.save({ ...cur, guests: ['c:sam'], use: { who: 'chosen', teams: ['t1'], people: [] } });
  assert.ok(await until(() => told().length === 3));
  assert.deepEqual(told()[2].door.people, ['c:dev.acme', 'c:ines.acme', 'u-dev', 'u-ines']);
  orgs.look('acme').teams.t1.members.push('u-theo');                       // Organizations said so
  orgs.changed('acme', 'teams', { known: true });
  assert.ok(await until(() => told().length === 4));
  assert.ok(told()[3].door.people.includes('c:theo.acme'));
  orgs.changed('acme', 'teams', { known: true });
  await wait(120);
  assert.equal(told().length, 4);
  sup.stop('pebble.acme');
});

// ---------- the runner ----------

const FILE = `id = "si:pebble.acme"
models:
    main = claude/opus

isi main:
    dna = "You are Pebble."
    model = main

on ting.dm.new:
    send(isi.main, ting, session=ting.conversation)

on ting.ring:
    send(isi.main, ting, session="ring")

on ting.unknown:
    send(isi.main, ting, session="else")
`;
async function run(rule) {
  const dir = fs.mkdtempSync(path.join(data, 'run-'));
  const file = path.join(dir, 'pebble.silicon');
  fs.writeFileSync(file, FILE);
  put(path.join(dir, '.silicon', 'heard.jsonl'), '');
  const child = spawn('python3', ['-I', '-u', path.join(root, 'runner', 'beetle_runner.py'), file, '--interpreter', config.interpreter, '--stdio', '--fake'], { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = [];
  let rest = ''; let err = '';
  child.stdout.on('data', (b) => { const all = (rest + b).split('\n'); rest = all.pop(); for (const l of all) { try { lines.push(JSON.parse(l)); } catch { /* not an event */ } } });
  child.stderr.on('data', (b) => { err += b; });
  const tell = (x) => child.stdin.write(`${JSON.stringify(x)}\n`);
  tell({ token: '', token_env: '', ...(rule ? { door: rule } : {}) });
  const at = await until(() => lines.find((l) => l.kind === 'listening'));
  assert.ok(at, err + JSON.stringify(lines));
  const heard = () => fs.readFileSync(path.join(dir, '.silicon', 'heard.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return {
    tell, heard, err: () => err, log: () => lines.filter((l) => l.kind === 'log').map((l) => l.line),
    post: (...tings) => fetch(`http://127.0.0.1:${at.port}/ting`, { method: 'POST', body: JSON.stringify({ tings }) }),
    end: () => new Promise((r) => { child.on('exit', r); child.stdin.end(); }),
  };
}
const message = (from, text, conversation = `${from}::si:pebble.acme`) => ({ type: 'dm.msg.received', id: `m-${text}`, data: { from, message: text, conversation_id: conversation } });
const call = (from, ringid) => ({ type: 'ring.callIncoming', id: ringid, data: { to: 'si:pebble.acme', ringid, invitation_id: `inv-${ringid}`, from: { uuid: `x-${from}`, id: from, kind: 'carbon' }, participants: [] } });
const asked = () => { try { return fs.readFileSync(said, 'utf8').trim().split('\n'); } catch { return []; } };

test('in the silicon’s own runtime: who may is heard, a stranger’s message is answered and their call declined', async () => {
  fs.rmSync(said, { force: true });
  const rule = { org: 'acme', open: false, people: ['c:ines.acme', 'u-ines'], guests: ['c:sam'], says: SAYS };
  const r = await run(rule);
  try {
    await r.post(message('c:ines.acme', 'one'), message('c:theo.acme', 'notChosen'));
    await r.post(message('c:sam', 'two'), message('si:atlas.acme', 'three'), message('c:lee', 'stranger'), message('c:lee', 'again'));
    await r.post(message('c:lee', 'inGroup', 'g:launch'), call('c:lee', 'rg_1'), { type: 'ring.callEnded', id: 'e', data: { ringid: 'rg_1', reason: 'declined' } }, call('c:sam', 'rg_2'));
    await r.post({ type: 'remind.due', id: 'r', data: { message: 'a reminder' } });
    const all = () => JSON.stringify(r.heard());
    assert.ok(await until(() => ['one', 'two', 'three', 'inGroup', 'rg_2', 'a reminder'].every((x) => all().includes(x))), all() + r.err());
    for (const x of ['notChosen', 'stranger', 'again', 'rg_1']) assert.ok(!all().includes(x), `${x} came in`);
    assert.ok(await until(() => asked().length === 3), asked().join('\n'));
    assert.deepEqual(asked().sort(), [
      `dm messages send c:lee::si:pebble.acme --text ${SAYS}`, `dm messages send c:theo.acme::si:pebble.acme --text ${SAYS}`, `ring call decline rg_1 --invitation inv-rg_1 --reason ${SAYS}`,
    ]);
    assert.ok(!r.log().some((l) => l.includes('stranger')), 'what they wrote is in no log');
    // Chosen later, and a guest no more, while it runs.
    r.tell({ door: { ...rule, people: 'everyone', guests: [] } });
    await wait(150);
    await r.post(message('c:theo.acme', 'chosenNow'), message('c:sam', 'guestNoMore'));
    assert.ok(await until(() => all().includes('chosenNow')));
    assert.ok(!all().includes('guestNoMore'));
    r.tell({ door: { ...rule, open: true } });
    await wait(150);
    await r.post(message('c:lee', 'openToAll'));
    assert.ok(await until(() => all().includes('openToAll')));
  } finally { await r.end(); }
});

test('an individual’s silicon hears everybody, as before', async () => {
  const r = await run(null);
  try {
    await r.post(message('c:lee', 'anybody'), call('c:lee', 'rg_9'));
    assert.ok(await until(() => ['anybody', 'rg_9'].every((x) => JSON.stringify(r.heard()).includes(x))));
  } finally { await r.end(); }
});

test('somebody outside whom it wrote to first may answer, for 14 days, and the rest of what it remembers', () => {
  const out = execFileSync('python3', ['-c', String.raw`
import json, os, sys, tempfile, threading, types
sys.path.insert(0, sys.argv[1])
import door as D

now, ran, day = [1_000_000.0], [], 86400
rt = types.SimpleNamespace(id="si:pebble.acme", state_dir=tempfile.mkdtemp(), app_home="", log=lambda *a, **k: None)
RULE = {"org": "acme", "people": "everyone", "guests": ["c:sam"], "says": "Hello"}
plain = lambda line, me: None if line["message"]["sender"]["uuid"] == me else {"type": "dm.msg.received", "id": "1", "data": {"from": line["message"]["sender"]["id"], "message": line["message"]["message"], "conversation_id": line["conversation_id"]}}
fed = []
def begin(rule=RULE):
    class Silicon:
        def feed(self, tings): fed.extend(t["data"]["from"] for t in tings)
    apps, runtime = types.SimpleNamespace(dm_ting=plain), types.SimpleNamespace(Silicon=Silicon)
    door = D.install(runtime, apps, lambda: rt, rule)
    door.clock, door.run = (lambda: now[0]), (lambda args: ran.append(args) or fails[0])
    def line(who, cid=None, text="hi", uuid=None):
        ting = apps.dm_ting({"type": "message", "conversation_id": cid or who + "::si:pebble.acme", "message": {"sender": {"id": who, "uuid": uuid or ("me" if who == rt.id else "u-" + who)}, "message": text}}, "me")
        before = len(fed)
        if ting: Silicon().feed([ting])
        for t in threading.enumerate():
            if t is not threading.current_thread(): t.join()
        return len(fed) > before
    return door, line
fails = [None]
door, line = begin()
me = rt.id
got = {}
got["stranger"] = [line("c:lee"), len(ran)]
got["its own answer opens nothing"] = [line(me, "c:lee::si:pebble.acme", "Hello"), line("c:lee"), len(ran)]
line(me, "si:pebble.acme::c:lee", "Could you send me the list?")
got["written to"] = line("c:lee")
now[0] += 13 * day
got["13 days on, after a restart"] = (begin()[1])("c:lee")
now[0] += 2 * day
got["15 days on"] = [line("c:lee"), len(ran)]
# A guest let out: a reply that was under way does not let them in again, a message later does.
got["guest"] = line("c:sam")
line(me, "c:sam::si:pebble.acme", "Here you are")
door.set({**RULE, "guests": []})
line(me, "c:sam::si:pebble.acme", "and this")
got["guest let out"] = line("c:sam")
now[0] += 700
line(me, "c:sam::si:pebble.acme", "One more question")
got["written to again"] = line("c:sam")
# Somebody of the organization it isn't for doesn't get in by being written to.
door.set({**RULE, "people": ["u-c:ines.acme"]})
line(me, "c:theo.acme::si:pebble.acme", "You can't see this")
got["of it, not chosen"] = [line("c:theo.acme"), line("c:ines.acme")]
# One of several: who may, and the others once it wrote there.
several = "0199c0de-7d2a-7000-8000-00000000d351"
got["of several"] = [line("c:lee", several), line("c:ines.acme", several)]
line(me, several, "All right")
got["of several, written to"] = line("c:lee", several)
# An answer that did not go out is tried again with the next message; one that did, not before tomorrow.
ran.clear(); fails[0] = "no network"
line("c:kit"); line("c:kit"); fails[0] = None; line("c:kit"); line("c:kit")
got["tries"] = len(ran)
now[0] += day + 1
line("c:kit")
got["a day on"] = len(ran)
# What can't be read stays out.
got["odd"] = [len(door.keep([{"type": "dm.msg.received", "data": {"conversation_id": "", "from": ""}}, {"type": "dm.reactionAdded", "data": {"conversation_id": "c:kit::si:pebble.acme", "reactor": "c:kit"}}])), len(door.keep([{"type": "beetle.message", "data": {"from": "c:kit"}}, "x"]))]
print(json.dumps(got))
`, path.join(root, 'runner')], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.deepEqual(JSON.parse(out), {
    stranger: [false, 1],
    'its own answer opens nothing': [false, false, 1],
    'written to': true,
    '13 days on, after a restart': true,
    '15 days on': [false, 2],
    guest: true,
    'guest let out': false,
    'written to again': true,
    'of it, not chosen': [false, true],
    'of several': [false, true],
    'of several, written to': true,
    tries: 3,
    'a day on': 4,
    odd: [0, 2],
  });
});
