# Beetle

Beetle is a Silicon Interface for making silicons, giving them a home, and talking to them. You
sign in as a carbon, connect the AI accounts you already pay for, create a silicon (`si:pebble`),
and chat with it in its own tab.

It is a small Node server with no dependencies and a plain JavaScript front end. The Android,
iOS, macOS and Windows clients are kept in the same repository under [`apps/`](apps). Each
silicon it runs is a normal `.silicon` file run by the silicon runtime, with its models served by
omni.

## What it does

**Sign in.** A person lands on the sign-in page and signs in with Silicon Accounts.

**Set up your Home.** Every carbon gets one Home: the place all their silicons run, and where
their model accounts live. "Configure your Home" is a board. Each column is a provider (Claude,
ChatGPT and Antigravity first; any other omni plugin from "More providers"), and each card in a
column is one account of that provider. You can connect several accounts of the same provider.
A card shows the account's name (`Claude Max #1` until you rename it), how much of each limit is
left, and when it starts over. Connecting opens a short walk-through of what the provider's own
sign-in page will ask for, before sending you there. At least one account has to be connected
before you go on. The sidebar shows up to three connected accounts; it and the Home button lead
back to this page.

Home shows the latest reading while it checks active Homes every minute. Refresh asks Omni for
fresh limits and clears the model catalog cache. Ping checks a provider's sign-in and available
limits without sending a prompt. Test chat pins a temporary session to the selected account and
model. Messages count toward that account's usage. Closing the chat or leaving it idle for ten
minutes ends the session. Provider and Omni logs can remain. Activity counts successful requests,
failed attempts and reported tokens by provider over the past 24 hours, when traces are available.

On the web, open **Home → Advanced** to choose a category such as Design or Claude. Add models
from connected accounts in the order Omni should try them. Preview the order, save it for that
Home or restore the defaults. **Thinking level** and **Fast mode** apply to new Beetle chats
across that category’s fallback order where supported. **Default** keeps each route’s own
setting. You can change these options without pinning the order or disabling Omni’s updates.

**Create a silicon.** One page: its name, its id, a photo if you want one, and what it is for.
Without a photo it gets a pixel creature in colour (shuffle for another); Beetle paints it into a
picture of its own, so Silicon Accounts and every other app show the same one. A
second page shows what will be made, and Deploy does the rest: the `si:` account is created in
Silicon Accounts with you as custodian, its files are written and checked, its apps are installed
and it starts. Every silicon is made from the Classic base (three minds: `intuit` talks, `advisor`
thinks, `worker` does), the default genes, and the apps Classic uses plus Ring, Write, Present and
Briefcase. Open **Settings → General → Customize avatar** on the web, or tap the silicon’s
picture in its info screen on a phone, to shuffle and save a new pixel face.

**Reuse an existing silicon.** Open **New silicon → Advanced → Reuse an existing silicon**.
Choose a silicon you look after, check its `si:` id and review its apps. Use its saved STK
or enter the current one. If you’ve lost it, choose **Create a new STK**. Beetle asks you to
confirm before revoking all previous STKs and signing the silicon out everywhere. This takes
effect even if deployment later fails.

Beetle redeploys a silicon already in your Home in place, keeping its workspace, memories,
chats and settings. A silicon coming from elsewhere keeps its identity and access to its
Briefcase files. Files stored only on another machine stay there.

**Talk to it.** Each silicon has a tab with a chat: emoji by typing `:name` (searched by meaning,
so `:happy` finds a smile), GIFs, voice notes, files, and Shift+Enter for a new line. While the
silicon works you see what it is doing, with the detail ("Bash • npm test"). The button on the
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

**Attach a file.** On the web, drag files onto a chat in the sidebar to open it and
add them to its draft. Review the attachments before you press **Send**.
Beetle saves each file in `beetle/` in your own Briefcase. Keep that folder
private. When you send, Beetle gives the silicon or the other current chat members read access
to that file. DM carries the link and the original filename. Files with the same name stay
separate, and removing an attachment from a draft leaves your private copy in Briefcase.
Briefcase storage and upload limits apply. Beetle allows up to an hour for a transfer and
closes an upload if no data arrives for five minutes.

