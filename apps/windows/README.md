# Beetle for Windows

A native Windows app: .NET 8 and WPF, no web view. Sign in with the browser, chat, make silicons, take
calls, and let a silicon work on this PC when you allow it.

| Folder | What it is |
| --- | --- |
| `Beetle.Core` | Everything that is not Windows: Beetle's API, models, live events, drafts and the outbox, calls, the rules for jobs and permissions, terminal screens, and what a silicon's `standard` interface (`docs/standard-interface.md`) and widgets say. Plain `net8.0`. |
| `Beetle.Core.Tests` | Its tests. They run on any computer. |
| `Beetle.App` | The app (`Beetle.exe`). `Ui` has the look, `Talk` the chats, `Views` the pages, `Sys` what is asked of Windows. |
| `Beetle.App.Tests` | What only Windows can prove: the limits a silicon's programs run in, terminals, other apps' windows, and a silicon's panels as they are drawn. |
| `packaging` | The setup and its checksums (`pack.ps1`), and the proof on a build machine (`prove.ps1`). |

## Build and test

```powershell
dotnet test Beetle.Core.Tests          # anywhere
dotnet build Beetle.App                # anywhere: on a Mac or Linux it compiles, it runs on Windows
dotnet test Beetle.App.Tests           # Windows, not as administrator
dotnet run --project Beetle.App        # Windows
```

Three of the Core tests want a real dev server on this machine and are skipped without one: set `BEETLE_LIVE` to its
address and `BEETLE_LIVE_DATA` to its data folder. They sign in, make a silicon and talk to it, let it add buttons and
panels to its chat and hear their taps, and let it use this "PC" as far as it is allowed.
`fixtures/standard-interface.md` is a copy of `docs/standard-interface.md`: take the new one when that page changes.

`BEETLE_SERVER` points the app at another Beetle (`http://127.0.0.1:4747` for a dev server) and
`BEETLE_HOME` keeps its files somewhere else than `%LOCALAPPDATA%\Beetle`.
`Beetle.exe --shots <folder>` walks through every page against a local dev server and keeps a picture of each.

## A new version

1. Raise `Version` and `BeetleVersionCode` in `Directory.Build.props`.
2. CI's `beetle-windows` artifact has `Beetle-Setup-<version>-x64.exe`, a zip, their `.sha256` files and `version.json`.
3. The setup and `version.json` go to `web/windows/` on the server. `GET /api/get` then says so, and every older
   app shows its one update bar. An update whose checksum is not the one Beetle said is thrown away.

The setup is not signed, so Windows SmartScreen warns the first time it is run.

## What a silicon may do on this PC

Nothing, until you allow it on this PC: each part (terminal, files, screen, apps, automation, clipboard) for each
silicon. Beetle's server cannot allow anything, and neither can a silicon.

- **How it is held.** Every program a silicon starts gets a token that Beetle cuts down first: no administrator, no
  privileges, and a mark that Beetle's own folder, process and windows refuse. "In folders you pick" also runs it at Windows'
  low integrity level: it can change files only in these, and can still read others. As it starts without a tap there, the saved
  logins of browsers and password managers are closed to it (the list is `Folders.Logins`), with a second mark that nothing
  else on the PC carries. SSH keys and cloud credentials stay readable, because git and deploys need them.
- **Pressing Allow** takes a real key or mouse press. Presses made by programs do not count, and "Always" for the
  terminal, files or automation asks Windows Hello where the PC has it.
- **While a job runs** a bar names the silicon and the command, with Stop. "Stop everything" ends all of it, and so does
  closing Beetle: Windows ends a job's programs with it, also after a crash or when it is killed (`HardTests` does both).
- **Everything is written down** on this PC, under This PC → Activity.
- Beetle runs nothing for silicons while it is itself started as administrator.

What this does not do: at "Ask" and "Always" a program runs as you, and could ask another program of yours (the
Task Scheduler, say) to run something outside of these limits. Only "In folders you pick" is held by Windows itself, for
writing; reading is open but for saved logins in their usual places (a portable browser's, or a vault kept elsewhere, is not
known to Beetle). Linux (WSL) cannot be kept to folders, so it does not start at that level.
