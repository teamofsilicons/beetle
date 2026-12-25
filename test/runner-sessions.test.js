// A conversation keeps its id and still follows a changed model, a changed Home, a changed prompt and a
// provider that is back. The stand-in below does what omni 2.1.4 does: it picks a model when a
// conversation starts and afterwards moves it only when a turn fails (docs/upstream.md, 15 to 17).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const STAND_IN = String.raw`
import json, sys, types
sys.path.insert(0, ".")
from runner import beetle_runner as R

class Omni:
    """What the daemon knows. It lives on when a silicon restarts."""
    def __init__(self):
        self.lists = {"fast": ["gpt/astra/latest/medium", "claude/opus/latest/medium"], "code": ["claude/opus/latest/high"]}
        self.accounts = {"gpt": ["gpt-1", "gpt-2"], "claude": ["claude-1"]}
        self.used_up, self.down, self.sessions, self.calls = set(), set(), {}, []

    def resolve(self, selectors, effort=None, fast=None):
        out, steps = [], []
        for s in [x for sel in selectors for x in self.lists.get(sel, [sel])]:
            steps.append({"input": s})
            parts = s.split("/")
            for account in self.accounts.get(parts[0], []):
                level = parts[3] if len(parts) > 3 and parts[3] != "default" else (effort or "medium")
                quick = parts[4] == "fast" if len(parts) > 4 else bool(fast)
                if not any((c["accountId"], c["model"]) == (account, parts[1]) for c in out):
                    out.append({"accountId": account, "model": parts[1], "effort": level, "fastMode": quick, "tier": "1x",
                                "matchedSelector": s, "healthy": account not in self.used_up})
        out.sort(key=lambda c: not c["healthy"])
        return {"matched": bool(out), "candidates": out, "steps": steps}

    def turn(self, sid):
        s = self.sessions[sid]
        for c in [s["at"]] + [c for c in self.resolve(s["route"])["candidates"] if c != s["at"]]:
            if c["accountId"] not in self.down:
                s["at"] = c                         # the backup it fell back to is where it stays
                return c["accountId"] + "/" + c["model"] + " " + c["effort"] + (" fast" if c["fastMode"] else "")
        return "nothing left"

def interpreter(omni):
    """OmniClient as the interpreter has it, for one run of the silicon."""
    class Client:
        def call(self, method, params, timeout=60):
            omni.calls.append(method)
            if method == "_omni/routing/get": return {"categories": {k: {"models": v} for k, v in omni.lists.items()}}
            if method == "_omni/accounts/list": return [{"id": a} for v in omni.accounts.values() for a in v]
            if method == "_omni/sessions/list":
                return [{"sessionId": k, "busy": v["busy"], "activeTarget": v["at"]} for k, v in omni.sessions.items()]
            if method == "_omni/routing/resolve": return omni.resolve(params["selectors"], params.get("effort"), params.get("fastMode"))
            s, value = omni.sessions[params["sessionId"]], params["value"]
            if params["configId"] == "effort":
                if value not in ("", "none", "low", "medium", "high", "xhigh", "max"): raise RuntimeError("unknown effort")
                s["at"] = {**s["at"], "effort": value or None}
            elif params["configId"] == "fast_mode": s["at"] = {**s["at"], "fastMode": value == "true"}
            elif params["configId"] == "system_prompt": s["prompt"] = value
            elif params["configId"] == "route":
                s["route"] = json.loads(value)
                s["at"] = omni.resolve(s["route"], s["at"]["effort"], s["at"]["fastMode"])["candidates"][0]
            else: raise RuntimeError("not expected: " + params["configId"])
        def new_session(self, title, system_prompt, models, cwd, options=None):
            o = options or {}
            sid, route = "s%d" % (len(omni.sessions) + 1), o.get("models", models)
            omni.sessions[sid] = {"at": omni.resolve(route, o.get("effort"), o.get("fastMode"))["candidates"][0],
                                  "route": route, "prompt": system_prompt, "busy": False}
            return sid
        def set_models(self, sid, models): raise RuntimeError("Beetle sets the whole route")
        def prompt(self, sid, text, files, done): done(omni.turn(sid), "end_turn", None)
    return types.SimpleNamespace(OmniClient=Client)

