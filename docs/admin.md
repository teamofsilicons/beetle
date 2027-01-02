# The admin panel

Where Beetle's own team looks after the people who use it. Last updated: 2 January 2027.

It is for one moment above all: somebody writes "my silicon doesn't answer", and a member of the team finds them, sees
why, and does something about it.

This page is the rules. The pages are in [`admin/`](../admin/README.md), the server side in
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
`capabilities`). A change is asked about again at Organizations right then. It needs:

- a confirmation that names the person, and for a heavy one (pausing a Home) their id typed out;
- a reason;
- a second yes when somebody is in the middle of something: a silicon at work, a call;
- a line in the log **before** it is done, and another with how it ended. If the log can't be written, it isn't done.

The log is appended to, and no address changes or removes a line of it. Members' sign-ins, and those turned away, are in it.
So is who opened which report.
A month of it goes after a year, as the privacy page says (`server/trust-clean.js`).

Reports, decisions and objections are read by owners, admins and whoever has the right `safety`, and by nobody else (see "Who reads them").

Besides getting in and changing something there is one right of its own, `safety`. It is for accounts named by uuid in
`BEETLE_ADMIN_SAFETY` and comes with no role, an owner's included. It opens what is about a child's safety (see "Reports, and acting on accounts").

What can be done: restart, stop and start a silicon; restart, pause and lift a Home; sign a device out; refresh the limits
of the AI accounts; check one account; run the apps' update again; set a Home's memory and processor limit; and what reports
need (below). One thing here leads to deleting: a closed account goes after 30 days, and until then it can be opened again.
There is no "sign in as this person".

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

There is one exception: what somebody reported is shown, as they sent it, on the page of that report and nowhere else. It is what
they chose to send us, and nothing around it. What looks like a key in it is replaced by "[something like a key, left out]".

## The pages

| Page | What for |
| --- | --- |
| Now | What matters now, the most urgent first (below); then who needs help: silicons that crash or hang, accounts signed out, Homes near their limit |
| People | Find anyone by name, id or uuid |
| A person | What is wrong, in plain words, and what to do; then devices and sign-ins, Home, AI accounts, silicons, updates; reports about them, and how their account stands |
| Reports | What people reported, most urgent first; what was decided; who doesn't agree; who leaves |
| One report | The steps in order, what was sent, whom it is about, what was before |
| Machine | People, Homes, silicons, busy now, memory, disk, load, failed units, errors by kind, services, app versions, pushes |
| Numbers | Analytics, asked of PostHog |
| Celebrations | What is on today and in the next 30 days, and the switches: one of them, one country, or all |
| Log | Every change, every report that was opened, and every sign-in here |

A person is whoever a Home belongs to. `server/admin-whose.js` is the one place that decides that, so an organization
(`org:acme`) stands where a person does: in the lists, with its silicons, its AI accounts, its limits, and the people of it
who are signed in. Somebody with a work account (`c:alex.acme`) has no Home of their own; their page leads to their
organization's, and says so when something is wrong there.

Looking never starts a Home: what is stopped is shown as stopped, with what was last known.

### What stands on top of Now

Only what is so: a report about a child's safety, new reports and how old the oldest is, one that is late, somebody who asks us to
look again; something of Beetle's that fails (a service, a unit, silicons that crash in three Homes or more within an hour); a limit that is nearly
reached; nobody who would hear of a report; an objection; an account that could not be deleted. A celebration that is on today stands last, with its switch
right there. Each says what it is and leads to where it is dealt with. While there is nothing, one line says that and the numbers follow.

The page renews itself every 20 seconds. What is new isn't pushed in front of somebody who is about to press something, or who is further down: then
"1 new" beside the title says so and leads there. `server/admin-news.js` decides what matters and in which order.

## Celebrations

What they are and who sees which is in [celebrations.md](celebrations.md). Here they are switched off for everybody, without a release: for when something
terrible has happened, or when one of them is a mistake.

- **A switch for each**, and for each "Only in" one country. **One for all of them**, everywhere or in one country. One for birthdays as a whole.
- **How long:** until it is over, or until somebody switches it on again. All of them together stay off until somebody does, unless chosen otherwise.
- **It counts within a minute** in every open page and app, and survives a restart. The page shows who switched what off, when, until when and why.
- It goes like every other change: only owners and admins, with a reason and a confirmation, and a line in the log. From the first page it is two presses:
  what is on today has its switch there.
- What was switched off as a whole comes back as a whole. The panel says so before.
- Whose birthday it is, or how many there are, is in no answer. Nothing of this page goes to the analytics.

## Numbers

PostHog is the source of truth. Beetle's server asks it with a personal key (`BEETLE_POSTHOG_READ_KEY`, allowed to read
queries and nothing else; `BEETLE_POSTHOG_PROJECT`, `BEETLE_POSTHOG_URL`), two questions at a time, keeps each answer 15
minutes, and never gives the key to a browser or a log. When PostHog doesn't answer, the last numbers stay, with their time. PostHog knows people by their account uuid only; the name is put to it here. The pages know
three states: not connected yet, connected but no events yet, and numbers. Who was never asked whether they may be counted is in none of them, and the page says so. The events, the words
and the questions are those of `docs/analytics.md`: `server/admin-numbers.js` holds its queries word for word, and a test
compares the two.

## Safety, in short

