"""One real terminal for test/standins/computer.js: a shell on a pseudo-terminal.

  python3 real-terminal.py COLS ROWS SHELL [ARG...]

stdin    JSON lines: {"type": "text"}  {"size": [cols, rows]}  {"close": true}
stdout   what the terminal prints, as it is
fd 3     JSON lines: {"busy", "waiting", "secret", "program", "after"} once it is quiet and whenever that
         changes ("after": how many bytes were typed before), and {"exit": code} at the end

busy: something other than the shell is in front, or the shell itself runs something (its line editor, which
turns ICANON off, is not on). secret: a line is read without showing it (ECHO off with ICANON on, as password
prompts do, a shell's own `read -s` too). What comes to be typed just then is not: only the person types there.
"""
import base64
import fcntl
import json
import os
import pty
import select
import signal
import struct
import subprocess
import sys
import termios
import time

cols, rows, argv = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3:]
pid, fd = pty.fork()
if pid == 0:
    os.execvp(argv[0], argv)


def size(c, r):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", r, c, 0, 0))


def put(where, data):
    """Whoever reads this may be gone, even killed: then this terminal ends, and says so to nobody."""
    global closing
    view = memoryview(data)
    try:
        while view:
            view = view[os.write(where, view):]
    except OSError:
        closing = True


def say(what):
    put(3, (json.dumps(what) + "\n").encode())


def family():
    """Every process this terminal started, by its number: the shell's children, theirs, and whatever is on
    this terminal still though what started it has ended."""
    try:
        table = subprocess.run(["ps", "-axo", "pid=,ppid=,tty="], capture_output=True, text=True).stdout
    except OSError:
        return {pid}
    kids, ttys = {}, {}
    for line in table.splitlines():
        p, parent, tty = line.split(None, 2)
        kids.setdefault(int(parent), []).append(int(p))
        ttys[int(p)] = tty.strip()
    here = ttys.get(pid, "")
    found = {p for p, tty in ttys.items() if tty == here} if here.strip("?-") else set()
    look = [pid]
    while look:
        p = look.pop()
        found.add(p)
        look += kids.get(p, [])
    return found - {os.getpid()}


def end():
    mine = set()
    for sig in (signal.SIGHUP, signal.SIGTERM, signal.SIGKILL):
        mine |= family()
        for p in mine:
            try:
                os.kill(p, sig)
            except OSError:
                pass
        time.sleep(0.15)


def asks_secret():
    flags = termios.tcgetattr(fd)[3]
    return bool(flags & termios.ICANON) and not flags & termios.ECHO


def program(group):
    try:
        return os.path.basename(subprocess.run(["ps", "-o", "comm=", "-p", str(group)], capture_output=True, text=True).stdout.strip())
    except OSError:
        return ""


size(cols, rows)
last, tail, told, typed, unsaid = time.time(), b"", None, 0, True
edits = False  # whether this shell has been seen editing a line itself
incoming = b""
closing = False
while True:
    ready, _, _ = select.select([0, fd], [], [], 0.05)
    if fd in ready:
        data = b""
        try:
            data = os.read(fd, 65536)
            # A terminal gives a little at a time: what is there already goes on in one piece.
            while data and len(data) < 65536 and select.select([fd], [], [], 0)[0]:
                more = os.read(fd, 65536)
                if not more:
                    break
                data += more
        except OSError:
            pass
        if not data:
            break
        put(1, data)
        last, tail = time.time(), (tail + data)[-200:]
    if 0 in ready:
        got = os.read(0, 65536)
        if not got:
            closing = True
        incoming += got
        while b"\n" in incoming:
            line, incoming = incoming.split(b"\n", 1)
            m = json.loads(line)
            if "type" in m:
                raw = base64.b64decode(m["type"])
                typed += len(raw)
                last, unsaid = time.time(), True
                if asks_secret() and raw.strip(b"\x03\x04\x1b"):
                    raw = b""
                while raw:
                    raw = raw[os.write(fd, raw[:512]):]
            if "size" in m:
                size(*m["size"])
            if m.get("close"):
                closing = True
    if closing:
        end()
        # macOS keeps a process that is ending until what it printed is read: read the last of it.
        while select.select([fd], [], [], 0.05)[0]:
            try:
                data = os.read(fd, 65536)
            except OSError:
                break
            if not data:
                break
            put(1, data)
        os.close(fd)
        break
    quiet = time.time() - last
    if quiet < 0.15:
        continue
    try:
        group = os.tcgetpgrp(fd)
        flags = termios.tcgetattr(fd)[3]
    except (OSError, termios.error):
        continue
    line = bool(flags & termios.ICANON)
    edits = edits or (group == pid and not line)
    busy = group != pid or (edits and line)
    secret = line and not flags & termios.ECHO
    waiting = secret or (busy and quiet > 0.6 and bool(tail) and not tail.endswith((b"\n", b"\r")))
    now = (busy, waiting, secret)
    if now != told or unsaid:
        say({"busy": busy, "waiting": waiting, "secret": secret, "program": program(group) if group != pid else "", "after": typed})
        told, unsaid = now, False

try:
    _, status = os.waitpid(pid, 0)
    code = os.waitstatus_to_exitcode(status)
except OSError:
    code = 0
say({"exit": code if code >= 0 else 128 - code})
