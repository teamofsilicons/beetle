"""The door of an organization's silicon: whose private messages and calls reach it.

Beetle says who (server/door.js), with the silicon's key and again at each change:
  org      the organization's handle. Its own silicons (si:….<org>) always may
  people   "everyone" in the organization, or a list of ids and uuids
  guests   ids of people outside it who were let in
  open     true: anyone may
  says     what anyone else hears, once a day
Somebody outside whom the silicon wrote to may answer it for 14 days after its last message to them.
In a group, which a silicon is in only when it or somebody who manages it said yes, everyone may talk to it.
Anyone can begin a conversation of several with it, though, so there it listens to who may, and to the others
once it wrote there itself. What is turned away never reaches the silicon: a message gets the words
of `says`, a call is declined with them.

It wraps two functions of the interpreter: `Silicon.feed`, which everything from apps goes through, and
`apps.dm_ting`, which reads the silicon's own messages too. What it has to remember is in the silicon's
state folder (beetle-door.json), by id: when it wrote to somebody, who was answered, who was let out.
"""
import json, os, shutil, subprocess, threading, time

WROTE = 14 * 86400                                 # how long somebody it wrote to may answer
AGAIN = 86400                                      # one answer a day
JUST_OUT = 600                                     # a reply under way as somebody is let out doesn't let them in again
MESSAGES = ("new_message", "dm.new_message", "dm.msg.received", "dm.new")      # as the interpreter has them


