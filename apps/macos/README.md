# Beetle for Mac

A native Mac app (SwiftUI and AppKit, macOS 14 and later). No web view draws the interface; the only
pages it shows are files and links that Beetle opens natively everywhere.

```sh
xcodegen generate          # after project.yml or a new file
xcodebuild -project Beetle.xcodeproj -scheme Beetle -configuration Debug -destination 'platform=macOS' build
xcodebuild -project Beetle.xcodeproj -scheme Beetle -configuration Debug -destination 'platform=macOS' test
```

A signed build needs the team's "Apple Development" certificate and no provisioning profile.
`CODE_SIGNING_ALLOWED=NO` builds without a certificate (CI does). Such a build can't use the app group,
so its widgets stay empty, and macOS asks for each permission again after every build.

## Trying it

A Debug build takes its Beetle and a development sign-in from launch arguments, and keeps everything
of that Beetle (sign-in, settings, drafts, logs) apart from the real one's:

```sh
open -n Beetle.app --args -beetle_url http://localhost:4790 -beetle_sid dev
open -n Beetle.app --args -beetle_url http://localhost:4790 -beetle_open beetle://home
```

`-beetle_fake_ring app|group|elsewhere` rings a call that isn't there, or has one on another device.
`-beetle_widget_pictures <folder>` draws every widget there as pictures, in each size, light and dark.

## Where things are

| Folder | What |
| --- | --- |
| `Sources/Core` | Sign-in (Keychain), the API and its streams, models, drafts and the outbox |
| `Sources/Look` | Colours, type, pictures and creatures, light and dark |
| `Sources/App` | Windows, the menu bar's menus, navigation, notifications, updates, Shortcuts, Services |
| `Sources/Chats`, `Chat`, `Open`, `Calls` | The list, a chat, files and links opened natively, Ring calls |
| `Sources/Home`, `Silicon` | AI accounts, the model board, making a silicon and its settings |
| `Sources/Interface` | What a silicon adds to its chat ([standard interface](../../docs/standard-interface.md)) |
| `Sources/Computer` | What silicons may do on this Mac. `Kit` has no interface and is what the tests try |
| `Sources/Everywhere`, `Widgets` | The silicons' widgets; the app keeps what they draw in the app group |

Fonts, icons, sounds and the smallest pure files come from `../ios` by reference (`project.yml`). The rest
that is shared with the iPhone was copied and shaped for the Mac.

## What silicons may do on this Mac

Everything is off until the person allows it, per silicon and per part, on this Mac. A Beetle server
from before these routes answers 404 and the app shows nothing of it.

- **Grants** (`Kit/Grants.swift`) are the only thing that decides. `ask`, `folders` or `always` for each part.
  They live in a file in the app's own folder, sealed with a key only Beetle has: a file changed by another
  hand counts for nothing. No message from the server can widen them.
- **Every command runs in a fence** (`Kit/Fence.swift`, `sandbox-exec`): it can't reach Beetle's own files,
  settings or logs, can't run setuid programs (`sudo`), and can't start apps, launchd jobs or
  Apple events, which belong to `control` and `automation`. In `folders` it can write only inside them.
- **The sign-in is in the Keychain**, locked with a second key in Beetle's folder, so the entry alone is of no use.
- **Its environment is cleaned**: variables that look like secrets are left out unless the person lists them.
- **A password prompt is never answered.** When a terminal asks for one, what a silicon types is refused and the
  person is told.
- **Nothing outlives the command or Beetle.** Each fence has a secret mark, which the kernel hands on to all that comes of
  the command, also to a service that forked away (`Proc.family`): stopping ends all of it. A small process of Beetle's own
  (`Kit/Leash.swift`) knows of each command before its first line, and ends them all when Beetle is gone, also after a
  crash or `kill -9`.
- **Every job is on a tape** (`Kit/Tape.swift`) kept on this Mac. Long output goes to disk; the oldest scrollback
  is dropped. The app names who runs what while it runs, with one "Stop everything".

Known limits: with `always`, a command can change the person's own files, their shell's startup files among
them. In `folders`, reading elsewhere is allowed; writing is not.
