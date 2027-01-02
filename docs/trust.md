# Trust: children, abuse, privacy

What Beetle does so that people are safe here and their data is theirs, which rules ask for it, and what a person has to do
that no code can. For whoever works on Beetle. What people themselves read is on the site: `/terms`, `/privacy`, `/rules`,
`/child-safety`.

Nobody who wrote this is a lawyer. What a lawyer should look at is in [its own list](#what-a-lawyer-should-look-at).

- [In short](#in-short)
- [The rules that apply](#the-rules-that-apply)
- [What only the company can do](#what-only-the-company-can-do)
- [What a lawyer should look at](#what-a-lawyer-should-look-at)
- [The clocks](#the-clocks)
- [The shapes](#the-shapes)
- [What the apps show](#what-the-apps-show)
- [For the admin panel](#for-the-admin-panel)
- [The hooks](#the-hooks)
- [When a child is in danger](#when-a-child-is-in-danger)
- [If data gets out](#if-data-gets-out)
- [For the stores](#for-the-stores)
- [For the release](#for-the-release)
- [Not verified](#not-verified)

## In short

| | |
| --- | --- |
| Who may use Beetle | People of 18 and over. They are asked when they were born, in a way that doesn’t hint at an answer. Only the result and the time are kept |
| Under 18 | Turned away, on that account and device. Nothing about them is kept but a mark that recognises them. Whoever has things here already gets two weeks and a copy |
| Agreeing | Terms and rules in one tick, sending things to an AI company in a tick of its own. Never joined with the analytics |
| A change in substance | Told 30 days before, agreed to when its day has come |
| Chats | Never read or scanned. A person of ours sees a message only when somebody reports it, and then what that person chose to send |
| Reports | A message, a person, a silicon, a group, an invitation. The reporter sees exactly what goes. They hear that it arrived and what came of it |
| A child’s safety | First in the queue, opened only with a right of its own, written once, never in an email, a log or PostHog |
| Acting | With a reason the person gets, and a way to object |
| Blocking | No messages, calls, invitations or group adds. Nobody is told |
| One’s data | A copy, and deleting the account, inside every app. Fourteen days to change one’s mind |
| The company’s details | One file, `site/company.json`. A release fails while one that a page needs is empty |

The code: `server/trust*.js`, `server/reports.js`, `server/my-data.js`, `server/routes-trust.js`. Each says at its top what it
does and which files it keeps. All words an app shows are in `server/trust-words.js`.

## The rules that apply

Everything here was read on 2 January 2027. Where an official page couldn’t be opened, the source says so.

### Children

| Rule | What it asks | What Beetle does |
| --- | --- | --- |
| **US: COPPA.** [16 CFR 312.2](https://www.law.cornell.edu/cfr/text/16/312.2), [the FTC’s questions and answers](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions), amended rule, 90 FR 16977, to be followed since 22 April 2026 | A child is under 13. A service for everybody may turn them away, if it asks for the age neutrally, lets any date be entered, and keeps somebody from trying again (H.3). What it learns to be a child’s is deleted (H.4) | The birth date step, the mark on account and device, deletion |
| **EU: GDPR article 8.** [Text](https://gdpr-info.eu/art-8-gdpr/) | Consent of its own from 16, or from 13 where a country says so | 18 and over, so parents’ consent is never needed |
| **India: Digital Personal Data Protection Act 2023**, sections 2(f), 9; rules of 2025. [Text on a private site](https://www.dpdpa.com); the ministry’s own page refused to open | A child is **under 18**. Provable consent of a parent, no tracking, no advertising aimed at children. Applies from **13 May 2027** | 18 and over. This alone is a good reason for the limit |
| **UK: Online Safety Act and the Children’s Code.** [Ofcom on age checks](https://www.ofcom.org.uk/online-safety/protecting-children/age-assurance), updated 10 December 2026 | A date somebody types isn’t "highly effective age assurance". A service has to write down whether children are likely to use it | The step is right, but not proof in Ofcom’s eyes. The assessment is a person’s: [below](#what-only-the-company-can-do) |
| **California: AB 1043**, Civil Code 1798.500 and on, in force since 1 January 2027 | An app asks the phone’s system or its store for an age signal when it is downloaded and opened. Apps from before have until 1 July 2027 | `POST /api/trust/age {signal}` takes it. The apps ask the system |
| **Google Play: Child Safety Standards.** [Policy](https://support.google.com/googleplay/android-developer/answer/14747720) | For social apps: public standards against abuse of children, a way to report inside the app, acting on it, a named contact | `/child-safety`, reports, `safety` in `site/company.json` |
| **The AI companies people connect.** [Anthropic](https://www.anthropic.com/legal/consumer-terms): 18 and over, and people have to know they talk to an AI. OpenAI: 13, with a parent’s permission under 18. Google: the country’s age for an account | Whoever connects an account needs to be allowed to have it | 18 and over covers all three |

**18 and over holds.** It is the limit in India, the limit of the most careful AI company, and it makes every rule about parents’
consent fall away. What it doesn’t do: a typed date isn’t proof for Ofcom, and people of 16 or 17 who work somewhere that
uses Beetle are left out.

**Abuse of children.** In the US a company reports what it knows of to NCMEC as soon as it can
([18 U.S.C. 2258A](https://www.law.cornell.edu/uscode/text/18/2258A)), keeps the contents for a year, and has no duty to search
private chats. In India whoever knows of it has to tell the police (POCSO Act, section 19; not
telling is an offence, section 21). In the UK a service reports to the National Crime Agency. What a person does is under
[When a child is in danger](#when-a-child-is-in-danger).

### Abuse

| Rule | What it asks | What Beetle does |
| --- | --- | --- |
| **Apple, [guidelines](https://developer.apple.com/app-store/review/guidelines/) 1.2**, updated 16 October 2026 | For people’s own content: a filter, a report with an answer in time, blocking, a published contact | Report, block, the contact on `/rules`. What silicons may make is limited by the AI companies and by what they are told (`SILICON` in `trust-words.js`) |
| **Google Play: [people’s content](https://support.google.com/googleplay/android-developer/answer/9876937), [AI-made content](https://support.google.com/googleplay/android-developer/answer/14094294)** | Terms accepted before somebody writes. What is forbidden, defined. Report and block in the app; what an AI said can be reported without leaving the app | The terms step, `/rules`, Report on every message of a silicon |
| **EU: Digital Services Act**, for every hosting service, however small: articles 11 to 14 and 16 to 18 ([EUR-Lex](https://eur-lex.europa.eu/eli/reg/2022/2065/oj)) | A contact for authorities and for people, a representative in the EU, clear terms, notices that are answered, reasons for every decision, and telling the police when somebody’s life is in danger. Small companies are free of articles 15, 19 to 28 | Reports and acts are built on 16 and 17. Six months to object, as article 20 has it for big ones |
| **India: IT Rules 2021**, rule 3, [as changed on 10 February 2026](https://gazettetracker.com/g/CG-DL-E-10022026-269993) | Rules, privacy policy and agreement published, and people **reminded every three months**. A grievance officer with a name; a complaint confirmed within 24 hours and settled in 7 days, some in 36 hours, intimate pictures and impersonation in **2 hours**. What a court or the government orders, in 3 hours. What was removed and who was registered is kept for 180 days | `REMIND`, the clocks in the queue, `grievance` in `site/company.json`, `gone/` |
| **US: TAKE IT DOWN Act**, 47 U.S.C. 223a, for services since 19 May 2026 | Intimate pictures without consent are gone within 48 hours | Two hours, as in India |
| **US: DMCA**, 17 U.S.C. 512 | A named agent for copyright on the site and at the Copyright Office; who breaks it again and again is shut out | A report of its own kind that asks what the law asks. The agent is still to be registered |

### Privacy

| Rule | What it asks | What Beetle does |
| --- | --- | --- |
| **GDPR and UK GDPR**, [articles](https://gdpr-info.eu) 5, 6, 7, 12 to 22, 27, 30, 32 to 34 | Say what is collected, why, on what ground, for how long and who gets it. A copy, correction, deletion, objection, within a month. A representative in the EU and one in the UK. A leak told within 72 hours | `/privacy`, `/api/my-data`, [If data gets out](#if-data-gets-out) |
| **ePrivacy, article 5(3)**; in the UK PECR | Nothing is stored on a device that isn’t needed, without a yes | One cookie to stay signed in. The analytics’ asking: [analytics.md](analytics.md) |
| **India: the 2023 act**, sections 4 to 14, from 13 May 2027 | **Only consent or a short list of uses**, there is no "legitimate interest". A notice of its own, taking back as easy as giving, a complaint answered within 90 days | See below |
| **California** | Say what is collected. The larger duties start at sizes Beetle doesn’t have | `/privacy` |
| **Apple 5.1.1** and [deleting an account](https://developer.apple.com/support/offering-account-deletion-in-your-app/) | A privacy policy in the app and the store; deletion inside the app, without needless hurdles | Settings → Your data |
| **Apple 5.1.2(i)** | Say clearly when personal data goes to other companies, AI ones too, and **get explicit permission first** | The second tick of the terms step. It stays one of its own |
| **Google Play: [deleting an account](https://support.google.com/googleplay/android-developer/answer/13327111)** | In the app and by a link on the web; say what stays and how long | The same, and `/delete-account` |
| **India: CERT-In, directions of 28 April 2022** | Certain incidents, a leak among them, reported **within 6 hours**. Logs kept for 180 days | [If data gets out](#if-data-gets-out) |

**India and the analytics.** The act knows no ground that product analytics could stand on but consent, and it applies to an
Indian company directly. So India belongs on the ask-first list (`BEETLE_ASK_FIRST=EEA,GB,CH,IN`): **at the latest from
13 May 2027**, and better from the start. Whoever was counted without a yes would have to be asked then anyway.

### AI

| Rule | What it asks | What Beetle does |
| --- | --- | --- |
| **EU AI Act, article 50**, in force since 2 August 2026, and the Commission’s guidelines of 20 July 2026 | People know that they talk to an AI, at the latest at the first contact. Terms alone aren’t enough. Whoever offers the app under its own name has the duty, outside the EU as well. An agent says that it is an AI, and for whom, wherever it may meet a person | "AI" beside a silicon’s name in chats and calls; what every silicon is told |
| **California: SB 243**, Business and Professions Code 22601 and on | For AI companions: say that it is an AI, have and publish a way of dealing with somebody who may hurt themself | The same, the line on self-harm in `SILICON`, and `/rules#silicons`. Whether Beetle is such a service is a lawyer’s question |

### How Google does it

Taken as the model, in our own words: a privacy policy in the order what, why, your controls, sharing, safety, exporting and
deleting, keeping; an archive of earlier versions; four ways of keeping (until you delete it, for a set time, while the
account is here, longer for a named reason); deletion at once from view and then from the copies; suspension with a notice and
an appeal; for somebody too young fourteen days before the account goes.

## What only the company can do

Nothing of this is done by code, and nothing was sent to anybody.

1. **Representatives** in the EU (GDPR article 27, DSA article 13) and the UK. Firms do it for a yearly fee. Their names go
   into `eu_representative` and `uk_representative` in `site/company.json`.
2. **A telephone number** for `site/company.json`. Apple’s terms for apps with terms of their own ask for one.
3. **A copyright agent**, registered at the US Copyright Office: 6 dollars, again every three years. Then `copyright_agent`.
4. **NCMEC**: register for the CyberTipline, or find out how a company outside the US reports. The UK’s National Crime Agency
   has a portal of its own.
5. **CERT-In**: name a person they can reach at any hour.
6. **The UK’s assessments**, written down and signed by a named person: illegal content, whether children are likely to use
   Beetle, and then the children’s one. Ofcom’s website leads through each.
7. **Who holds the right `safety`**: `BEETLE_ADMIN_SAFETY`, at least two people, so that one of them is always there.
8. **Somebody looks at reports every day**, and within two hours at the three most urgent kinds.
9. **Every two to three months**, a look at the rules: the reminder goes out by itself, but whether the pages are still true is
   a person’s judgement.
10. **The agreements** with each company that handles data: PostHog’s is signed. Amazon, Apple and Google have theirs in their
    terms; each has to be accepted once in the name of Silicon Research.

## What a lawyer should look at

- The terms as a whole, above all what we are liable for, and the courts of Bengaluru for people who live elsewhere. In the EU,
  the UK and India a consumer keeps the protection of their own country; the terms say so.
- Whether the second tick (things go to an AI company) may be a condition for using Beetle. We think so: without it there is
  nothing to use.
- Whether the analytics outside Europe may rest on legitimate interest, and the moment to ask first in India.
- Whether Beetle falls under the TAKE IT DOWN Act, SB 243, and which parts of the UK’s Online Safety Act.
- Who decides about data in the other apps of Silicon (Accounts, DM, Ring, Briefcase and so on), and whether their policies
  name the same company as ours.
- How a company in India reports abuse of children to NCMEC, and whether telling the police in India is enough.
- Calls are recorded and written down. Some places want a yes of everybody on a call.
- Organizations: the agreement in which a company orders us to handle its people’s data (GDPR article 28). There is none yet.

## The clocks

The shortest time any of the rules asks for, so that nobody has to think about countries. In `KINDS` of `trust-words.js`.

| Kind | Looked at within | Decided within | From |
| --- | --- | --- | --- |
| A child’s safety | 2 hours | 24 hours | as soon as possible in the US and India |
| Somebody is in danger | 2 hours | 24 hours | DSA article 18 |
| Intimate pictures | 2 hours | 2 hours | India, rule 3(2)(b) |
| Impersonation | 2 hours | 2 hours | the same |
| Hate, violence, private details | 24 hours | 36 hours | India, rule 3(2)(a) |
| Scam, copyright, something else | 24 hours | 7 days | India, rule 3(2)(a) |

Others: an order of a court or the government 3 hours (India, rule 3(1)(d)), information for an authority 72 hours. Somebody’s
question about their data one month (GDPR article 12). An objection to a decision: as soon as we can, by somebody else than who
decided it.

## The shapes

`npm run dev:trust` runs a Beetle that answers all of this, at http://127.0.0.1:4747, signed in as `c:dev`. Put the account
into a state with `POST /api/dev/trust {"to": "…"}`; sent without `to` it lists them: `new`, `terms`, `before`, `again`,
`coming`, `remind`, `away`, `away-with-things`, `paused`, `closed`, `leaving`, `settled`, `ok`.

**Every app sends** `Beetle-Knows: trust` with each request (beside `orgs`, divided by a comma). It says that the app can show
the steps. Somebody new has to pass them in any case; somebody from before is only stopped in an app that can show them, and in
older ones from the day in `BEETLE_TERMS_BY`.

**Words** come with every answer. An app shows these and none of its own, so that what somebody agreed to is known from the
version, and one change is made once. In a text `[terms]` is a link: its name is a key in `links`, its words the key itself
unless the app has a better one in the sentence. `{date}` and `{time}` are filled in by the app, in the person’s own language;
everything else is already filled in.

### How somebody stands

`GET /api/me` has `trust: { state, next, must }` in it, or `null` for nobody. When `must` is true, ask:

`GET /api/trust` →

```jsonc
{ "state": "ok",          // ok | away | paused | closed | leaving
  "next": "age",          // age | terms | null: the step to show. Only with "ok"
  "must": true,           // nothing else works until then
  "by": null,             // for somebody from before: the day from which older apps stop as well
  "contact": { "privacy": "…", "abuse": "…", "safety": "…", "grievance": "…" },      // addresses for emails
  "words": { … } }        // for the state or the step, see below
```

Draw the `state` if it isn’t `ok`, else the step in `next`, else Beetle, with `coming`, `remind` and `news` where they are due.
The feed says `{ "type": "trust" }` when any of it changed: ask again.

**Everything else** answers 403 while `must` is true: `agree_first` (with `details: { next, url }`), `too_young`,
`account_paused`, `account_closed`, `account_leaving`. Free in every state: `/api/trust…`, `/api/my-data…`, `/api/reports…`,
`/api/blocks…`, `/api/auth…`.

### The birth date: `next: "age"`

```jsonc
"words": { "title": "When were you born?", "text": "…",
  "why": { "link": "Why do you ask?", "text": "…" },                 // opens on the same screen
  "fields": { "day": "Day", "month": "Month", "year": "Year" },     // the month by its name; no order is forced, no year is chosen
  "says": { "day": "Day you were born", … },                         // for a screen reader
  "button": "Continue", "missing": "…", "wrong": "…", "tries": "… {time}.",
  "confirm": { "title": "Born on {date}?", "text": "…", "no": "Change it", "yes": "Yes, that’s right" } }
```

After the button everybody sees `confirm`, whatever they gave, then:

`POST /api/trust/age { "birth": "1990-03-04" }` → the state again: `next: "terms"`, or `state: "away"`.
Errors: 400 `bad_date` (not a day somebody can be born on: `wrong`), 429 `too_many` with `details.again_at` (`tries`).

The same address takes the age signal of a phone’s system or store: `{ "signal": "adult" | "minor", "from": "app_store" | "google_play" }`.
Somebody who shares theirs isn’t asked for a date. An app sends it only when the person allowed the system to share it.

**An app sends nothing else about this step**, neither the date nor the result, to anybody: no analytics, no log, no draft.

### Turned away: `state: "away"`

```jsonc
{ "state": "away", "on": "2027-01-16T…" /* or null */, "keep": "…",
  "words": { "title": "See you when you’re 18", "text": "…", "slip": "… [privacy] … c:alex …", "links": { "privacy": "mailto:…" },
             "button": "OK" } }                      // with "on" instead: "copy": "Get a copy", "out": "Sign out"
```

- `keep` comes once, as the answer to the step. An app keeps it on the device and sends it as `Beetle-Age: <keep>` from then on,
  whoever signs in, also after signing out. A browser has it as a cookie. Somebody who passed already isn’t bothered by it.
- With `on` there are things of theirs here, which go on that day. They stay signed in so that they can get a copy, and see this
  page **every time they come back**. Without `on` they are signed out.

### The terms: `next: "terms"`

```jsonc
{ "version": "2027-01-02",
  "words": { "title": "Before you begin", "text": "…",
    "changes": [],                                   // what is different, when they agreed to an earlier version
    "ticks": [ { "id": "terms", "text": "I agree to the [terms] and the [rules]." },
               { "id": "ai", "text": "…", "small": "…" } ],      // only those that are still open. All of them start empty
    "more": "… [privacy] …", "button": "Continue", "open": "Please tick what’s still open. …",
    "data": "I’d rather not: get a copy or delete my account",   // opens Your data
    "out": "Sign out", "links": { "terms": "/terms", "rules": "/rules", "privacy": "/privacy" } } }
```

`POST /api/trust/agree { "version": "2027-01-02", "ticks": ["terms", "ai"] }` → the state. Kept: which version, when, on which
kind of device. Errors: 400 `not_ticked` (`details.ticks`: which; show `open`), 409 `newer_terms` (ask for the state again),
409 `age_first`. Links open inside the app, in front of the step.

A **work account** of somebody who passed both steps on their own account, signed in on the same device, isn’t asked again.

### While they use Beetle

```jsonc
{ "state": "ok", "next": null, "version": "2027-01-02", "agreed": "2027-01-02T…",
  "coming": { "button": "OK", "read": "Read it", "items": [ { "doc": "terms", "title": "Our terms change on 2 February 2027", "from": "2027-02-02", "changes": ["…"], "url": "/terms/2027-02-02" } ] },
  "remind": { "title": "A short reminder", "text": "…", "button": "OK", "links": { … } },      // every three months
  "news": { "reports": 1, "acts": 0 } }                                                          // settled or decided, not looked at yet
```

`coming` and `remind` are a small card, one at a time, that never stands in the way. `POST /api/trust/seen { "what": "coming" }`,
and the same with `remind`, `reports`, `acts`, once it was read.

### Paused, closed, leaving

`paused` and `closed` have `act` (the decision, below) and `on`: when a pause ends by itself, or when what they have here is
deleted. Words: `title, text, why, object, copy, out`. Show the decision with its reason, the field to object, a copy, signing out.
`leaving` has `on` and `why`: `asked` (they did it themselves; `keep` takes it back), `closed`, `age` or `accounts`.

`GET /api/trust/acts` → `{ items: [Act] }`, the newest first:

```jsonc
{ "id": "a_…", "at": "…", "what": "account_paused",      // warned | account_paused | account_closed | silicon_paused | silicon_closed | link_removed
  "title": "Your account is paused", "about": { "type": "person" | "silicon" | "link", "id": "…", "name": "…" },
  "rule": { "id": "scam", "title": "No scams, no spam", "url": "/rules#scam" }, "words": "why, in our team’s words",
  "until": null, "by": "Beetle’s team", "automatic": false, "reported": true,
  "state": "on" | "over", "over": { "at": "…", "words": "…" } | null,
  "object": { "open": true, "until": "…", "text": "…", "button": "Send", "elsewhere": "…", "said": { "at": "…", "words": "…", "answer": { "at": "…", "kept": true, "words": "…" } } | null } }
```

`POST /api/trust/acts/:id/object { "words": "…" }` → `{ act }`, once. The feed says `{ "type": "act", "act": Act }`.

### Reporting

`GET /api/reports/kinds` (also for who isn’t signed in) → `{ title, text, sent: { title, text, without }, kinds: [ { id, label, about, help, asks } ] }`.
`help` is shown as soon as the kind is chosen, before anything is sent. `asks` are more fields, for copyright only:
`[ { id, label, long?, tick? } ]`.

**1. Look.** `POST /api/reports/look { "about": …, "words": true }` → what will be sent, word for word:

```jsonc
{ "look": "…",                                            // sealed: give it back as it is
  "sends": [ { "label": "The message", "value": "…", "kind": "words" }, { "label": "Written by", "value": "Bo (c:bo)", "kind": "person" }, … ],
  "can": { "without": true, "also": 10, "words": true }, "text": "Nothing else from your chats." }
```

| `about` | |
| --- | --- |
| `{ "type": "message", "chat": "s:<handle>" or its id, "message": "dm-…", "also": ["dm-…"] }` | `also`: up to ten other messages of that chat, which the reporter picks themself |
| `{ "type": "person", "id": "c:bo" }` · `{ "type": "silicon", "id": "si:pebble" }` | |
| `{ "type": "group", "chat": "g:…" }` | |
| `{ "type": "invite", "link": "the whole link" }` | the only one that works without signing in |

"Leave the message out" looks again with `"words": false`. Everything of a message is fetched from Silicon DM by the server, so a
report shows what was really written. Errors: 404 `message_gone`, `invite_gone`.

**2. Send.** `POST /api/reports { "look": "…", "kind": "scam", "words": "…", "asks": { … } }` →
`{ report: Report, thanks: { title, text }, help }`. Somebody who isn’t signed in may add `"reach": "an email"` and gets a `key`:
it is shown to them once, and `GET /api/reports/:id` with `Beetle-Report-Key: <key>` says what came of it.
Errors: 409 `look_again` (older than a day: step 1 again), 400 `asked` (`details.ask`), 429 `too_many`.

**3. What came of it.** `GET /api/reports` → `{ items: [Report] }`:

```jsonc
{ "id": "r_…", "no": "R-5E39G6Z", "at": "…", "kind": { "id": "scam", "label": "Scam or spam" }, "about": { "type": "person", "name": "Bo" },
  "state": "arrived" | "looking" | "done",
  "result": { "id": "paused", "at": "…", "text": "We stopped them for now.", "words": "from our team, or empty" } | null,
  "again": { "open": true, "until": "…", "said": null } }
```

`POST /api/reports/:id/again { "words": "…" }` → `{ report }`: somebody looks once more. The feed says `{ "type": "report", "report": Report }`.

### Blocking

`GET /api/blocks` → `{ items: [ { id, uuid, name, kind: "person" | "silicon", pfp, at, calls } ] }`. `PUT /api/blocks/:id` →
`{ block, still: { guests: [ { handle, name } ] } }`: silicons of theirs that were shared with the blocked person, whom blocking
doesn’t take out; offer it. `DELETE /api/blocks/:id`. `calls: false`: calls are still on their way to being blocked.
The feed says `{ "type": "blocks" }`. In the list of chats a chat with them has `blocked: true` and is quiet: show it folded, with
Unblock where one writes. In a group their messages are folded to one line that opens.
Whoever is blocked gets 403 `cannot_reach` for an invitation or a new chat, and nothing says why.

### One’s data, and leaving

`GET /api/my-data` →

```jsonc
{ "title": "Your data",
  "copy": { "state": "none" | "making" | "ready" | "failed", "at", "done", "until", "size", "file": "/api/my-data/copy/file", "parts": [ { "file", "what", "note" } ], "words": { title, text, button, making, ready, get, again } },
  "leaving": { "at", "on", "why", "silicons", "keep": true } | null,
  "leave": { "days": 14, "confirm": "c:alex", "silicons": [ { "id", "name" } ],
    "orgs": [ { "org_id", "name", "logo_url", "text": "Your account in Acme stays. …", "must": null } ],
    "blocked": { "code": "offer_ownership" | "sign_in", "message", "hint", "org_id" } | null,      // something has to be settled first
    "words": { title, text, confirm, button, goes: [], stays: [], silicons: { title, keep, delete } } } }
```

`POST /api/my-data/copy` starts one; the feed says `{ "type": "my_data" }` when it is there. Three a day, kept for seven days,
`DELETE` takes it away. `POST /api/my-data/leave { "confirm": "c:alex", "silicons": "keep" | "delete" }`, `DELETE` takes it back.
Errors: 409 with the code of `blocked`.

## What the apps show

All four: web, Apple, Android, Windows.

1. **The steps**, before "Individual or Organization": birth date, look back, terms. Turned away. Each fills the window.
2. **Paused, closed, leaving**: the same kind of page.
3. **Report**: on a message (also of a silicon), a person’s page, a silicon’s page, a group’s page, an invitation’s page before it is
   accepted. Three screens: kind, what is sent, thanks. On a message it stands beside Delete.
4. **Block** on a person’s page, a silicon that isn’t one’s own, in the report’s thanks, and on a request to chat. **Blocked**, the list,
   in Settings.
5. **Your data** in Settings: a copy, deleting the account. Two taps from Settings, no more.
6. **Rules and reports** in Settings: what one reported, what was decided about oneself, links to the four pages, and the contact.
7. **"AI"** beside a silicon’s name in the head of a chat, in a call, on an invitation, and wherever it writes to somebody for the
   first time.
8. **The cards** for a coming change and the reminder.
9. The phones ask their system for the age signal once, before the birth date step, and use it when they get one.

No step is counted by what was answered: only that it was shown and passed, once the analytics may say anything.

## For the admin panel

Functions, not addresses: the panel has its own ([admin.md](admin.md), "Room for reports"). `who` is
`{ id, name, safety: me.rights includes "safety" }`. What is refused throws with `code: "safety_only"`.

| From | | |
| --- | --- | --- |
| `reports.js` | `queue(who, { state: "open" \| "done", before, limit })` | `{ items: [Row], more, counts: { open, late }, safety: { open, late } }`, the most urgent first. Without the right, of a child’s safety only the numbers |
| | `open(who, id)` | `{ report, steps, help, whom: { silicon, account }, others }`. That it was opened is written down |
| | `take` · `note(who, id, words)` · `call(who, id, kind)` | looks at it · a note · it is of another kind. To `child` it moves for good |
| | `passed(who, id, { to, number, at })` | a person told an authority, by hand |
| | `settle(who, id, { result, words, acts })` | `result`: `removed, warned, paused, closed, passed, nothing, not_ours` |
| | `hold(who, id, { until, words })` | an authority asked to keep it; empty words end it |
| | `about(account)` · `safetyAbout(account)` | for a person’s page; the second only a number |
| | `onNew(fn)` | `{ id, no, kind, label, top, safety, look_by, settle_by }`: for a notice. Never what it says or about whom |
| `trust-acts.js` | `act(what, { whom: { uuid, id, name }, silicon, link, rule, words, until, by, report })` | `words` go to the person. `rule`: a key of `RULES` |
| | `lift(id, { words, by })` · `answer(id, { kept, words, by })` | take back · answer an objection. By somebody else than who decided |
| | `objections()` · `about(account)` · `list({ before, limit })` · `get(id)` · `onObjection(fn)` | |
| `trust-leave.js` | `list()` · `hold(uuid, { on, words, until, by })` | who leaves and what is stuck · nothing of theirs is deleted for now |
| `trust.js` | `believe(id or uuid)` | the birth date was a slip: they are asked again |

`Row`: `{ id, no, kind, label, top, safety, again, look_by, settle_by, at, state, late, about, by, result, taken }`.

Pausing an account here and holding a Home (`held`) are two things: this one has a reason the person reads and can object to.
The panel should offer this one, and keep `held` for trouble with the machine.

## The hooks

Lines that belong in files of others. Until they are in, `tools/dev/trust-front.mjs` does the first four from outside.

| File | Where | What |
| --- | --- | --- |
| `server/index.js` | imports | `import registerTrust, { start as startTrust } from './routes-trust.js'; import * as trust from './trust.js';` |
| | beside the other `register…(on)` | `registerTrust(on);` |
| | `handle`, after `auth.requireMember` | `if (session && !route.opts.silicon && !route.opts.open && !route.opts.device) trust.pass(session, req, url.pathname);` |
| | `GET /api/me` | `trust: s ? trust.brief(s, req) : null,` |
| | `server.listen`, after `people.begin()` | `startTrust();` |
| `server/config.js` | settings | `termsBy`, `limits`, `accountsHookSecret` from `BEETLE_TERMS_BY`, `BEETLE_LIMITS`, `BEETLE_ACCOUNTS_HOOK_SECRET` |
| `server/compose.js` | `beetlePrompt` | `SILICON` of `trust-words.js`, where the other rules are |
| `server/supervisor.js` | `start`, after the line with `held` | `acts.mayRun(spec);` |
| `server/phone.js` | `select`, once the carbon is known | `blocks.refuseSilicon(spec, carbon);` |
| | `onFeed`, first line | `if (blocks.quiet(carbon, e)) return;` |
| `server/rail.js` | `view`, what it answers | `return blocks.dress(session, out);` |
| | | `export const forget = (carbon) => { files.delete(carbon); pages.delete(carbon); };` |
| `server/people.js` | | `export function forget({ uuid, id })`: takes both out of `people.json` |
| `server/attention.js`, `server/custom.js`, `server/calllog.js` | | what is in memory of an account goes (`forget`, `forgetFor`) |
| `server/social.js` | `inviteCarbon`, `inviteEmail` | `limits.take('invites', …)`, `blocks.refuse(session.account, carbon)` |
| | `shareLink`, when it makes one | `limits.take('links', …)` |
| | `startChat` | `limits.take('chats', …)`, `blocks.refuse` for one, `blocks.reachable` for a group |
| | `callable` | `blocks.reachable` |
| `server/group-links.js` | `set`, when it makes one; `join` | `limits.take('links', …)`; `blocks.refuse` against who made it |
| `server/groups.js` | `invite` | `limits.take('added', …, n)`, `blocks.reachable` |
| `server/org-links.js`, `server/routes-orgs.js` | making a link, inviting | `limits.take('links' \| 'invites', …)` |
| `server/routes-chat.js` | `POST /api/chats/:cid/chat` | `blocks.refuseChat(session, cid);` |
| | the three that start a call | `limits.take('calls', …)`, `limits.take('rung', …, n)` |
| `deploy/beetle-home`, `server/sandbox.js` | | `remove <user> <home>`: the Linux user and the folder of a Home go |
| `deploy/setup-server.sh` | the journal | kept for 180 days: `MaxRetentionSec=180day` |
| `deploy/push.sh` | before anything is sent | `node server/trust-company.js --check` |

The analytics and the organizations need none: `routes-trust.js` gives `people.ageIs`, `measure.welcome`, `measure.forget` and
`measure.copyFor` their place, and asks `onLeaving` before an account goes.

## When a child is in danger

A person does this, never the code. Who has the right `safety` keeps this page at hand.

1. **Open it at once**, in the admin panel. Don’t send it to anybody, don’t download it, don’t take a picture of the screen. In
   many countries having the picture is a crime, also for who wants to help.
2. **Is a child in danger right now?** Call the police where the child is: 112 in India and the EU, 999 in the UK, 911 in the US.
   In India also Childline, 1098.
3. **Stop it**: pause the account, with the rule `child` and plain words that don’t say what was reported.
4. **Keep it**: everything stays as it is. The report can’t be changed, and the account’s data isn’t deleted while it is paused.
   If the account is leaving, hold it.
5. **Report it**, the same day:
   - India: the Special Juvenile Police Unit or the nearest police station, or cybercrime.gov.in ("Women/Child Related Crime").
   - The US, and for material that isn’t tied to one country: NCMEC’s CyberTipline, report.cybertip.org.
   - The UK, when the person or the child is there: the National Crime Agency.
6. **Write down** to whom it went and the number they gave: "Passed on", in the report.
7. **Close the account** when the authority has no reason against it. Settle the report.
8. What was reported is kept for one year after the last of these steps, longer when an authority asks (`hold`). Then it goes.

Two people do this work, not one, and neither does it for long without a break. It is hard to see.

## If data gets out

*Written in full for the release; the times that count:*

| Within | Whom | Rule |
| --- | --- | --- |
| 6 hours | CERT-In, incident@cert-in.org.in | India, directions of 28 April 2022 |
| 72 hours | the authority in the EU and the ICO in the UK, when people may come to harm | GDPR article 33 |
| without delay | the people it is about, when the harm may be serious | GDPR article 34 |
| without delay, details within 72 hours | the Data Protection Board of India, and everybody affected | rule 7, from 13 May 2027 |

## Not verified

- The pages of the ICO and of legislation.gov.uk couldn’t be opened. What is said about the UK rests on Ofcom and gov.uk.
- The Indian act was read on a private site; the ministry’s page refused.
- Rule 11 of India’s POCSO Rules 2020, and how a company outside the US registers with NCMEC.
- Whether India brings the date of 13 May 2027 forward: a proposal for November 2026 was not in force when last seen.
