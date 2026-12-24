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
  stdin, then           {"ting": {...}}: a ting for the runtime, as Ting's webhook would post it
                        {"stop": true}, or stdin closing: stop, as Ctrl-C does
  stdout                the events above, one JSON object per line; what the interpreter prints
                        arrives as {"kind": "out", "line": ...}
  stderr                everything else
So Beetle never needs the runtime's local port, which only the silicon's own Home can reach.

Usage: beetle_runner.py FILE [--interpreter ZIP] [--events-fd N | --stdio] [--fake] [--port N]
"""
import argparse, datetime, json, os, re, select, signal, sys, threading, time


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


def install_model_options(omni, settings, session_key):
    plain_new = omni.OmniClient.new_session
    plain_set = omni.OmniClient.set_models
    sessions = {}

    def remember(client, sid, models):
        if sid is not None:
            sessions[str(sid)] = (client, sid, list(models) if isinstance(models, (list, tuple)) else models)

    def new_session(self, title, system_prompt, models, cwd, options=None):
        route, prefs = model_plan(self, models, title, settings)
        if not prefs:
            sid = plain_new(self, title, system_prompt, models, cwd, options)
            remember(self, sid, models)
            return sid
        # The interpreter sends both models and fallbackTargets for a list. Omni
        # concatenates them, so pass the full ordered list once through metadata.
        sid = plain_new(self, title, system_prompt, route[:1], cwd, {**(options or {}), **prefs, "models": route})
        remember(self, sid, models)
        return sid

    def set_models(self, sid, models):
        # A base with named models can switch the model for a single turn.
        remember(self, sid, models)
        route, prefs = model_plan(self, models, session_key(sid), settings)
        if not prefs:
            return plain_set(self, sid, models)
        def set_option(key, value):
            self.call("session/set_config_option", {"sessionId": sid, "configId": key, "value": value})
        # Native levels are set at session creation and retained by a route switch.
        if "effort" in prefs and prefs["effort"] not in NATIVE_LEVELS:
            set_option("effort", prefs["effort"])
        if "fastMode" in prefs:
            set_option("fast_mode", json.dumps(prefs["fastMode"]))
        set_option("route", json.dumps(route))

    omni.OmniClient.new_session = new_session
    omni.OmniClient.set_models = set_models

    def refresh_sessions():
        # Home routing can change while a silicon stays alive. Reapply the original selectors so
        # Omni changes the active session without requiring a new chat. A busy or closed session is
        # safe to skip; its next turn still gets the updated settings through model_plan.
        for client, sid, models in list(sessions.values()):
            try:
                set_models(client, sid, models)
            except Exception:
                pass
    return refresh_sessions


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
        from silicon import __main__ as cli, omni, runtime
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
    plain_emit = omni.OmniClient._emit

    def omni_emit(self, sid, event):
        emit({"kind": "omni", "session": session_key(sid), "update": trim(event)})
        plain_emit(self, sid, event)
    omni.OmniClient._emit = omni_emit
    refresh_sessions = None if a.fake else install_model_options(omni, first, session_key)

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
                first["categoryOptions"] = msg["categoryOptions"]
                if refresh_sessions:
                    refresh_sessions()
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
              "state_dir": self.state_dir})
    runtime.Silicon.start = start

    if a.fake:
        install_fake(omni, emit, session_key)

    argv = ["run", a.file, "--port", str(a.port)] + (["--fake"] if a.fake else [])
    try:
        code = cli.main(argv)
    except KeyboardInterrupt:
        code = 0
    emit({"kind": "exit", "code": code})
    return code


def install_fake(omni, emit, session_key):
    """With --fake there are no models. So the interface can still be tried end to end, the stand-in
    takes a couple of seconds and reports the same kinds of events a real turn does."""
    def prompt(self, sid, text, files, done):
        s = self.sessions[sid]
        s["history"].append(text)
        self.calls.append(("prompt", s["title"], text))
        key = session_key(sid)

        def run():
            say = lambda update: emit({"kind": "omni", "session": key, "update": update})
            say({"sessionUpdate": "prompt", "text": text, "files": [str(f) for f in files or []]})
            time.sleep(0.4)
            for chunk in ("The person wrote: ", text[:80], ". No model is connected, so I will show what a turn looks like."):
                say({"sessionUpdate": "agent_thought_chunk", "content": {"type": "text", "text": chunk}})
                time.sleep(0.25)
            steps = [("t1", "Read genes/guide.md", "read", {"file_path": "genes/guide.md"}),
                     ("t2", "silicon-apps search notes", "execute", {"command": "silicon-apps search notes"}),
                     ("t3", "Edit memories/people.md", "edit", {"file_path": "memories/people.md"})]
            for tid, title, kind, raw in steps:
                say({"sessionUpdate": "tool_call", "toolCallId": tid, "title": title, "kind": kind,
                     "status": "in_progress", "rawInput": raw})
                time.sleep(0.6)
                say({"sessionUpdate": "tool_call_update", "toolCallId": tid, "status": "completed"})
            reply = (f"(no model connected) You said: {text.strip()[:400]}\n\nThis silicon is running in Beetle's "
                     "stand-in mode. Sign a provider in to omni and restart it to get real answers.")
            for word in reply.split(" "):
                say({"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": word + " "}})
                time.sleep(0.02)
            say({"sessionUpdate": "turn_end", "stopReason": "end_turn", "error": None})
            done(reply, "end_turn", None)
        threading.Thread(target=run, daemon=True).start()
    omni.FakeOmni.prompt = prompt
    # A turn that ends on another thread means the runtime has to wait for it, as it does for real omni.
    omni.FakeOmni.set_models = lambda self, sid, models: (
        self.calls.append(("models", self.sessions[sid]["title"], models)),
        emit({"kind": "omni", "session": session_key(sid), "update": {"sessionUpdate": "model", "models": models}}))[0]


if __name__ == "__main__":
    sys.exit(main() or 0)
