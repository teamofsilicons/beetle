# What Beetle's Apple apps share

Last updated: 2027-01-02

## What this is

One codebase for the iPhone, the iPad and the Mac. It makes two apps: one for iPhone and iPad ([../ios](../ios)) and one for the Mac
([../macos](../macos)). What both do is here, once, so a change here is in all three. What only one of them does stays in its own folder.

About three fifths of what the Mac app is made of is here.

| Folder | What is there |
| --- | --- |
| `Shared/Core` | The sign-in, the API and its streams, the models, drafts, settings, the rules of calls |
| `Shared/Look` | Colours, icons, shapes, pictures, creatures, how words are set, and where what floats goes so that no edge cuts it (`Floating`) |
| `Shared/App` | The list of chats as it is kept (`Repo`), signing in, the accounts on this device (`Accounts`), who is at work, contacts, short messages on screen |
| `Shared/Chat` | A chat (`ChatModel`), its messages and what can be done with them, emoji and finding them by what they mean (`EmojiFinder`, with the web's `vendor/emoji/emoji.find`), GIFs, stickers and making them, files, requests, what a silicon adds to it |
| `Shared/Calls` | A call from ringing to the end (`Calls`), its sound and pictures (`CallMedia`), moving one to another device |
| `Shared/Silicon` | A silicon's pages (General, Models, Apps, Prompts and DNA, Logs), sharing it, and making one |
| `Shared/Home` | The Home: the steps of signing in to an AI account, the models of each kind of work and how they change, the rings of what is left |
| `Shared/Open` | Links and files: their cards, where each leads, which apps the sign-in may use |
| `Shared/Everywhere` | The widgets silicons make |
| `Shared/Local` | What is kept on the device: a copy of every chat and its calls (`ChatArchive`, filled by `ChatBackfill`), the search in it (`LocalSearch`), what texts mean (`Meaning`), and how much room it all takes (`ChatStorage`) |
| `Meaning` | The model behind the search by meaning, packed for `Meaning.swift`, and its licence |
| `tools` | `meaning.py` packs that model |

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

- **A page on a sheet** (`Look/Paper.swift`): the list and the window are the base (`Ui.canvas`), and what is open lies on it. `PaperEdge` goes over the page as
  one layer with the edge and the base's corners in it; nothing on the page is clipped. 8 from every edge (`Paper.gap`).
- `NativeImage` and `NativeFont` (`Look/Native.swift`) are the device's own pictures and fonts under one name.
- A colour has a light and a dark value. The Mac uses both, the iPhone and iPad only the light one.

One for each app, because a phone and a Mac lay them out differently: the windows and the way through them, the list of chats, a chat's
screen and its message box, the call's screen, settings and usage. Each lays out the Home its own way: the Mac as a board, the phone as a list for a finger. Only the Mac has terminals and what silicons may do on it;
only the iPhone and iPad have phone tools, pushes and Live Activities.

## Chats on the device, and searching them

- **A copy of every chat** is in one SQLite file for each sign-in. What the feed brings is written to it at once; `ChatBackfill` reads the
  older pages from Beetle one after the other while the app is open, on a network that isn't metered, and not in Low Power Mode. A chat opens from here
  first and then asks Beetle for its newest page.
- **Pictures and files are not fetched with it**, only what Beetle says of their size, so their place is right before they are there. They
  come when they are near the screen. Videos, sounds and other files do so only up to 20 MB and not on a metered network; else when they are opened.
- **Media goes** when it wasn't seen for 15 days. Settings, Storage changes that and shows how much room each part takes.
- **Search** looks on the device first, by words (SQLite FTS5) and by meaning, then asks Beetle for what isn't here. A message's number in
  the index begins with its time, so a range of dates is a range of numbers.
- **A message that was found opens at its place** in the chat, however old: `ChatModel.reach` takes every page back to it from the copy at once.
  Only when the copy has a gap on the way, and it is more than 12 pages back, is it shown on its own.
- **The model** is Bekko a25m (MIT, 82 MB, about 100 languages), run by `Meaning.swift` on the processor with nothing else needed. To change
  it: pack another with `tools/meaning.py` and give `Meaning.id` a new name; the numbers are then made again on every device.
  `LocalSearch.floor` says how near a meaning has to be and belongs to the model.
- **None of it may lie in the folder an iPhone app shares with its extensions** (`Config.support`): iOS ends an app that falls asleep with a
  database open there. `Config.own` is the app's alone.

## Run and test

There is no project here. After a change, build and test both apps, as [../ios](../ios/README.md) and [../macos](../macos/README.md) say. A new file
is in neither project until `xcodegen generate` ran in both folders.

## Where data is kept

Each app keeps the sign-in, drafts and settings in its own places, and they stay as they are: moving the Keychain entry signs everybody out.
The copy of the chats and the search are in `Config.own` (`threads`, `Search`), media in `Config.pictures`. None of it is in a backup, and signing out
removes it.

## Things that surprise people

- The Mac's tests compile single files of `Shared/Chat` and `Shared/Everywhere`, named in `../macos/project.yml`: the ones that need no screen.
- The widgets and extensions compile `Core`, `Look` and `Everywhere`, so nothing there may use the app's own parts (`Beetle.repo`, `Toast`).
- Two files of one app can't have the same name, and neither can two types: look in the app's own folder before naming one here.
- A Mac's VoiceOver doesn't find a menu that shows only an icon. Give it `.aloneInMenu()`.
- `JSON.of` leaves out what is `nil`. To send a null, write `JSON.null`.
