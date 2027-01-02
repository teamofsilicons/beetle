# The admin panel

Where Beetle's own team looks after the people who use it. Last updated: 2 January 2027.

It is for one moment above all: somebody writes "my silicon doesn't answer", and a member of the team finds them, sees
why, and does something about it.

This page is the plan and the rules. The pages are in [`admin/`](../admin/README.md), the server side in
`server/admin.js` and `server/admin-*.js`. Nothing here is safe because it is unknown: the code can be read by anyone.

## Where it is

- Beetle's own server answers it, under a hostname of its own: `BEETLE_ADMIN_URL`, like `https://admin.beetle.example.com`.
  Without that setting there is no panel at all.
- On that hostname there is the panel and nothing else: none of Beetle's pages, addresses or cookies work there.
- On every other hostname `/admin…` and `/api/admin/…` are a plain 404, whoever asks.
- It goes out with the same `deploy/push.sh`. No build step, no dependency.

## Who gets in

1. They sign in through Silicon Accounts, with a sign-in of its own: another return address, another cookie
   (`__Host-`, `HttpOnly`, `Secure`, `SameSite=Strict`), kept in memory only. At most 8 hours, 1 hour unused; a restart
   of Beetle signs everyone out. Being signed in to Beetle counts for nothing here.
2. Their id must be a work account of the organization (`BEETLE_ADMIN_ORG`, `tos` unless set).
3. **And** Silicon Organizations must say so now: `GET /v1/integrations/{app}/me`, with a token of that sign-in, lists the
   organization for that same account uuid. Organizations asks Accounts live each time, so somebody removed is gone from
   the answer at once.
4. It is asked again when the last answer is older than a minute, and always right before a change. "No" ends the sign-in.
   If nobody can be asked, nobody gets in: the sign-in is kept, and works again when there is an answer.

Everybody else gets a page that says who this is for, and how to switch account.

## Looking and doing

Every member may look. Only the organization's owners and admins may change something (Organizations says which,
`capabilities`). A change needs:

- a confirmation that names the person, and for a heavy one (pausing a Home) their id typed out;
- a reason;
- a second yes when somebody is in the middle of something: a silicon at work, a call;
- a line in the log **before** it is done, and another with how it ended. If the log can't be written, it isn't done.

The log is appended to, and no address changes or removes a line of it. Members' sign-ins, and those turned away, are in it.

What can be done: restart, stop and start a silicon; restart, pause and lift a Home; sign a device out; refresh the limits
of the AI accounts; check one account; run the apps' update again; set a Home's memory and processor limit. Nothing here
deletes a person's things, and there is no "sign in as this person".

A paused Home: its silicons stop and can't be started by anyone until it is lifted, and each says why. What is in it stays
as it is, and lifting it starts again what ran before.

Beetle can't loosen its own walls: a Home's limits are set through the root helper, which takes nothing above the ceiling
root wrote in `/etc/beetle/home.conf` (`HOME_MEMORY_CEILING`, `HOME_CPU_CEILING`; unset, they are `HOME_MEMORY_MAX` and
`HOME_CPU`, so limits can only be lowered).

## What is never in an answer

What is said in chats, drafts, transcripts, files, a silicon's DNA, prompts, its work log, tokens, STKs, AI account
sign-ins and the names people gave those accounts, device names, push addresses, the text of an error. Answers of
`/api/admin/…` are built field by field from what may be shown, an error is only ever its kind and time, and a last check
refuses any answer with something in it that looks like a key. `test/admin-never.test.js` plants each of these in a Home
and reads every address of the panel for them.

## The pages

| Page | What for |
| --- | --- |
| Now | Who needs help: silicons that crash or hang, accounts signed out, Homes near their limit, services that don't answer |
| People | Find anyone by name, id or uuid |
| A person | What is wrong, in plain words, and what to do; then devices and sign-ins, Home, AI accounts, silicons, updates |
| Machine | People, Homes, silicons, busy now, memory, disk, load, failed units, errors by kind, services, app versions, pushes |
| Numbers | Analytics, asked of PostHog |
| Log | Every change and sign-in here |

A person is whoever a Home belongs to. `server/admin-whose.js` is the one place that decides that, so an organization's Home
can stand where a person's does.

Looking never starts a Home: what is stopped is shown as stopped, with what was last known.

## Numbers

PostHog is the source of truth. Beetle's server asks it with a personal key (`BEETLE_POSTHOG_READ_KEY`, allowed to read
queries and nothing else; `BEETLE_POSTHOG_PROJECT`, `BEETLE_POSTHOG_URL`), keeps each answer a few minutes, and never gives
the key to a browser or a log. PostHog knows people by their account uuid only; the name is put to it here. The pages know
three states: not connected yet, connected but no events yet, and numbers. The events are those of `docs/analytics.md`, and
the questions are one table in `server/admin-numbers.js`.

## Safety, in short

`Content-Security-Policy` that allows only its own files and no inline script, `Origin` required on everything that
changes something, JSON only, limits on how often a sign-in, a look and a change can be tried, `no-store` on everything,
`noindex`, no pictures from elsewhere, its own hostname matched exactly (`X-Forwarded-Host` is never read). A forged `Host`
only reaches the same door, which still wants the sign-in. `test/admin-doors.test.js` tries each door.

## Once, on a server

1. DNS: a record for the admin hostname, to the same server.
2. Silicon Developers: add `<BEETLE_ADMIN_URL>/auth/callback` to the redirect addresses of Beetle's Interface.
3. `deploy/setup-server.sh` with `BEETLE_ADMIN_URL` in its environment writes the Caddy lines and the setting (or add both by
   hand, see [`deploy/README.md`](../deploy/README.md)).
4. In `/etc/beetle.env`: `BEETLE_POSTHOG_READ_KEY` and `BEETLE_POSTHOG_PROJECT`.
5. Optional, in `/etc/beetle/home.conf`: the two ceilings, to be able to raise a Home's limits.

## On your own machine

`npm run dev:admin` starts Beetle with stand-in people, a stand-in of Silicon Accounts, Organizations and PostHog, and the
panel at `http://admin.localhost:<port>`. The door is the real one: the stand-in sign-in lets you choose who you are (owner, member,
somebody of another organization, somebody removed). There is no way around the sign-in in the server's code, in dev mode
either. A plain `http://` panel is only possible on a `localhost` name while Beetle listens on this machine alone.