class Door:
    def __init__(self, runtime, rule=None, clock=time.time, run=None):
        self.runtime, self.clock, self.run = runtime, clock, run or self._run
        self.lock = threading.RLock()
        self.kept = None                           # what is in beetle-door.json, once it was read
        self.calls = {}                            # calls turned away -> when: what else comes about them stays out too
        self.said = set()                          # its own words, which are no message of the silicon's
        self.set(rule)

    def set(self, rule):
        with self.lock:
            self.rule = rule if isinstance(rule, dict) and rule.get("org") else None
            if self.rule:
                self.said.add(str(self.rule.get("says") or ""))
                self._guests()

    # ---- what it remembers ----

    def _path(self):
        rt = self.runtime()
        return os.path.join(rt.state_dir, "beetle-door.json") if rt is not None and rt.state_dir else None

    def _memory(self):
        path = self._path()
        if self.kept is None and path:
            try:
                with open(path) as f:
                    got = json.load(f)
            except (OSError, ValueError):
                got = {}
            got = got if isinstance(got, dict) else {}
            self.kept = {k: got[k] if isinstance(got.get(k), dict) else {} for k in ("wrote", "told", "out")}
            self.kept["guests"] = got["guests"] if isinstance(got.get("guests"), list) else []
        return self.kept or {"wrote": {}, "told": {}, "out": {}, "guests": []}

    def _save(self):
        path, now = self._path(), self.clock()
        if not path or self.kept is None:
            return
        for name, most in (("wrote", WROTE), ("told", AGAIN), ("out", JUST_OUT)):
            self.kept[name] = {k: at for k, at in self.kept[name].items() if isinstance(at, (int, float)) and now - at < most}
        try:
            with open(path + ".tmp", "w") as f:
                json.dump(self.kept, f)
            os.replace(path + ".tmp", path)
        except OSError as e:
            self._log(f"could not write down who it wrote to: {e}", "warning")

    def _guests(self):
        """Who is a guest no more, since the last rule: from now on a stranger."""
        memory, guests = self._memory(), [str(g) for g in self.rule.get("guests") or []]
        if self.kept is None or memory["guests"] == guests:
            return
        for g in set(memory["guests"]) - set(guests):
            memory["out"][g] = self.clock()
            memory["wrote"].pop(g, None)
        memory["guests"] = guests
        self._save()

    # ---- who may ----

    def _of_it(self, who):
        return who.endswith("." + str(self.rule["org"]))

    def _listed(self, who, uuid=None):
        people = self.rule.get("people")
        if self._of_it(who):
            return who.startswith("si:") or people == "everyone" or (isinstance(people, list) and (who in people or (uuid and uuid in people)))
        return who in (self.rule.get("guests") or [])

    def lets(self, who, uuid=None):
        with self.lock:
            if self.rule is None or self.rule.get("open"):
                return True
            self._guests()
            who = bare(who)
            if self._listed(who, uuid):
                return True
            at = self._memory()["wrote"].get(who)
            return bool(at) and not self._of_it(who) and self.clock() - at < WROTE

    def other(self, conversation):
        """Who else is in a private conversation ("c:ada::si:scout"), one of several itself (a uuid), or None for a group."""
        conversation = str(conversation or "")
        if not conversation or conversation.startswith("g:"):
            return None
        me = getattr(self.runtime(), "id", "")
        return next((e for e in conversation.split("::") if e != me), None)

    def wrote(self, conversation, text):
        """The silicon sent a message: somebody outside may answer it."""
        with self.lock:
            other = self.rule and self.other(conversation)
            if not other or text in self.said or self._of_it(other) or self._listed(other):
                return
            self._guests()
            memory, now = self._memory(), self.clock()
            if now - memory["out"].get(other, 0) < JUST_OUT:
                return
            memory["wrote"][other] = now
            self._save()

    # ---- what comes ----

    def keep(self, tings):
        """The tings that go in."""
        out = []
        for t in tings:
            try:
                if not isinstance(t, dict) or self._passes(t):
                    out.append(t)
            except Exception as e:                 # what can't be judged stays out, and is seen in the log
                self._log(f"could not say whether something may come in, so it stayed out: {type(e).__name__}: {e}", "error")
        return out

    def _passes(self, ting):
        if self.rule is None:
            return True
        kind = str(ting.get("type") or "").split(">")[-1]
        data = ting.get("data") if isinstance(ting.get("data"), dict) else {}
        if kind in MESSAGES:
            conversation = str(data.get("conversation_id") or "")
            if conversation.startswith("g:"):
                return True
            there = self.other(conversation)
            who = bare(data.get("from") or data.get("sender_id") or there or "")
            if self.lets(who, ting.get("beetle_uuid")) or ("::" not in conversation and there and self.lets(there)):
                return True
            self._answer(who, conversation or who)
            return False
        if kind.startswith("dm."):                 # a reaction, or that something changed
            conversation = str(data.get("conversation_id") or "")
            who = self.other(conversation) if "::" in conversation else data.get("reactor")
            return not who or conversation.startswith("g:") or self.lets(who)
        if kind.startswith("ring."):
            return self._call(kind, data)
        return True

    def _call(self, kind, data):
        ringid, by = str(data.get("ringid") or ""), data.get("from")
        now = self.clock()
        self.calls = {k: at for k, at in self.calls.items() if now - at < AGAIN}
        if not by:
            return ringid not in self.calls
        by = by if isinstance(by, dict) else {"id": by}
        if self.lets(by.get("id") or "", by.get("uuid")):
            self.calls.pop(ringid, None)           # somebody who may calls it into that call now
            return True
        self.calls[ringid] = now
        if kind == "ring.callIncoming" and ringid:
            self._log(f"a call from {bare(by.get('id'))} was declined: they weren't let in")
            self._do(["ring", "call", "decline", ringid, *(["--invitation", str(data["invitation_id"])] if data.get("invitation_id") else []),
                      "--reason", str(self.rule.get("says") or "")], "decline the call")
        return False

    def _answer(self, who, conversation):
        with self.lock:
            memory, now = self._memory(), self.clock()
            if not who or now - memory["told"].get(who, 0) < AGAIN:
                return
            memory["told"][who] = now
            self._save()
            says = str(self.rule.get("says") or "")
        self._log(f"a message from {who} was turned away: they weren't let in")

        def failed():                              # their next message is answered instead
            with self.lock:
                self._memory()["told"].pop(who, None)
                self._save()
        if says:
            self._do(["dm", "messages", "send", conversation, "--text", says], "answer them", failed)

    # ---- doing it ----

    def _log(self, line, kind="log"):
        rt = self.runtime()
        if rt is not None:
            rt.log(f"door: {line}", kind=kind)

    def _do(self, args, what, failed=lambda: None):
        def work():
            why = self.run(args)
            if why:
                self._log(f"could not {what}: {why}", "warning")
                failed()
        threading.Thread(target=work, daemon=True).start()

    def _run(self, args):
        """Runs an app's command as the silicon. Answers why it failed, or None."""
        rt, exe = self.runtime(), shutil.which(args[0])
        if not exe:
            return f"{args[0]} is not installed"
        home = rt.app_home or os.path.join(rt.state_dir, "home")
        try:
            p = subprocess.run([exe, *args[1:]], capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL,
                               env={**os.environ, "SILICON_HOME": home})
        except (OSError, subprocess.SubprocessError) as e:
            return type(e).__name__
        return None if p.returncode == 0 else ((p.stderr or p.stdout).strip().splitlines() or [f"exit {p.returncode}"])[-1][:300]


def bare(who):
    """An account's id, without the mind that wrote in its name ("worker:x@si:pebble.acme")."""
    return str(who or "").rsplit("@", 1)[-1]


def install(runtime, apps, rt, rule):
    door = Door(rt, rule)
    plain_feed = runtime.Silicon.feed

    def feed(self, tings):
        left = door.keep(tings if isinstance(tings, list) else [tings])
        if left:
            plain_feed(self, left)
    runtime.Silicon.feed = feed

    plain_ting = getattr(apps, "dm_ting", None)
    if callable(plain_ting):
        def dm_ting(line, me):
            ting = plain_ting(line, me)
            msg = line.get("message") or {}
            sender = (msg.get("sender") or {}).get("uuid")
            if ting is not None:
                ting["beetle_uuid"] = sender
            elif me and sender == me and line.get("type") == "message" and not msg.get("edited_at") and not msg.get("deleted_at"):
                door.wrote(line.get("conversation_id"), msg.get("message") or msg.get("voice_transcript") or "")
            return ting
        apps.dm_ting = dm_ting
    return door
