# For the build machine only: the dev server's helper is written for Linux and macOS, and asks Python
# for a few things Windows does not have. The Python of the build machine reads this when it starts.
import os
import signal

if os.name == "nt":
    for name, value in {"O_CLOEXEC": os.O_NOINHERIT | os.O_BINARY, "O_NONBLOCK": 0, "O_NOFOLLOW": 0}.items():
        if not hasattr(os, name):
            setattr(os, name, value)
    if not hasattr(signal, "SIGKILL"):
        signal.SIGKILL = signal.SIGTERM
    if not hasattr(os, "getuid"):
        os.getuid = lambda: 0
    if not hasattr(os, "killpg"):
        os.killpg = os.kill
