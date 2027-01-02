#!/usr/bin/env python3
"""Runs one .silicon file under Beetle.

It is `silicon run FILE` with one addition: everything the silicon does (log lines, every omni
event of every turn, when it is ready and on which port it takes tings) is also written as JSON
lines to the file descriptor Beetle hands over (--events-fd), so the interface can show a silicon
working, live, without the browser having to join a Silicon Stream room.

The interpreter itself is not changed. Its own hooks are wrapped:
  Silicon.log        every log line                      -> {"kind": "log", "line": ...}
  OmniClient._emit   every session/update of a turn      -> {"kind": "omni", "session": ..., "update": ...}
  __main__.serve     the local ting endpoint             -> {"kind": "listening", "port": ...}
  Silicon.start      sign-in, apps, models, accounts     -> {"kind": "started", ...}

With --stdio (how Beetle runs it), Beetle talks to it over its own stdin and stdout only:
  stdin, first line     {"token": STK, "token_env": "SI_<NAME>_TOKEN"}: the silicon's key, never in its
                        arguments or Beetle's environment
                        {..., "door": {...}}: an organization's silicon: whose messages and calls reach it (door.py)
  stdin, then           {"door": {...}}: the same again, as it changes
                        {"ting": {...}}: a ting for the runtime, as Ting's webhook would post it
                        {"ting": {..., "once": [keys]}}: news Beetle keeps until it is in its conversation
                        (follow_news); how it went comes back as {"kind": "news", "keys": ..., "state": ...}
                        {"stop": true}, or stdin closing: stop, as Ctrl-C does
  stdout                the events above, one JSON object per line; what the interpreter prints
                        arrives as {"kind": "out", "line": ...}
  stderr                everything else
So Beetle never needs the runtime's local port, which only the silicon's own Home can reach.

Usage: beetle_runner.py FILE [--interpreter ZIP] [--events-fd N | --stdio] [--fake] [--port N]
"""
import argparse, contextlib, datetime, hashlib, importlib.util, json, os, re, select, signal, sys, threading, time


LINE_MAX = 16000                                   # a log line longer than this is cut
KEY_WAIT = 30                                      # seconds Beetle has to hand over the key (it does at once)
NO_BEETLE = 4                                      # the exit code of a runner nobody handed a key
EVENT_MAX = 1_000_000                              # Beetle reads no event longer than 4 MB
NATIVE_LEVELS = ("minimal", "ultra", "persistent")   # session metadata only


def model_plan(client, models, title, settings):
    """Build route options for a session while leaving account choice and failover to Omni."""
    if not models:
        return models, {}
    category = settings.get("categoryOptions", {}).get(models[0], {})
    mind = settings.get("mindOptions", {}).get(title.split(":", 1)[0], {})
    options = {**category, **mind}
    if not options:
        return models, {}
    # Explicit effort/fast in a category wins over _meta.omni. Read the live order once
    # per tuned conversation and override only the fields chosen in Beetle. As in
    # server/model-options.js, never parse the model part of a pinned account address.
    categories = client.call("_omni/routing/get", {})["categories"] if any("/" not in m for m in models) else {}
    selectors = [s for m in models for s in (categories.get(m, {}).get("models") or [m])]
    accounts = {a["id"] for a in client.call("_omni/accounts/list", {})}
    tuned = []
    for selector in selectors:
        parts = selector.split("/")
        if 2 <= len(parts) <= 5 and not parts[0].startswith("account:") and parts[0] not in accounts:
            if len(parts) == 2:
                parts.append("latest")
            if len(parts) == 3:
                parts.append("default")
            if "effort" in options:
                parts[3] = "default" if options["effort"] in NATIVE_LEVELS else options["effort"]
            if "fastMode" in options:
                parts[4:] = ["fast" if options["fastMode"] else "off"]
            selector = "/".join(parts)
        tuned.append(selector)
    return tuned, options


