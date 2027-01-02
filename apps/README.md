# Beetle's apps

Last updated: 2027-01-01

Beetle is maintained as one repository. The server and web client live at the repository root.
Native clients live here, and so does the command silicons use. All of them call Beetle's server ([../server](../server)) and nothing else, except for the sound and
video of calls. Each has a README of its own.

| Directory | Client | Build entry point |
| --- | --- | --- |
| [`android/`](android) | Android app | `./gradlew :app:testDebugUnitTest` |
| [`apple/`](apple) | What the iPhone, iPad and Mac apps share | Built into both of them |
| [`ios/`](ios) | iPhone and iPad app | `xcodegen generate && xcodebuild -project Beetle.xcodeproj -scheme Beetle -sdk iphonesimulator build` |
| `ios-parts/` | Older copies of the iPhone app, one for each feature. Kept to look back at | Not built or released |
| [`macos/`](macos) | Native macOS app | `xcodebuild -project Beetle.xcodeproj -scheme Beetle` |
| [`windows/`](windows) | Native Windows desktop app | `dotnet build Beetle.App` |
| [`beetle-interface/`](beetle-interface) | The command silicons use | `./build.sh` |

Credentials, signing material and generated build output stay ignored. Release packaging copies only
public artifacts into the web app's download paths.

An app that is already installed learns about a new one from `web/<app>/version.json`, through `GET /api/get`. The download lies beside it. The Mac's and Windows' are too
large for Git: they are only on the server and on the computer that deploys. The iPhone app comes from TestFlight.
What is new in a version is written in `web/news/apps.json`, which Settings shows. Whether one is newer than another is decided the same way everywhere: `server/newer.js`.
