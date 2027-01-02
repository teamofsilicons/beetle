# Beetle for Mac

Last updated: 2027-01-02

A native Mac app (SwiftUI and AppKit, macOS 14 and later). No web view draws the interface; the only
pages it shows are files and links that Beetle opens natively everywhere.

```sh
xcodegen generate          # after project.yml or a new file
xcodebuild -project Beetle.xcodeproj -scheme Beetle -configuration Debug -destination 'platform=macOS' build
xcodebuild -project Beetle.xcodeproj -scheme Beetle -configuration Debug -destination 'platform=macOS' test
```

A signed build needs the team's "Apple Development" certificate and no provisioning profile.
`CODE_SIGNING_ALLOWED=NO` builds without a certificate (CI does). Such a build can't use the app group,
so its widgets stay empty, and macOS asks for each permission again after every build. Only a Debug build runs commands
without a certificate: any other checks who signed the app that answers for them.

## Trying it

A Debug build takes its Beetle and a development sign-in from launch arguments, and keeps everything
of that Beetle (sign-in, settings, drafts, logs) apart from the real one's:

```sh
open -n Beetle.app --args -beetle_url http://localhost:4790 -beetle_sid dev
open -n Beetle.app --args -beetle_url http://localhost:4790 -beetle_open beetle://home
```

`-beetle_fake_ring app|group|elsewhere` rings a call that isn't there, or has one on another device.
`-beetle_call_consent 0|old|1`: nothing agreed to before calls yet, only the notice from before silicons could see, or today's.
`-beetle_no_mic 1` keeps calls away from this Mac's microphone and `-beetle_fake_camera 1` from its camera: a
picture that moves stands in for it, and the log (category `calls`) says how many run. `-beetle_camera_trouble
refused|none|busy|unplugged` is what a real one can fail with. None of these are in release builds. Calls with
other people need Silicon Ring; `tools/dev/fakering.mjs` in the repository stands in for it.
`-beetle_widget_pictures <folder>` draws every widget there as pictures, in each size, light and dark.

## Where things are

| Folder | What |
| --- | --- |
| [`../apple/Shared`](../apple) | What the iPhone and iPad app has too: the sign-in, the API, the models, drafts, the look, chats and their messages, calls, a silicon's pages |
| `Sources/Core` | What the Mac does its own way of that, and what only it has: who is at the Mac, how a call's pictures are laid out |
| `Sources/Look` | The Mac's sizes of words, pictures that move, and the press Beetle's own are printed on |
| `Sources/Menu` | Beetle's own menu, with a row of reactions, icons and groups: a right click (`.beetleMenu { }`), a button (`BeetleMenuButton`), or `BeetleMenu(…).open(…)`. An entry can have a tick, and a button's menu opens upwards (`up: true`) |
| `Sources/Float` | What comes up over a window and can't be cut off: a card beside the pointer (`.hoverCard { }`), how big a sheet may be (`.sheetSize(…)`), small windows that stay on the screen (`OnScreen`) |
| `Sources/App` | Windows, the menu bar's menus, navigation, notifications, updates, Shortcuts, Services |
| `Sources/Chats`, `Chat`, `Open`, `Calls` | The list, a chat's page and its message box, the windows for files and links, the call's windows |
| `Sources/Home`, `Silicon` | AI accounts and the model board; the frame around a silicon's pages |
| `Sources/Interface` | Where what a silicon adds to its chat goes on a Mac ([standard interface](../../docs/standard-interface.md)) |
| `Sources/Settings` | Settings, which lie over the window in a view of their own (`SettingsLayer`), so the chat under them is never laid out again; the shortcut that opens Beetle from anywhere. `Kit` is what the tests compile too: where an address leads, the search, quiet hours, a chat as a file. A new setting is a row with `.setting("name")` and a line in `SettingsThings.swift` |
| `Sources/Computer` | What silicons may do on this Mac. `Kit` has no interface and is what the tests try |
| `Commands` | The small app that answers to macOS for the commands silicons run. One file in C |
| `Sources/Everywhere`, `Widgets` | The silicons' widgets; the app keeps what they draw in the app group |