**Leave a draft.** The composer saves text, replies, GIFs, files and voice notes on this
device. Use Stop to keep a recording for later, Send to send it, or the trash button to
discard it. On iOS and Android, an active voice note keeps recording through screen lock.
On Android the recording notification can stop and save the note. Leaving the chat saves
the draft. On the web, keep the recording tab visible. A tone and vibration signal recording
start, stop and the end of voice note playback when your device and settings allow them.
[Silicon DM](https://docs.dm.teamofsilicons.com/reference/limits/) accepts recordings up to
48 hours. Audio can still be sent if transcription fails or exceeds its default 100 MiB limit.

With Silicon DM, drafts sync privately while you type. A **Draft** label and preview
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

**Share it.** A custodian can share a silicon with a link, by carbon id, or by email. Whoever
accepts becomes a guest: the silicon shows up in their Beetle and they can talk to it, but not
change it.

**Change it later.** A silicon's settings are for its custodian: name, photo and description,
which apps it has, which model each of its minds uses ("let your Home pick" a kind of work,
or one model of one account), and the DNA entries each mind reads. In **Settings → Models**,
override either thinking level or fast mode separately for each mind. **Home** inherits that
category’s choice and **Off** explicitly disables fast mode. Selecting a different model resets
both options. Use **Apply now** to deploy changes for new chats. Existing conversations keep
their model settings. Selected bases and genes stay fixed. The **DNA** page edits the managed
per-mind entries. The Info page shows everything it is made of, including the `.silicon` file
and its prompts, to read only. You can also pause, restart, read its logs and remove it.

**Let it change its own tab.** Every silicon gets the `beetle-interface` app. With it a silicon
can add blocks, restyle, hide parts, add scripts, or replace the whole page of its tab for its
carbon. There is no limit on what it does inside its tab, and it cannot reach outside it: the tab
is a sandboxed frame with its own origin, and the app only ever signs in as that silicon. The
silicon's guide is [apps/beetle-interface/GUIDE.md](apps/beetle-interface/GUIDE.md).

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
| `BEETLE_DEV` | off | `1`: no sign-in, this machine only |
| `BEETLE_FAKE_OMNI` | off | `1`: stand-in models |
| `BEETLE_PYTHON`, `BEETLE_INTERPRETER` | found automatically | Python and the silicon interpreter |
| `ACCOUNTS_URL`, `SILICON_APPS_URL`, `STARTER_API_URL`, `RING_URL`, `DM_URL` | the Team of Silicons services | Where those services are |
| `RING_API_URL` | `https://backend.ring.teamofsilicons.com` | Ring's API, where calls are placed |
| `BEETLE_RING_WATCH` | automatic | Beetle tells its silicons about Ring calls, voicemail and requests itself while Ring's own notices can't reach them through Ting, and stops once Ring's replacement types are listed. `0`: never, `1`: always |
| `DM_API_URL` | `https://api.dm.teamofsilicons.com/api/v1` | Silicon DM's API, where messages go |
| `BRIEFCASE_API_URL` | `https://api.briefcase.teamofsilicons.com` | Silicon Briefcase's API, where chat files go |
| `BEETLE_DEV_APP_TOKENS` | none | With `BEETLE_DEV=1` only: JSON of app tokens to test against stand-in services, such as `{"ring":"..."}` |

## Build the clients

The native clients are part of this repository. Build instructions and the generated-output
policy are in [`apps/README.md`](apps/README.md). Every pull request also builds the Android,
iOS, macOS and Windows targets in GitHub Actions without signing or publishing them.

## Signing in

Choose **Continue with Silicon Accounts** to sign in. Beetle uses the registered Interface flow
and gets a token for each app it uses on your behalf. Set `BEETLE_INTERFACE_ID` on the host and
put the registration secret in `BEETLE_INTERFACE_SECRET`. For local development, `npm run dev`
skips sign-in.

Register the Interface with the `silicon-interfaces` app (a carbon or a silicon can), with the
app IDs `silicon-account-management`, `dm`, `ring`, `silicon-stream`, `briefcase`, `write`, `calc` and
`present`, the redirect URI
`<public address>/auth/callback` and the public address as an allowed origin. `create` shows the
secret once. If you signed in before Briefcase was added, sign out and back in to attach files.

To create and manage silicons through the Interface, allow "Create and manage your Silicons"
when Silicon Accounts asks at sign-in. If you leave it off, Beetle shows a code to approve on
Silicon Accounts the first time you create or manage a silicon, once per sign-in, and goes on
from there.

## Deploy on AWS

The scripts in [deploy/](deploy) put Beetle on one Ubuntu server behind Caddy with TLS.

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

| Path | What is there |
| --- | --- |
| [server/](server) | The server. `index.js` routes, `auth.js` sign-in, `accounts.js` Silicon Accounts, `home.js` a carbon's Home, `omni.js` providers, accounts and models, `silicons.js` and `compose.js` write `.silicon` files from the base, `supervisor.js` runs silicons, `routes-chat.js`, `chats.js`, `dmchat.js`, `dm.js` and `media.js` chat over Silicon DM, `ring.js` calls, `routes-social.js` and `social.js` people, groups, sharing and invites, `custom.js` tab customizations, `catalog.js` genes and apps, `sandbox.js` how Beetle reaches into a Home, `records.js` what Beetle keeps about each Home and silicon |
| [web/](web) | The interface. `app.js` shell and sidebar, `home.js` the Home board, `create.js` making a silicon, `settings.js` its settings, `social.js` people and sharing, `tabhost.js` the frame a chat lives in, `tab/` the page inside it |
| [runner/](runner) | `beetle_runner.py` starts the silicon runtime for one silicon and reports what it does; `beetle_home.py` is a Home's agent, which does everything Beetle needs inside a Home |
| [apps/](apps) | The Android, iOS, macOS and Windows clients, plus the focused iOS feature projects |
| [apps/beetle-interface/](apps/beetle-interface) | The app silicons use to change their tab, its guide and its build script. Published on Silicon Apps as `beetle-interface`; its API is described in [web/docs/beetle-interface-api.md](web/docs/beetle-interface-api.md) |
| [bin/](bin) | Commands the server puts on the path: `beetle-interface` |
| [genes/](genes), [bases/](bases) | The genes that ship with Beetle, and the Classic base (`bases/classic/classic.silicon` and its prompts) every new silicon is made from |
| [deploy/](deploy) | The AWS scripts, and `beetle-home`, the root helper that walls Homes in |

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

Silicons of one Home are not walled off from each other: they belong to one carbon.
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
