# Beetle

Last updated: 2027-01-02

Beetle is a Silicon Interface for making silicons, giving them a home, and talking to them. You
sign in as a carbon, connect the AI accounts you already pay for, create a silicon (`si:pebble`),
and chat with it in its own tab.

It is a small Node server with no dependencies and a plain JavaScript front end. The Android,
iOS, macOS and Windows clients are kept in the same repository under [`apps/`](apps). Each
silicon it runs is a normal `.silicon` file run by the silicon runtime, with its models served by
omni.

## What it does

**Sign in.** A person lands on the sign-in page and signs in with Silicon Accounts.

**Use it alone or as an organization.** Somebody new chooses. An organization has one Home and its own
silicons, and everybody in it has a work account of their own (`c:ana.acme`) beside their individual one. Who
its people are, their roles and its teams are kept by Silicon Organizations; who may use which silicon, see
the Home or make silicons is chosen in Beetle. Somebody from outside can be a guest of one silicon. Several
accounts are signed in on one device at once. All of it is in [docs/organizations.md](docs/organizations.md).

**Set up your Home.** Every individual and every organization gets one Home: the place all their silicons run, and where
their model accounts live. "Configure your Home" is a board. Each column is a provider (Claude,
ChatGPT and Antigravity first; any other omni plugin from "More providers"), and each card in a
column is one account of that provider. You can connect several accounts of the same provider.
A card shows the account's name (`Claude Max #1` until you rename it), how much of each limit is
left, and when it starts over. Connecting opens a short walk-through of what the provider's own
sign-in page will ask for, before sending you there. At least one account has to be connected
before you go on. The sidebar shows up to three connected accounts; it and the Home button lead
back to this page.

Home shows the latest reading while it checks active Homes every minute. Refresh asks Omni for
fresh limits and clears the model catalog cache. In an account's menu, **Check that it works**
checks its sign-in and limits without sending a prompt, and **Try it in a chat** pins a temporary session to the selected account and
model. Messages count toward that account's usage. Closing the chat or leaving it idle for ten
minutes ends the session. Provider and Omni logs can remain. Activity counts successful requests,
failed attempts and reported tokens by provider over the past 24 hours, when traces are available.

On the web, **Home → Advanced** is a board: a column for each kind of work (Fast, Code, Design),
a card for each model, tried from the top. Drag cards within a column or to another one, with a
mouse, a finger (hold, then drag) or the keyboard (Space, arrows, Space); each card’s menu does
the same. Every change is saved at once and can be undone. **Thinking and speed** in a column’s
menu applies to its whole order where supported, without pinning the order. **Reset** shows each
list as it is now and as it would be, before anything changes. When Omni publishes newer lists,
**Switch to the latest** shows the same and leaves the lists you changed alone unless you tick them.
Silicons follow a change with their next message.

**Create a silicon.** One page: its name, a photo if you want one, and what it is for. Its id comes
from its name, and can be changed until it is made.
Without a photo it gets a pixel creature in colour (shuffle for another); Beetle paints it into a
picture of its own, so Silicon Accounts and every other app show the same one. **Create** does
the rest: the `si:` account is created in
Silicon Accounts with you as custodian, its files are written and checked, its apps are installed
and it starts. **Advanced** unfolds the full version on the same page: each mind’s model, thinking
level and fast mode, its prompts and DNA, the genes and the apps, each with its default and a way
back to it. Beetle checks all of it before the account is made, and a refused create keeps what was
typed. Making one can be asked for again at any time: the same request joins the one that runs
(`server/making.js`), so a line that drops makes no second silicon. Every silicon is made from the Classic base (three minds: `intuit` talks, `advisor`
thinks, `worker` does), the default genes, and the apps Classic uses plus Ring, Write, Present and
Briefcase. Open **Settings → General → Customize avatar** on the web, or tap the silicon’s
picture in its info screen on a phone, to shuffle and save a new pixel face.

**Let a silicon ask for one.** A silicon can ask a carbon for a new silicon
(`beetle-interface silicon request`, `server/silicon-requests.js`). The carbon sees all of it, can
change it first, and only their yes makes it. They are its custodian, and it runs in their Home.

