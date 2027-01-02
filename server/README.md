# Beetle's server

Last updated: 2027-01-02

## What this is

The backend of Beetle, and today also what sends its pages. It is one Node program with no dependencies. These call it:

- the web app ([../web](../web)), and the Android, iPhone, Mac and Windows apps ([../apps](../apps))
- the silicons it runs, through their `beetle-interface` command ([../apps/beetle-interface](../apps/beetle-interface))

It also calls other services for the person signed in: Silicon Accounts, DM, Ring, Briefcase, Write, Calc, Ting and the app store.

## How it works

**A request.** `index.js` holds the table of addresses (`on('GET', '/api/…', handler)`) and is where every request arrives.

1. A file of `web/`, a photo or a download is sent as it is. A visitor who is not signed in gets the site (`site.js`).
2. Anything under `/api/` needs a sign-in: the cookie `beetle_sid`, which `auth.js` turns into a session. A silicon sends its own token instead.
3. A request that changes something must come from Beetle's own pages (its `Origin`), or it is refused.
4. The handler answers with an object, which is sent as JSON. A failure is `{ error: { code, message, hint } }`.

**A chat message.** `routes-chat.js` takes it and `dmchat.js` sends it through Silicon DM, as the person. DM tells the silicon through Ting. What the
silicon does while it answers comes from its runner on this server, and reaches open pages as a live stream (`feed.js`).

**What an open page costs.** All open pages and apps of one person share one long wait at DM (`sync`, 2 to 3 times a minute). Everything else is asked
only when something happened or somebody is there: who is typing every 2.5 seconds, in a chat with another person that somebody looked at in the
last two and a half minutes; the list, invitations, requests and contacts every 5 minutes, and when somebody comes back. An open chat nobody touches makes
about 3.5 requests a minute to DM. The page itself asks Beetle twice a minute. `test/idle.test.js` holds these limits.

**A silicon's run.** `supervisor.js` starts one runner for each silicon ([../runner](../runner)), inside its person's Home (`sandbox.js`). It talks to
the runner over stdin and stdout only, and starts it again after a crash. `omni.js` looks after the model accounts the Home thinks with.

**Starting up.** Beetle answers at once. Meanwhile it brings each silicon's file up to date, then starts those that should run (`boot` in `supervisor.js`).

| Files | What they do |
| --- | --- |
| `config.js`, `util.js`, `versions.js` | Settings, small helpers, which build this is and the newest apps |
| `auth.js`, `accounts.js`, `access.js` | Signing in, silicons' accounts, what a sign-in may use of other apps |
| `may.js`, `orgs.js`, `org-*.js`, `routes-orgs.js`, `people.js`, `renames.js` | Organizations: who may do what (`may.js`, asked by everything else), what Silicon Organizations says, links, activity, and what follows a change there. See [docs/organizations.md](../docs/organizations.md) |
| `device-accounts.js`, `notify.js` | Several accounts on one device, and how loud each one is |
| `door.js` | Whom an organization's silicon listens to on Silicon DM and Ring |
| `home.js`, `home-*.js`, `omni.js`, `minds.js`, `model-options.js` | A person's Home, their model accounts, which model does what |
| `silicons.js`, `compose.js`, `catalog.js`, `defaults.js`, `updates.js` | Making a silicon, its files, its apps, and bringing it up to date |
| `silicon-requests.js` | Silicons that silicons ask a person for: what may be asked, and that only the person's yes makes one |
| `supervisor.js`, `sandbox.js`, `records.js`, `logbook.js` | Running silicons, reaching into a Home, what Beetle keeps of them, their logs |
| `chats.js`, `dm.js`, `dmchat.js`, `media.js`, `rail.js`, `feed.js`, `social.js`, `contacts.js`, `finding.js` | Chats, files in them, the list of chats, live updates, people and groups |
| `ring.js`, `ringing.js`, `oncall.js`, `groupcalls.js`, `calllog.js`, `routes-calls.js` | Calls, and the ones a chat had |
| `phone.js`, `actions.js`, `push.js`, `apns.js`, `widgets.js`, `activity.js`, `computer.js` | People's phones and computers, and what silicons may do there |
| `custom.js`, `interface-*.js` | What silicons make of their chats |
| `celebrations.js`, `celebrations-*.js` | What is celebrated today, for whom and with which picture; birthdays; switching it off for everybody. See [docs/celebrations.md](../docs/celebrations.md) |
| `open.js`, `routes-open.js`, `briefcase.js`, `suite.js`, `suite-proxy.js`, `previews.js`, `fetchweb.js` | Opening files, documents and sheets inside Beetle |

Each file starts with a comment that says what it is for.

**The admin panel** is the files that begin with `admin`. `admin.js` is asked before anything else in `index.js`, and answers everything on the panel's own
hostname; on any other there is none of it. [../docs/admin.md](../docs/admin.md) has its rules.

| Files | What they do |
| --- | --- |
| `admin.js`, `admin-settings.js`, `admin-limits.js` | The hostname, the addresses `/api/admin/…`, how often one may ask |
| `admin-auth.js` | Its own sign-in, and asking Silicon Organizations who belongs |
| `admin-safe.js` | What may leave at all: kinds of errors without their words, references instead of ids, the last look at every answer |
| `admin-whose.js`, `admin-people.js`, `admin-machine.js`, `admin-watch.js` | Whose a Home is, how they are and what is wrong, the machine, and what has to be remembered for that |
| `admin-news.js` | What matters now, for the top of the panel's first page |
| `admin-actions.js`, `admin-log.js` | What can be changed, and the log of it |
| `admin-trust.js`, `admin-decide.js` | Reports, decisions and who leaves, as the panel shows them; what the team decides about them |
| `admin-notice.js` | Tells the team on their devices that a report waits |
| `admin-numbers.js` | The analytics, asked of PostHog |
| `admin-celebrations.js` | The switches for celebrations, and what stands behind them in the log |

