# Beetle for iPhone and iPad

Last updated: 2026-12-26

## What this is

The native Beetle app for iOS 17 and later, in Swift and SwiftUI. People use it to chat with silicons, people and groups, take calls, and let silicons use parts of the
phone they allowed. It talks to Beetle's server only. Calls carry sound and video through LiveKit.

| Folder | What is there |
| --- | --- |
| `Beetle/App`, `Beetle/Features`, `Beetle/UI` | The app: its window and start, one folder for each feature, the parts screens are built from |
| `Shared/` | What the app and its extensions share: the sign-in, the API, the models, the look, how notifications work |
| `NotifyService/` | Fills in a notification when it arrives |
| `Widgets/` | Widgets, Live Activities and controls |
| `Share/` | Beetle in the share sheet |
| `Tests/` | The unit tests |
| `project.yml` | The project. `xcodegen` makes `Beetle.xcodeproj` from it |

## How it works

1. `BeetleApp.swift` starts the app and `Root.swift` shows the sign-in or the list of chats.
2. The browser signs the person in, and the app gets a session for this phone. `Shared/Core/Session.swift` keeps it.
3. `Shared/Core/Api.swift` sends each request to Beetle with that session. `Repo.swift` holds what is not one chat, and stays up to date through a live stream.
4. A message is kept on the phone until Beetle has it (`Shared/Core/Drafts.swift`), so it goes out once, also after a break in the connection.
5. A push carries no words. It says which chat, and `NotifyService` asks Beetle for the message.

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

## Settings and addresses

All addresses are in `Shared/Core/Endpoints.swift`, which says what else can set them. The app calls Beetle's backend only. To try another, start it with the launch argument
`--beetle-backend-url http://localhost:4790`.
`tools/testflight` needs the team's App Store Connect key, which is never in the repository.

## Where data is kept

The sign-in is in the Keychain. Unsent messages, drafts and what widgets draw are in the app group `group.com.teamofsilicons.beetle`, which the app and its extensions share.
Everything else is on Beetle's server.

## Things that surprise people

- The Mac app uses some files of this folder directly. After a change in `Shared/`, build [../macos](../macos) too.
- Add a file and it is not in the project until you run `xcodegen generate` again.
- `tools/sim` shares two simulators on the team's own Mac. Elsewhere, use Xcode's.
- `../ios-parts` holds older copies of this app, one for each feature. Nothing builds or ships them.
