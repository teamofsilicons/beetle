import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

let home, catalog, routing, chat, omni;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-home-test-'));
before(async () => {
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1' });
  [home, catalog, routing, chat, omni] = await Promise.all(
    ['home', 'catalog', 'home-routing', 'home-chat', 'omni'].map((file) => import('../server/' + file + '.js')));
});
after(async () => {
  home.stopChecks();
  await chat.closeAll();
  fs.rmSync(data, { recursive: true, force: true });
});

async function connect(carbon, plugin) {
  const { step: { account } } = await home.connect(carbon, plugin);
  await home.next(carbon, { account, action: 'submit', code: 'test' });
  catalog.forgetModels(home.omniHome(carbon));
  return account;
}

test('Home shares checks, serves the previous snapshot during refresh and invalidates on edits', async () => {
  const me = 'c:board';
  const first = home.view(me);
  assert.equal(home.view(me), first);
  const old = await first;
  assert.equal(await home.snapshot(me), old);
  const refresh = home.snapshot(me, { refresh: '1' });
  const stale = await home.snapshot(me);
  assert.equal(stale.refreshing, true);
  assert.equal(stale.checkedAt, old.checkedAt);
  assert.notEqual(await refresh, old);
  const id = await connect(me, 'codex');
  const board = await home.snapshot(me);
  assert.equal(board.connected.length, 1);
  assert.equal(board.live, true);
  const usage = board.providers.find((p) => p.plugin === 'codex').usage;
  assert.equal(usage.hours.length, 24);
  assert.equal(usage.requests, usage.hours.reduce((a, b) => a + b));
  const inFlight = home.view(me, { force: true });
  home.rename(me, id, 'Work');
  assert.equal((await inFlight).connected[0].name, 'Work');
  assert.equal((await home.snapshot('c:other')).connected.length, 0);
});

test('a cancelled sign-in is removed, ping reports account limits and rejects another Home', async () => {
  const me = 'c:ping';
  const { step } = await home.connect(me, 'codex');
  await home.next(me, { action: 'cancel', account: step.account });
  await assert.rejects(home.ping(me, step.account), { status: 404 });
  const account = await connect(me, 'codex');
  assert.equal((await home.ping(me, account)).ok, true);
  home.pretend(me, account, { limit: 90 });
  assert.equal((await home.ping(me, account)).ok, false);
  await assert.rejects(home.ping('c:other', account), { status: 404 });
});

test('preview and save preserve exact account and provider order, reject stale writes and reset independently', async () => {
  const me = 'c:routes';
  const a = await connect(me, 'claude-code');
  const b = await connect(me, 'claude-code');
  const c = await connect(me, 'codex');
  const editor = await routing.editor(me);
  const models = [b, a, c].map((id) => editor.models.find((m) => m.account === id).address);
  for (const id of ['design', 'claude']) {
    const original = editor.categories.find((x) => x.id === id);
    const body = { revision: original.revision, models };
    for (const bad of [[], [models[0], models[0]], ['outside/unknown']]) {
      await assert.rejects(routing.save(me, id, { ...body, models: bad }), { status: 400 });
    }
    const preview = await routing.preview(me, id, body);
    assert.deepEqual(preview.order.map((m) => m.address), models);
    const saved = await routing.save(me, id, body);
    assert.equal(saved.custom, true);
    await assert.rejects(routing.save(me, id, body), { status: 409 });
    const settings = await catalog.homeModels(home.omniHome(me));
    assert.deepEqual(settings.categories.find((x) => x.id === id).order.map((x) => x.address), models);
    assert.equal((await routing.editor('c:other')).categories.find((x) => x.id === id).custom, false);
    const reset = await routing.save(me, id, { revision: saved.revision, reset: true });
    assert.deepEqual(reset.models, original.models);
    assert.equal(reset.custom, false);
  }
});