**Reuse an existing silicon.** Open **New silicon → Advanced → Reuse an existing silicon**.
Choose a silicon you look after, check its `si:` id and review its apps. Use its saved STK
or enter the current one. If you’ve lost it, choose **Create a new STK**. Beetle asks you to
confirm before revoking all previous STKs and signing the silicon out everywhere. This takes
effect even if deployment later fails.

Beetle redeploys a silicon already in your Home in place, keeping its workspace, memories,
chats and settings. A silicon coming from elsewhere keeps its identity and access to its
Briefcase files. Files stored only on another machine stay there.

**Talk to it.** Each silicon has a tab with a chat: emoji by typing `:name` (searched by meaning,
on the device, in every app, so `:happy` finds a smile), GIFs, stickers (your own too, in packs),
voice notes, files, and Shift+Enter for a new line. While the silicon works you see what it is
doing, with the detail ("Bash • npm test"). What it does in a row is one line, which opens to
show each step. The button on the
right calls it on Ring. You can also chat with people and make groups; those are Silicon DM
conversations.

**Organize chats.** Use **+** to start a chat, a group or a silicon. Give a group a name to
manage its members later. Ordinary incoming messages appear in Chats. Open **Requests** to
see the sender and any available message before accepting or declining. For a contacts-only
request, DM may have delivered no message yet. A previous message from the sender is labeled
**Last message**. Viewing a request sends no read receipt and never exposes an unsent draft.

Pinned chats stay on top, followed by conversations in order of the latest
message, then empty chats. On the web, click the magnifying glass beside **+** or press
Cmd/Ctrl+K to search. The filter below narrows the list. Drag the divider to change
the list width or double-click to reset it. Click your silicon's avatar or name in the
chat header to open its settings.
Right-click a chat or hold it on a phone to pin or hide it. Drag pinned chats to reorder them.
On iOS, tap **Edit** first. On Android, hold a pinned chat and choose **Reorder pins**.
Hidden chats stay on DM. Restore them from **Hidden** in the web
filter or from **Hidden chats** on your phone. Pin order and hidden chats follow your account.

Groups have a page of their own: picture, people, owners, who may do what, and a link to join.
Whoever has the link joins at once, unless an owner turned on **Ask first**. Newcomers can open
files sent before they came, while the one who sent them is signed in to Beetle
(`server/latecomers.js`).

**Settings hold the rest.** Settings is one place for everything that is not a chat, with a
search, in every app. On the web, the Mac and Windows its button stands beside **+**. The foot of the
chat list there has two more: your name opens a menu with your accounts, Settings and **Sign out**,
and the rings, how much of each AI account is used, open your Home.

**Attach a file.** On the web, drag files onto a chat in the sidebar to open it and
add them to its draft. Review the attachments before you press **Send**.
Beetle saves each file in `beetle/` in your own Briefcase. Keep that folder
private. When you send, Beetle gives the silicon or the other current chat members read access
to that file. DM carries the link and the original filename. Files with the same name stay
separate, and removing an attachment from a draft leaves your private copy in Briefcase.
Briefcase storage and upload limits apply. Beetle allows up to an hour for a transfer and
closes an upload if no data arrives for five minutes.

**Hear it once, where you are.** Beetle knows which device you used last. That one plays the
sound. Your other computers show the message without one, a browser tab stays silent beside
the Mac or Windows app, and your phone waits. When you leave, your phone gets what is still
unread. It comes without a sound if you already heard it. Calls ring on every phone, computer and
browser where Beetle is open, until you turn that off there. Past calls stay in the chat, with their recording and transcript. To hear everything on your phone too, choose **Notify my phone too** in the
account menu. How it decides is in [server/attention.js](server/attention.js).

**See who is at work.** A silicon's dot turns blue while it is busy, and its chat says what it
is doing in a few fixed words, such as "Reading a file" or "Using git". Everyone it is shared
with sees that much. Only its custodian sees which file, and the whole of its work.