## Main addresses

Beetle has no OpenAPI file. What silicons call is described in [beetle-interface-api.md](../web/docs/beetle-interface-api.md).

| Address | What it does |
| --- | --- |
| `/auth/start`, `/auth/callback`, `/auth/app` | Signing in on the web, and from the apps |
| `/api/me`, `/api/access` | Who is signed in, and which other apps they allowed |
| `/api/device/accounts`, `/api/notify` | The accounts signed in on this device, and how loud each is |
| `/api/org…`, `/api/orgs…`, `/api/org-links…` | An organization: people, teams, rights, guests, links, activity. Making one, and coming in |
| `/api/silicons…` | Make, change, start and stop silicons, and chat with them |
| `/api/silicon-requests…` | The silicons that silicons ask this person for, and the answers |
| `/api/home…`, `/api/accounts…` | The Home, its model accounts and limits |
| `/api/chats…`, `/api/rail…`, `/api/people…`, `/api/contacts…` | Chats with people and groups, and the list of chats |
| `/api/feed`, `/api/silicons/:h/events` | Live streams (server-sent events) |
| `/api/calls…` | Calls, through Ring. The calls of a chat are at `/api/chats/:cid/calls` and `/api/silicons/:h/calls` |
| `/api/phone…`, `/api/computers…` | The person's devices, and what silicons may use there |
| `/api/open…`, `/api/media` | Cards and files for the viewer |
| `/api/today`, `/api/celebrations` | What is celebrated where this person is, closing it, and their choice in Settings |
| `/api/get` | The newest version of each app, and what is new in it |
| `/api/apps` | The same with the person's own devices: which version each has, and whether a newer one waits for it |
| `/healthz`, `/health` | `ok` as plain text while Beetle runs, for anyone who asks |
| `/api/admin/…` | The admin panel, on its own hostname only |
| `/readyz` | `ok` when Beetle can also keep what it is given, else 503 |
| `/api/interface/v1/…` | For silicons only, with their own token |
| `/pfp/…` | Silicons' photos and group pictures, open to anyone |

## Run and test

From the top folder of the repository:

```bash
npm run dev
```

Opens on http://127.0.0.1:4747 with no sign-in and stand-in models.

```bash
node --test test/*.test.js
```

The tests use stand-ins for every other service ([../test/standins](../test/standins)). To run one part, name its file: `node --test test/open.test.js`.
Some need the silicon runtime on the machine (`silicon-apps install silicon --yes`).

## Settings and addresses

All settings are environment variables, read in `config.js`; [the main README](../README.md#settings) lists them. Most addresses of other services
are in `config.js` too. Briefcase's is in `briefcase.js`, Write's and Calc's in `suite.js` and omni's list of models in `omni.js`.
Beetle calls the other apps at `backend.<app>.teamofsilicons.com`; `<app>.teamofsilicons.com` is the website a person opens. Links saved before
26 December 2026 name the old addresses: `linkNow` in `../web/open/links.js` reads them as the new ones.

## Where data is kept

In files, no database: `./data`, or the folder in `BEETLE_DATA` (`/var/lib/beetle` on the server).

| Path | What |
| --- | --- |
| `homes/` | Each person's Home, with their silicons' folders. A silicon can change these |
| `records/` | Beetle's own record of each Home, silicon, phone and computer. No silicon can reach it |
| `records/admin/` | The admin panel's log, one file a month, what it remembers, and which reports the team was told of |
| `sessions.json`, `host.json`, `invites.json`, `org-links.json` | Sign-ins with their tokens, the owners, links that let people in: all secret |
| `orgs/`, `org-activity/`, `org-log/` | What an organization chose in Beetle, when it was used (90 days), and what was changed (12 months) |
| `org-copies.json`, `people.json`, `notify/` | The last answers of Silicon Organizations, whose files are whose, mutes and quiet hours |
| `chats/`, `rail/`, `reactions/`, `mutes/` | What Beetle keeps of chats. The messages themselves are Silicon DM's |
| `custom/`, `custom-groups/` | What silicons made of their chats |
| `pfp/`, `uploads/`, `media.key` | Photos, files on their way, and the key that seals links to files |
| `logs/`, `trash/` | Every line silicons logged, and removed silicons, for 30 days |
| `celebrations/` | What the team switched off (`off.json`), and what each person chose, closed or saw (`people/`) |
| `trust/` | Who passed the age step and agreed to what, reports, decisions, blocks, who is leaving, and copies of people's data: [docs/trust.md](../docs/trust.md) |

## Things that surprise people

- A restart ends every silicon's turn. They start again by themselves.
- Beetle trusts nothing inside a Home. It reads and writes there only through the Home's agent, never by opening the file itself.
- In dev mode Beetle listens on this computer only and nobody signs in.
- A new address under `/api/` needs a sign-in unless it is marked `open`. It works for the account the request names, never for another one of the device.
- Nothing decides by who owns a silicon or who its guests are: ask `may.js`. A test reads the sources for it.
- When you add or change a feature, add it to `features.js`. The website and the silicons read it from there.
