# Beetle for Android

Last updated: 2027-01-02

The Beetle chat on a phone: chats with silicons, carbons and groups, calls through Silicon Ring,
usage limits, and the parts of the phone a carbon's silicons can use: notifications, questions answered
with a tap, photo requests, alarms and timers, reminders by place, time, Bluetooth (the car,
headphones), Wi-Fi network and by what the phone notices (battery, steps, which apps it has…), alone or
together; and the calendar, contacts, health, photos, what is playing, the clipboard and the phone's own
controls. A silicon asks for the parts it wants; the carbon answers with a tap, and the app then asks
Android for whatever those parts still need. The carbon's computers are here too: what silicons run on
them, live, with Stop. A member can make a new silicon and deploy it from the phone. Beyond the app: a
silicon's chat in a sheet over any app, from the power button, selected text or Quick
Settings; silicons at work as a Live Update; chats as bubbles and conversation shortcuts;
home-screen widgets for chats and usage, and widgets a silicon makes and keeps up to date (a countdown, a
list to tick, buttons that reach it).
What a silicon makes of a chat is drawn here from the parts every app has (`docs/standard-interface.md`):
colours, buttons and panels, never its own HTML. Settings has the sections it has on the web and on a
computer, in the same order and words, and the Home is one of them: AI accounts are connected, signed in
to again and tried from the phone, and the models of each kind of work put in order. On a tablet or an
unfolded phone the chats stay on the left, and in Settings its sections do.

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

# The phone's own logic, on the JVM (which rules fire, composed ones too, what a part of the phone
# still needs from Android, what a notification says, what waits to be sent, whose call it is), and the real
# sheets and menus in very small windows (Robolectric, only in the tests; the first time it loads Android, 200 MB).
# With BEETLE_PICTURES=<folder> in front these leave a picture of each.
./gradlew :app:testDebugUnitTest

# The real window against a Beetle beside the test (`RealApp`): accounts, organizations, guests, trust, celebrations. Without these
# names in front of it such tests are skipped. The second is for the card about counting.
BEETLE_PORT=4940 npm run dev:orgs        # in Beetle's folder; and for the card:
node test/standins/measure.js --port 4977 --beetle http://127.0.0.1:4940
BEETLE_STAND_IN=http://127.0.0.1:4940 BEETLE_MEASURE=http://127.0.0.1:4977 ./gradlew :app:testDebugUnitTest -Pbeetle.url=http://127.0.0.1:4940

# The message box on a real Android: how tall its words stand, and letters typed right after ":smile:"
# (a runner of its own, no test library).
./gradlew :app:assembleDebug :app:assembleDebugAndroidTest   # install both APKs, then
adb shell am instrument -w com.teamofsilicons.beetle.debug.test/com.teamofsilicons.beetle.BoxCheck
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
`stageRelease` copies the signed APK and its generated `version.json` (with the file's SHA-256) into `release/` and Beetle's `web/android/`.
Publish the APK first, then `version.json`. The app reads that file on foregrounding (at most once an hour) and when Beetle says it has a new build. When the version and its code are higher (`update/Newer.kt`), one banner over the chats offers it: its button fetches the APK with its progress, checks it (`update/Updater.kt`) and opens Android's own "Update this app?". Put away, it stays away for that version, and "Updates and apps" in Settings has it all the same.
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
- Nothing that was said, nor by whom, passes through Google where it could be read. A push says which chat, and when, and has the
  words beside that locked for this one phone (`notify/Sealed.kt`, `server/sealed.js`): the app makes a key, keeps it as it
  keeps the sign-in, and gives it to Beetle as it registers; Google sees letters without a meaning. So the notification has its
  words, name and face also when Android gives Beetle no network, as it often does just after a phone slept.
- Without them (an older server, or Beetle just started) the app asks Beetle for the chat. `notify/Arrivals.kt` holds the rules:
  which message is new, how long a push may take, and what goes up when the words can't be had yet ("New message", under the chat's
  own name). `ArrivedWorker` then goes on for everything that is up without its words or a photo, until nothing is.
- While a phone sleeps its network lets go of open connections without a word, and with HTTP/2 every try then waits on the same
  dead one. So after a minute of silence none of them is used again (`net/Heard.kt`), and what a push asks gets a new one each time.
- One of the carbon's devices sounds: the one used last (the parity contract, section 19). `notify/Here.kt`
  tells Beetle when this phone is in use; a push marked `quiet` goes up without a sound, and sounds when it
  comes again without that mark. `notify/Telling.kt` holds the rules, and what leaves the shade because it
  was read or answered elsewhere. A chat counts as read only while someone looks at it.
- The dot on a silicon's face is blue while it is at work, for everyone who sees it (section 20): `data/AtWork.kt`,
  beside the list of chats, so only the dot is drawn again.
- For a try of push with a stand-in, `-Pbeetle.firebase=<file>` names another `firebase.properties`.