test('thinking and fast mode survive previews and reorders without changing pins or leaking to another Home', async () => {
  const me = 'c:prefs';
  const account = await connect(me, 'codex');
  const editor = await routing.editor(me);
  const cat = editor.categories.find((c) => c.id === 'design');
  const models = editor.models.filter((m) => m.account === account).map((m) => m.address);
  assert.ok(editor.models[0].supportsFastMode);
  const options = { effort: 'high', fastMode: true };
  const draft = { revision: cat.revision, models, options };
  const native = { ...draft, options: { effort: 'persistent' } };
  await assert.rejects(routing.preview(me, cat.id, native), { status: 400 });
  const pinned = await routing.preview(me, cat.id, { ...native, models: [models[0]] });
  assert.equal(pinned.order[0].effort, 'persistent');
  for (const invalid of [{ effort: 'high/fast' }, { fastMode: 'off' }, { model: 'other' }, [], null]) {
    await assert.rejects(routing.save(me, cat.id, { ...draft, options: invalid }), { status: 400 });
  }
  const preview = await routing.preview(me, cat.id, draft);
  assert.deepEqual(preview.order.map((x) => [x.address, x.effort, x.fast]), models.map((m) => [m, 'high', true]));
  const saved = await routing.save(me, cat.id, draft);
  const reverse = [...models].reverse();
  const updated = await routing.save(me, cat.id, { revision: saved.revision, models: reverse });
  assert.deepEqual(updated.options, options);
  const read = (await catalog.homeModels(home.omniHome(me))).categories.find((c) => c.id === 'design');
  assert.deepEqual(read.options, options);
  assert.deepEqual(read.order.map((x) => [x.address, x.effort, x.fast]), reverse.map((m) => [m, 'high', true]));
  assert.deepEqual((await routing.editor('c:other')).categories.find((c) => c.id === 'design').options, {});
  const restored = await routing.save(me, cat.id, { revision: updated.revision, reset: true });
  assert.deepEqual(restored.options, {});
  assert.deepEqual(restored.models, cat.models);
});

test('options-only saves preserve automatic routing, catch stale drafts and can be cleared independently', async () => {
  const me = 'c:automatic';
  const editor = await routing.editor(me);
  for (const id of ['code', 'claude']) {
    const cat = editor.categories.find((c) => c.id === id);
    const draft = { revision: cat.revision, models: cat.models, automatic: cat.family, options: { fastMode: false } };
    const updated = await routing.save(me, id, draft);
    assert.deepEqual(updated.options, { fastMode: false });
    assert.equal(updated.custom, true);
    assert.deepEqual(updated.models, cat.models);
    await assert.rejects(routing.save(me, id, draft), { status: 409 });
    const cleared = await routing.save(me, id, { ...draft, revision: updated.revision, options: {} });
    assert.equal(cleared.custom, false);
    assert.equal(cleared.revision, cat.revision);
  }
});

test('mind preferences wait for deployment and inherit again on a new model or reset', async () => {
  const [silicons, records, prefs] = await Promise.all(['silicons', 'records', 'model-options'].map((f) => import('../server/' + f + '.js')));
  const spec = { handle: 'options', owner: 'c:mindprefs', stage: 'deployed', isis: [
    { name: 'intuit', model: 'fast', baseModel: 'fast' }, { name: 'worker', model: 'code', baseModel: 'code' },
  ] };
  records.saveSpec(spec, { create: true });
  await connect(spec.owner, 'codex');
  const modelOptions = { intuit: { effort: 'none', fastMode: false }, worker: { effort: 'xhigh' } };
  await silicons.update(spec, { modelOptions });
  assert.equal(spec.pending, true);
  assert.deepEqual(prefs.deployedOptions(spec), {});
  assert.deepEqual(prefs.mindOptions(silicons.load(spec.handle)), modelOptions);
  spec.deployedOptions = prefs.mindOptions(spec);
  spec.pending = false;
  await silicons.update(spec, { modelOptions: { intuit: { fastMode: true } } });
  assert.deepEqual(prefs.deployedOptions(spec), modelOptions);
  assert.deepEqual(prefs.mindOptions(spec), { ...modelOptions, intuit: { fastMode: true } });
  await silicons.update(spec, { models: { intuit: 'personal/gpt-v1', worker: '' } });
  assert.deepEqual(prefs.mindOptions(spec), {});
  await assert.rejects(silicons.update(spec, { modelOptions: { worker: { effort: 'persistent' } } }), { status: 400 });
  const astra = (await catalog.models(home.omniHome(spec.owner))).models.find((m) => m.name === 'astra');
  await silicons.update(spec, { models: { worker: astra.address }, modelOptions: { worker: { effort: 'persistent' } } });
  assert.deepEqual(prefs.mindOptions(spec), { worker: { effort: 'persistent' } });
  for (const edit of [{ nope: {} }, { intuit: { fastMode: 1 } }, { intuit: { effort: 'auto' } }]) {
    await assert.rejects(silicons.update(spec, { modelOptions: edit }), { status: 400 });
  }
});

