#!/usr/bin/env python3
"""The Home agent: Beetle's hands inside one Home.

One runs per Home, as the Home's own user and inside its sandbox (in dev mode on a laptop, as you,
with no sandbox). Beetle never touches a Home's files or processes itself: it asks this agent over
stdin and reads the answers on stdout, one JSON object per line. Everything therefore happens with
exactly the rights the Home has, and a link planted in a Home leads only where the Home could go.

It also keeps the Home's long-running helpers (omni's daemon): they run in this agent's unit and
stop with it. When stdin closes (Beetle went away) or it is told to stop, it stops them and exits.

  request:  {"id": 7, "op": "read", "path": "/var/lib/beetle/homes/c_ana/silicons/pebble/prompts/x.md"}
  answer:   {"id": 7, "ok": true, "result": ...}   or   {"id": 7, "ok": false, "error": "..."}

Ops: hello, run, spawn, listening, ask, read, write, mkdir, exists, stat, walk, realpath, remove, rename.
"""
import base64, json, os, shutil, signal, socket, stat, subprocess, sys, threading, time
from concurrent.futures import ThreadPoolExecutor

OUT = os.fdopen(os.dup(1), "w", buffering=1)
os.dup2(2, 1)                                     # anything else that prints goes to the log, never the answers
LOCK = threading.Lock()
CHILDREN = []                                      # what spawn started: stopped when the agent stops
MAX_LINE = 64 * 1024 * 1024
MAX_ANSWER = 24 * 1024 * 1024                     # Beetle stops reading an agent at 32 MB on one line


def send(obj):
    line = json.dumps(obj, separators=(",", ":"), default=str)
    if len(line) > MAX_ANSWER and "id" in obj:
        line = json.dumps({"id": obj["id"], "ok": False, "error": f"the answer was too large to send ({len(line)} characters)"})
    with LOCK:
        OUT.write(line + "\n")
        OUT.flush()


def text_of(b, limit):
    cut = len(b) > limit
    return b[:limit].decode("utf-8", "replace"), cut


def env_of(extra):
    env = dict(os.environ)
    for k, v in (extra or {}).items():
        if isinstance(k, str) and isinstance(v, str) and k and "=" not in k:
            env[k] = v
    return env


# ---------- commands ----------