`Content-Security-Policy` that allows only its own files and no inline script, `Origin` required on everything that
changes something, JSON only, limits on how often a sign-in, a look and a change can be tried, `no-store` on everything,
`noindex`, no pictures from elsewhere, its own hostname matched exactly (`X-Forwarded-Host` is never read). A forged `Host`
only reaches the same door, which still wants the sign-in. `test/admin-doors.test.js` tries each door.

## Once, on a server

1. DNS: a record for the admin hostname, to the same server.
2. Silicon Developers: add `<BEETLE_ADMIN_URL>/auth/callback` to the redirect addresses of Beetle's Interface.
3. `deploy/setup-server.sh` with `BEETLE_ADMIN_URL` in its environment writes the Caddy lines and the setting, and keeps them
   when it is run again. Or add both by hand, see [`deploy/README.md`](../deploy/README.md).
4. In `/etc/beetle.env`: `BEETLE_POSTHOG_READ_KEY` and `BEETLE_POSTHOG_PROJECT`; `BEETLE_ADMIN_SAFETY` and `BEETLE_ADMIN_NOTICES`,
   uuids separated by commas.
5. Optional, in `/etc/beetle/home.conf`: the two ceilings, to be able to raise a Home's limits. An organization's Home usually
   gets more than one person's, so the ceilings should be no lower than that.

## Reports, and acting on accounts

What the rules, the clocks and the steps are stands in [trust.md](trust.md). Here is how the panel holds them.

**The queue** has the most urgent first, with the time left for the clock that runs: until somebody took a report the one for
looking at it, then the one for settling it. What is late says by how much. One report shows the steps in their order, what its
reporter sent, whom it is about, other reports about them, what was decided before, and what was done so far. A link in a report
is shown as words and can't be pressed.

**Who reads them.** They hold what people wrote to each other, so as few as possible read them: owners, admins, and whoever has the right
`safety`. Every other member sees how many wait, how many are late and since when the oldest waits, and nothing of whom they are about. The same goes
for decisions, objections and who leaves. Of an account that is paused, closed or being deleted they read one line, the same for each: "This account is
stopped. An owner or admin can tell you more." The log they read leaves out what was done about reports and accounts, and who opened a report.
`reads` in `server/admin-settings.js` decides it, and the server leaves it out of every answer; `test/admin-members.test.js` reads them all.

**A child's safety.** Only who has the right `safety` (`BEETLE_ADMIN_SAFETY`) sees such a report. Everybody else sees how many
there are, and nothing more.

- In a list even they see only its number, its clock and who is on it. It opens with a press of its own, never by a link alone.
- That it is opened is in the log first. If that can't be written, it doesn't open.
- On the page nothing can be marked, copied, dragged or printed, and it closes itself after 10 minutes without use. That is
  against accidents: nothing can stop somebody with a camera.
- The same goes for a decision that came from such a report or has the rule about children. An admin without the right doesn't see it among
  the decisions. On the person's page they see that an account or a silicon was stopped, by whom and when, as they would else
  look for a fault, and that the reason isn't shown.
- The right lets somebody read. To do something they have to be an owner or admin as well.

**What was decided about an account** is on the person's page: write to them about a rule, pause, close, stop one silicon, and
take each of it back. The words they will read begin with the form of [sensitive-words.md](sensitive-words.md) and are shown as they will see
them. They can't be sent while what happened is still missing. Pausing a **Home** stays apart and is for trouble with the
machine: it gives no reason to the person and no way to object. An organization can be paused and not closed.

**Who doesn't agree** is answered by somebody else than who decided. Beetle looks for another owner or admin in what it knows of
the organization, and if that isn't known, among those who signed in here in the last 90 days. If there is none, the page says so and
lets the one answer. While somebody waits for an answer, the decision can't just be lifted: the answer does that.

**The log** says who did which step, for whom and when. Not the kind of a report, not what was written and not why: that stays
with the report or the decision, where not everybody may read it. Opening a report twice in ten minutes is one line; the
report's own list has each time.

**Who leaves** shows what is being deleted and when, what is stuck, and what is kept for an authority. Who asked for that is
shown to who wrote it down and to who has the right `safety`. "A birth date that was a slip" lets somebody be asked again.

### Who is told of a new report

`BEETLE_ADMIN_NOTICES` names accounts by uuid. They get a notice from Beetle on every device of theirs that is signed in to Beetle with that
account, at any time of day:

- at once when it has to be looked at within two hours, else within ten minutes, several as one;
- once more when half the time for looking is gone and nobody took it, and when half the time for settling is gone;
- for an objection, once.

It says how urgent it is and until when, in the time of where they are. Not what was reported, not its kind, not about whom, and no number.
One about a child's safety goes to those of them with the right `safety`; if none of them has it, to all, so that it isn't missed.
The page Reports says who is told, and Now warns when nothing would reach anybody. A phone that is set to silent stays silent, so name two people at least.

## On your own machine

`npm run dev:admin` starts Beetle with stand-in people, a stand-in of Silicon Accounts, Organizations and PostHog, and the
panel at `http://admin.localhost:<port>`. The door is the real one: the stand-in sign-in lets you choose who you are (owner, member,
somebody of another organization, somebody removed). [`tools/dev/README.md`](../tools/dev/README.md) has what else it can pretend. There is no way around the sign-in in the server's code, in dev mode
either. A plain `http://` panel is only possible on a `localhost` name while Beetle listens on this machine alone.