Fonts, icon names and sounds come from `../ios/Resources` by reference (`project.yml`).

## Nothing is cut off

What floats asks `Floating` (`../apple/Shared/Look/Floating.swift`) where it goes: to the side that has room, then moved until all
of it is inside with a margin of 8, and made smaller only where its room is, with what is in it scrolling then. Its room is the
screen where it is a window of its own (a menu, a card, the call's windows), else the window.

- **A new sheet** gets its size from `.sheetSize(width:height:)`, never from `.frame`: a window can be lower than the sheet.
- **A new menu** is a `BeetleMenu`, a card about something a `.hoverCard`. Neither lies in the window, so no edge of it cuts them.
- **What a list may cut** (the tools beside a message) asks `InSight` how much of the list is seen. It answers as the thing comes up
  and when the list stops moving, never while it moves.
- What macOS places itself (tooltips, the menu bar, alerts, open and save) is left to it.
- `Tests/FloatingTests.swift` puts each in a very small window and in every corner. What is new gets a line there.

## Over and under the chats

Over them: Settings, then a plus for something new (`Sidebar.swift`). Under them, two buttons (`FootButtons.swift`): who you are, with a menu
upwards of the accounts on this Mac, Settings and Sign out; and the rings of what is left, which open Home. While the pointer rests
on one, a card shows that account's limits. The accounts come from `../apple/Shared/App/Accounts.swift`.

## How it stays fast

A Mac's screen may draw 120 times a second, so everything that moves has 8 ms. What keeps to that:

- **A chat's messages** (`Chat/ChatThread.swift`) are laid out by hand in a scroll view. A message of words alone is a plain AppKit
  row (`PlainRow`); everything else is SwiftUI in a view of its own. A plain row has to be as tall and look as `ChatMessageRow` does.
- **Words are made ready once** (`BubbleWords.swift`, `Said`): read, set and measured when they are first wanted, for each width, and
  only drawn after that. Where everything goes is then sums. This is the idea of [Pretext](https://github.com/chenglou/pretext).
- **Recent chats stay as they are** (`ChatDeck` in `ChatPage.swift`), six of them, out of the window while another is shown.
- **The list of chats** (`Chats/ChatList.swift`, `ChatListRow.swift`) has rows for what is in sight only, drawn in layers by hand and
  given to the next chat when they go out of sight. A line of words is drawn once (`Look/CutLine.swift`): with more room or less
  only the place where it is cut moves. What stands over and under the chats is SwiftUI.
- **The edge of the list moves things itself** (`App/ListWidth.swift`). No view of the window is asked again while it is dragged: the
  list's panel gets its new width, and the chat's rows move to their side of the column. A row whose words go as far as the column
  does is made anew when that gets narrower, and all of them once it rests (`ThreadPage.reach`). While it is dragged, or the list
  slides, the system is kept from finding out at each step where in the window the pointer looks different and where the window could
  be taken hold of (`Steady`): that was a quarter of each step.
- **The sheet a chat lies on is one layer over it** (`PaperEdge`, kept clear of the list by `OnSheet`): made wider, its picture is stretched and nothing
  is drawn. Colours of words in a row are settled when they are set (`CutLine.put`), because they are drawn later.
- **The list and the panel beside a chat slide** (`App/SidePanel.swift`). Everything has its last size at once and the compositor
  moves it; nothing is laid out again on the way.

What made it slow before, and would again:

- SwiftUI asks each `NSViewRepresentable` that has no `sizeThatFits` for a size that fits, which walks all there is in it. Give it one.
- `updateNSView` of a scroll view's representable is called at every step of a scroll. `ThreadView` leaves when nothing changed.
- AppKit walks every view of the window at each pass, hidden ones too. Take out of the window what isn't seen.
- A text container can be shown by one text view only, and a new width makes it lay out again for the view it is in
  (`WordsBox.size` measures before the view hears of it).
- A plain mouse wheel tells nobody that a scroll began or ended (`willStartLiveScroll` is for trackpads), so `ChatThread` takes every move
  it didn't make itself for the reader's.
- A width kept in a view's `@State` has all that is in that view asked again at each step of a drag. Who has to know it reads it
  (`ListWidth.seen`, `ChatPage.under`), in a modifier of its own where it can.
- What a page reads while it draws makes it draw again. The messages don't read the draft, and typing doesn't touch them.

To measure, use a Release build: a Debug one is several times slower. A Debug one can measure itself, which shows what got better or
worse: `-beetle_measure drag,scroll,slide,window,rest` drags the list's edge, scrolls the list, closes and opens it and resizes the
window, each for `-beetle_measure_for 4` seconds, and prints how often the screen was drawn and how long the main thread was busy for
each time (`App/Measure.swift`). Its window has to be in front: behind another app's the system gives it less, and how much changes
from one time to the next.

## Full screen

There the Mac keeps a window's title bar in a window of its own, and shows it over the page when the pointer goes to the top. Beetle's
bar is its own and always there, so of that one only the three buttons are seen, in the room Beetle's bar keeps for them, and only
at them does it hear the pointer (`App/FullScreen.swift`, for every window `Windows.plain` makes). Nothing on the page is covered or moves.

## Address and data

The app calls one address, Beetle's own: `BEETLE_URL` in `project.yml`, read in `../apple/Shared/Core/Session.swift`. The sign-in is in the Keychain. Drafts, files on their way,
logs, the records of what silicons ran and the copy of the chats are in `~/Library/Application Support/Beetle`.

It listens in one case: a sign-in to an AI account that ends at `http://localhost:PORT/…` (`Sources/Core/SignInListener.swift`). Then it answers there, on
the loopback address, for that one page and its `state`, until the sign-in is over or ten minutes old. With the port taken, the address is pasted.

## A new version

`tools/release VERSION BUILD` builds, signs and checks the app with Apple, and puts it in `web/macos`. Its first lines say what it needs.
What is new in it goes in [`web/news/apps.json`](../../web/news/apps.json) first: Settings shows those lines on every device.

Whether one is newer is decided by `../apple/Shared/Core/Newer.swift`, as Beetle's server and the other apps do. A different version is not
a newer one. The line at the top of the list can be put away, for that version; "Updates and apps" in Settings (`Settings/UpdatesPart.swift`) has it all the same.

## The way in

- **The disk image** is made by `tools/disk/make APP OUT.dmg`, which the release calls and which signs nothing: try it with any Beetle.app. The picture, the
  disk's icon and the places of the two icons are in `tools/disk`. They are drawn there with Beetle's press (`Sources/Look/Press.swift`), so there is no picture to keep.
  Finder writes the names under the icons black or white, as the Mac is light or dark: the ground under them has to carry both.
- **Opened from the disk or from Downloads**, Beetle asks once for each version whether it shall move into Applications (`App/MovingIn.swift`; what it says is decided
  in `Core/Place.swift`). It closes an older one that is open there, takes its place, opens, and puts the disk away.
- **The very first time**, the beetle brings the sun and it ends at signing in (`App/Welcome.swift`, painted in `Look/Scenes.swift`). Never again after that.

With reduced motion each of these is one still picture. To try the last two in a Debug build, away from the Beetle you use:

```sh
open -n Beetle.app --args -beetle_url http://localhost:4790 -beetle_welcome 1
open -n /Volumes/Beetle/Beetle.app --args -beetle_url http://localhost:4790 -beetle_move 1 -beetle_applications ~/somewhere
```

## Notifications: one place makes the sound

Beetle decides which of the person's devices speaks (`server/attention.js`); the Mac says whether they are at it and does as told.

- `Core/Here.swift` is all of that without macOS around it (`Tests/HereTests.swift`): what is told and when, how to sound, what to
  sweep away, what is news after the feed was cut off. `App/AtDesk.swift` reads the Mac: seconds since the last input by hand, the
  lock, the screen, the user switched to. What a silicon clicks is posted into the session, so it never counts as somebody here.
- The Mac also says whether calls ring here (`rings`), at once when that is turned off or on. A page of Beetle's in a browser on the
  same Mac is quiet beside an app that rings, and has to know when this one doesn't.
- `App/Notifier.swift` shows them. `quiet` goes to the list only; several within three seconds make one sound; calls, and what asks to
  run something on this very Mac, are always aloud. `App/Notices.swift` shows what silicons send (`phone notify`, `ask`).
- A chat is read only while Beetle is in front of somebody. `ChatModel.load` asks with `?peek=1` otherwise.
- **The bundle identifier is the iPhone app's** (`com.teamofsilicons.beetle`): macOS leaves out the copies of the iPhone's
  notifications only for a Mac app with the same one. Its widgets are `com.teamofsilicons.beetle.widgets.mac`.

`-beetle_idle <seconds>` (Debug) makes it as if nobody had touched the Mac for that long.

## Calls

`Calls` is one state for everything a call shows; `CallMedia` is this Mac's part of the LiveKit room. Both are the iPhone's too
(`../apple/Shared/Calls`); `Sources/Calls` is what a Mac does its own way.

- **Moving a call** (`CallsMoves.swift`): "Send to…" asks one of the person's other devices, and nothing moves until that one
  takes it. Being asked here is a small panel (`CallAsked`), without a ring.
- **Video** (`CallsCamera.swift`, `CallCamera.swift`, here `CallCameras.swift` and `CallVideo.swift`): the camera is the person's own choice every time. It runs only
  while the room is joined, starts after the voice, and stops before the room closes. `CallMedia.forgetCameras` is the one way out
  of a room, so no way a call ends leaves the light on; quitting waits up to two seconds for Ring to hear of it.
- **What silicons see** (`CallNotice` and `CallWays` in `../apple/Shared/Core/CallRules.swift`): a silicon sees a camera only where its person agreed to today's notice, as the
  account signed in, on this Mac. `CallWays` makes the three requests that hand back a way into a call and says so in them, or says
  nothing; each grant answers whether silicons can see, and the newest one decides the camera's button and the line on the call.
- **The calls of a chat** (`ChatCalls`, `ChatCallRow`, `CallPastSheet` in `../apple/Shared/Chat`) are rows among its messages, each exactly
  `ChatCallRow.height` tall, so the thread never measures one. Beetle says what each was, in words (`server/calllog.js`).
- **The window** (`CallWindow`): narrow for sound, wide for pictures. With Beetle behind other apps it is a small one
  (`CallSmall`) with the other person in it, which a click makes whole again.

## What silicons may do on this Mac

The person chooses for each silicon and each of the six parts, on this Mac: **Always allow**, **Ask each time** or
**Deny**; for the terminal also **Always in folders…**. Files are no part of their own: a silicon reaches them with commands,
where those are allowed. Until 1.2 they were one, and a list kept by such a version is read without it. A Beetle server from before these routes answers 404
and the app shows nothing of it.

- **Not chosen yet**: the first thing a silicon wants of a part brings up the choice itself, with who, what exactly and why.
  Always allow and Ask each time let that one go ahead.
- **Ask each time**: Allow, Don’t allow, or Always allow. A notification has the same three when all of it fits there;
  otherwise it has Review. Always allow and folders need the person's fingerprint or password.
- **Deny**: refused at once, and nobody is asked. It holds here also when Beetle can't be told.
- **Installed apps** goes out with what the Mac tells of itself, not as a job. So its names are told only with Always allow, or
  for eleven minutes after a yes. With Ask each time Beetle’s server asks (a `permit` in the inbox), and the Mac answers it.
- **The computer page** lists all of the person's silicons, each part with one menu. "Turn everything off" wins over every choice.
- **Grants** (`Kit/Grants.swift`) are the only thing that decides. They live in a file in the app's own folder, sealed with a
  key only Beetle has: a file changed by another hand counts for nothing. What the server says can take away (`deny`, or
  `null` for "not chosen") and never give, and it does not undo a Deny chosen here.

### What macOS has to allow too

macOS asks about Beetle, never about a silicon. After the person's yes, and before the job is said to run, Beetle looks
whether macOS lets it (`ThisMac.macLets`, `Kit/TurnOn.swift`):

- **Control apps** needs Accessibility and **Screen** needs Screen Recording. Beetle has macOS ask, and opens the page of
  System Settings when macOS was asked before.
- It then shows "Turn on Beetle in System Settings" and looks once a second, for up to three minutes. Once it is on, the job
  goes on by itself. If not, the job fails and the silicon hears in one sentence what the person has to turn on.
- The job stays `asking` on the server until then: macOS may close Beetle for the screen permission, and the server hands
  the job over again. A yes for one time is then asked for again.
- The computer page lists what is missing. Beetle never turns anything on by itself.

**Commands** never have what macOS lets Beetle do. `Contents/Helpers/BeetleCommands.app` answers for them: macOS shows it as
"Beetle", and asks when a command wants a folder, a disk or another app. It has no window and no other permission. `Kit/Proc.swift`
starts it apart from Beetle and gives it the command; it starts the command standing still in a session of its own, says its
number, waits, and ends the same way. If it is missing or not signed by Beetle's team, no command runs.

### What always holds

- **Every command runs in a fence** (`Kit/Fence.swift`, `sandbox-exec`): it can't reach Beetle's own files,
  settings or logs, can't run setuid programs (`sudo`), and can't start apps, launchd jobs or
  Apple events, which belong to `control` and `automation`. In `folders` it can write only inside them.
  It has no clipboard either (`pbpaste`, `pbcopy`), also in a terminal the person opened here: that is the part `clipboard`,
  which gives out nothing a password manager marked as private (`Kit/Copied.swift`).
- **A script** (`script.run`) starts commands only where commands are `always`, and writes files only where commands may write.
  It can have nothing opened by the system, and never talks to terminals, Script Editor, Automator, Shortcuts, Xcode, Finder,
  System Events or Beetle (`Fence.runners`, `Fence.keepers`): each of them would run things for it outside the fence.
- **A path is judged by what it names** (`Paths.plain`): macOS has other spellings for the same file (`/System/Volumes/Data/…`,
  `/.nofollow/…`, `/.resolve/1/…`, `/.vol/…`).
- **The sign-in is in the Keychain**, locked with a second key in Beetle's folder, so the entry alone is of no use.
- **Its environment is cleaned**: variables that look like secrets are left out unless the person lists them.
- **A yes is for what was shown.** The panel holds all of a command, what is typed into it, a script
  (`Kit/Shown.swift`), with invisible and reordering characters as marks. A notification has "Allow Once" only when all of it fits
  there. A yes that Beetle could not be told of is kept and not asked for again, for the very same thing only.
- **A password prompt is never answered.** When a terminal asks for one, what a silicon types is refused and the
  person is told.
- **Nothing outlives the command or Beetle.** Each fence has a secret mark, which the kernel hands on to all that comes of
  the command, also to a service that forked away (`Proc.family`): stopping ends all of it. A small process of Beetle's own
  (`Kit/Leash.swift`) knows of each command before its first line, and ends them all when Beetle is gone, also after a
  crash or `kill -9`.
- **Every job is on a tape** (`Kit/Tape.swift`) kept on this Mac. Long output goes to disk; the oldest scrollback
  is dropped. The app names who runs what while it runs, with one "Stop everything".

Known limits: with `always`, a command can change the person's own files, their shell's startup files among
them. In `folders`, writing elsewhere is not allowed; reading is, except the browsers' and the password managers' own
folders (`Fence.personal`). `~/.ssh` and cloud credentials stay readable: git and deploys need them.
