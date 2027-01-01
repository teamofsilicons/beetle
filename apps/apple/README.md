# What Beetle's Apple apps share

Last updated: 2027-01-01

## What this is

One codebase for the iPhone, the iPad and the Mac. It makes two apps: one for iPhone and iPad ([../ios](../ios)) and one for the Mac
([../macos](../macos)). What both do is here, once, so a change here is in all three. What only one of them does stays in its own folder.

About three fifths of what the Mac app is made of is here.

| Folder | What is there |
| --- | --- |
| `Shared/Core` | The sign-in, the API and its streams, the models, drafts, settings, the rules of calls |
| `Shared/Look` | Colours, icons, shapes, pictures, creatures, how words are set |
| `Shared/App` | The list of chats as it is kept (`Repo`), signing in, who is at work, contacts, short messages on screen |
| `Shared/Chat` | A chat (`ChatModel`), its messages and what can be done with them, emoji, GIFs, stickers, files, requests, what a silicon adds to it |
| `Shared/Calls` | A call from ringing to the end (`Calls`), its sound and pictures (`CallMedia`), moving one to another device |
| `Shared/Silicon` | A silicon's pages (General, Models, Apps, Prompts and DNA, Logs), sharing it, and making one |
| `Shared/Open` | Links and files: their cards, where each leads, which apps the sign-in may use |
| `Shared/Everywhere` | The widgets silicons make |

## How it works

- Both projects take these files as they are (`project.yml` in each). There is nothing to copy or publish.
- The iPhone and iPad version is the base. Where the two differed, the Mac took theirs.
- Code here never assumes a phone or a Mac. What a device does its own way has one name here and a file in each app:

| Here | iPhone and iPad | Mac |
| --- | --- | --- |
| `Config`, `Vault`, `Prefs`, `Device` | `Shared/Core/SessionPhone.swift` | `Sources/Core/SessionMac.swift` |
| `Txt` (sizes of words) | `Shared/Look/Type.swift` | `Sources/Look/Type.swift` |
| `Fit` (sizes for a finger or a pointer), `Feel` (taps felt), `Field`, `PageSheet`, `PartPage` and the other parts pages are made of | `Beetle/UI/Components.swift` | `Sources/App/Components.swift` |
| `Beetle`, `Windows`, `AppHooks` | `Beetle/App` | `Sources/App` |
| `AnimatedPicture` | `Shared/Look/Moving.swift` | `Sources/Look/Moving.swift` |
| `Open.show`, `chat`, `outside`, `give` | `Beetle/Features/Open/OpenPhone.swift` | `Sources/Open/OpenMac.swift` |
| `Access.asks`, `AccessRow` | `Beetle/App/AccessPhone.swift` | `Sources/App/AccessMac.swift` |
| `Board`, `ChatText.browser` | `Beetle/Features/Chat/ChatOut.swift` | `Sources/Chat/ChatOut.swift` |
| `ChatTallSheet`, `ChatSheetTitle` | `Beetle/Features/Chat/ChatSheet.swift` | `Sources/Chat/ChatSheet.swift` |
| `CallSystem`, `CallsOwn`, `Calls.looks` and the rest of what a device does in a call | `Beetle/Features/Calls/CallsPhone.swift` | `Sources/Calls/CallsMac.swift` |

- `NativeImage` and `NativeFont` (`Look/Native.swift`) are the device's own pictures and fonts under one name.
- A colour has a light and a dark value. The Mac uses both, the iPhone and iPad only the light one.

One for each app, because a phone and a Mac lay them out differently: the windows and the way through them, the list of chats, a chat's
screen and its message box, the call's screen, settings and usage. Only the Mac has the Home's board, terminals and what silicons may do on it;
only the iPhone and iPad have phone tools, pushes and Live Activities.

## Run and test

There is no project here. After a change, build and test both apps, as [../ios](../ios/README.md) and [../macos](../macos/README.md) say. A new file
is in neither project until `xcodegen generate` ran in both folders.

## Where data is kept

Each app keeps the sign-in, drafts and settings in its own places, and they stay as they are: moving the Keychain entry signs everybody out.

## Things that surprise people

- The Mac's tests compile single files of `Shared/Chat` and `Shared/Everywhere`, named in `../macos/project.yml`: the ones that need no screen.
- The widgets and extensions compile `Core`, `Look` and `Everywhere`, so nothing there may use the app's own parts (`Beetle.repo`, `Toast`).
- Two files of one app can't have the same name, and neither can two types: look in the app's own folder before naming one here.
- A Mac's VoiceOver doesn't find a menu that shows only an icon. Give it `.aloneInMenu()`.
- `JSON.of` leaves out what is `nil`. To send a null, write `JSON.null`.
