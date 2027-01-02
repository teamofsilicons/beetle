"""A silicon that isn't one, for the admin panel's stand-in people (admin.js): it says what a real runner says
(runner/beetle_runner.py) and behaves as the one word in its silicon file tells it to.

  well      runs, and has a turn now and then       busy    runs, and is in the middle of a turn that goes on
  hangs     takes nothing that is given to it          crash   stops a moment after it started, each time
  limit     its turns fail: the account is at its limit     out     its turns fail: the account is signed out

What it "says" holds the words a test plants (BEETLE_TEST_SECRET), which must never come out of the panel.
"""
import json, os, sys, threading, time

args = [a for a in sys.argv[1:] if not a.startswith("-")]
how = open(args[0]).read().split()[0]
secret = os.environ.get("BEETLE_TEST_SECRET", "what was said")
session = "main:beetle:c:someone"


def say(**e):
    print(json.dumps(e), flush=True)


def omni(what, words=None, **u):
    say(kind="omni", session=session, **({"say": words} if words else {}), update={"sessionUpdate": what, **u})


def turn(error=None, ends=True):
    omni("prompt", "Started working", text="[Beetle chat] " + secret)
    omni("tool_call", "Reading a file", toolCallId="t1", title="Read " + secret, kind="read", rawInput={"path": "/home/" + secret})
    if not ends:
        return
    omni("agent_message_chunk", content={"text": secret})
    omni("turn_end", "Finished", stopReason="error" if error else "end_turn", **({"error": error + " " + secret} if error else {}))


def listen():
    for line in sys.stdin:
        if '"stop"' in line:
            say(kind="exit", code=0)
            os._exit(0)
    os._exit(0)


key = sys.stdin.readline()                       # its key, which nobody may see again
threading.Thread(target=listen, daemon=True).start()
say(kind="log", level="start", line="starting with " + secret)
if how == "crash":
    time.sleep(0.2)
    print("Traceback: out of memory while reading /home/" + secret, file=sys.stderr, flush=True)
    sys.exit(3)
time.sleep(0.1)
say(kind="started", isis=["main"], apps=[], signed_in=[], models={}, usable=[], default=[], accounts=[], stream_url="")
if how == "busy":
    turn(ends=False)
while True:
    if how == "busy":
        omni("tool_call", "Using git", toolCallId="t2", title="git " + secret, kind="execute", rawInput={"command": "git " + secret})
    elif how == "limit":
        turn("429 usage limit reached for")
    elif how == "out":
        turn("401 unauthorized: please run /login,")
    elif how == "well":
        turn()
    time.sleep(float(os.environ.get("BEETLE_TEST_EVERY", "5")))
