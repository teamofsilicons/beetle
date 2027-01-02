# Beetle for Windows

Last updated: 2027-01-02

A native Windows app: .NET 8 and WPF. Sign in with the browser, chat, make silicons, take calls, and let a
silicon work on this PC when you allow it. Its one web view shows documents: Beetle's own viewer page, under a
native bar.

| Folder | What it is |
| --- | --- |
| `Beetle.Core` | Everything that is not Windows: Beetle's API, models, live events, drafts and the outbox, calls, the rules for jobs and permissions, terminal screens, and what a silicon's `standard` interface (`docs/standard-interface.md`) and widgets say. Plain `net8.0`. |
| `Beetle.Core.Tests` | Its tests. They run on any computer. |
| `Beetle.App` | The app (`Beetle.exe`). `Ui` has the look (Beetle's own menu is `BeetleMenu.cs`, and `Float.cs` says where menus, pickers and tips go), `Talk` the chats, `Views` the pages, `Sys` what is asked of Windows. |
| `Beetle.App.Tests` | What only Windows can prove: the limits a silicon's programs run in, terminals, other apps' windows, a silicon's panels as they are drawn, documents in their window, video calls in theirs, and that nothing that floats is cut off. |
| `packaging` | The setup and its checksums (`pack.ps1`), and the proof on a build machine (`prove.ps1`; `update.ps1` for the setup, an update and taking Beetle off). |

## Build and test

```powershell
dotnet test Beetle.Core.Tests          # anywhere
dotnet build Beetle.App                # anywhere: on a Mac or Linux it compiles, it runs on Windows
dotnet test Beetle.App.Tests           # Windows, not as administrator
dotnet run --project Beetle.App        # Windows
```

Five of the Core tests want a real dev server on this machine and are skipped without one: set `BEETLE_LIVE` to its
address and `BEETLE_LIVE_DATA` to its data folder. They sign in, make a silicon and talk to it, take a ticket for the viewer, let it add buttons and
panels to its chat and hear their taps, let it use this "PC" as far as it is allowed, and see which of two PCs is told to speak.
The tests of calls with a camera or a screen (three in Core, five in the app's) want [LiveKit's server](https://github.com/livekit/livekit) on the
PATH, or its path in `BEETLE_LIVEKIT`; they start it themselves, for this computer only, and are skipped without it.
`fixtures/standard-interface.md` is a copy of `docs/standard-interface.md`: take the new one when that page changes.

`BEETLE_SERVER` points the app at another Beetle (`http://127.0.0.1:4747` for a dev server) and
`BEETLE_HOME` keeps its files somewhere else than `%LOCALAPPDATA%\Beetle`, where the sign-in (sealed by Windows),
drafts and logs are. Without `BEETLE_SERVER` it talks to `Live` in `Beetle.Core/Api.cs`.
`Beetle.exe --shots <folder>` walks through every page against a local dev server and keeps a picture of each.

It listens in one case: a sign-in to an AI account that ends at `http://localhost:PORT/…` (`Beetle.Core/SignInListener.cs`). Then it answers there,
on the loopback address, for that one page and its `state`, until the sign-in is over or ten minutes old. With the port taken, the address is pasted.

## Settings

`Views/SettingsHub.cs` lies over the window, with the chat left as it was under it. Where each part is, which older names
lead there (`home`, `pc`, `silicon/…`) and how a setting is found by its words is in `Beetle.Core/SettingsAt.cs`, with tests
that run anywhere. The parts are in `Views/SettingsParts.cs`, beside the pages that were there before: Home, This PC and a
silicon's own. A new setting is a row with a `Mark("name", …)` and a line in `SettingsThings`, so that the search finds it (an
organization's are in `SettingsFind.OfOrg`).
`Shell.Go("settings/<part>")` opens one, and so does `Beetle.exe --go settings/<part>`. So do Ctrl+comma, the button
beside the plus over the chat list, and the menu at its foot.

The foot of the chat list (`Views/FootPanel.cs`) is two buttons. Who you are opens a menu, upwards (`Views/AccountsHere.cs`): the accounts on this
PC with a tick at the one in use, Add an account, Settings, Sign out, and over them what silicons ask about this PC. The rings beside it are your
Home, and open it; a guest has none.

## Several accounts

Up to ten accounts are signed in side by side (docs/organizations.md, "Several accounts on one device"). `Beetle.Core/Accounts.cs` has them all:
each is a `Hub` of its own, with its sign-in, its chats, drafts, files and settings in folders of its own, and a `PcLink` of its own
(`Computer/Computers.cs`), with its own permissions. So what belongs to one has no way to another, and a part of this PC that is allowed in one account
isn't in any other. One is in use, `Here.Hub`. Only its feed is open, and what comes for the others comes through it, marked with whose it is.

- **Switching** draws what is known and waits for nothing. `Accounts.Leaving` is when everything on screen lets go of the account it began with, and
  `Switched` when the next one is there. So whatever listens to an account keeps the `Hub` it began with, and never asks `Here.Hub` again at its end.
- **Outside the window** everything carries its account: a notification and what is answered in it (`Sys/Toasts.cs`, the word `as`), the taskbar's list
  (`--as`), a call, a question about this PC, an open document. With one account nothing is named anywhere.
- **Whoever updates** keeps what they had: the one sign-in of before becomes the first, and its folders stay. `AccountsTests` opens a folder that the
  version before this wrote.
- **An organization can take away an app Beetle needs.** Its account then waits, still signed in (`Repo.Blocked`): a page says why, its notifications go,
  another account's feed brings what comes for the rest (`Accounts.Hears`), and it goes on by itself once the app is allowed again.
- **How loud an account is** is kept by Beetle for all its devices (`Loudness.cs`, `LoudPart`): mute, and quiet hours with their days. What that
  means at this moment the server says for each (`attention`, `Attention.cs`). One that may not ring opens no call window and makes no sound.
- A setting is this PC's (the window, sounds, the shortcut) unless it is named in `Prefs.OfTheAccount` (`Beetle.Core/Session.cs`).

## Organizations

What they are and what each address answers is in docs/organizations.md. What is decided is in `Beetle.Core/Org`, without a window and with tests
(`OrgInsideTests`, `OrgRunTests`); what is drawn is in `Beetle.App/Org`.

- **The pages that fill the window** (`Begin.cs`): how Beetle is used, making an organization, joining one, another account. `Shell.Go("org/new")`.
- **Its parts in Settings** (`OrgPages.cs`, `People.cs`, `Teams.cs`, `Running.cs`, `ActivityPages.cs`) each read what they need with an `OrgRead` and are
  drawn by `OrgView`, which has every state a page can be in: grey lines, from before, not theirs, gone, and Silicon Organizations not answering. Then
  whatever is marked with `.Changes()` is off. So a new page says only what it reads and how it looks when that is there.
- **Who sees what goes by `can`** of `/api/me`, never by a role: `SettingsAt.Has`. Beetle decides again for each request.
- **What changes something** answers with a `Did`: what it came to in words, and the way back where there is one. What can't be taken back asks first.
- **Trying it out.** `npm run dev:orgs` at the top of the repository starts Beetle with stand-ins and an organization with people in it.
  `BEETLE_ORGS=http://127.0.0.1:<port> dotnet test Beetle.Core.Tests --filter OrgLiveTests` runs this app's own code against it.

## Counting how Beetle is used

What may be counted, when it is asked and every name are in docs/analytics.md. `Beetle.Core/Measure.cs` is this app's side, one for each account.

- **Nothing is kept or sent until the server says `counting`**, and what wasn't sent is only in memory: switching, signing out and a no let go of it.
- **Names come from `server/measure-names.json`** by `Counted.cs`: a place in the window to a screen, an automation id to a control (`.Counts("name")`
  where there is none). `MeasureTests` reads that file, so a name that isn't in it fails there. No record has words, names or ids of anybody in it.
- **A crash** is known by a mark in this PC's folder (`OpenMark`) that says how far Beetle came. Beetle takes it away when it is closed.
- **The card** in the list of chats and the rows in Settings → Privacy (`Views/Counting.cs`) say what the server sends them. Both answers look the same, and nothing moves the keyboard to them.
- **Trying it out.** `node test/standins/measure.js --port <port>`, then `BEETLE_MEASURE=http://127.0.0.1:<port> dotnet test Beetle.Core.Tests --filter MeasureLiveTests`.

## Terms, reports, blocking and one's data

What is asked, and every word of it, is in docs/trust.md. `Beetle.Core/Trust.cs` is this app's side, one for each account, and `Beetle.App/Trust/` is its pages.

- **The words are the server's.** They come with each answer. Of our own are only small ones on buttons and rows, such as "Report" and "Show messages".
- **Until `must` is over nothing else of the account is there.** `Shell.Must` puts the page over the window, closes its chats and holds back what they came for. Another account can still be gone to.
- **The birth date** goes into the one request that says it. It isn't kept, logged or counted, and no example or hint stands in its fields.
- **"AI"** (`Ai.Beside`) stands beside a silicon that isn't one's own where somebody may not know yet what it is. Not in the list of chats.
- **Somebody blocked**: their chat is folded up (`Chat.Shut`), and in a group what they write is one line (`Fold`).
- **Trying it out.** `npm run dev:orgs`, then `POST /api/dev/trust {"to":"new"}` and the other states. `TrustLiveTests` goes through them.
  `Beetle.App.Tests/fixtures/trust.json` holds its answers for the window tests.

## A sheet on the base

The list and the window around it are the base (`Skin.Canvas`), and what is open lies on it as a sheet (`Make.Paper`): white, a fine edge,
8 from the window's edges, clipped once. Windows' own title bar has the base's colour and the sheet begins right under it. Settings is made
the same way, and so are the pages that fill the window (`Begin`, `SignInPage`): every page lies on a sheet. A document has a window of its own, so nothing lies beside a chat's sheet. The list has one width, so there is no grip.
There is no dark look on Windows. `PaperTests` measures it and keeps pictures.

## Days that are celebrated

The server says what there is today and what it looks like (`docs/celebrations.md`); no festival, country or date is in the app.
`Beetle.Core/Today.cs` asks while somebody looks at Beetle, keeps the day's answer for the next start, and `Spot` sees to it that the picture on
the first page is there with the first drawing or not until the next time. `Views/Worn.cs` and the head of `SideBar` draw it. Nothing of it is
logged or counted. To try it: `npm run dev:orgs`, then `/api/dev/today?day=2027-10-29&in=IN`.

## What floats

A menu, a submenu, a picker, a tip: each goes through `Ui/Float.cs`, which gives it the side with room, moves it until all of it is on
the screen, and makes it smaller when the screen is, so that what is in it scrolls. On Windows each is a window of its own and may leave
Beetle's: its room is the screen without the taskbar. The sum is in `Beetle.Core/Placing.cs`, the same as the web's (`web/tab/float.js`).
A new one is `Menu(…).Open(button)`, `row.WithMenu(() => …)` for the right button, or `Float.Open(popup, button, how)`; `PlacingTests` fails
on one that opens by itself. What lies in the window (`Shell.Sheet`, its notes, `Above` for what is offered over the message box) is never
larger than the window. `Beetle.App.Tests/FloatTests.cs` opens each kind from a very small window in every corner.

## Documents

Briefcase files and folders, Write and Calc links, PDFs and files from a chat open in a window of their own
(`Talk/OpenWindow.cs`). In it is Beetle's viewer page (`/open/`, `docs/open-natively.md`) in WebView2; the bar is drawn from
what the page says of itself.

- **Signing it in.** Each window gets a store of its own, in private and gone with it, and a ticket that works once
  (`POST /api/open/ticket`). The app gives the web view nothing else: the cookie it then has is Beetle's answer to the ticket,
  which no page can read, and it goes with the window.
- **Who is listened to.** Only the viewer page itself, on this Beetle's address. A file somebody sent is drawn in a frame
  inside it, and a frame is not heard. The web view loads the viewer and nothing else.
- **What stays outside.** An app you said no to opens on its website, with nothing fetched first. "Open with another
  program" and "Open in browser" are in the menus. Programs are saved, never started.
- **No WebView2?** Windows 11 and nearly every Windows 10 have it. The setup carries Microsoft's small installer (about
  2 MB) and runs it only where it is missing: it fetches the rest from Microsoft, for this account, without an
  administrator. Without it documents open in other programs and the browser, and Beetle says once where to get it.

`Beetle.Core.Tests/fixtures/open-said.jsonl` is what the real page said, taken down by
`node Beetle.Core.Tests/viewer/said.mjs <a checkout of Beetle>`: do it again when `web/open` changes.

## Esc, starting, and what counts as read

- **Esc closes one thing at a time**: what lies over the window (`Shell.Shortcuts`), then in the chat (`ChatView.Back`) suggestions, selecting, what is half done in the message
  box, the page beside it, and in the end the chat. Whatever can take Esc for itself is asked first: the last steps hang on `KeyDown`, which comes after it.
- **Beetle opens with the list and no chat**, also after changing accounts. Only an update that they pressed leads back to the chat (`Stay`).
- **Read is only what is in front of them** (`Attention.InFront`): Beetle is the window in front, the screen is on, and nothing lies over the chat (`Shell.Covers`).

## Opening it

`Beetle.Core/OnlyOne.cs`, and `Program` in `App.cs`. One Beetle runs at a time, and one click on its button always brings its window.

- **A click while it runs** starts a second Beetle for a moment. That one says what it was opened with, and goes once it hears that the
  window is up. While Beetle is ending it gets no answer: it waits for the other to be gone and then opens itself. The first can be
  reached from the moment `Listen` returns, which is before its window is up.
- **Something at once.** A beetle stands in the middle of the screen from the click until the window is there, over the others but
  without taking the keyboard. Started with Windows (`--quiet`), Beetle shows nothing and waits in the taskbar.
- **In front.** Windows lets a program take the front only right after a click. Where it doesn't, the window is put over the others all the same and its button flashes.
- **No AppUserModelID.** Beetle's shortcut has none and neither does its window, so Windows takes both for one by the program's path, and a button that
  somebody pinned is that of the open window. Giving either of them one would split them, for everybody who pinned it before.
- `StartTests` clicks the real program on the build machine: closed a moment ago, starting, minimised, behind others, started with Windows.

## The message box

`Talk/Composer.cs`, with what is typed in `Beetle.Core/Chat.cs`.

- **One height, one corner.** The buttons, one line of words and the row of a voice note are 38 tall with a corner of 14 (`Composer.Tall_`, `Corner`); the
  card's corner is that and the distance around them. Corners are Windows' own rounded ones, as everywhere in this app.
- **A line is 22 tall**, whatever is in it: an emoji or another script comes from a taller font. `ComposerTests` measures it.
- **The smiley** opens one picker with Emoji, GIFs and Stickers, as far as Beetle has them and the silicon's page shows them, where it was left. The plus (`Talk/AddMenu.cs`), "/gif" and "/sticker" open it at theirs.
- **":smile"** shows one row of emoji over the box (`Talk/EmojiStrip.cs`), by name first and then by what they mean (`Beetle.Core/EmojiFinder.cs` reads `web/vendor/emoji/emoji.find`, as every app does), ":smile:" becomes it at once, and Undo brings the name back.
- **Stickers of one's own** (`Talk/StickerSheet.cs`, `Beetle.Core/StickerArt.cs`): a picture, moved and sized in its square, a plain background taken out, its emoji and its pack. A sticker in a chat opens its pack.
- The walk uses all of it with a real mouse and real keys (`Look.Writing`). GIFs, stickers and Briefcase are stand-ins there (`packaging/devserver/windows.cjs`).

## Calls

A call has a window of its own (`Views/CallWindow.cs`). With sound it is a small card. When somebody's camera is on it grows,
their picture fills it and the controls go away after a while; made small, it stays on top of everything.

- **Who comes and goes** (`Beetle.Core/Adding.cs`, the same rules as the other apps'). Add people rings more into the call; a press on
  somebody's face or name takes them off it, or stops their ring, where Ring lets this person. A group's call that goes on without them
  is a bar at the top of its chat (`GoingStrip`) and a mark in the list, and calling the group then joins it.
- **The calls a chat had** (`Beetle.Core/CallLog.cs`) are cards among its messages (`Talk/CallRow.cs`), and one opened (`Talk/CallPage.cs`) has
  its recording and what was said. A PC that can't play Opus in MP4 asks for the recording once more as a WAV.
- **Your screen** (`Sys/Screens.cs`) goes out in the camera's place, one whole screen that you choose, at up to 1920 by 1080 and 15 a
  second, and a still one once a second for whoever comes later. While it does, a sign floats above every window with Stop on it
  (`ShareSign`), which is not in the picture itself. Somebody else's screen is drawn whole, with the others in a row above it.
- **The room.** Calls are Silicon Ring's, in a LiveKit room (`Livekit.Rtc.Dotnet`, the same library Ring's own app is built
  on). `Beetle.Core/Calls.cs` is what a call does, `Sight.cs` the cameras of its room, `Sys/Sound.cs` the microphone and speakers.
- **Your camera** (`Cameras.cs`, `Sys/Eyes.cs`) is on only when you turned it on, starts after your voice is in, and is off
  after every way a call can end: `CameraTests` goes through them. It is sent as VP8 at up to 1280 by 720 in several sizes, and
  only the sizes that somebody looks at are made. Others' pictures come as large as they are drawn, and not at all while the
  window is minimised. Video is not recorded.
- **Silicons see a camera** only with a yes to today's notice, asked before a first call (`CallNotice.cs`). `silicon_video` in the
  requests that place, answer and join a call is this app's word for that yes, so it is made in one place (`Calls.Me`) from the yes as it is
  kept. What Beetle hands back says whether they do: from the moment a camera is on, a line in the call says it too. With only silicons
  that don't, there is no camera button. New words in the notice need a new number (`CallNotice.Today`): then everybody is asked again.
- **Refused by Windows** (Settings → Privacy → Camera), taken by another app or pulled out: the call goes on with sound and
  says why, with a way to that page.
- **The microphone** is only the call's on screen. One that was hung up while it was joining again is not joined, Mute pressed meanwhile
  counts, and a voice note stops when a call starts. A headset that goes away makes the call join again, with what Windows uses then.
- **Another device.** "Send to…" asks one of your devices to take the call, silently and for a minute; it stays here until that
  one does. What was muted, or on camera, is so there too.

Build machines have no camera. The app's tests have a made-up one, which is in the tests and not in the app.

## Notifications

One place tells them of what is new: the one they used last. Beetle's server picks it (`server/attention.js`);
`Beetle.Core/Attention.cs` is this app's half, `Sys/Desk.cs` what it asks of Windows, `Sys/Toasts.cs` what Windows shows.

- **Whether they are here** is said every half minute, and at once when that changes: a hand moved something in the last ten minutes,
  and the PC is not locked, asleep, dark or somebody else's. What a silicon clicks or types is not a hand. Then Beetle says how loud to be.
- **Quiet** means Windows' list of notifications only: nothing comes up and nothing sounds. What waits for a press on this very PC is said
  aloud wherever they are. Calls ring on this PC wherever they are, also where Silicon Ring's own app is installed, until they turn
  **Ring on this PC** off. Beetle is told of that, so that a page in a browser beside it rings instead.
- **A chat left open at an empty desk** stays unread, with one soft sound. The next touch reads it. So does one in a window that is not in front.
- **A stranger's chat** that waits in Requests says nothing, and whoever wrote is not told that it was read.
- **What was read anywhere** goes from Windows' list, also what an earlier run left there. After a break they are told once of what came in it.
- "Keep my phone quiet while I'm at a computer" in Settings is the person's, not this PC's.

## A new version

1. Raise `Version` and `BeetleVersionCode` in `Directory.Build.props`.
2. CI's `beetle-windows` artifact has `Beetle-Setup-<version>-x64.exe`, a zip, their `.sha256` files and `version.json`.
3. The setup and `version.json` go to `web/windows/` on the server. `GET /api/get` then says so, and every older
   app shows its one update bar (its × is for that version; "Updates and apps" in Settings has it all the same). An update whose checksum is not the one Beetle said is thrown away.

CI does this once for real: `packaging/update.ps1` sets this version up, has a local Beetle offer a newer one, presses Update,
sees that one come back signed in, and takes it off the PC while it is open (it ends first, and nothing stays).

The setup is not signed, so Windows SmartScreen warns the first time it is run.

## Words where something is asked for or lost

They are in `Beetle.Core/SureWords.cs`, from `docs/sensitive-words.md`, and `SureWordsTests` holds them to what then happens: signing
out warns only of messages and drafts that would be lost and of silicons that work here, deleting says who may still know it, and an
error says "on our side" only when it is. The answers to a silicon's question look alike, so that none of them pulls; for the terminal,
files, other apps and scripts "Ask each time" comes first. A new wording of what is agreed to before calls that says nothing new keeps
its number (`CallNotice.Today`), and nobody is asked again.

## What a silicon may do on this PC

You choose, for each silicon and each part (files, terminal, other apps, the screen, the clipboard, scripts, and what phones
have too). It is in Settings → Computer use, with one menu for each part:

| Choice | What it does |
| --- | --- |
| **Always allow** | It goes ahead, and nobody is asked. |
| **Ask each time** | You are asked about each thing: Allow this one, Don't allow, or Always allow from now on. |
| **Always in folders…** | Terminal and Files only. Free in the folders you pick, and you are asked about anything elsewhere. |
| **Deny** | It is refused at once. The silicon hears that only you can change that, and not to ask again. |

- **Nothing chosen yet** reads "Asks the first time". The first thing a silicon wants brings up a question: who, what exactly, why,
  and Deny, Ask each time and Always allow. The last two both let this one go ahead.
- **Notifications** have only Always allow and Deny. To ask would be a notification itself.
- **Three things** of one silicon can wait for your answer. The next is refused until you have answered.
- **"Silicons may use this PC"**, turned off, stops everything, whatever is chosen.
- **What counts is this PC.** The choices for what only a computer has are kept in a sealed file here (`Permissions.cs`), and every job is checked against it
  (`Gate.cs`). Beetle's server can take away, never give: it ends what was allowed here only when it calls it "deny" or not chosen. A part you
  denied on this PC is opened again only on this PC. A file from an older Beetle opens and means the same.
- **Parts that phones have too** (installed apps, notifications, Wi-Fi, triggers, widgets) are kept by the server. When it asks this PC
  about one of them, the same question comes up.
- **An older server** doesn't know the choices. Then it is as before: it refuses what was not allowed, and those shared parts have no
  "Ask each time".

**When Windows itself is in the way**, Beetle asks for itself, never for the silicon (`Sys/Wants.cs`). For the Wi-Fi's name Windows asks you
about location, or its settings open there. For notifications their page opens. When Controlled folder access keeps Beetle from writing in a
folder, Windows Security opens, at most once an hour, and the silicon hears one sentence: Windows protects the folder, and to try again once you
have let Beetle through.

How it is kept safe:

- **How it is held.** Every program a silicon starts gets a token that Beetle cuts down first: no administrator, no
  privileges, and a few groups switched off that everybody who signs in is in ("This Organization", "LOCAL"). Beetle's own
  folder, program and process are open only where one of them is on. "Always in folders" also runs it at Windows'
  low integrity level: it can change files only in these, and can still read others, but not the clipboard, which is a part of its own. As it starts without a tap there, the saved
  logins of browsers and password managers are closed to it (the list is `Folders.Logins`) in the same way, with more groups
  off. (Windows' "restricted" tokens would be simpler, but nothing that has one can use https: `FenceTests` asks for a page.) SSH keys and cloud credentials stay readable, because git and deploys need them.
- **Every yes** takes a real key or mouse press. Presses made by programs do not count, and "Always allow" for the
  terminal, files or automation asks Windows Hello where the PC has it. The question shows all of what will run, with what is
  typed into it and what a file will say (`Job.Shown`); past 60,000 characters it says how many are not shown. A terminal is
  one yes: the silicon types in it freely after that, and the question says so.
  A press in an app that is asked for by a number says what the number stands for, and the yes is for that only.
- **A folder with what starts by itself** (the PowerShell profile's Documents, the Start menu) cannot be picked for commands, and
  Files asks each time there, also where OneDrive has Documents.
- **What was copied as private**, by any of the four marks that password managers use, is not given out.
- **A yes is kept** until Beetle can be told of it, however long that takes. One given on the phone counts only for what the phone could show.
- **A script** (automation) is a whole PowerShell, so it runs without a tap only where the terminal may as well.
- **Opening an app** by its name follows the name to its program. One from a store, or that an installer put on the whole PC,
  opens; for any other the person first sees which program it is. Terminals, Explorer, the Start menu and Windows' settings
  are never opened or typed into this way. An app that can run programs itself, as code editors do, still can: the words
  before "Control apps" is allowed say that.
- **Paths** are compared by where the opened file really is (`Opened`), not by how they are written, and before anything in
  the file is read or changed.
- **While a job runs** a bar names the silicon and the command, with Stop. "Stop everything" ends all of it, and so does
  closing Beetle, or taking it off this PC: Windows ends a job's programs with it, also after a crash or when it is killed (`HardTests` does both).
- **Everything is written down** on this PC, under Settings → Computer use → Activity, for each account apart. Whoever signs in next sees
  nothing of it, nor any message, picture or file of the one before.
- Beetle runs nothing for silicons while it is itself started as administrator.
- **The same PC under several accounts** is one machine to silicons of all of them: Beetle registers it with a number made by
  hashing Windows' own id for this PC and the one of whoever is signed in to it. The ids themselves never leave it, and the
  number is neither logged nor counted. Debug builds, and a Beetle with a settings folder of its own, leave it out.

What this does not do: at "Ask each time" and "Always allow" a program runs as you, and could ask another program of yours (the
Task Scheduler, say) to run something outside of these limits. Only "Always in folders" is held by Windows itself, for
writing; reading is open but for saved logins in their usual places (a portable browser's, or a vault kept elsewhere, is not
known to Beetle). Linux (WSL) cannot be kept to folders, so it does not start at that level.