# omni picks a conversation's model once, when the conversation starts. After that only a failure moves it:
# not a deploy that names another model, not a change to the Home's order, and once a failure has moved it
# to a backup it stays there when the first choice is back (docs/upstream.md, 15 and 16). A new
# conversation was the only way out of all three. So before a turn starts, Beetle asks omni where it would
# start this conversation today, and moves it when that is better than where it is. The conversation keeps
# its id and its history; omni hands the history over. A turn that runs is never touched.
CHECK_EVERY = 600                                  # seconds between looks, when nothing was changed
CHECK_MOST = 7200                                  # and the longest it waits, for a model that keeps failing
ASK_WAIT = 20                                      # seconds omni has to answer before the turn goes on as it is
TOLD = "beetle-told.json"                          # which prompt each conversation was last given


def better_route(found, now_on):
    """Where omni would start this conversation now (`_omni/routing/resolve`), against the model it is on.
    True only for a real difference: accounts that take turns within one step of the list are equals."""
    candidates = found.get("candidates") or []
    if not found.get("matched") or not candidates:
        return False
    first, now_on = candidates[0], now_on or {}
    here = next((c for c in candidates
                 if (c.get("accountId"), c.get("model")) == (now_on.get("accountId"), now_on.get("model"))), None)
    if here is None:
        return True
    same = lambda c: (c.get("effort") or None, bool(c.get("fastMode")))
    if same(here) != same(now_on):
        return True
    healthy = lambda c: c.get("healthy", True) is not False
    if not healthy(first):
        return False                               # everything is used up: moving gains nothing
    if not healthy(here):
        return True
    order = [s.get("input") for s in found.get("steps") or []]
    step = lambda c: order.index(c.get("matchedSelector")) if c.get("matchedSelector") in order else 0
    return step(first) < step(here) or (step(first) == step(here) and first.get("tier") != here.get("tier"))


class Once:
    """omni's answers for one look, each question asked once."""
    def __init__(self, client):
        self.client, self.got = client, {}

    def call(self, method, params):
        if method not in self.got:
            self.got[method] = self.client.call(method, params, timeout=ASK_WAIT)
        return self.got[method]


