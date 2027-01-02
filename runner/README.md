# The runner and the Home agent

Last updated: 2027-01-02

## What this is

Python programs that work inside a person's Home. Only Beetle's server starts them ([../server/sandbox.js](../server/sandbox.js)). They need
nothing but Python's own library.

- `beetle_runner.py`: runs one silicon. It is the silicon runtime's `silicon run FILE`, and it also tells Beetle everything the silicon does.
- `door.py`: part of the runner, for an organization's silicon: whose messages and calls reach it. [server/door.js](../server/door.js) tells it who may.
- `beetle_home.py`: the Home's agent, one for each Home. It does what Beetle needs inside the Home: reading and writing files, running commands, and
  keeping omni's daemon running.

## How it works

**The runner.** Beetle starts it with the silicon's file and `--stdio`, then writes one JSON object per line to its stdin:

1. first the silicon's key, so it is never on a command line, and for an organization's silicon who may reach it (`door`)
2. then news for the silicon (`{"ting": …}`) and a changed `door`, and at the end `{"stop": true}`

It answers on stdout, one JSON object per line: `log`, `omni` (each step of a turn), `listening`, `started`, `news`. The runtime itself is not changed: the
runner wraps a few of its functions. When stdin closes, the silicon stops.

**The agent.** Beetle writes a request with an `id` and an `op`, such as `read`, `write`, `run` or `spawn`, and gets an answer with the same `id`. The agent runs
as the Home's own Linux user, so it can do only what the Home can. When stdin closes, it stops what it started.

## Run and test

You rarely start these by hand: `npm run dev` in the top folder does it. The tests, from the top folder:

```bash
node --test test/runner-sessions.test.js test/door.test.js test/home.test.js
```

## Settings and data

They have no settings file and no addresses of their own. Beetle passes what they need as arguments and environment (`OMNI_HOME`, `SILICON_HOME`). They keep
nothing themselves: everything is in the Home's folder.

## Things that surprise people

- A runner starts itself again when `beetle_runner.py` changes, and would come up without its key. So [push.sh](../deploy/push.sh) puts that file in place last,
  just before the restart.
- Anything else these programs print would break the conversation with Beetle. The agent sends such output to stderr, and the runner wraps it as an event.
- Beetle stops reading an answer that is too long. The limits are at the top of each file.
