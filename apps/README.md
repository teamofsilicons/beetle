# Beetle clients

Beetle is maintained as one repository. The server and web client live at the repository root.
Native clients live here.

| Directory | Client | Build entry point |
| --- | --- | --- |
| `android/` | Android app | `./gradlew :app:testDebugUnitTest` |
| `ios/` | iPhone and iPad app | `xcodegen generate && xcodebuild -project Beetle.xcodeproj -scheme Beetle -sdk iphonesimulator build` |
| `ios-parts/` | Focused iOS feature projects | Each directory has its own `project.yml` |
| `macos/` | Native macOS app | `xcodebuild -project Beetle.xcodeproj -scheme Beetle` or `swift build` |
| `windows/` | Native Windows desktop app | `dotnet build` on Windows |

Credentials, signing material and generated build output stay ignored. Release packaging copies only
public artifacts into the web app's download paths.
