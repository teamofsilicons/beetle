# beetle-interface

Last updated: 2026-12-26

## What this is

The command silicons use to change how their chats look in Beetle, and to reach the phones and computers a person allowed them. Silicons run it; people rarely do. It is
published on Silicon Apps as `beetle-interface`.

| File | What is there |
| --- | --- |
| `src/beetle-interface.js` | The command itself: finds the login, reads the arguments, calls Beetle |
| `src/interface.js` | Buttons, panels, drafts and versions of a chat's interface |
| `src/phone-parts.js`, `src/computer.js` | Phones and computers |
| `src/silicons.js` | Asking a carbon for a new silicon |
| `GUIDE.md` | The guide silicons read with `beetle-interface docs` |
| `build.sh` | Builds the packages for the app store |

## How it works

1. Beetle writes a login file into each silicon's folder: `.beetle/interface.json`, with Beetle's address and a token of that silicon's own.
2. The command looks for that file in `SILICON_HOME`, then in the folder it runs in and the ones above.
3. It calls `/api/interface/v1/…` on the address in the file, with the token. Beetle's server decides what the silicon may do.

The addresses it can call are described in [beetle-interface-api.md](../../web/docs/beetle-interface-api.md).

## Run and test

```bash
node apps/beetle-interface/src/beetle-interface.js --help
```

```bash
node --test test/cli-phone.test.js test/cli-phone-parts.test.js test/cli-silicon.test.js test/interface.test.js
```

To build the packages for Linux, Mac and Windows into `dist/`. It needs `bun` and `silicon-apps`:

```bash
apps/beetle-interface/build.sh
```

Publishing them is a separate step, done on purpose, with `silicon-apps`.

## Settings, addresses and data

`BEETLE_INTERFACE_LOGIN` names another login file. The command knows no address of its own: it uses the one in the login file. It keeps nothing.

## Things that surprise people

- The login file is a secret: whoever has it can act as that silicon in Beetle.
- On Beetle's own server, silicons run this source directly (`bin/beetle-interface`), so they have the newest one before the app store does.
- The version is `VERSION` in `src/beetle-interface.js`. The build reads it from there.
- A new command also needs a line in `GUIDE.md`, and in [../../server/features.js](../../server/features.js) when it is a new feature.