class Silicon:
    """The runtime, as far as a conversation's model goes: silicon/runtime.py, deliver() and _start()."""
    def __init__(self, omni, model, beetle=True, settings=None, prompt="first", disk=None):
        self.disk = disk if disk is not None else {}
        self.sessions = self.disk.setdefault("sessions.json", {})
        self.isis, self.temp, self.now, self.lines = {"main": {"model": model}}, False, 0, []
        self.words, self.settings = prompt, settings if settings is not None else {}
        module = interpreter(omni)
        if beetle:
            R.install_model_options(module, self.settings, self.key, lambda: self, lambda: self.now)
        self.omni = module.OmniClient()
    def key(self, sid): return next((k for k, r in self.sessions.items() if r["omni"] == sid), sid)
    def resolve_models(self, value): return list(value)
    def dna(self, isi): return self.words
    def log(self, line, kind="log"): self.lines.append(kind + ": " + line)
    def _read(self, name): return self.disk.get(name, {})
    def _write(self, name, data): self.disk[name] = data
    def say(self, models=None, session="main"):
        key, got = "main:" + session, []
        if key not in self.sessions:
            self.sessions[key] = {"omni": self.omni.new_session(key, self.words, self.isis["main"]["model"], ".", {})}
        sid = self.sessions[key]["omni"]
        if models: self.omni.set_models(sid, models)
        elif self.temp: self.omni.set_models(sid, self.isis["main"]["model"])
        self.temp = bool(models)
        self.omni.prompt(sid, "hi", [], lambda reply, stop, error: got.append(reply))
        return got[0]
    def restart(self, omni, model=None, prompt=None, beetle=True):
        return Silicon(omni, model or self.isis["main"]["model"], beetle, self.settings, prompt or self.words, self.disk)
`;
const run = (body) => JSON.parse(execFileSync('python3', ['-B', '-c', `${STAND_IN}\n${body}`], { cwd: root, encoding: 'utf8' }).trim().split('\n').pop());

test('the cause: without Beetle a conversation stays where it started until a new one is begun', () => {
  const got = run(`
omni = Omni(); s = Silicon(omni, ["fast"], beetle=False); out = [s.say()]
s = s.restart(omni, model=["code"], beetle=False); out += [s.say(), s.say(session="new")]
s = Silicon(omni, ["fast"], beetle=False); s.say(); omni.lists["fast"] = ["claude/opus/latest/low"]; out += [s.say(), s.say(session="new")]
omni = Omni(); s = Silicon(omni, ["fast"], beetle=False); s.say(); omni.down = {"gpt-1", "gpt-2"}; out.append(s.say()); omni.down = set(); out += [s.say(), s.say(session="new")]
print(json.dumps(out))`);
  assert.deepEqual(got, ['gpt-1/astra medium',
    'gpt-1/astra medium', 'claude-1/opus high',                               // another model was deployed
    'gpt-1/astra medium', 'claude-1/opus low',                                // the Home's order was changed
    'claude-1/opus medium', 'claude-1/opus medium', 'gpt-1/astra medium']);   // the first choice was down, and is back
});

test('a deployed model or provider and an edited prompt reach the conversation that is open', () => {
  const got = run(`
omni = Omni(); s = Silicon(omni, ["fast"]); out = [s.say()]
s = s.restart(omni, model=["code"], prompt="second"); out += [s.say(), omni.sessions["s1"]["prompt"], len(omni.sessions), s.lines]
calls = omni.calls; calls.clear(); out += [s.say(), calls[:]]
s = s.restart(omni); s.say(); out.append([s.lines, omni.calls.count("session/set_config_option")])
print(json.dumps(out))`);
  assert.deepEqual(got.slice(0, 4), ['gpt-1/astra medium', 'claude-1/opus high', 'second', 1]);
  assert.match(got[4][0], /^model: main:main moved from gpt-1\/astra to claude-1\/opus, same conversation$/);
  assert.deepEqual(got[5], 'claude-1/opus high');
  assert.deepEqual(got[6], ['_omni/routing/get', '_omni/accounts/list'], 'an ordinary turn asks only the daemon, twice');
  assert.deepEqual(got[7], [[], 0], 'a restart with nothing changed sets nothing');
});

test('a change in the Home reaches a silicon that is running, with its thinking and fast mode', () => {
  const got = run(`
