# Beetle for Android

The Beetle chat on a phone: chats with silicons, carbons and groups, calls through Silicon Ring,
usage limits, and phone tools that a carbon's silicons can use: notifications, questions answered
with a tap, photo requests, alarms and timers, and reminders by place, time, Bluetooth (the car,
headphones) or Wi-Fi network. A silicon asks for the parts of the phone it wants (location,
Bluetooth, Wi-Fi…); the carbon answers with a tap, and the app then asks Android for whatever
those parts still need. A member can make a new silicon and deploy it from the phone. Beyond the app: a
silicon's chat in a sheet over any app, from the power button, selected text or Quick
Settings; silicons at work as a Live Update; chats as bubbles and conversation shortcuts;
home-screen widgets for chats and usage, and widgets a silicon makes and keeps up to date (a countdown, a
list to tick, buttons that reach it).
No custom tabs or themes, no choosing a new silicon's apps or models (it gets the usual ones; the
rest is on a computer), and no Home setup: a carbon without a Home is sent to a computer for it.

Kotlin and Jetpack Compose (Material 3 re-skinned with Silicon UI's colours, squircles, the Allo
typeface and Phosphor icons). Android 8 (API 26) and up. Package `com.teamofsilicons.beetle`.

## Build

Use Android Studio's Java: `export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"`.

```sh
# Debug, against a Beetle on this machine (10.0.2.2 is the host, seen from the emulator).
./gradlew :app:assembleDebug -Pbeetle.url=http://10.0.2.2:4760

# The release build's shrinking with the debug build's name, key and Beetle: try it before a release.
./gradlew :app:assembleMinidev -Pbeetle.url=http://10.0.2.2:4760

# Release: signed, and always talks to https://beetle.teamofsilicons.com.
./gradlew :app:stageRelease

# The phone's own logic, on the JVM (which Bluetooth and Wi-Fi rules fire, what a part of the phone
# still needs from Android, a new silicon's id, the creatures).
./gradlew :app:testDebugUnitTest
```

Only the system can say a Bluetooth device connected, so on an emulator the debug build takes a
stand-in from the shell (it isn't in the release or minidev builds):

```sh
adb shell am broadcast -n com.teamofsilicons.beetle.debug/com.teamofsilicons.beetle.phone.FakeBluetoothReceiver \
  --es name "'My Car'" --ez connected true
```

Wi-Fi needs no stand-in: the emulator is on "AndroidWifi", and `adb shell svc wifi disable` (then
`enable`) makes it leave and join for real.

The release APK (`app/build/outputs/apk/release/app-release.apk`) ships as Beetle's
`web/android/Beetle.apk`. The desktop's "Download App" shows a QR code (`web/get/qr.svg`) for Beetle's `/get` page, which sends an Android phone to this file and an iPhone or iPad to `BEETLE_IOS_URL`.
For each release, increase `versionCode` and update `versionName` in `app/build.gradle.kts`.
`stageRelease` copies the signed APK and its generated `version.json` into `release/` and `../beetle/web/android/`.
Publish the APK first, then `version.json`. The app checks that file on foregrounding, at most once an hour after a successful check, and offers the update through `/get` when the version code is higher.
It only signs in to a Beetle that has the app's routes (`/auth/app`, `/api/auth/app/redeem`, `/api/phone/…`).

## Secrets

In `secrets/` (kept out of Beetle's folder, which is synced to the server). Never commit or print them.

- `signing.json`: `{ "keystore", "alias", "store_password", "key_password" }` for `beetle-release.p12`.
  Without it the release APK is unsigned. Losing the key means phones can't update to new builds.
- `firebase.properties` (optional): `project_id`, `application_id`, `api_key`, `sender_id` of the
  Firebase app for push, and `debug_application_id` for the `.debug` builds (their own app in the
  same project). Without it there is no push: the app gets messages while it is open, and checks
  every 15 minutes in the background. The project is "Beetle" (`beetle-tos`), made 2026-12-08.
- `fcm-service-account.json`: Beetle's key for sending pushes, as service account `beetle-push`
  (role: Firebase Cloud Messaging API admin, nothing else). The server reads it from the file
  `BEETLE_FCM_KEY_FILE` names. Its private key was made on this Mac and never uploaded anywhere;
  Google holds only its public certificate, `fcm-sender.cert.pem`.
- A push carries no words: only which chat, and when. The app asks Beetle for the chat's newest
  line itself (`SyncWorker.arrived`), so what was said, and by whom, never passes through Google.

## Where things are

`app/src/main/java/com/teamofsilicons/beetle/`

- `net/`, `data/`: Beetle's API, the sign-in (a one-time code redeemed with a PKCE secret), the chat list and its live feed.
- `ui/`: screens; `ui/chat/`: the chat, composer ("@" and "/"), bubbles, links and mentions.
  A long press on a message opens what the web chat's "More" offers (`MessageActs.kt` holds the rules, `MessageSheets.kt`
  the sheets): Reply, Copy, Forward, Edit, Select (several at once), Info, Inspect, Delete. Forward, Edit and Delete
  are Silicon DM's, so only for a message it holds, on a sign-in that carries it (`/api/chat/features`).
  `ui/Create.kt`: a new silicon, from its name and creature to deployed (and one left unfinished, picked up again).
- `call/`: calls through Silicon Ring (LiveKit).
- `notify/`, `push/`: notifications, replies from them, and push.
- `phone/`: phone tools: places (geofences), time, Bluetooth and Wi-Fi rules, questions answered
  from the notification, photo requests (the camera, then the chat), alarms and timers offered for
  the phone's clock, "where are you?", and what goes back to Beetle.
  - Who may use what (`Access.kt`): Beetle guards each part of the phone (notify, location, bluetooth,
    wifi, triggers, widgets) per silicon: allowed, asking first, or blocked; and per part: its allow
    list (the default), everyone, or off. A silicon's request shows as a sheet over whatever page is
    open (`ui/Access.kt`), or as a notification with Allow and Not now when Beetle is not on screen.
  - Android's own steps for a part (`ui/PhoneSetup.kt`): one walk through what is still missing on
    this phone (notifications, location while open, then all the time, Google Location Accuracy,
    Nearby devices; alarms to the minute are offered once). It runs after Allow, from the "Turn on…"
    notification (allowed on the web or another phone), and from Phone tools' rows.
  - Wi-Fi (`WifiRules.kt`, `Phone.wifi`): Android names the network only to an app with precise
    location, all the time. With Beetle open, it hears every change at once. Out of sight, Android
    puts the app to sleep within seconds, so two things wake it: the phone getting on Wi-Fi
    (`WifiReceiver`), and the phone getting on mobile data, which is what leaving Wi-Fi mostly
    looks like (`WifiLeftWorker`). A phone with no mobile data notices that it left at Beetle's
    next look in the background (a push, or within a quarter of an hour).
- `ask/`: a silicon's chat in a sheet over any app: the assistant (power button, which listens first),
  selected text (quoted in the composer, with Replace), Quick Settings, the shortcut and the widget.
  It is the app's own chat (`ChatScreen` and its `ChatModel`), not a copy of it.
- `conv/`: chats as Android conversations: shortcuts, bubbles, the share sheet.
- `live/`: silicons at work as a Live Update in the status bar.
- `widget/`: the home-screen widgets (chats, usage, and the ones silicons make: `SiliconHomeWidget`, with
  `SiliconWidgets` for pinning, the chooser and redraw alarms, and `SiliconLayout` for what fits). `feel/`: haptics.