def install_model_options(omni, settings, session_key, runtime=lambda: None, clock=time.monotonic):
    plain_new = omni.OmniClient.new_session
    plain_prompt = omni.OmniClient.prompt
    settled = {}                                   # conversation -> (what was asked for, when to look again)
    waits = {}                                     # conversation -> how long it waited last time
    one_message = set()                            # conversations given a model for their next message only

    def digest(text):
        return hashlib.sha256(text.encode()).hexdigest()

    def told(rt, sid, text=None):
        """The prompt this conversation was last given, kept beside the runtime's own sessions.json."""
        known = rt._read(TOLD)
        if text is not None:
            live = {r.get("omni") for r in rt.sessions.values()} | {sid}
            rt._write(TOLD, {**{k: v for k, v in known.items() if k in live}, sid: digest(text)})
        return known.get(sid)

    def wanted(client, models, title):
        """Everything that decides a conversation's model: a change in any of it is looked at before the
        next turn. Three short questions to the daemon on this machine, none to a provider."""
        ask = Once(client)
        route, prefs = model_plan(ask, models, title, settings)
        same = [route, prefs, ask.call("_omni/routing/get", {}), ask.call("_omni/accounts/list", {})]
        return route, prefs, digest(json.dumps(same, sort_keys=True, default=str))

    def new_session(self, title, system_prompt, models, cwd, options=None):
        route, prefs = model_plan(self, models, title, settings)
        # The interpreter sends both models and fallbackTargets for a list. Omni
        # concatenates them, so pass the full ordered list once through metadata.
        sid = (plain_new(self, title, system_prompt, route[:1], cwd, {**(options or {}), **prefs, "models": route})
               if prefs else plain_new(self, title, system_prompt, models, cwd, options))
        try:                                       # it starts on the right model with the right prompt
            waits[sid] = CHECK_EVERY
            settled[sid] = (wanted(self, models, title)[2], clock() + CHECK_EVERY) if models else None
            rt = runtime()
            if rt is not None:
                told(rt, sid, system_prompt or "")
        except Exception:
            settled.pop(sid, None)                 # then its next turn looks
        return sid

    def apply(client, sid, route, prefs):
        def set_option(key, value):
            client.call("session/set_config_option", {"sessionId": sid, "configId": key, "value": value})
        # A route keeps the effort the conversation has where its models name none, so that is said first
        # and also when nothing is chosen: it could be left over from a backup. Native levels can only be
        # set when a conversation starts (docs/upstream.md, 17).
        if prefs.get("effort") not in NATIVE_LEVELS:
            set_option("effort", prefs.get("effort") or "")
        set_option("fast_mode", json.dumps(bool(prefs.get("fastMode"))))
        # In one piece. `model` and then `fallback_targets`, as the interpreter does it, leaves omni with
        # only the account it had picked: a kind of work loses its backups (docs/upstream.md, 15).
        set_option("route", json.dumps(route))

    def set_models(self, sid, models):
        # A base with named models can switch the model for a single turn.
        one_message.add(sid)
        settled.pop(sid, None)
        apply(self, sid, *model_plan(self, models, session_key(sid), settings))

    def settle(client, sid):
        rt, title = runtime(), session_key(sid)
        isi = rt.isis.get(title.split(":", 1)[0]) if rt is not None else None
        models = rt.resolve_models(isi["model"]) if isi else []
        if not models:
            return
        route, prefs, want = wanted(client, models, title)
        have, now = settled.get(sid), clock()
        if have and have[0] == want and now < have[1]:
            return
        settled[sid] = (want, now + 60)            # what goes wrong below is tried again in a minute
        mine = next((s for s in client.call("_omni/sessions/list", {}, timeout=ASK_WAIT) if s.get("sessionId") == sid), None)
        if mine is None or mine.get("busy"):       # a turn from before a restart is still at it: next time
            settled.pop(sid, None)
            return
        if sid not in waits:                       # the first look since this silicon started: its prompt too
            prompt = rt.dna(isi)
            if told(rt, sid) != digest(prompt):
                client.call("session/set_config_option", {"sessionId": sid, "configId": "system_prompt", "value": prompt})
                told(rt, sid, prompt)
        found = client.call("_omni/routing/resolve", {"selectors": route, **{k: v for k, v in prefs.items() if v is not None}},
                            timeout=ASK_WAIT)
        move = better_route(found, mine.get("activeTarget"))
        if move:
            apply(client, sid, route, prefs)
            first, old = found["candidates"][0], mine.get("activeTarget") or {}
            if (first.get("accountId"), first.get("model")) != (old.get("accountId"), old.get("model")):
                rt.log(f"{title} moved from {old.get('accountId')}/{old.get('model')} to "
                       f"{first.get('accountId')}/{first.get('model')}, same conversation", kind="model")
        # A first choice that fails again each time it is tried is tried less and less often.
        again = move and have is not None and have[0] == want
        waits[sid] = min(waits.get(sid, CHECK_EVERY) * 2, CHECK_MOST) if again else CHECK_EVERY
        settled[sid] = (want, now + waits[sid])

    def prompt(self, sid, text, files, done):
        # The runtime calls this only between turns; what arrives during one goes through inject().
        if sid in one_message:
            one_message.discard(sid)
        else:
            try:
                settle(self, sid)
            except Exception as e:                 # never a reason not to answer
                if runtime() is not None:
                    runtime().log(f"{session_key(sid)} stays on its model for now: {e}", kind="warning")
        try:
            if not getattr(self, "alive", True):   # nobody would end this turn, so it is not announced
                raise omni.OmniError("omni closed the connection")
            return plain_prompt(self, sid, text, files, done)
        except Exception:
            rt = runtime()
            live = rt and rt.live.get(session_key(sid))
            if live:
                live["busy"] = False               # marked busy beforehand: everything after it would wait behind a turn that never ran
            raise

    omni.OmniClient.new_session = new_session
    omni.OmniClient.set_models = set_models
    omni.OmniClient.prompt = prompt


NEWS_KEPT = 500                                    # how many keys of news that went in are remembered


