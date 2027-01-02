# Beetle for iPhone and iPad

Last updated: 2027-01-02

## What this is

The native Beetle app for iOS 17 and later, in Swift and SwiftUI. People use it to chat with silicons, people and groups, take calls, and let silicons use parts of the
phone they allowed. It talks to Beetle's server only. Calls carry sound and video through LiveKit.

| Folder | What is there |
| --- | --- |
| `Beetle/App`, `Beetle/Features`, `Beetle/UI` | The app: its window and start, one folder for each feature, the parts screens are built from |
| [`../apple/Shared`](../apple) | What the Mac app has too: the sign-in, the API, the models, the look, chats and their messages, calls, a silicon's pages |
| `Shared/` | What only this app and its extensions share: how notifications and widgets work, what the phone tools need |
| `NotifyService/` | Fills in a notification when it arrives |
| `Widgets/` | Widgets, Live Activities and controls |
| `Share/` | Beetle in the share sheet |
| `Tests/` | The unit tests |
| `project.yml` | The project. `xcodegen` makes `Beetle.xcodeproj` from it |

## How it works

1. `BeetleApp.swift` starts the app and `Root.swift` shows the sign-in or the list of chats.
2. The browser signs the person in, and the app gets a session for this phone. `../apple/Shared/Core/Session.swift` keeps it.
3. `../apple/Shared/Core/Api.swift` sends each request to Beetle with that session. `../apple/Shared/App/Repo.swift` holds what is not one chat, and stays up to date through a live stream.
4. A message is kept on the phone until Beetle has it (`../apple/Shared/Core/Drafts.swift`), so it goes out once, also after a break in the connection.
5. A push carries no words. It says which chat, and `NotifyService` asks Beetle for the message. A phone that just woke may have no network yet, and the list may be a moment behind: it asks again while there is time.

### Over and under the chats, and nothing cut off

- Over the chats: your photo, with a menu of the accounts on this device, Settings and Sign out; then Settings, and a plus for something new. Under them: what is left of the AI accounts, which opens Home. All of it is in `Beetle/Features/Chats/ChatsBars.swift`; the accounts come from `../apple/Shared/App/Accounts.swift`.
- What floats and isn't placed by iOS asks `Floating` (`../apple/Shared/Look/Floating.swift`) for its place: a held message, a short message on screen, the small pictures of a call. It is always whole inside the screen, and scrolls where it is taller.
- A sheet's content goes in a `SheetBody` or another view that scrolls. A phone on its side has little room, and words can be set very large.
- With the keyboard up and little room over it, a chat leaves out what stands between its name and its messages (`low` in `ChatScreen.swift`), so that the message box is never behind the keyboard.

### What silicons may do with the phone

- In Settings, What silicons may do, each part (calendar, location…) has one menu for each silicon: **Always allow**, **Ask each time**, **Deny**. Notifications have no Ask each time.
- Until something is chosen, the first thing a silicon wants brings up that choice. With Ask each time, the answers are Allow, Don't allow and Always allow.
- With Beetle open this is a sheet, else a notification with the same buttons. From the lock screen, a yes takes the phone unlocked; a no does not. Swiping the sheet away refuses only that one thing.
- After a yes, Beetle asks iOS for the part itself if it has to, or opens its page in Settings if iOS was told no before. What the silicon wanted waits for that. If the part stays off, the silicon is told so.
- A computer's page shows what was chosen there. Only Deny can be chosen from the phone; the rest is chosen on the computer.
- With an older Beetle server that knows no choices, the app shows the lists it had before.

The code is in `Beetle/Features/Phone`; the words and buttons are in `Shared/Notify`.

## Run and test

Needs Xcode and `xcodegen`. Run these in this folder:

```bash
xcodegen generate
```

```bash
xcodebuild -project Beetle.xcodeproj -scheme Beetle -destination 'platform=iOS Simulator,name=iPhone 17 Pro' test
```

A debug build looks for a Beetle at http://localhost:4770. Start one in the top folder of the repository:

```bash
BEETLE_PORT=4770 npm run dev
```

## Release

1. Raise `CURRENT_PROJECT_VERSION` in `project.yml`.
2. `tools/testflight` builds the app and uploads it to TestFlight.
3. When testers have it, `node tools/ios-release.mjs` writes `web/ios/version.json`, which tells installed apps about it. [UPDATES.md](tools/UPDATES.md) says how.

## Settings in the app

- The sections are `SettingsPart` (`Beetle/Features/Settings/SettingsParts.swift`): the same ones, in the same order and words, as on the web and on a computer. `beetle://settings/<section>` opens one.
- A new setting gets a line in `SettingsFind`, with the words somebody would look for it with. That is what the search finds.
- On an iPad that is wide enough the sections take the place of the chats, and the open one is beside them.
- The Home (`Beetle/Features/Home`) connects AI accounts on the phone. The provider's page opens in the system's sign-in sheet, and the steps (`../apple/Shared/Home`) go on behind it.

## Addresses and keys

Beetle's address is `BEETLE_URL` in `project.yml`, read in `../apple/Shared/Core/Session.swift`. A debug build takes another with the launch argument `-beetle_url http://localhost:4790`.
`tools/testflight` needs the team's App Store Connect key, which is never in the repository.

## Where data is kept

The sign-in is in the Keychain. Unsent messages, drafts and what widgets draw are in the app group `group.com.teamofsilicons.beetle`, which the app and its extensions share.
A copy of the chats and the search in them are in the app's own folder ([../apple](../apple/README.md)), and pictures and files that were looked at in its cache.
Everything else is on Beetle's server.

## Things that surprise people

- What is in [../apple](../apple) is in the Mac app too. After a change there, build [../macos](../macos) as well. The Mac also takes its fonts and sounds from `Resources/`.
- Add a file and it is not in the project until you run `xcodegen generate` again.
- `tools/sim` shares two simulators on the team's own Mac. Elsewhere, use Xcode's.
- `../ios-parts` holds older copies of this app, one for each feature. Nothing builds or ships them.