## Address and data

The app calls one address, Beetle's own: `liveUrl` at the top of `app/build.gradle.kts`. A debug build takes another with `-Pbeetle.url`. It keeps the sign-in, what
waits to be sent and the last lists on the phone, in the app's own storage. Everything else is on Beetle's server.

## Where things are

`app/src/main/java/com/teamofsilicons/beetle/`

- `net/`, `data/`: Beetle's API, the sign-in (a one-time code redeemed with a PKCE secret), the chat list and its live feed.
  What the carbon sends shows at once and is kept on disk until it went: `Outbox.kt` (messages, files, voice notes;
  after a break in the connection, those of one chat go in turn),
  `Changes.kt` (reactions, edits, deletes, pins, and what the list was told). `Finds.kt`: a chat's pins, files and search.
  `People.kt`: everyone the carbon can mention, and strangers' requests.
- `accounts/`: several accounts side by side. A `Seat` is one of them with everything kept apart for it (sign-in, chats, drafts,
  what silicons may use on the phone, its notices); work for one runs in its `scope`, or `inside` it, whichever is on screen.
  Something a part keeps for each account is `by own { … }`. Who updates from before keeps all they had: the first account has
  the old places. `AccountMenu.kt`, `AddAccount.kt`, `Shut.kt` (an organization that doesn't let Beetle in), `Loudness.kt` (muting
  an account, quiet hours). One push token serves them all, and signing out of one leaves the others theirs.
- `org/`: organizations (`docs/organizations.md`): the first choice, making and joining one (`Start.kt`, `MakeOrg.kt`, `JoinOrg.kt`),
  its pages in Settings (`OrgPages.kt` and beside it), who can use a silicon (`WhoUses.kt`) and guests (`LetIn.kt`, `GuestIn.kt`).
  A page shows by what `/api/me` says somebody `can` do, never by their role. `Book.kt` reads and keeps what those pages show.
- `trust/`: birth date, terms, an account that is stopped, reports, blocking, and one's own data (`docs/trust.md`). The words are Beetle's.
- `count/`: counting how Beetle is used (`docs/analytics.md`): the card, the switch in Settings → Privacy, and names of screens and controls.
  Nothing with a title, a name, an id or an address is ever told.
- `today/`: what the app wears on a day that is celebrated (`docs/celebrations.md`). It knows no festival and no date: Beetle says.
- `custom/`: what a silicon makes of a chat: its model and taps (`Custom.kt`), and every part drawn (`CustomViews.kt`).
- `computers/`: the carbon's computers, what silicons run on them, and a terminal's screen (`TermScreen.kt`). A command's
  notification has Allow only on Android 12 and later (it asks for the unlock) and when all of the command shows
  there (`shownWhole`); else a tap opens it in Beetle.
- `open/`: links and files shown inside Beetle, and which apps this sign-in has (`Apps.kt`).
- `ui/`: screens; `ui/chat/`: the chat, composer ("@", "/" and ":smile"; emoji are found by what they mean with the web's `vendor/emoji/emoji.find`; everything on its row has one height and one corner), bubbles, links and mentions.
  A long press on a message opens what the web chat's "More" offers (`MessageActs.kt` holds the rules, `MessageSheets.kt`
  the sheets): Reply, Copy, Forward, Edit, Select (several at once), Info, Inspect, Delete. Forward, Edit and Delete
  are Silicon DM's, so only for a message it holds, on a sign-in that carries it (`/api/chat/features`).
  `ui/ChatsBars.kt`: what stands over the chats (your photo with a menu of the accounts on this phone, Settings and
  Sign out; then Settings and a plus) and under them (what is left of the AI accounts, which opens Home). The
  accounts come from `data/Accounts.kt`.
  `ui/Esc.kt`: Esc of a real keyboard closes one thing at a time and in the end the chat; what was typed stays. Beetle opens with
  the list and no chat, and only what was pressed for a chat opens one.
  `ui/Paper.kt`: the list is the base, and what is open lies on it as a sheet wherever there is room for both, a
    document beside the chat as a second one. Pages stand on `LocalGround` (the base on a phone, white on a sheet).
  `ui/Floating.kt`: nothing that comes up over a page is cut off. A sheet is always a `Sheet` (`ui/Sheets.kt`), which
  scrolls what doesn't fit; `own = true` is for one with a list that scrolls itself. A menu is always a `Menu`, never
  Android's `DropdownMenu`. `FloatingWindowsTest` puts them in very small windows and in every corner.
  `ui/Create.kt`: a new silicon, from its name and creature to deployed (and one left unfinished, picked up again);
  `ui/Bring.kt`: one the carbon has already, brought here with its key;
  `ui/SiliconAsks.kt`: one that a silicon asks for, in Requests, on its chat and as a page (`data/SiliconAsks.kt` keeps them).