def follow_news(runtime, emit):
    """Says when news Beetle handed over with `once` is in its conversation, so that Beetle keeps it until
    then, and gives it once: which news went in is written down in the silicon's state folder, and said at
    the next start, since Beetle may have been killed before it heard. States:
      waits   behind a reply, in the runtime's memory only: lost if it stops now
      in      in its conversation (or its file did something else with it: that is the file's to decide)
      failed  the send failed; the runtime's log says why
    Being told to stop never cuts a send in half (for five seconds at most): half sent, nobody could say
    whether it is in. A step cut short before its send says nothing, and Beetle gives it again.
    Returns what reads the written-down keys, or None for a runtime that can't be followed."""
    S = runtime.Silicon
    if not all(callable(getattr(S, n, None)) for n in ("step", "send", "_start")):
        return None
    plain_step, plain_send, plain_begin = S.step, S.send, S._start
    at = {"ting": None, "said": set()}
    waits = []                                     # [what the runtime has in line, the ting it came from]
    hold = {"on": 0, "stop": False}

    def interrupted(_signal, _frame):
        if hold["on"] and not hold["stop"]:
            hold["stop"] = True
            again = threading.Timer(5, lambda: hold["stop"] and os.kill(os.getpid(), signal.SIGINT))
            again.daemon = True
            again.start()
            return
        hold["stop"] = False
        raise KeyboardInterrupt
    signal.signal(signal.SIGINT, interrupted)

    @contextlib.contextmanager
    def whole():
        hold["on"] += 1
        try:
            yield
        finally:
            hold["on"] -= 1
            if hold["stop"] and not hold["on"]:
                hold["stop"] = False
                raise KeyboardInterrupt

    def in_line(rt):
        return [item for live in rt.live.values() for item in live["pending"]]

    def known(rt):
        try:
            with open(os.path.join(rt.state_dir, "beetle-news.json")) as f:
                got = json.load(f)
        except (OSError, ValueError):
            return []
        return [k for k in got if isinstance(k, str)] if isinstance(got, list) else []

    def went_in(rt, ting):
        path = os.path.join(rt.state_dir, "beetle-news.json")
        try:
            with open(path + ".tmp", "w") as f:
                json.dump((known(rt) + ting["once"])[-NEWS_KEPT:], f)
            os.replace(path + ".tmp", path)
        except OSError as e:                       # Beetle still hears it, below
            rt.log(f"beetle_runner: could not write down what it was told: {e}", kind="warning")
        emit({"kind": "news", "keys": ting["once"], "state": "in"})

    def send(self, *args, **more):
        ting, before = at["ting"], {id(i) for i in in_line(self)}
        with whole():
            got = plain_send(self, *args, **more)
            if ting is not None:
                new = [i for i in in_line(self) if id(i) not in before]
                waits.extend([i, ting] for i in new)
                at["said"].add("failed" if not got.get("ok") else "waits" if new else "in")
        return got

    def begin(self, key, item):
        with whole():
            got = plain_begin(self, key, item)
            mine = [w for w in waits if w[0] is item]
            waits[:] = [w for w in waits if w[0] is not item]
            for w in mine:
                went_in(self, w[1])
        return got

    def step(self, ev):
        ting = ev[1][0] if ev[0] == "tings" and len(ev[1]) == 1 and isinstance(ev[1][0], dict) else None
        ting = ting if ting and isinstance(ting.get("once"), list) else None
        at.update(ting=ting, said=set())
        done = False
        try:
            plain_step(self, ev)
            done = True
        finally:
            at["ting"] = None
            state = next((x for x in ("in", "waits", "failed") if x in at["said"]), "in" if done else None)
            if ting and state == "in":
                with whole():
                    went_in(self, ting)
            elif ting and state:
                emit({"kind": "news", "keys": ting["once"], "state": state})
            # A stopped reply, or a new session, empties the line behind it. News is put in again; what
            # the person who stopped it had written themself goes, as it does without Beetle.
            line = {id(i) for i in in_line(self)}
            gone = [w for w in waits if id(w[0]) not in line]
            waits[:] = [w for w in waits if id(w[0]) in line]
            for w in gone:
                if w[1].get("type") == "beetle.message":
                    went_in(self, w[1])
                else:
                    self.feed([w[1]])

    S.send, S._start, S.step = send, begin, step
    return known


class Lines:
    """sys.stdout for --stdio: each line printed becomes an event, so it never mixes with them."""
    def __init__(self, emit):
        self.emit, self.buf = emit, ""

    def write(self, s):
        self.buf += str(s)
        while "\n" in self.buf:
            line, self.buf = self.buf.split("\n", 1)
            self.emit({"kind": "out", "line": line})
        if len(self.buf) > LINE_MAX:              # a line that has no end yet goes out as it is
            self.emit({"kind": "out", "line": self.buf})
            self.buf = ""
        return len(s)

    def flush(self):
        pass

    def isatty(self):
        return False

    def fileno(self):
        return 2