omni = Omni(); s = Silicon(omni, ["fast"]); out = [s.say()]
omni.lists["fast"] = ["claude/opus/latest/medium", "gpt/astra/latest/medium"]; out.append(s.say())
s.settings["categoryOptions"] = {"fast": {"effort": "low", "fastMode": True}}; out.append(s.say())
s.settings["categoryOptions"] = {}; out.append(s.say())
print(json.dumps(out))`);
  assert.deepEqual(got, ['gpt-1/astra medium', 'claude-1/opus medium', 'claude-1/opus low fast', 'claude-1/opus medium']);
});

test('after a fallback the conversation goes back to its first choice, and tries a broken one less often', () => {
  const got = run(`
omni = Omni(); s = Silicon(omni, ["fast"]); s.say(); out = []
omni.down = {"gpt-1", "gpt-2"}; omni.used_up = {"gpt-1", "gpt-2"}; out.append(s.say())
s.now += 700; out.append(s.say())                                # still used up: it stays on the backup
omni.down = set(); omni.used_up = set(); s.now += 700; out.append(s.say())
omni.down = {"gpt-1", "gpt-2"}; s.now += 700; tries = []         # down, though its limits look fine
for _ in range(24):
    s.now += 600; s.lines = []; s.say(); tries.append(len(s.lines))
out.append(sum(tries))
print(json.dumps(out))`);
  assert.deepEqual(got.slice(0, 3), ['claude-1/opus medium', 'claude-1/opus medium', 'gpt-1/astra medium']);
  assert.ok(got[3] >= 2 && got[3] <= 5, `four hours of a provider that is down were ${got[3]} tries`);
});

test('accounts that take turns are equals, a running turn is left alone, and one message on another model stays one', () => {
  const got = run(`
omni = Omni(); s = Silicon(omni, ["fast"]); s.say(); out = []
omni.accounts["gpt"] = ["gpt-2", "gpt-1"]; out.append(s.say())   # omni's turn-taking moved on: no reason to move
omni.sessions["s1"]["busy"] = True; omni.lists["fast"] = ["claude/opus/latest/medium"]; omni.calls.clear(); s.say()
out.append(omni.calls.count("session/set_config_option"))        # a turn from before a restart is still at it
omni.sessions["s1"]["busy"] = False; out.append(s.say())
out.append(s.say(["gpt/astra/latest/max"])); out.append(s.say()); out.append(omni.sessions["s1"]["route"])
print(json.dumps(out))`);
  assert.deepEqual(got, ['gpt-1/astra medium', 0, 'claude-1/opus medium', 'gpt-2/astra max', 'claude-1/opus medium', ['fast']]);
});

test('an omni that does not answer never costs a reply', () => {
  const got = run(`
omni = Omni(); s = Silicon(omni, ["fast"]); s.say(); omni.lists["fast"] = ["claude/opus/latest/medium"]
omni.resolve, plain = (lambda *a: (_ for _ in ()).throw(RuntimeError("omni didn't answer"))), omni.resolve
omni.turn = lambda sid: omni.sessions[sid]["at"]["accountId"]   # the turn itself still runs where it was
out = [s.say(), s.lines]; omni.resolve = plain; out.append(s.say()); s.now += 61; out.append(s.say())
print(json.dumps(out))`);
  assert.equal(got[0], 'gpt-1');
  assert.match(got[1][0], /^warning: main:main stays on its model for now: omni didn't answer/);
  assert.deepEqual(got.slice(2), ['gpt-1', 'claude-1'], 'it looks again a minute later');
});

test('a message while omni is away is refused, and does not leave the conversation waiting for a turn that never ran', () => {
  const got = run(`
class Gone(RuntimeError): pass
omni = Omni(); module = interpreter(omni); module.OmniError = Gone; asked = []
module.OmniClient.prompt = lambda self, sid, text, files, done: asked.append(text)
rt = types.SimpleNamespace(live={"main:main": {"busy": True}}, log=lambda *a, **k: None)
R.install_model_options(module, {}, lambda sid: "main:main", lambda: rt, lambda: 0)
c = module.OmniClient(); c.alive = False
try: c.prompt("s1", "hi", [], None); out = ["sent"]
except Gone as e: out = [str(e)]
out += [rt.live["main:main"]["busy"], asked[:]]
c.alive = True; rt.live["main:main"]["busy"] = True; c.prompt("s1", "hi again", [], None)
print(json.dumps(out + [rt.live["main:main"]["busy"], asked]))`);
  assert.deepEqual(got, ['omni closed the connection', false, [], true, ['hi again']]);
});