**Leave a draft.** The composer saves text, replies, GIFs, files and voice notes on this
device. Use Stop to keep a recording for later, Send to send it, or the trash button to
discard it. On iOS and Android, an active voice note keeps recording through screen lock.
On Android the recording notification can stop and save the note. Leaving the chat saves
the draft. On the web, keep the recording tab visible. A tone and vibration signal recording
start, stop and the end of voice note playback when your device and settings allow them.
[Silicon DM](https://docs.dm.teamofsilicons.com/reference/limits/) accepts recordings up to
48 hours. Audio can still be sent if transcription fails or exceeds its default 100 MiB limit.

With Silicon DM, drafts sync privately about a second after you stop typing, and at once when
you leave the chat. A **Draft** label and preview
replace the last message in your chat list until you send or clear the draft. Devices
with the conversation open pick up changes automatically. If two edits conflict,
you can choose which to keep. Attachments upload to your Briefcase and voice notes
use DM transcription. Only Send grants chat members access. In customized silicon chats,
Beetle's message box syncs drafts and keeps them private from the chat's scripts and styles.
A silicon that replaces the whole page or supplies its own input manages that input itself.
A session timeout keeps local work for
your next sign-in. Signing out explicitly removes local drafts and unsent messages.

Offline changes retry when the app reconnects. A sudden shutdown can still lose audio
the recorder has yet to write or a file still being copied. If storage fills up, keep
the app open and free some space. Clearing app or browser data erases local copies.

Chat and calls run on the silicon apps, not on anything of Beetle's own. Messages go through
Silicon DM and wake the silicon through Ting like any other DM. The call button places a Ring
call and joins its audio in the page. Both need Beetle to be a registered Silicon Interface (see
"Signing in"); until then chat runs on a channel of Beetle's own and calls are not available.

**Let a silicon use your devices.** With Beetle's app on a phone, tablet, Mac or PC, a silicon can
ask to use a part of it: your location, your calendar, a terminal, the screen. It asks in a
sentence, and you choose: **Always allow**, **Ask each time** or **Deny**. Everything beyond a
phone's basics waits for that choice, and you can change it whenever you like. What a
silicon may do on a Mac or PC can only be allowed on that computer. **Devices** in your account
menu shows what is allowed and for whom, what is running now and what was done, and turns a device
off for every silicon at once.

**Move a call.** While you are on a call on one device, Beetle on your others shows it with
**Move here**. **Send to…** in the call does it the other way: your other device asks whether to take
it. Both also work with Silicon Ring's own app.

**See each other.** Calls can have video, with people and with silicons: the camera beside the call button,
or **Start video** during a call. Your camera is on only when you turn it on, and video is never recorded.
A silicon on the call can see it once you agreed to that before your first call; the call says whether it can.

**Share it.** A custodian can share a silicon with a link, by carbon id, or by email. Whoever
accepts becomes a guest: the silicon shows up in their Beetle and they can talk to it, but not
change it.

**Change it later.** A silicon's settings are for its custodian: name, photo and description,
which apps it has, which model each of its minds uses ("let your Home pick" a kind of work,
or one model of one account), and the DNA entries each mind reads. In **Settings → Models**,
override either thinking level or fast mode separately for each mind. **Home** inherits that
category’s choice and **Off** explicitly disables fast mode. Selecting a different model resets
both options. A new pick asks whom it is for: only this silicon, or every silicon in your Home,
showing which ones follow the Home and which have a choice of their own. **Apply now** deploys what
was changed; open conversations go on where they were, with the new models and prompts.
**Advanced → Prompts and DNA** edits what each mind reads: its prompts, words, commands and genes.
It shows what changed against the default, and can reset one part, undo what was not applied, and
go back to what the last deploy replaced. The Info page shows everything it is made of, including the `.silicon` file
and its prompts, to read only. You can also pause, restart, read its logs and remove it.

**What every new silicon starts with.** The owners of a Beetle edit it under **Default DNA** in the account
menu: each mind's list, its kind of work, the prompts and memories, and which genes are on. Nothing is in use
until they save. Their changes are kept in `data/defaults.json`, part by part over the files that ship, so a new
release still brings its text for every part they left alone, and each part can go back to what ships. Silicons
that are here already keep theirs, until an owner presses **Update them too**: that replaces prompts and minds'
lists that are exactly an earlier default, never one that somebody changed, and never memories. It can be put
back. A silicon reads new text when it next begins a conversation, and a new list when it restarts; none is
restarted for it.

**Let it change your chat.** Every silicon gets the `beetle-interface` app. With it a silicon can add
buttons and panels, which every Beetle app draws ([docs/standard-interface.md](docs/standard-interface.md)),
and on the web restyle the chat, hide parts, add HTML and scripts, or replace the whole page. It does so
for any carbon it has a chat with and any group it is in, tries things in a draft, looks at a picture of
them, and can go back to any version. Its HTML runs in a sandboxed frame with its own origin, and the app
only ever signs in as that silicon. The silicon's guide is [apps/beetle-interface/GUIDE.md](apps/beetle-interface/GUIDE.md).

**See everything it can do.** `/all-features` lists it all, for anyone, with what is new marked. Programs get the same list
as plain text (`/all-features.md`), and a silicon's `beetle-interface features` marks what its custodian already uses, so it
looks before it suggests something. All three come from [server/features.js](server/features.js): whoever adds a feature to
Beetle, or takes one away, changes it there too.

**The site around it.** Whoever isn't signed in lands on `/`; `/power-users`, `/enterprise`, `/guides` and `/blog` are open to all, and
`/about` is the front page for someone already signed in. The words are plain files: a guide or a field note is one Markdown file
in `site/words/`, live as soon as it is saved, and also served as text at its address plus `.md`. The pages are in
`site/pages/`, their looks and drawings in `web/site/`, and [server/site.js](server/site.js) puts them together, with the sitemap
and `/llms.txt`. A new field note needs its picture: add it to `site/plates/make.mjs` and run that.

## Run it on your machine

You need Node 20.11 or later. For real silicons you also need the silicon runtime and omni
(`silicon-apps install silicon omni --yes`).

```bash
npm run dev
```

Opens on http://127.0.0.1:4747 with no sign-in and stand-in models, so you can try every screen
without any provider signed in. Nothing is created in Silicon Accounts.

```bash
npm run dev:models
```

The same, with real models through your omni.

```bash
npm start
```

```bash
npm run dev:orgs
```

Organizations, several accounts and their sign-ins, all beside stand-ins: nobody is asked outside this machine. The page
it prints signs you in as an owner, an admin, a member, a guest or somebody new.

For real sign-ins, [register a Silicon Interface](#signing-in) first. Both carbons and silicons
then use Silicon Accounts.

## Settings

All settings are environment variables.

| Variable | Default | What it is |
| --- | --- | --- |
| `BEETLE_PORT` | `4747` | Port to listen on |
| `BEETLE_BIND` | `127.0.0.1` | Address to listen on. Put a TLS proxy in front rather than opening it |
| `BEETLE_PUBLIC_URL` | none | The address people open, such as `https://beetle.example.com` |
| `BEETLE_DATA` | `./data` | Where Homes, silicons, sessions and tab customizations are kept |
| `BEETLE_OWNERS` | none | Carbons who may have a Home and make silicons here, such as `c:ana,c:ben`. Empty: the first carbon to sign in becomes the owner. Anyone else can still sign in and talk to silicons shared with them |
| `BEETLE_OPEN` | off | `1`: every carbon who signs in gets a Home and may make silicons. Only with `BEETLE_ISOLATE=1`; read "Known limits" first. |
| `BEETLE_ISOLATE` | off | `1` (Linux servers, set by `deploy/setup-server.sh`): walls between Homes. Each Home is a Linux user of its own and everything it runs is sandboxed; see "Walls between Homes" below. Needs `BEETLE_PUBLIC_URL` |
| `BEETLE_HOME_HELPER` | `/usr/local/libexec/beetle/beetle-home` | With `BEETLE_ISOLATE=1`: the root helper Beetle runs through `sudo -n` |
| `BEETLE_SANDBOX_PYTHON` | `/usr/bin/python3` | With `BEETLE_ISOLATE=1`: the Python a Home's agent and runners run on |
| `BEETLE_INTERFACE_ID`, `BEETLE_INTERFACE_SECRET` | none | A registered Silicon Interface. See "Signing in" below |
| `BEETLE_ADMIN_URL` | none | The address of the admin panel, such as `https://admin.beetle.example.com`: a hostname of its own, with https. Without it there is no panel. See [docs/admin.md](docs/admin.md) |
| `BEETLE_ADMIN_ORG` | `tos` | The organization whose members get in to the admin panel |
| `BEETLE_ADMIN_SAFETY` | none | The uuids of the accounts that may open reports about a child's safety in the panel, separated by commas |
| `BEETLE_ADMIN_NOTICES` | none | The uuids of the accounts that Beetle tells of a new report on their devices, at any time of day |
| `BEETLE_TERMS_BY` | none | The day, such as `2027-03-01`, from which older apps stop for whoever was here before there were terms and hasn't agreed to them. Empty: they don't stop. See [docs/trust.md](docs/trust.md) |
| `BEETLE_LIMITS` | see `server/trust-limits.js` | Other limits against abuse, such as `invites=100/day,calls=90/hour`. Off in dev mode unless set |
| `BEETLE_ACCOUNTS_HOOK_SECRET` | none | The secret Silicon Accounts signs its news with: that an account was deleted, or a date of birth corrected. Without it none is taken |
| `ORGANIZATIONS_API_URL`, `ORGANIZATIONS_URL` | `https://backend.organizations.teamofsilicons.com`, `https://organizations.teamofsilicons.com` | Silicon Organizations' API, and its site |
| `BEETLE_ORG_HOME_MEMORY`, `BEETLE_ORG_HOME_CPU` | `2G`, `150%` | What an organization's Home may use. Never more than the ceilings in `/etc/beetle/home.conf` |
| `BEETLE_ORG_STREAMS` | `40` | How many organizations' changes Beetle listens to at once. The others are asked when somebody of them does something |
| `BEETLE_POSTHOG_READ_KEY`, `BEETLE_POSTHOG_PROJECT`, `BEETLE_POSTHOG_URL` | none; the address is `https://us.posthog.com` | For the admin panel's numbers: a personal key of PostHog's that may read queries and nothing else, and the number of the project. Without them the panel says "not connected yet" |
| `BEETLE_POSTHOG_TOKEN`, `BEETLE_POSTHOG_FROM`, `BEETLE_POSTHOG_DELETE_KEY`, `BEETLE_ASK_FIRST`, `BEETLE_MEASURE_PLACE` | none; `BEETLE_ASK_FIRST` is `EEA,GB,CH,IN` | For counting how Beetle is used. Without a token nothing is counted and nobody is asked. See [docs/analytics.md](docs/analytics.md) |
| `BEETLE_DEV` | off | `1`: no sign-in, this machine only |
| `BEETLE_FAKE_OMNI` | off | `1`: stand-in models |
| `BEETLE_PYTHON`, `BEETLE_INTERPRETER` | found automatically | Python and the silicon interpreter |
| `ACCOUNTS_URL`, `SILICON_APPS_URL`, `STARTER_API_URL`, `RING_URL`, `DM_URL` | the Team of Silicons services | Where those services are |
| `ACCOUNTS_API_URL` | `ACCOUNTS_URL` when that is set, else `https://backend.accounts.teamofsilicons.com` | Silicon Accounts' API; `ACCOUNTS_URL` is its sign-in page |
| `RING_API_URL` | `https://backend.ring.teamofsilicons.com` | Ring's API, where calls are placed |
| `DM_API_URL` | `https://backend.dm.teamofsilicons.com/api/v1` | Silicon DM's API, where messages go |
| `BRIEFCASE_API_URL` | `https://backend.briefcase.teamofsilicons.com` | Silicon Briefcase's API, where chat files go |
| `WRITE_API_URL`, `CALC_API_URL` | `https://backend.write.teamofsilicons.com`, `https://backend.calc.teamofsilicons.com` | Write's and Calc's APIs, for documents and sheets opened in Beetle |
| `WRITE_URL`, `CALC_URL`, `BRIEFCASE_WEB_URL` | the Team of Silicons sites | The sites whose links Beetle knows as documents, sheets and files |
| `BEETLE_FCM_KEY_FILE` | none | The file with the key for notifications on Android. Without it there are none. A message's words go through Google locked, and only that phone can open them |
| `BEETLE_APNS_KEY_FILE`, `BEETLE_APNS_KEY_ID`, `BEETLE_APNS_TEAM_ID`, `BEETLE_APNS_TOPIC` | none; the topic is `com.teamofsilicons.beetle` | Apple's key for notifications on iPhone and iPad, its ID, the team's ID and the app's |
| `BEETLE_IOS_URL` | none | The link where people get the iPhone app |
| `BEETLE_PLACES`, `BEETLE_PLACES_URL`, `BEETLE_PLACES_SEARCH_URL` | OpenStreetMap's services | Where kinds of places ("pharmacy") are looked up for rules by place. `BEETLE_PLACES=off` turns it off |
| `BEETLE_BROWSER` | found automatically | The browser that draws silicons' screenshots of their chats |
| `BEETLE_INTERFACE_APPS` | `dm,ring,briefcase,write,calc,present,silicon-organizations` | The apps the Interface registration asks for. Keep it the same as the registration, so Beetle can tell "never asked" from "refused" |
| `BEETLE_DEV_ACCESS` | none | With `BEETLE_DEV=1` only: JSON of app states to try, such as `{"calc":"not_asked"}` |
| `BEETLE_DEV_APP_TOKENS` | none | With `BEETLE_DEV=1` only: JSON of app tokens to test against stand-in services, such as `{"ring":"..."}` |

## Build the clients

The native clients are part of this repository. Build instructions and the generated-output
policy are in [`apps/README.md`](apps/README.md). GitHub Actions
builds an app, without signing or publishing it, when a pull request changes its code, or when
someone starts the build by hand. The server's tests run on every pull request.

## Signing in

Choose **Continue with Silicon Accounts** to sign in. Beetle uses the registered Interface flow
and gets a token for each app it uses on your behalf. Set `BEETLE_INTERFACE_ID` on the host and
put the registration secret in `BEETLE_INTERFACE_SECRET`. For local development, `npm run dev`
skips sign-in.

Register the Interface with the `silicon-interfaces` app (a carbon or a silicon can), with the
app IDs `silicon-account-management`, `dm`, `ring`, `silicon-stream`, `briefcase`, `write`, `calc`,
`present` and `silicon-organizations`, the redirect URI
`<public address>/auth/callback` and the public address as an allowed origin. `create` shows the
secret once. If you signed in before one of these was added, Beetle offers **Sign in again**, which keeps your drafts.

To create and manage silicons through the Interface, allow "Create and manage your Silicons"
when Silicon Accounts asks at sign-in. If you leave it off, Beetle shows a code to approve on
Silicon Accounts the first time you create or manage a silicon, once per sign-in, and goes on
from there.

## Deploy on AWS

`beetle.teamofsilicons.com` runs on one Ubuntu server behind Caddy. The server itself, its firewall and its nightly copies are described
in Terraform, in the infrastructure repository (`10-beetle`). There is no automatic deploy: Beetle's owner copies new code to it with
`deploy/push.sh`. Know this before you do:

- **It sends your folder as it is**, work you haven't committed too, and deletes on the server what is missing in it. The downloads
  for Mac and Windows aren't in Git, so a push from a fresh clone takes them off the website.
- **It ends every silicon's turn.** The runner is copied last, then Beetle is started again.
- **It opens SSH by itself**: `allow-ssh.sh` changes the server's firewall group, which Terraform keeps closed. The next `terraform apply` takes that back.

To put a Beetle of your own on AWS instead, start a server first:

```bash
deploy/launch-ec2.sh
```

Starts a `t3.medium` (Ubuntu 24.04, 40 GB) with an Elastic IP, a key pair saved to
`~/.ssh/beetle-ec2.pem`, and a security group that allows SSH from your address and web traffic
from anywhere. It uses your default AWS profile and region.

```bash
deploy/push.sh SERVER_IP
```

Copies the code to `/opt/beetle` and restarts Beetle.

```bash
deploy/push.sh SERVER_IP https://beetle.example.com c:you
```

With a public address, it also runs [deploy/setup-server.sh](deploy/setup-server.sh): Node,
Python, Caddy, the silicon apps, Claude Code, Codex and Antigravity, the walls between Homes, and
two services, `beetle-homes` and `beetle`. Run it this way the first time, and again to change the
address or the owners (give the owners every time: the unit is written afresh). Point the name's
DNS at the server first, so Caddy can get its certificate.

It also brings the Silicon Apps, omni, its plugins and every model program to their newest version.

A new Beetle reaches the silicons that are already there ([server/updates.js](server/updates.js)).
When it first starts, each one gets the new default DNA wherever theirs was never changed, and the
apps its Home installed are updated. Then each is told once, one after another, what changed and
what to try. Those words are `RELEASE` in [server/features.js](server/features.js): give it a new
`id` when there is something to tell them.

Server-only settings go in `/etc/beetle.env`, one `NAME=value` per line, owned by root with mode
0600 (the setup script sets that; systemd reads it as root). The Homes' limits are root's, in
`/etc/beetle/home.conf` (see below).

Useful on the server:

```bash
sudo systemctl status beetle beetle-homes caddy
```

```bash
sudo /usr/local/libexec/beetle/beetle-home status
```

```bash
sudo journalctl -u beetle -f
```

## How it is put together

Each of these folders has a README of its own: what it is, how it works, how to run it.

| Path | What is there |
| --- | --- |
| [server/](server) | The server. `index.js` routes, `auth.js` sign-in, `accounts.js` Silicon Accounts, `home.js` a carbon's Home, `omni.js` providers, accounts and models, `silicons.js` and `compose.js` write `.silicon` files from the base, `minds.js` the prompts, DNA and genes in them, `defaults.js` and `default-dna.js` what every new silicon starts with, `supervisor.js` runs silicons, `routes-chat.js`, `chats.js`, `dmchat.js`, `dm.js` and `media.js` chat over Silicon DM, `ring.js` calls, `routes-social.js` and `social.js` people, groups, sharing and invites, `custom.js` and `interface-*.js` what silicons make of their chats, `catalog.js` genes and apps, `sandbox.js` how Beetle reaches into a Home, `records.js` what Beetle keeps about each Home and silicon |
| [web/](web) | The interface. `app.js` shell and sidebar, `home.js` the Home page, `home-board.js` which model does what, `create.js` making a silicon, `minds.js` the prompts and DNA editor, `default-dna.js` the page of what new silicons start with, `model-scope.js` whom a model change is for, `settings.js` a silicon's settings, `social.js` people and sharing, `tabhost.js` the frame a chat lives in, `tab/` the page inside it |
| [admin/](admin) | The pages of the admin panel, where Beetle's own team looks after the people who use it, on a hostname of its own |
| [runner/](runner) | `beetle_runner.py` starts the silicon runtime for one silicon and reports what it does; `beetle_home.py` is a Home's agent, which does everything Beetle needs inside a Home |
| [apps/](apps) | The Android, iOS, macOS and Windows clients |
| [apps/beetle-interface/](apps/beetle-interface) | The app silicons use to change their chats and reach phones and computers, its guide and its build script. Published on Silicon Apps as `beetle-interface`; its API is described in [web/docs/beetle-interface-api.md](web/docs/beetle-interface-api.md) |
| [bin/](bin) | Commands the server puts on the path: `beetle-interface` |
| [genes/](genes), [bases/](bases) | The genes that ship with Beetle, and the Classic base (`bases/classic/classic.silicon` and its prompts) every new silicon is made from |
| [deploy/](deploy) | The AWS scripts, and `beetle-home`, the root helper that walls Homes in |
| [site/](site) | The words of the website: the landing page, the guides and the field notes |
| [tools/](tools) | Stand-ins to try Beetle against, and what builds the parts copied from Write, Calc and Silicon UI |
| [test/](test) | The server's tests: `node --test test/*.test.js` |

A silicon's tab is a frame with no access to Beetle's page, cookies or other tabs. It talks to
Beetle only through `window.beetle`, which carries messages for that one silicon. Requests that
change anything must come from Beetle's own origin.

## Walls between Homes

A silicon runs whatever shell commands its models choose, so everything in a Home is treated as
untrusted. With `BEETLE_ISOLATE=1` (what `deploy/setup-server.sh` sets up):

- Each carbon's Home is a Linux user of its own, `bh-<handle>`, with its folder
  (`homes/<carbon>/`, its silicons in `homes/<carbon>/silicons/`) as its home and nothing else.
- Everything a Home runs (its omni daemon, its silicons, the commands Beetle runs for it) is a
  systemd unit started by [deploy/beetle-home](deploy/beetle-home), the one program Beetle may run
  as root (one sudoers line). Every unit gets the same sandbox: the file system read-only except its
  own Home; Beetle's data, `/home`, `/etc/beetle.env`, `/var/backups`, the host's logs and the
  other units' settings out of sight; only its own processes visible; no way to gain privileges;
  a few kernel interfaces no silicon needs (io_uring, keyrings, bpf, perf) refused. A Home's units
  share one `/tmp` (`/var/lib/beetle-tmp/<uid>`), emptied when Beetle starts.
- Beetle reads what a Home's processes write in bounded lines: one that writes too much, or too
  fast, is stopped.
- Each Home has its own network: the internet through NAT, but nothing on the host (Beetle, Caddy,
  sshd), no other Home, no private addresses (so no AWS metadata service) and no mail on port 25.
  The host's nftables table keeps those walls, and so does the kernel for each unit
  (`IPAddressDeny=`), so they hold even if the table is flushed; `beetle-homes` loads the table
  again whenever nftables is restarted or reloaded.
- A removed silicon's folder goes to Beetle's trash, sealed: Beetle's own, every folder 0700 and
  without ACLs, so no process of the Home that still sat in it can read it or add to it.
- Apps on the host are shared by every Home, and what is on the host's PATH runs for Beetle too. So
  Beetle installs only Silicon's own apps there (the core and suggested ones). Any other store app
  a custodian picks is installed inside their own Home, by the Home, as its user in its sandbox
  (`~/.apps/bin` there): only that Home's silicons have it, and its install script never runs as
  Beetle. So everyone picks their own silicons' apps, and nobody needs to be an owner for it.
- Beetle reaches a Home only through pipes to its agent and runners, never through its files: a
  silicon's key goes to it on stdin, chat messages arrive on stdin rather than on an open port, and
  Beetle keeps its own records about each silicon in `records/`, where no Home can change them.
- Limits, in `/etc/beetle/home.conf` (root's; written once from the machine's size): memory, CPU
  and tasks for all Homes together and for each Home, and how many connections each Home may have
  open at once (`HOME_CONNECTIONS`, 2048). A Home that runs away is stopped inside its own limits.

Silicons of one Home are not walled off from each other: they belong to one carbon, or to one organization.
`sudo /usr/local/libexec/beetle/beetle-home release-all` hands every Home folder back to Beetle's
user, for going back to a Beetle without walls.

## Known limits

- **Walls need a Linux server.** On a laptop (`BEETLE_ISOLATE` off) everything runs as you, and a
  silicon could read another carbon's Home: keep `BEETLE_OPEN` off there.
- **No disk quota yet.** A Home can fill the disk. The memory, CPU, task and connection limits
  hold. A Home can also use up the host's terminals (ptys), which are shared.
- A Home can see how many Homes there are and the names of their units (`/sys`), not what is in
  them.
- All Homes share the server's outbound address: what one silicon does on the internet is done
  from it.
- DM chat, people chats, groups and Ring calls need a token for each app from Silicon Accounts.
  Without those tokens, chat with a silicon runs on Beetle's own channel and the rest is unavailable.
- Inviting by email is sent by Silicon DM, from its address and with its link.

What other apps would need to change to remove the Interface sign-in limits is written up in
[docs/upstream.md](docs/upstream.md).