def beside(name):
    """A file beside this one. Python is started without the script's folder on its path (-I)."""
    spec = importlib.util.spec_from_file_location(f"beetle_{name}", os.path.join(os.path.dirname(os.path.abspath(__file__)), f"{name}.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    p = argparse.ArgumentParser()
    p.add_argument("file")
    p.add_argument("--interpreter", default=os.environ.get("BEETLE_INTERPRETER", ""))
    p.add_argument("--events-fd", type=int, default=3)
    p.add_argument("--stdio", action="store_true", help="Beetle's pipes: key and tings on stdin, events on stdout")
    p.add_argument("--fake", action="store_true", help="no models: a stand-in answers, with made-up tool calls")
    p.add_argument("--port", type=int, default=0)
    a = p.parse_args()

    if a.interpreter:
        sys.path.insert(0, a.interpreter)
    try:
        from silicon import __main__ as cli, apps, omni, runtime
    except ImportError as e:
        print(f"beetle_runner: can't load the silicon interpreter ({e}). Is Silicon installed? "
              f"Tried: {a.interpreter or 'PYTHONPATH'}", file=sys.stderr)
        return 3

    first = {}
    if a.stdio:
        out = os.fdopen(os.dup(1), "w", buffering=1)
        os.dup2(2, 1)                              # what anything else writes to fd 1 goes to the log
        # Beetle writes the key line as it starts the runner. When none comes, or another line does,
        # Beetle did not start this one: systemd started its unit again by itself, on the pipes of the
        # run before (an upgrade's needrestart did that to every silicon, 2026-12-09). Running on
        # would be a silicon that looks up and hears nothing. Exiting hands it back to Beetle, which
        # sees its unit end and starts it afresh.
        line = sys.stdin.readline() if select.select([sys.stdin], [], [], KEY_WAIT)[0] else None
        try:
            first = json.loads(line) if line and line.strip() else {}
        except ValueError:
            first = {}
        if not isinstance(first, dict):
            first = {}
        if line is None or (line and "token_env" not in first):
            print("beetle_runner: no key from Beetle. It did not start this run, so it ends here; "
                  "Beetle starts the silicon again.", file=sys.stderr)
            return NO_BEETLE
        name = str(first.get("token_env") or "")
        if first.get("token") and re.match(r"^SI_[A-Z0-9_]{1,60}_TOKEN$", name):
            os.environ[name] = str(first["token"])
    else:
        try:
            out = os.fdopen(a.events_fd, "w", buffering=1)
        except OSError:
            out = None
    lock = threading.Lock()

    def emit(event):
        if out is None:
            return
        event = {"at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds"), **event}
        if event.get("kind") in ("out", "log") and isinstance(event.get("line"), str) and len(event["line"]) > LINE_MAX:
            event["line"] = event["line"][:LINE_MAX] + f"… ({len(event['line']) - LINE_MAX} more characters)"
        try:
            line = json.dumps(event, separators=(",", ":"), default=str)
            if len(line) > EVENT_MAX:
                line = json.dumps({"at": event["at"], "kind": "log", "level": "warning",
                                   "line": f"beetle_runner: a {event.get('kind')} event too large to pass on ({len(line)} characters) was left out"},
                                  separators=(",", ":"))
            with lock:
                out.write(line + "\n")
        except (OSError, ValueError):
            pass                                   # the interface going away never stops the silicon

    def trim(value, limit=6000):
        if isinstance(value, str):
            return value if len(value) <= limit else value[:limit] + f"… ({len(value) - limit} more characters)"
        if isinstance(value, dict):
            return {k: trim(v, limit) for k, v in value.items()}
        if isinstance(value, (list, tuple)):
            return [trim(v, limit) for v in value[:100]]
        return value

    holder = {"rt": None, "serving": False, "waiting": []}
    if a.stdio:
        sys.stdout = Lines(emit)

    def session_key(sid):
        rt = holder["rt"]
        if rt is None:
            return sid
        return next((k for k, r in list(rt.sessions.items()) if r.get("omni") == sid), sid)

    # ---- every log line ----
    plain_log = runtime.Silicon.log

    def log(self, *parts, kind="log"):
        holder["rt"] = self
        plain_log(self, *parts, kind=kind)
        emit({"kind": "log", "level": kind, "line": " ".join(runtime.text(x) for x in parts)})
    runtime.Silicon.log = log

    # ---- every omni event of every turn ----
    # With what everyone may see of it (`say`): one of the runtime's own fixed phrases, never words of the
    # event. A silicon whose file turned that off (`app silicon-stream:`, `activity = off`) says nothing.
    phrase = getattr(apps, "doing", None)

    def turn_event(key, update, trimmed=None):
        rt, say = holder["rt"], None
        if phrase and rt is not None and "silicon-stream" not in getattr(rt, "app_settings", {}):
            try:
                say = phrase(update)
            except Exception:                      # an event it can't read has no phrase
                pass
        emit({"kind": "omni", "session": key, "update": update if trimmed is None else trimmed, **({"say": say} if say else {})})

    plain_emit = omni.OmniClient._emit

    def omni_emit(self, sid, event):
        turn_event(session_key(sid), event, trim(event))
        plain_emit(self, sid, event)
    omni.OmniClient._emit = omni_emit
    if not a.fake:
        install_model_options(omni, first, session_key, lambda: holder["rt"])

    # ---- who may come in ----
    door = beside("door").install(runtime, apps, lambda: holder["rt"], first["door"]) if first.get("door") else None

    # ---- the port tings arrive on ----
    plain_serve = cli.serve

    def serve(rt, port):
        holder["rt"] = rt
        got = plain_serve(rt, port)
        with lock:
            holder["serving"] = True
            waiting, holder["waiting"] = holder["waiting"], []
        for ting in waiting:
            rt.feed(ting)
        emit({"kind": "listening", "port": got, "id": rt.id, "state_dir": rt.state_dir})
        return got
    cli.serve = serve

    # ---- Beetle's tings, over stdin (--stdio) ----
    def take_tings():
        for line in sys.stdin:
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            if not isinstance(msg, dict):
                continue
            if msg.get("stop"):
                break
            if isinstance(msg.get("categoryOptions"), dict):
                first["categoryOptions"] = msg["categoryOptions"]     # each conversation takes it at its next turn
                continue
            if "door" in msg:
                if door:
                    door.set(msg["door"])
                continue
            ting = msg.get("ting")
            if isinstance(ting, dict) and "tings" in ting:
                ting = ting["tings"]
            if not isinstance(ting, (dict, list)):
                continue
            with lock:
                if not holder["serving"]:
                    holder["waiting"].append(ting)
                    continue
            try:
                holder["rt"].feed(ting)
            except Exception as e:                 # one bad ting never stops the silicon
                emit({"kind": "log", "level": "error", "line": f"beetle_runner: a ting from Beetle was refused: {e}"})
        os.kill(os.getpid(), signal.SIGINT)        # told to stop, or Beetle went away
    if a.stdio:
        threading.Thread(target=take_tings, daemon=True).start()

    # ---- news Beetle hands over once ----
    news = follow_news(runtime, emit) if a.stdio else None

    # ---- what it started with ----
    plain_start = runtime.Silicon.start

    def start(self):
        holder["rt"] = self
        plain_start(self)
        names = [n for n in self.models if n != "default"]
        try:
            usable = self.usable_models()
        except Exception:
            usable = names
        emit({"kind": "started", "id": self.id, "isis": list(self.isis), "apps": self.all_apps(),
              "signed_in": list(self.signed_in), "models": {n: self.resolve_models([n]) for n in self.models},
              "usable": usable, "default": self.model_overrides.get("default") or self.models.get("default") or [],
              "accounts": list(self.accounts), "stream_url": self.stream_url, "app_home": self.app_home,
              "state_dir": self.state_dir, "news": news(self) if news else None})
    runtime.Silicon.start = start
    # Beetle starts its silicons again itself. One that did so by itself, because this file was replaced under it,
    # would come up without its key.
    runtime.Silicon.restart_if_updated = lambda self: None

    if a.fake:
        install_fake(omni, emit, session_key, lambda: holder["rt"], turn_event)

    argv = ["run", a.file, "--port", str(a.port)] + (["--fake"] if a.fake else [])
    try:
        code = cli.main(argv)
    except KeyboardInterrupt:
        code = 0
    emit({"kind": "exit", "code": code})
    return code


def install_fake(omni, emit, session_key, runtime, turn_event):
    """With --fake there are no models. So the interface can still be tried end to end, the stand-in
    takes a couple of seconds and reports the same kinds of events a real turn does.
    Where a test made .silicon/heard.jsonl in the silicon's folder, each thing it is asked is a line there,
    [conversation, text]: what a model would have heard, also while no Beetle is there to see it. It then
    thinks and uses its tools ten times faster, and answers as fast as ever."""
    # omni keeps its sessions while a silicon restarts. The stand-in had forgotten them, and counted from
    # one again: the first message of each conversation after a restart left it busy for good.
    def new_session(self, title, system_prompt, models, cwd, options=None):
        sid = f"fake-{os.urandom(6).hex()}"
        known(self, sid)["title"] = title
        self.calls.append(("new", title, models))
        return sid

    def known(self, sid):
        key = session_key(sid)
        return self.sessions.setdefault(sid, {"id": sid, "title": key, "isi": key.split(":")[0], "history": []})

    def prompt(self, sid, text, files, done):
        s = known(self, sid)
        s["history"].append(text)
        self.calls.append(("prompt", s["title"], text))
        key = session_key(sid)
        heard = os.path.join(runtime().home, ".silicon", "heard.jsonl")
        pace = 0.1 if os.path.exists(heard) else 1
        if pace < 1:
            with open(heard, "a") as f:
                f.write(json.dumps([key, text]) + "\n")

        class Stopped(Exception):
            pass

        def say(update):
            # As omni does: a stopped turn ends a moment later, under the name its session has by then.
            if sid in stopped and update["sessionUpdate"] != "turn_end":
                raise Stopped()
            turn_event(session_key(sid), update)

        def run():
            try:
                turn()
            except Stopped:
                stopped.discard(sid)
                say({"sessionUpdate": "turn_end", "stopReason": "cancelled", "error": None})
                done("", "cancelled", None)

        def turn():
            say({"sessionUpdate": "prompt", "text": text, "files": [str(f) for f in files or []]})
            time.sleep(0.4 * pace)
            for chunk in ("The person wrote: ", text[:80], ". No model is connected, so I will show what a turn looks like."):
                say({"sessionUpdate": "agent_thought_chunk", "content": {"type": "text", "text": chunk}})
                time.sleep(0.25 * pace)
            steps = [("t1", "Read genes/guide.md", "read", {"file_path": "genes/guide.md"}),
                     ("t2", "silicon-apps search notes", "execute", {"command": "silicon-apps search notes"}),
                     ("t3", "Edit memories/people.md", "edit", {"file_path": "memories/people.md"})]
            for tid, title, kind, raw in steps:
                say({"sessionUpdate": "tool_call", "toolCallId": tid, "title": title, "kind": kind,
                     "status": "in_progress", "rawInput": raw})
                time.sleep(0.6 * pace)
                say({"sessionUpdate": "tool_call_update", "toolCallId": tid, "status": "completed"})
            reply = (f"(no model connected) You said: {text.strip()[:400]}\n\nThis silicon is running in Beetle's "
                     "stand-in mode. Sign a provider in to omni and restart it to get real answers.")
            for word in reply.split(" "):
                say({"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": word + " "}})
                time.sleep(0.02)
            say({"sessionUpdate": "turn_end", "stopReason": "end_turn", "error": None})
            done(reply, "end_turn", None)
        stopped.discard(sid)
        threading.Thread(target=run, daemon=True).start()

    stopped = set()
    omni.FakeOmni.new_session = new_session
    omni.FakeOmni.prompt = prompt
    omni.FakeOmni.cancel = lambda self, sid: stopped.add(sid)
    # A turn that ends on another thread means the runtime has to wait for it, as it does for real omni.
    omni.FakeOmni.set_models = lambda self, sid, models: (
        self.calls.append(("models", known(self, sid)["title"], models)),
        emit({"kind": "omni", "session": session_key(sid), "update": {"sessionUpdate": "model", "models": models}}))[0]


if __name__ == "__main__":
    sys.exit(main() or 0)