def op_run(argv, cwd=None, env=None, input=None, timeout=60, max=4_000_000):
    if not isinstance(argv, list) or not argv or not all(isinstance(a, str) for a in argv):
        raise ValueError("argv must be a list of strings")
    try:
        p = subprocess.Popen(argv, cwd=cwd or None, env=env_of(env), stdin=subprocess.PIPE if input is not None else subprocess.DEVNULL,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
    except FileNotFoundError as e:
        return {"ok": False, "code": -1, "stdout": "", "stderr": str(e), "missing": True}
    except OSError as e:
        return {"ok": False, "code": -1, "stdout": "", "stderr": str(e), "missing": False}
    timed_out = False
    try:
        out, err = p.communicate(input.encode() if input is not None else None, timeout=timeout)
    except subprocess.TimeoutExpired:
        timed_out = True
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
        try:
            out, err = p.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            # Something it started left its group and still holds its output: given up on, never waited for.
            for f in (p.stdout, p.stderr):
                try:
                    f.close()
                except OSError:
                    pass
            try:
                p.wait(timeout=2)
            except subprocess.TimeoutExpired:
                pass
            out, err = b"", b""
    so, cut = text_of(out or b"", max)
    se, _ = text_of(err or b"", 1_000_000)
    return {"ok": p.returncode == 0 and not timed_out, "code": p.returncode, "stdout": so, "stderr": se,
            "missing": False, "timedOut": timed_out, "cut": cut}


def op_spawn(argv, cwd=None, env=None, log=None):
    if not isinstance(argv, list) or not argv:
        raise ValueError("argv must be a list of strings")
    out = open(log, "ab") if log else subprocess.DEVNULL
    try:
        p = subprocess.Popen(argv, cwd=cwd or None, env=env_of(env), stdin=subprocess.DEVNULL, stdout=out, stderr=out,
                             start_new_session=True)
    finally:
        if log:
            out.close()
    CHILDREN.append(p)
    return {"pid": p.pid}


# ---------- unix sockets (omni's) ----------

def op_listening(path):
    s = socket.socket(socket.AF_UNIX)
    s.settimeout(1.5)
    try:
        s.connect(path)
        return True
    except OSError:
        return False
    finally:
        s.close()


ASKED = [0]


def op_ask(path, method, params=None, timeout=10):
    """One JSON-RPC question over a newline-delimited unix socket, as Beetle's omni.js asks it."""
    ASKED[0] += 1
    rid = ASKED[0]
    s = socket.socket(socket.AF_UNIX)
    s.settimeout(timeout)
    deadline = time.monotonic() + timeout
    prompt = method == "session/prompt"
    parts, size = [], 0
    try:
        s.connect(path)
        s.sendall((json.dumps({"jsonrpc": "2.0", "id": rid, "method": method, "params": params or {}}) + "\n").encode())
        buf = b""
        while time.monotonic() < deadline:
            s.settimeout(max(0.01, deadline - time.monotonic()))
            chunk = s.recv(1 << 16)
            if not chunk:
                raise ConnectionError("it closed the connection")
            buf += chunk
            if len(buf) > 16_000_000:
                raise ValueError("the answer is too large")
            while b"\n" in buf:
                line, buf = buf.split(b"\n", 1)
                try:
                    msg = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(msg, dict):
                    continue
                if prompt and msg.get("method") == "session/update":
                    p = msg.get("params") or {}
                    u = p.get("update") or {}
                    content = u.get("content") or {}
                    if p.get("sessionId") == params["sessionId"] and u.get("sessionUpdate") == "agent_message_chunk" and content.get("type") == "text":
                        piece = content.get("text") or ""
                        size += len(piece)
                        if size > 128_000:
                            raise ValueError("the reply was too long")
                        parts.append(piece)
                    continue
                if prompt and msg.get("method") == "session/request_permission":
                    refuse = {"jsonrpc": "2.0", "id": msg["id"], "result": {"outcome": {"outcome": "cancelled"}}}
                    s.sendall((json.dumps(refuse) + "\n").encode())
                    continue
                if msg.get("id") == rid and "method" not in msg:
                    if msg.get("error"):
                        raise RuntimeError((msg["error"] or {}).get("message") or f"it refused {method}")
                    if prompt:
                        return {"text": "".join(parts), "stop": (msg.get("result") or {}).get("stopReason")}
                    return msg.get("result")
        raise TimeoutError(f"no answer to {method}")
    finally:
        s.close()


def op_usage(path):
    """Only aggregate completed turns here. A northbound request can have several turn attempts."""
    import sqlite3
    from pathlib import Path
    end = int(time.time())
    start = end - 86400
    since = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(start))
    db = sqlite3.connect(Path(path).as_uri() + "?mode=ro", uri=True, timeout=0.3)
    try:
        deadline = time.monotonic() + 1
        db.set_progress_handler(lambda: int(time.monotonic() > deadline), 10000)
        db.execute("PRAGMA trusted_schema=OFF")
        rows = db.execute("""
            SELECT plugin_id, CAST((strftime('%s', started_at) - ?) / 3600 AS INTEGER) AS hour,
                   SUM(status = 'ok'), SUM(status IN ('error', 'failover')),
                   SUM(CASE WHEN status = 'ok' THEN COALESCE(input_tokens,0) + COALESCE(output_tokens,0) ELSE 0 END)
            FROM traces WHERE started_at >= ? AND direction='turn' AND method='session/prompt'
            AND plugin_id IS NOT NULL GROUP BY plugin_id, hour LIMIT 2400
        """, (start, since))
        data = {}
        for plugin, hour, ok, failed, tokens in rows:
            if hour is None or hour < 0 or hour > 24:
                continue
            item = data.setdefault(plugin, {"requests": 0, "failed": 0, "tokens": 0, "hours": [0] * 24})
            item["requests"] += ok
            item["hours"][min(hour, 23)] += ok
            item["failed"] += failed
            item["tokens"] += tokens
        return data
    finally:
        db.close()


# ---------- files ----------