test('runner and preview agree on category overrides, including explicit Off and slash-containing model IDs', async () => {
  const { tunedSelectors } = await import('../server/model-options.js');
  const selectors = ['gpt/terra/latest/medium/fast', 'anthropic/opus/5.5/high', 'personal/vendor/name', 'account:work/gpt/low'];
  const accounts = ['personal'];
  const cases = [
    [{ effort: 'max' }, ['gpt/terra/latest/max/fast', 'anthropic/opus/5.5/max']],
    [{ fastMode: false }, ['gpt/terra/latest/medium/off', 'anthropic/opus/5.5/high/off']],
    [{ effort: 'low', fastMode: true }, ['gpt/terra/latest/low/fast', 'anthropic/opus/5.5/low/fast']],
  ];
  for (const [options, expected] of cases) {
    assert.deepEqual(tunedSelectors(selectors, options, new Set(accounts)), [...expected, ...selectors.slice(2)]);
  }
  const results = JSON.parse(execFileSync('python3', ['-B', '-c', `
from runner.beetle_runner import model_plan
import json, sys
selectors, accounts, cases = json.load(sys.stdin)
class Client:
    def call(self, name, params):
        if name == "_omni/accounts/list":
            return [{"id": a} for a in accounts]
        assert name == "_omni/routing/get"
        return {"categories": {"design": {"models": selectors}}}
results = []
for options, expected in cases:
    settings = {"categoryOptions": {"design": options}, "mindOptions": {"worker": {"fastMode": False}}}
    results.append(model_plan(Client(), ["design"], "advisor:main", settings))
assert model_plan(Client(), ["design"], "worker:main", settings)[1] == {"effort":"low", "fastMode":False}
assert model_plan(None, ["design"], "advisor:main", {}) == (["design"], {})
assert model_plan(Client(), ["personal/vendor/name"], "worker:main", settings) == (["personal/vendor/name"], {"fastMode":False})
print(json.dumps(results))
`], { input: JSON.stringify([selectors, accounts, cases]), cwd: new URL('..', import.meta.url) }));
  assert.deepEqual(results, cases.map(([options, expected]) => [[...expected, ...selectors.slice(2)], options]));
});

test('automatic repairs keep deliberate Claude pins and recognize equivalent defaults', () => {
  const models = ['claude/opus/latest'];
  const cfg = { categories: { design: { models }, custom: { models, maintained: false } } };
  const fixed = omni.fixRouting(cfg, ['claude']);
  assert.deepEqual(fixed.categories.custom.models, models);
  assert.equal(omni.defaultCategory(fixed.categories.design, cfg.categories.design), true);
  assert.equal(omni.defaultCategory(fixed.categories.custom, cfg.categories.design), false);
});