- `call/`: calls through Silicon Ring (LiveKit). A call rings in Beetle until that is turned off on this phone,
  whether Ring's app is here or not (`Rings.kt`); a call Beetle rings is a phone call to Android too (`SystemPhone.kt`). A call on
  another device can be moved here, and one here sent to another device, which is asked first (`Handoff.kt`, `Offers.kt`).
  Video: when the camera is offered and runs (`Camera.kt`), the pictures (`Stage.kt`), and the camera itself, which
  `CallMedia.kt` opens and closes for the room, so its light is off on every way out.
  `CallNotice.kt`: what everybody agrees to before a first call, with its number, kept per account. Only with a yes to
  today's do the requests that hand back a grant say `silicon_video`, which lets silicons see the carbon's camera; the
  grant says whether they do, and the call says it on the screen while a camera is on.
  The calls a chat had are in `ui/chat/`: `ChatCalls.kt` has them, `CallRow.kt` draws each where it happened, and
  `CallPastSheet.kt` is one opened, with its recording and what was said.
- `notify/`, `push/`: notifications, replies from them, and push.
- `phone/`: phone tools: places (geofences), time, Bluetooth and Wi-Fi rules, questions answered
  from the notification, photo requests (the camera, then the chat), alarms and timers offered for
  the phone's clock, "where are you?", and what goes back to Beetle.
  - Parts (`Parts.kt`, `Health.kt`, `Pictures.kt`): what a silicon asks the phone to do or tell.
    `Signals.kt`: what the phone notices of itself; `Conditions.kt`: rules put together from several of those.
  - Who may use what (`Access.kt`): for each silicon and each part of the phone there is one choice:
    Always allow, Ask each time or Deny. Notifications have only Always allow and Deny. The app tells Beetle
    that it knows these choices (`can.choices`); with a Beetle that doesn't, it shows what it showed before
    (Allowed, Ask, Blocked, and per part an allow list, everyone or off).
  - Asking (`Phone.answerPermit`, `PermitReceiver`): when a silicon wants something and the choice is Ask each
    time, or nothing was chosen yet, Beetle sends a `permit`. The first time its buttons are the three choices;
    after that they are Allow, Don't allow and Always allow. A permit, and a silicon's request to use parts, shows
    as a sheet over whatever page is open (`ui/Access.kt`), or as a notification with buttons when the app's window
    is not the one they use (`notify/Front.kt`: also under a bubble, Ask or a call; a chat is read only in that window).
  - Android's own steps for a part (`ui/PhoneSetup.kt`): one walk through what is still missing on
    this phone (notifications, location while open, then all the time, Google Location Accuracy,
    Nearby devices; alarms to the minute are offered once). It runs after a yes, from the "Turn on…"
    notification (allowed on the web or another phone), and from Devices. Where Android no longer asks, its
    page in Settings opens. What the silicon wanted waits for this, two minutes at most; if the part stays
    off, the silicon is told that it is off in Android's settings.
  - On a computer's page each part shows its choice. What only the computer itself may give (terminal, files,
    control, screen, automation, clipboard) can only be denied from the phone; the rest says where to choose it.
  - Wi-Fi (`WifiRules.kt`, `Phone.wifi`): Android names the network only to an app with precise
    location, all the time. With Beetle open, it hears every change at once. Out of sight, Android
    puts the app to sleep within seconds, so two things wake it: the phone getting on Wi-Fi
    (`WifiReceiver`), and the phone getting on mobile data, which is what leaving Wi-Fi mostly
    looks like (`WifiLeftWorker`). A phone with no mobile data notices that it left at Beetle's
    next look in the background (a push, or within a quarter of an hour).
- `settings/`: the sections (`SettingsPart`), the search over every setting (`SettingsSearch`: a new setting
  gets a line there, with the words somebody would look for it with), and the pages that are lists of switches.
  `beetle://settings/<section>` opens one, by the same names on every device.
- `home/`: the Home. `ConnectSteps` is the talk of a sign-in to an AI account, without a screen: it goes on
  while the provider's page is in front (a Custom Tab, `Connecting`), and for 15 minutes after Android ended
  the app. What was copied there is offered, and read only when it is tapped. `HomeLanes` are the models of
  each kind of work.
- `ask/`: a silicon's chat in a sheet over any app: the assistant (power button, which listens first),
  selected text (quoted in the composer, with Replace), Quick Settings, the shortcut and the widget.
  It is the app's own chat (`ChatScreen` and its `ChatModel`), not a copy of it.
- `conv/`: chats as Android conversations: shortcuts, bubbles, the share sheet. `Capture.kt`: photos and videos
  by the phone's own camera app, which Android opens for an app that names the camera only once it may use it.
- `live/`: silicons at work as a Live Update in the status bar.
- `widget/`: the home-screen widgets (chats, usage, and the ones silicons make: `SiliconHomeWidget`, with
  `SiliconWidgets` for pinning, the chooser and redraw alarms, and `SiliconLayout` for what fits). `feel/`: haptics.