def op_read(path, max=16_000_000, binary=False):
    """A plain file's contents, or None. Opened without waiting and checked once open, so a pipe or a
    device put in its place never holds anything up."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_CLOEXEC)
    except OSError:
        return None
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            return None
        if st.st_size > max:
            raise ValueError(f"{os.path.basename(path)} is too large ({st.st_size} bytes)")
        chunks, size = [], 0
        while True:
            b = os.read(fd, 1 << 20)
            if not b:
                break
            size += len(b)
            if size > max:
                raise ValueError(f"{os.path.basename(path)} is too large")
            chunks.append(b)
        data = b"".join(chunks)
    finally:
        os.close(fd)
    if binary:
        return {"base64": base64.b64encode(data).decode()}
    return {"text": data.decode("utf-8", "replace")}


def op_write(path, text=None, base64data=None, mode=0o644):
    """Written to a temp file beside it and moved into place, so nothing ever reads half a file."""
    data = base64.b64decode(base64data) if base64data is not None else str(text or "").encode()
    d = os.path.dirname(path)
    os.makedirs(d, exist_ok=True)
    tmp = os.path.join(d, f".{os.path.basename(path)}.{os.getpid()}.{threading.get_ident()}.tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_EXCL | os.O_CLOEXEC | os.O_NOFOLLOW, int(mode) & 0o777)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.chmod(tmp, int(mode) & 0o777)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    return True


def op_mkdir(path, mode=0o755):
    os.makedirs(path, mode=int(mode) & 0o777, exist_ok=True)
    return True


def op_exists(path):
    return os.path.exists(path)


def kind_of(mode):
    return "file" if stat.S_ISREG(mode) else "dir" if stat.S_ISDIR(mode) else "link" if stat.S_ISLNK(mode) else "other"


def op_stat(path, follow=True):
    try:
        st = os.stat(path) if follow else os.lstat(path)
    except OSError:
        return None
    return {"type": kind_of(st.st_mode), "size": st.st_size, "mtime": st.st_mtime}


def op_walk(path, maxEntries=5000, maxDepth=12):
    """Everything under a folder: each entry as found (a link is "link") and, followed, what it leads to.
    Only real folders are gone into, never one reached through a link."""
    out = []

    def walk(d, rel, depth):
        if depth > maxDepth or len(out) >= maxEntries:
            return
        try:
            entries = sorted(os.scandir(d), key=lambda e: e.name)
        except OSError:
            return
        for e in entries:
            if len(out) >= maxEntries:
                return
            try:
                found = kind_of(e.stat(follow_symlinks=False).st_mode)
            except OSError:
                continue
            target, size = None, 0
            try:
                st = e.stat(follow_symlinks=True)
                target, size = kind_of(st.st_mode), st.st_size
            except OSError:
                pass
            out.append({"path": rel + e.name, "entry": found, "type": target, "size": size})
            if found == "dir":
                walk(e.path, rel + e.name + "/", depth + 1)

    walk(path, "", 0)
    return out


def op_realpath(path):
    try:
        return os.path.realpath(path, strict=True)
    except (OSError, TypeError):
        try:
            p = os.path.realpath(path)
            return p if os.path.exists(p) else None
        except OSError:
            return None


def op_remove(path, recursive=False):
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        return False
    if stat.S_ISDIR(st.st_mode):
        if recursive:
            shutil.rmtree(path)
        else:
            os.rmdir(path)
    else:
        os.unlink(path)
    return True


def op_rename(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    os.replace(src, dst)
    return True


def op_hello():
    return {"pid": os.getpid(), "uid": os.getuid(), "home": os.environ.get("HOME", ""), "cwd": os.getcwd()}


OPS = {
    "hello": lambda r: op_hello(),
    "run": lambda r: op_run(r["argv"], r.get("cwd"), r.get("env"), r.get("input"), float(r.get("timeout") or 60), int(r.get("max") or 4_000_000)),
    "spawn": lambda r: op_spawn(r["argv"], r.get("cwd"), r.get("env"), r.get("log")),
    "listening": lambda r: op_listening(r["path"]),
    "ask": lambda r: op_ask(r["path"], r["method"], r.get("params"), float(r.get("timeout") or 10)),
    "usage": lambda r: op_usage(r["path"]),
    "read": lambda r: op_read(r["path"], int(r.get("max") or 16_000_000), bool(r.get("binary"))),
    "write": lambda r: op_write(r["path"], r.get("text"), r.get("base64"), int(r.get("mode") or 0o644)),
    "mkdir": lambda r: op_mkdir(r["path"], int(r.get("mode") or 0o755)),
    "exists": lambda r: op_exists(r["path"]),
    "stat": lambda r: op_stat(r["path"], r.get("follow", True) is not False),
    "walk": lambda r: op_walk(r["path"], int(r.get("maxEntries") or 5000), int(r.get("maxDepth") or 12)),
    "realpath": lambda r: op_realpath(r["path"]),
    "remove": lambda r: op_remove(r["path"], bool(r.get("recursive"))),
    "rename": lambda r: op_rename(r["from"], r["to"]),
}


def handle(req):
    rid = req.get("id")
    try:
        op = OPS.get(req.get("op"))
        if op is None:
            raise ValueError(f"no such op: {req.get('op')}")
        send({"id": rid, "ok": True, "result": op(req)})
    except Exception as e:                       # an answer for every question, whatever went wrong
        send({"id": rid, "ok": False, "error": f"{type(e).__name__}: {e}" if not str(e) else str(e)})


STOPPING = threading.Event()


def stop_children():
    for p in CHILDREN:
        if p.poll() is None:
            try:
                os.killpg(p.pid, signal.SIGTERM)
            except OSError:
                pass
    end = time.time() + 4
    for p in CHILDREN:
        try:
            p.wait(timeout=max(0.1, end - time.time()))
        except subprocess.TimeoutExpired:
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except OSError:
                pass


def shutdown(*_):
    if STOPPING.is_set():
        return
    STOPPING.set()
    stop_children()
    os._exit(0)


def main():
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=shutdown, daemon=True).start())
    signal.signal(signal.SIGINT, lambda *_: threading.Thread(target=shutdown, daemon=True).start())
    pool = ThreadPoolExecutor(max_workers=16)
    send({"hello": op_hello()})
    stdin = sys.stdin.buffer
    while True:
        line = stdin.readline(MAX_LINE)
        if not line:
            break
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except ValueError:
            continue
        if not isinstance(req, dict):
            continue
        if req.get("op") == "stop":
            break
        pool.submit(handle, req)
    shutdown()


if __name__ == "__main__":
    main()