test('test chat checks the model, Home, sign-in and account on every turn and expires on close', async () => {
  const me = { account: { id: 'c:testchat' }, sid: 'one' };
  const id = me.account.id;
  const account = await connect(id, 'codex');
  const [target] = await routing.targets(id);
  await assert.rejects(chat.start(me, { account, address: 'outside/model' }), { status: 400 });
  const { key } = await chat.start(me, target);
  const body = { text: 'Hello' };
  await assert.rejects(chat.send({ ...me, sid: 'two' }, key, body), { status: 410 });
  await assert.rejects(chat.send({ ...me, account: { id: 'c:other' } }, key, body), { status: 410 });
  await assert.rejects(chat.send(me, key, { text: ' ' }), { status: 400 });
  assert.match((await chat.send(me, key, body)).text, /Hello/);
  await chat.close(me, key);
  await assert.rejects(chat.send(me, key, body), { status: 410 });
  const next = await chat.start(me, target);
  home.pretend(id, account, { connected: false });
  await assert.rejects(chat.send(me, next.key, body), { status: 409 });
  await assert.rejects(chat.send(me, next.key, body), { status: 410 });
});

test('usage counts successful provider turns once and separates failures over 24 hours', () => {
  const script = `
import os, time, sqlite3, json, runpy, sys
output = os.dup(1)  # The agent reserves its stdout for protocol messages.
usage = runpy.run_path('runner/beetle_home.py')['op_usage']
db = sqlite3.connect(sys.argv[1])
db.execute("CREATE TABLE traces(plugin_id,started_at,direction,method,status,input_tokens,output_tokens)")
for p, seconds, direction, status in [('a', 60, 'turn', 'ok'), ('a', 10, 'rpc', 'ok'), ('b', 100, 'turn', 'failover'), ('a', 90000, 'turn', 'ok')]:
    at = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time()-seconds))
    db.execute("INSERT INTO traces VALUES(?,?,?,'session/prompt',?,7,4)", (p,at,direction,status))
db.commit()
db.close()
os.write(output, json.dumps(usage(sys.argv[1])).encode())
`;
  const result = JSON.parse(execFileSync('python3', ['-c', script, path.join(data, 'traces.db')]));
  assert.equal(result.a.requests, 1);
  assert.equal(result.a.hours[23], 1);
  assert.equal(result.a.tokens, 11);
  assert.equal(result.b.requests, 0);
  assert.equal(result.b.failed, 1);
  assert.equal(result.b.tokens, 0);
});

test('A provider with several ways to connect offers them, and starts the one that was chosen', async () => {
  const me = 'c:ways';
  const ways = omni.waysOf([
    { slot: 'ollama', methodId: 'local', label: 'Local Ollama Server' },
    { slot: 'openrouter', methodId: 'api_key', label: 'OpenRouter API Key' },
    { slot: 'broken', label: 'No method' }, null,
  ]);
  assert.deepEqual(ways, [
    { slot: 'openrouter', method: 'api_key', name: 'OpenRouter API Key' },
    { slot: 'ollama', method: 'local', name: 'Local Ollama Server' },
  ]);
  assert.deepEqual(omni.waysOf(undefined), []);
  const { providers } = await home.view(me);
  for (const id of ['opencode', 'pi']) {
    const p = providers.find((x) => x.id === id);
    assert.equal(p.ready, true);
    assert.equal(p.known, false);
    assert.ok(p.ways.length > 1);
    assert.notEqual(p.ways[0].method, 'local');
  }
  const key = await home.connect(me, 'pi', { method: 'api_key', slot: 'openrouter' });
  assert.equal(key.step.kind, 'form');
  assert.equal(key.step.fields[0].secret, true);
  assert.equal((await home.next(me, { account: key.step.account, action: 'submit', fields: { api_key: 'test' } })).status, 'authenticated');
  assert.equal((await home.connect(me, 'opencode', { method: 'device_code', slot: 'openai' })).step.kind, 'device_code');
  assert.equal((await home.view(me)).providers.find((x) => x.id === 'pi').accounts.length, 1);
});
