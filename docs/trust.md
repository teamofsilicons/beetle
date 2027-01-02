# Trust: children, abuse, privacy

What Beetle does so that people are safe here and their data is theirs, which rules ask for it, and what a person has to do
that no code can. For whoever works on Beetle. What people themselves read is on the site: `/terms`, `/privacy`, `/rules`,
`/child-safety`.

Nobody who wrote this is a lawyer. What a lawyer should look at is in [its own list](#what-a-lawyer-should-look-at).

- [In short](#in-short)
- [The rules that apply](#the-rules-that-apply)
- [Rules that are coming](#rules-that-are-coming)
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
- [The day Beetle charges](#the-day-beetle-charges)
- [Not verified](#not-verified)

## In short

| | |
| --- | --- |
| Who may use Beetle | People of 18 and over. Silicon Accounts asks when they were born, and Beetle itself asks whoever it doesn’t know that of, in a way that doesn’t hint at an answer |
| What is kept of the date | That they are of age, when and from where that is known, and the day and the month, to wish them a happy birthday. The year nowhere |
| Under 18 | Turned away, on that account and device. Nothing about them is kept but a mark that recognises them. Whoever has things here already gets two weeks and a copy |
| Agreeing | Terms and rules in one tick, sending things to an AI company in a tick of its own. Never joined with the analytics |
| A change in substance | Told 30 days before, agreed to when its day has come |
| Chats | Never read or scanned. A person of ours sees a message only when somebody reports it, and then what that person chose to send |
| Reports | A message, a person, a silicon, a group, an invitation. The reporter sees exactly what goes. They hear that it arrived and what came of it |
| A child’s safety | First in the queue, opened only with a right of its own, written once, never in an email, a log or PostHog |
| Acting | With a reason the person gets, and a way to object |
| Blocking | No messages, calls, invitations or group adds. Nobody is told |
| One’s data | A copy, and deleting the account, inside every app. Fourteen days to change one’s mind |
| Objecting | Somebody whose account we closed keeps their things until they have an answer |
| The company’s details | One file, `site/company.json`. A release fails while one that a page needs is empty |

The code: `server/trust*.js`, `server/reports.js`, `server/my-data.js`, `server/routes-trust.js`. Each says at its top what it
does and which files it keeps. All words an app shows are in `server/trust-words.js`.

## The rules that apply

Everything here was read on 2 January 2027. Where an official page couldn’t be opened, the source says so.

### Children

| Rule | What it asks | What Beetle does |
| --- | --- | --- |
| **US: COPPA.** [16 CFR 312.2](https://www.law.cornell.edu/cfr/text/16/312.2), [the FTC’s questions and answers](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions), amended rule, 90 FR 16977, to be followed since 22 April 2026 | A child is under 13. A service for everybody may turn them away, if it asks for the age neutrally, lets any date be entered, and keeps somebody from trying again (H.3). What it learns to be a child’s is deleted (H.4) | The date from Silicon Accounts or Beetle’s own step, the mark on account and device, deletion |
| **EU: GDPR article 8.** [Text](https://gdpr-info.eu/art-8-gdpr/) | Consent of its own from 16, or from 13 where a country says so | 18 and over, so parents’ consent is never needed |
| **India: Digital Personal Data Protection Act 2023**, sections 2(f), 9; rules of 2025. [Text on a private site](https://www.dpdpa.com); the ministry’s own page refused to open | A child is **under 18**. Provable consent of a parent, no tracking, no advertising aimed at children. Applies from **13 May 2027** | 18 and over. This alone is a good reason for the limit |
| **UK: Online Safety Act and the Children’s Code.** [Ofcom on age checks](https://www.ofcom.org.uk/online-safety/protecting-children/age-assurance), updated 10 December 2026 | A date somebody types isn’t "highly effective age assurance". A service has to write down whether children are likely to use it | The step is right, but not proof in Ofcom’s eyes. The assessment is a person’s: [below](#what-only-the-company-can-do) |
| **California: AB 1043**, Civil Code 1798.500 and on, in force since 1 January 2027, and widened by AB 1856 | An app asks the phone’s system or its store for an age signal when it is downloaded and opened. Apps from before have until 1 July 2027. What the signal says counts as known | `POST /api/trust/age {signal}` takes it, also after the step was passed. The apps ask the system |
| **Google Play: Child Safety Standards.** [Policy](https://support.google.com/googleplay/android-developer/answer/14747720) | For social apps: public standards against abuse of children, a way to report inside the app, acting on it, a named contact | `/child-safety`, reports, `safety` in `site/company.json` |
| **The AI companies people connect.** [Anthropic](https://www.anthropic.com/legal/consumer-terms): 18 and over, and people have to know they talk to an AI. OpenAI: 13, with a parent’s permission under 18. Google: the country’s age for an account | Whoever connects an account needs to be allowed to have it | 18 and over covers all three |

**18 and over holds.** It is the limit in India, the limit of the most careful AI company, and it makes every rule about parents’
consent fall away. What it doesn’t do: a typed date isn’t proof for Ofcom, and people of 16 or 17 who work somewhere that
uses Beetle are left out.

**Abuse of children.** In the US a company reports what it knows of to NCMEC as soon as it can
([18 U.S.C. 2258A](https://www.law.cornell.edu/uscode/text/18/2258A)), keeps the contents for a year, and has no duty to search
private chats. In India whoever knows of it, or fears that it is about to happen, has to tell the
police ([POCSO Act, section 19](https://www.advocatekhoj.com/library/bareacts/childrenprotection/19.php); not telling is an offence, section 21). In the UK a service reports to the National Crime Agency. What a person does is under
[When a child is in danger](#when-a-child-is-in-danger).

### Abuse

| Rule | What it asks | What Beetle does |
| --- | --- | --- |
| **Apple, [guidelines](https://developer.apple.com/app-store/review/guidelines/) 1.2**, updated 16 October 2026 | For people’s own content: a filter, a report with an answer in time, blocking, a published contact | Report, block, the contact on `/rules`. What silicons may make is limited by the AI companies and by what they are told (`SILICON` in `trust-words.js`) |
| **Google Play: [people’s content](https://support.google.com/googleplay/android-developer/answer/9876937), [AI-made content](https://support.google.com/googleplay/android-developer/answer/14094294)** | Terms accepted before somebody writes. What is forbidden, defined. Report and block in the app; what an AI said can be reported without leaving the app | The terms step, `/rules`, Report on every message of a silicon |
| **EU: Digital Services Act**, for every hosting service, however small: articles 11 to 14 and 16 to 18 ([EUR-Lex](https://eur-lex.europa.eu/eli/reg/2022/2065/oj)) | A contact for authorities and for people, a representative in the EU, clear terms, notices that are answered, reasons for every decision, and telling the police when somebody’s life is in danger. Small companies are free of articles 15, 19 to 28 | Reports and acts are built on 16 and 17. Six months to object, as article 20 has it for big ones |
| **India: IT Rules 2021**, rule 3(3), as changed on 10 February 2026 | Pictures, sound and video made with AI that look or sound real are labelled, and the label isn’t taken off. Text isn’t meant | `/rules#ai` asks it of people. What an AI company writes into a file stays in it: Beetle hands files on as they are |
| **India: IT Rules 2021**, rule 3, [as changed on 10 February 2026](https://gazettetracker.com/g/CG-DL-E-10022026-269993) | Rules, privacy policy and agreement published, and people **reminded every three months**. A grievance officer with a name; a complaint confirmed within 24 hours and settled in 7 days, some in 36 hours, intimate pictures and impersonation in **2 hours**. What a court or the government orders, in 3 hours. What was removed and who was registered is kept for 180 days | `REMIND`, the clocks in the queue, `grievance` in `site/company.json`, `gone/` |
| **US: TAKE IT DOWN Act**, 47 U.S.C. 223a, for services since 19 May 2026 | Intimate pictures without consent are gone within 48 hours | Two hours, as in India |
| **US: DMCA**, 17 U.S.C. 512 | A named agent for copyright on the site and at the Copyright Office; who breaks it again and again is shut out | A report of its own kind that asks what the law asks. The agent is still to be registered |

### Privacy

| Rule | What it asks | What Beetle does |
| --- | --- | --- |
| **GDPR and UK GDPR**, [articles](https://gdpr-info.eu) 5, 6, 7, 12 to 22, 27, 30, 32 to 34 | Say what is collected, why, on what ground, for how long and who gets it. A copy, correction, deletion, objection, within a month. A representative in the EU and one in the UK. A leak told within 72 hours | `/privacy`, `/api/my-data`, [If data gets out](#if-data-gets-out) |
| **ePrivacy, article 5(3)**; in the UK PECR | Nothing is stored or read on a device that isn’t needed, without a yes. A number of the device counts too, also as a hash: [EDPB, guidelines 2/2023](https://www.edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-22023-technical-scope-art-53-eprivacy-directive_en), 39 and 61 to 63 | One cookie to stay signed in. The mark that keeps a device from being listed twice: [For the stores](#for-the-stores). The analytics’ asking: [analytics.md](analytics.md) |
| **India: the 2023 act**, sections 4 to 14, from 13 May 2027 | **Only consent or a short list of uses**, there is no "legitimate interest". A notice of its own, taking back as easy as giving, a complaint answered within 90 days | See below |
| **California** | Say what is collected. The larger duties start at sizes Beetle doesn’t have | `/privacy` |
| **Apple 5.1.1** and [deleting an account](https://developer.apple.com/support/offering-account-deletion-in-your-app/) | A privacy policy in the app and the store; deletion inside the app, without needless hurdles | Settings → Your data |
| **Apple 5.1.2(i)** | Say clearly when personal data goes to other companies, AI ones too, and **get explicit permission first** | The second tick of the terms step. It stays one of its own |
| **Google Play: [deleting an account](https://support.google.com/googleplay/android-developer/answer/13327111)** | In the app and by a link on the web; say what stays and how long | The same, and `/delete-account` |
| **India: CERT-In, directions of 28 April 2022** | Certain incidents, a leak among them, reported **within 6 hours**. Logs kept for 180 days | [If data gets out](#if-data-gets-out) |

**India and the analytics.** The act knows no ground that product analytics could stand on but consent, and it applies to an
Indian company directly. It does so from 13 May 2027; Beetle asks first in India from the start, so that nobody has to be asked
twice: `BEETLE_ASK_FIRST=EEA,GB,CH,IN` is the default.

### AI

| Rule | What it asks | What Beetle does |
| --- | --- | --- |
| **EU AI Act, article 50**, in force since 2 August 2026, and the Commission’s guidelines of 20 July 2026 | People know that they talk to an AI, at the latest at the first contact. Terms alone aren’t enough. Whoever offers the app under its own name has the duty, outside the EU as well. An agent says that it is an AI, and for whom, wherever it may meet a person | [How a chat begins](#that-it-is-an-ai), and what every silicon is told |
| **The same, paragraph 2**, for systems from before August 2026 since 2 December 2026 | Who offers a system that makes text, pictures, sound or video marks what it makes so that a machine can tell | Each message of a silicon says in its data that a silicon wrote it. Files keep the marks of the AI company that made them. Whether more is asked of Beetle is a lawyer’s question |
| **California: SB 243**, Business and Professions Code 22601 and on | For AI companions: say that it is an AI, have and publish a way of dealing with somebody who may hurt themself | The same, the line on self-harm in `SILICON`, and `/rules#ai`. Whether Beetle is such a service is a lawyer’s question |

#### That it is an AI

A chat with a silicon begins with who it is and what: “Nova is a silicon: an AI with a memory and work of its own. Ask it something, or
give it something to do. It can make mistakes.” Everybody sees it, whoever made the silicon too, before the first message is written. It
stays at the start of the chat, over the first message. There is no mark beside its name anywhere (decided on 2 January 2027).

The page of an invitation says the same before somebody accepts. In a group, in a call and where no app of ours is, the silicon says it
itself: every silicon is told to say that it is an AI, and for whom it acts, when it writes to or calls somebody for the first time.

The Commission’s guidelines ask for one clear notice before or at the first contact (40), and that an agent says what it is and for whom it
acts when somebody meets it elsewhere (31). Whether a silicon’s own word is enough in groups and calls is a lawyer’s question.

### How Google does it

Taken as the model, in our own words: a privacy policy in the order what, why, your controls, sharing, safety, exporting and
deleting, keeping; an archive of earlier versions; four ways of keeping (until you delete it, for a set time, while the
account is here, longer for a named reason); deletion at once from view and then from the copies; suspension with a notice and
an appeal; for somebody too young fourteen days before the account goes.

## Rules that are coming

Everything here with a date in the future, and what was done about it. What Beetle can do is done now, so that nobody has to
remember it. Looked up on 2 January 2027, mostly in what law firms and the press wrote about it, not in the laws themselves.

| From | Rule | What it changes | Done, or who does what by when |
| --- | --- | --- | --- |
| January 2027 on, country by country | **Android: developer verification.** [Google](https://developer.android.com/developer-verification), [questions](https://developer.android.com/developer-verification/guides/faq) | An app from somebody who isn’t registered can only be installed or updated with extra steps and a day’s wait. Beetle’s Android app comes from our own site, so this is for it | **The company registers** as an organization in the Android Developer Console: a D-U-N-S number (up to 28 days to get), 25 dollars, the app’s package name and its signing key. **Now** |
| 6 May 2027 Utah, 1 July 2027 Louisiana and California for apps from before; Texas and Alabama already or during the year | **Age signals** of the phone’s system or its store. [Overview](https://guptadeepak.com/app-store-age-laws-2027/) | An app asks for the signal and heeds it | The server takes it: **done**. The iPhone and Android apps ask for it: [what the apps show](#what-the-apps-show), 9. With their next release, at the latest in April |
| 13 May 2027 | **India’s act and its rules** (3, 5 to 16, 22, 23). [Dates](https://dpdpactindia.in/blog/dpdp-time-limits/) | Consent for the analytics | **Done**: asked first in India from the start |
| | | A notice that stands by itself, before somebody says yes | **Done**: the birth date step says what for, the terms step leads to `/privacy`, the analytics card to its own part of it |
| | | The notice and the question also in the 22 languages of the constitution’s Eighth Schedule, if somebody wants | **The company** decides which, and has them translated, by 1 May. The pages can hold them, the steps take their words from one file |
| | | The right to name somebody who acts for one after one’s death or when one can’t | **Done** by letter: `/privacy` says how. It is rare, and a person should look at it |
| | | A complaint answered within 90 days | **Done**: we promise a month |
| | | Logs that show who got at data, for a year (rule 6) | **Done**: the server’s own log, the admin panel’s and what silicons asked of a computer are kept for a year |
| | | A leak is told to the Board and to everybody affected | **Done**: [If data gets out](#if-data-gets-out) |
| | | Personal data, traffic data and logs kept for **at least a year**, also after somebody deleted their account, for what the state may ask (rule 8(3)). Who reads it how broadly [differs](https://dpdprules.org/blog/dpdp-retention-rule-8-explained) | **Not built.** It contradicts what we promise and what Europe asks for: gone after two weeks. **A lawyer** says by 1 April what it means for us, because the privacy page has to change 30 days before. In the code it is `GONE` and `DAYS` in `trust-leave.js` |
| 26 May 2027 | **UK: 16 for social media.** [techUK](https://www.techuk.org/insights/policy-views/under-16-social-media-regulations-what-members-need-to-know) | Services with an endless feed or the like keep everybody under 16 out, with more than a typed date | Nothing: what is mainly for messages and calls is left out, and Beetle is for 18 and over. **Whoever writes the UK’s assessment** says so in it |
| No day yet | **UK: AI chatbots** under the Online Safety Act | A proposal. Illegal content that an AI makes would count as a service’s own | Somebody looks again in spring |
| 1 July 2027 | **California: SB 243**, a yearly report to the Office of Suicide Prevention. [Skadden](https://www.skadden.com/insights/publications/2025/10/new-california-companion-chatbot-law) | How often people were pointed to help, and how that is done | Only if Beetle is a "companion chatbot". What is done is on `/rules#danger`. We don’t read chats, so there is no number. **A lawyer**, by 1 June |
| 1 July 2027 | **California: SB 1119**, and AB 2246 and AB 1709 since January. [Fenwick](https://www.fenwick.com/insights/publications/california-enacts-comprehensive-child-safety-laws-targeting-ai-chatbots) | Duties of chatbots and services that let children in, or that children are likely to use | Nothing while Beetle is for 18 and over and keeps to it |
| December 2027 | **EU AI Act: uses of high risk**, such as choosing who is hired or gets a loan. [Overview](https://usercentrics.com/knowledge-hub/eu-ai-act-high-risk-delay-article-50-transparency-consent/) | Heavy duties for who offers or uses AI for that | `/rules#ai` forbids letting a silicon alone decide such things about somebody |

## What only the company can do

Nothing of this is done by code, and nothing was sent to anybody.

1. **Representatives** in the EU (GDPR article 27, DSA article 13) and the UK. Firms do it for a yearly fee. Their names go
   into `eu_representative` and `uk_representative` in `site/company.json`.
2. **The telephone number** in `site/company.json` is answered by somebody who knows what to do with a call about a report or about data. It is on
   the public pages since 2 January 2027.
3. **A copyright agent**, registered at the US Copyright Office: 6 dollars, again every three years. Then `copyright_agent`.
4. **NCMEC**: register for the CyberTipline, or find out how a company outside the US reports. The UK’s National Crime Agency
   has a portal of its own.
5. **CERT-In**: name a person they can reach at any hour.
6. **The UK’s assessments**, written down and signed by a named person: illegal content, whether children are likely to use
   Beetle, and then the children’s one. Ofcom’s website leads through each.
7. **Who holds the right `safety`**: `BEETLE_ADMIN_SAFETY`, at least two people, so that one of them is always there. From then
   on an objection can be answered by somebody else than who decided, and `OBJECT` in `trust-words.js` can say so.
8. **Somebody looks at reports every day**, and within two hours at the three most urgent kinds.
9. **Every two to three months**, a look at the rules: the reminder goes out by itself, but whether the pages are still true is
   a person’s judgement.
10. **The agreements** with each company that handles data: PostHog’s is signed. Amazon, Apple and Google have theirs in their
    terms; each has to be accepted once in the name of Silicon Research.
11. **Android’s developer verification**, and the languages of India: [Rules that are coming](#rules-that-are-coming).

## What a lawyer should look at

- The terms as a whole, above all what we are liable for, and the courts of Bengaluru for people who live elsewhere. In the EU,
  the UK and India a consumer keeps the protection of their own country; the terms say so.
- Whether the second tick (things go to an AI company) may be a condition for using Beetle. We think so: without it there is
  nothing to use.
- Whether the analytics outside Europe and India may rest on legitimate interest.
- Whether the mark of a device needs a yes in the EU and the UK. We think not: a correct list of one’s own devices is part of what somebody asks
  for, and the mark is used for nothing else.
- India’s rule 8(3), to keep data for a year also of somebody who left, and what of it is for us. Before 1 April 2027.
- Whether article 50(2) of the AI Act, marking what an AI made, asks more of Beetle than of the AI companies.
- Whether Beetle falls under the TAKE IT DOWN Act, SB 243, and which parts of the UK’s Online Safety Act.
- The other services (Accounts, DM, Ring, Briefcase and so on) are run by the same company. Whether their own policies and terms say so,
  and say the same as ours about what goes between them.
- How a company in India reports abuse of children to NCMEC, and whether telling the police in India is enough.
- Calls are recorded and written down. Some places want a yes of everybody on a call.
- Somebody turns out to be under 18, and a silicon that isn’t theirs remembers what they wrote to it. That stays with whoever runs the silicon, and
  we don’t tell them why somebody left. Whether that is enough.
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

No limit stops a report about a child’s safety or about somebody in danger, whoever sends it and however many they sent.

Others: an order of a court or the government 3 hours (India, rule 3(1)(d)), information for an authority 72 hours. Somebody’s
question about their data one month (GDPR article 12). An objection to a decision: as soon as we can, by somebody else than who
decided it, once there are two. Until it is answered nothing of a closed account is deleted, and then for a week at least.

How long things are kept is in `KEPT` of `trust-clean.js` and `DAYS` and `GONE` of `trust-leave.js`; the server’s own log in
`deploy/setup-server.sh`. The privacy page says the same numbers, and `test/trust-pages.test.js` compares them.

## The shapes

Every Beetle answers all of this: `npm run dev` (http://127.0.0.1:4747, signed in as `c:dev`) and `npm run dev:orgs`
(http://127.0.0.1:4848, several people beside each other). Everybody there has passed the steps long ago, so that nothing stands
in the way of trying the rest. Put the account of the request into a state with `POST /api/dev/trust {"to": "…"}`; sent without
`to` it lists them: `new`, `terms`, `before`, `again`, `coming`, `remind`, `birthday` (with `"day": "03-04"` for another one than
today), `away`, `away-with-things`, `paused`, `closed`, `leaving`, `settled`, `ok`. For a work account also `org-silicon` (with
`"silicon"` for a certain one) and `org-paused`. And `answered`, once they objected to one of these: with `"kept": true` our team
stays with it, without it was wrong.

**Every app sends** `Beetle-Knows: trust` with each request (beside `orgs`, divided by a comma). It says that the app can show
the steps. Somebody new has to pass them in any case; somebody from before is only stopped in an app that can show them, and in
older ones from the day in `BEETLE_TERMS_BY`.

**Words** come with every answer. An app shows these and none of its own, so that what somebody agreed to is known from the
version, and one change is made once. In a text `[terms]` is a link: its name is a key in `links`, its words the key itself
unless the app has a better one in the sentence. `{date}` and `{time}` are filled in by the app, in the person’s own language;
everything else is already filled in.

### How somebody stands

`GET /api/me` has `trust: { state, next, must }` in it, for an app that sends `Beetle-Knows: trust` and for somebody signed in.
When `must` is true, ask:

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
The feed says `{ "type": "trust" }` when any of it changed: ask again. While `must` is true the feed answers 403 as everything
else does, and so does every new connection to it: a page that shows a step asks again after what it did, and while a copy is being
made it asks `GET /api/my-data` every few seconds.

**Somebody from before** is the exception. Until the day in `BEETLE_TERMS_BY` their feed, phone, calls and notifications go on while a
step is due (`/api/feed`, `/api/phone`, `/api/calls`, `/api/notify`), in old apps and new ones: messages are announced and calls
ring, and only using Beetle waits. Not for an account that was stopped, is leaving or was turned away.

**Everything else** answers 403 while `must` is true: `agree_first` (with `details: { next, url }`), `too_young`,
`account_paused`, `account_closed`, `account_leaving`. Free in every state: `/api/trust…`, `/api/my-data…`, `/api/reports…`,
`/api/blocks…`, `/api/auth…`.

### The birth date: `next: "age"`

Most people never see this step: Silicon Accounts asks for the date as they sign up or in, and when it says that one was really
given, that decides. The step is for whose date it doesn’t know or doesn’t tell. An app works nothing out: it shows the step when
`next` says so.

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

Of the date the server keeps the day and the month, for a birthday, and nothing else.

### Turned away: `state: "away"`

```jsonc
{ "state": "away", "on": "2027-01-16T…" /* or null */, "keep": "…",              // the words differ when the date came from Silicon Accounts
  "words": { "title": "See you when you’re 18", "text": "…", "slip": "… [privacy] … c:alex …", "links": { "privacy": "mailto:…" },
             "button": "OK" } }                      // with "on" instead: "copy": "Get a copy", "out": "Sign out"
```

- `keep` comes with the step, and with `GET /api/trust` for somebody Silicon Accounts’ date turned away. An app keeps it on the device and sends it as `Beetle-Age: <keep>` from then on,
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
  "coming": { "text": "Here’s what’s different:", "after": "You don’t have to do anything today.", "button": "OK", "read": "Read all of it", "items": [ { "doc": "terms", "title": "Our terms change on 2 February 2027", "from": "2027-02-02", "changes": ["…"], "url": "/terms/2027-02-02" } ] },
  "remind": { "title": "A short reminder", "text": "…", "button": "OK", "links": { … } },      // every three months
  "news": { "reports": 1, "acts": 0 } }                                                          // settled or decided, not looked at yet
```

`coming` and `remind` are a small card, one at a time, that never stands in the way. `POST /api/trust/seen { "what": "coming" }`,
and the same with `remind`, `reports`, `acts`, once it was read.

### Paused, closed, leaving

`paused` and `closed` have `act`, the **id** of the decision (`"a_…"`), and `on`: when a pause ends by itself, or when what they have here is
deleted. The decision itself, with its reason and the field to object, is the one with that id in `GET /api/trust/acts`, below. Words:
`title, text, why, object, copy, out`. Show the decision, the field to object, a copy, signing out.

`closed` also has `waits` and `gone`. `waits: true`: they objected and have no answer yet, so nothing is deleted and `on` is null.
`gone: true`: it was deleted. Then there is no copy any more (`words.copy` is null), and they can still object.

`leaving` has `on` and `why`: `asked` (they did it themselves; `keep` takes it back), `closed`, `age` or `accounts`.

`GET /api/trust/acts` → `{ items: [Act] }`, the newest first:

```jsonc
{ "id": "a_…", "at": "…", "what": "account_paused",      // warned | account_paused | account_closed | silicon_paused | silicon_closed | link_removed
  "title": "We’ve paused your account", "text": "what it means for them now",
  "org": null,                                            // { "id": "acme", "name": "Acme" }: it is about their organization, see below
  "about": { "type": "person" | "silicon" | "link", "id": "…", "name": "…" },
  "rule": { "id": "scam", "title": "No scams, no spam", "url": "/rules#scam" }, "words": "why, in our team’s words",
  "until": null, "by": "Beetle’s team", "automatic": false, "reported": true,
  "state": "on" | "over", "over": { "at": "…", "title": "We were wrong. Your account is open again", "text": "We’re sorry.", "words": "from our team, or empty" } | null,
  "object": { "open": true, "until": "…", "text": "…", "button": "Send", "elsewhere": "…",
    "said": { "at": "…", "words": "what they wrote", "by": "who of them wrote it", "text": "Thank you. We have it, …" /* until there is an answer */,
              "answer": { "at": "…", "kept": true, "title": "We’ve looked again, and it stays as it is" /* null when we were wrong */, "words": "…" } | null } | null } }
```

`POST /api/trust/acts/:id/object { "words": "…" }` → `{ act }`, once. The feed says `{ "type": "act", "act": Act }`.

**About an organization.** A decision about one of its silicons, or about all of them, goes to its owners and admins. They find it in the
same list with `org`, each of them may object, and the others then see who did. Nobody’s own account is stopped by it.

### Reporting

`GET /api/reports/kinds` (also for who isn’t signed in) →
`{ title, text, sent: { title, text, without }, words, send, cancel, kinds: [ { id, label, about, help, asks, words? } ] }`. `words` is what
stands over the field for more. A kind with `words` of its own (today `other`) shows those instead, and then the field can’t stay empty:
Send waits until something is in it, and the server answers 400 without.
`help` is shown as soon as the kind is chosen, before anything is sent. `asks` are more fields, for copyright only:
`[ { id, label, long?, tick? } ]`.

**1. Look.** `POST /api/reports/look { "about": …, "words": true }` → what will be sent, word for word:

```jsonc
{ "look": "…",                                            // sealed: give it back as it is
  "sends": [ { "label": "The message", "value": "…", "kind": "words" }, { "label": "Written by", "value": "Bo (c:bo)", "kind": "person" }, … ],
  "can": { "without": true, "also": 10, "words": true }, "text": "This, and nothing else from your chats." }
```

Somebody who isn’t signed in adds `"kind"` as soon as they chose one: for a child’s safety and for danger no limit counts.

| `about` | |
| --- | --- |
| `{ "type": "message", "chat": "s:<handle>" or its id, "message": "dm-…", "also": ["dm-…"] }` | `also`: up to ten other messages of that chat, which the reporter picks themself |
| `{ "type": "person", "id": "c:bo" }` · `{ "type": "silicon", "id": "si:pebble" }` | |
| `{ "type": "group", "chat": "g:…" }` | |
| `{ "type": "invite", "link": "the whole link" }` | the only one that works without signing in |

"Leave the message out" looks again with `"words": false`. Everything of a message is fetched from Silicon DM by the server, so a
report shows what was really written. Errors: 404 `message_gone`, `invite_gone`.

**2. Send.** `POST /api/reports { "look": "…", "kind": "scam", "words": "…", "asks": { … } }` →
`{ report: Report, thanks: { title, text, button }, block: { id, name, label } | null, help }`. `block` is whom they may want to block now:
`label` on a button, then `PUT /api/blocks/:id`. Somebody who isn’t signed in may add `"reach": "an email"` and gets a `key`:
it is shown to them once, and `GET /api/reports/:id` with `Beetle-Report-Key: <key>` says what came of it.
Errors: 409 `look_again` (older than a day: step 1 again), 400 `asked` (`details.ask`), 429 `too_many` (the message says when it goes on, `details.again_at` too).

**3. What came of it.** `GET /api/reports` → `{ items: [Report] }`:

```jsonc
{ "id": "r_…", "no": "R-5E39G6Z", "at": "…", "kind": { "id": "scam", "label": "Scam or spam" }, "about": { "type": "person", "name": "Bo" },
  "state": "arrived" | "looking" | "done",
  "result": { "id": "paused", "at": "…", "text": "We stopped them for now.", "words": "from our team, or empty" } | null,
  "again": { "open": true, "until": "…", "text": "Do you see it differently? …", "said": null } }
```

`POST /api/reports/:id/again { "words": "…" }` → `{ report }`: somebody looks once more. The feed says `{ "type": "report", "report": Report }`.

### Blocking

`GET /api/blocks` → `{ items: [ { id, uuid, name, kind: "carbon" | "silicon", pfp, at, calls } ], words }`. In `words` is every text of
blocking: the question before it, what is said after it, the offer about guests, unblocking. `{name}` and `{silicon}` are for the app to
fill in. `PUT /api/blocks/:id` →
`{ block, still: { guests: [ { handle, name } ] } }`: silicons of theirs that were shared with the blocked person, whom blocking
doesn’t take out; offer it. `DELETE /api/blocks/:id`. `calls: false`: calls are still on their way to being blocked.
The feed says `{ "type": "blocks" }`. In the list of chats a chat with them has `blocked: true`: it shows no count, and nothing in it rings or is announced. Show it
folded, with Unblock where one writes. In a group their messages are folded to one line that opens.
Whoever is blocked gets 403 `cannot_reach` for an invitation or a new chat, and nothing says why.

### One’s data, and leaving

`GET /api/my-data` →

```jsonc
{ "title": "Your data",
  "birthday": { "day": "03-04", "title": "Your birthday: {date}", "text": "…" } | null,      // {date}: for the app, without a year
  "copy": { "state": "none" | "making" | "ready" | "failed", "at", "done", "until", "size", "file": "/api/my-data/copy/file", "parts": [ { "file", "what", "note" } ], "words": { title, text, button, making, ready, get, again, retry } },
  "leaving": { "at", "on", "why", "silicons", "keep": true } | null,
  "leave": { "days": 14, "confirm": "c:alex", "silicons": [ { "id", "name" } ],
    "orgs": [ { "org_id", "name", "logo_url", "text": "Your account in Acme stays. …", "must": null } ],
    "blocked": { "code": "offer_ownership" | "sign_in", "message", "hint", "org_id" } | null,      // something has to be settled first
    "words": { title, text, confirm, button, keep, goes_title, goes: [], stays_title, stays: [], silicons: { title, keep, delete } } } }
```

In `stays` what is before the first colon says where it stays: make it bold.

`POST /api/my-data/copy` starts one; the feed says `{ "type": "my_data" }` when it is there. Three a day, kept for seven days,
`DELETE` takes it away. `POST /api/my-data/leave { "confirm": "c:alex", "silicons": "keep" | "delete" }`, `DELETE` takes it back and answers
`said`, a line to show once.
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
6. **Rules and reports** in Settings: what one reported, what was decided about oneself or the organization one runs, links to the
   four pages, and the contact.
7. **What a silicon is**, [at the start of a chat with one](#that-it-is-an-ai): its face, its name, its line about itself when it has one, and the
   sentence. No mark "AI" beside a name.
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
| | `closesOn(account)` | the day a closed account goes; null while an objection waits for an answer |
| `trust-leave.js` | `list()` · `hold(uuid, { on, words, until, by })` | who leaves and what is stuck · nothing of theirs is deleted for now |
| `trust.js` | `believe(id or uuid)` | the birth date was a slip: they are asked again, and what was going to be deleted because of it stays. When the date came from Silicon Accounts, it has to be corrected there first, or it turns them away again at the next sign-in |
| | `rests(account)` | what an account has stopped for: `paused`, `closed`, `leaving`, or null |

`Row`: `{ id, no, kind, label, top, safety, again, look_by, settle_by, at, state, late, about, by, result, taken }`.

`whom` is a person’s account, or an organization: `{ id: "org:acme", name: "Acme" }`. Pausing or closing that one stops its silicons and
nobody’s account; its owners and admins read why.

**Not for the panel:** a birthday. `birthdayOf` is for the person themself and for celebrating it, and nobody of our team sees it there.

Pausing an account here and holding a Home (`held`) are two things: this one has a reason the person reads and can object to.
The panel should offer this one, and keep `held` for trouble with the machine.

## The hooks

Where the rest of Beetle asks. `server/trust-guard.js` has the questions and reads no other file, so any file may ask it;
`routes-trust.js` says at the start who answers.

| File | Where | What |
| --- | --- | --- |
| `server/index.js` | `handle`, after `auth.requireMember` | `trust.pass`: nobody gets past the steps, or into an account that was stopped |
| | `GET /api/me` | `trust.brief` |
| | as Beetle starts | `startTrust()`: who was here before is written down once, and the cleaning begins |
| `server/compose.js` | `beetlePrompt` | `SILICON` of `trust-words.js`, at the end of Beetle’s own rules |
| `server/supervisor.js` | `start` | `guard.mayRun`: nothing runs that our team stopped, or that belongs to an account that rests |
| `server/phone.js` | `select` · `onFeed` · `tellOf` | a blocked silicon uses no phone · nobody’s phone rings for whom they blocked · nor while their account rests |
| `server/feed.js` | `join` · `send` · `followRings` | an account that rests doesn’t join the stream of the one in use · what blocked accounts write isn’t announced where another account is in use · a call of theirs rings nowhere, also before Silicon Ring was told |
| `server/rail.js` | `view`, `unreadOf`, `countsOf` | `guard.dress`: the chats of blocked accounts are marked, quiet and not counted |
| `server/social.js` | `startChat`, `callable`, `shareLink`, `inviteCarbon`, `inviteEmail` | blocks and limits |
| `server/group-links.js`, `server/groups.js`, `server/org-links.js` | making a link, coming in by one, asking people in | the same |
| `server/routes-chat.js`, `server/routes-orgs.js` | writing, calling, inviting to an organization | the same |
| `rail.js`, `people.js`, `attention.js`, `notify.js`, `calllog.js` | `forgetAccount` | what is in memory of an account goes with it |

The analytics and the organizations have theirs in `routes-trust.js`: `people.ageIs`, `measure.welcome`, `measure.forget`,
`measure.copyFor`, and `onLeaving` before an account goes. A file that starts something new between people (a chat, a call, an
invitation, a link) asks `guard.refuse` or `guard.adding` first; one that pushes or rings asks `guard.quiet` or `guard.rests`.

## When a child is in danger

A person does this, never the code. Who has the right `safety` keeps this page at hand.

1. **Open it at once**, in the admin panel. Don’t send it to anybody, don’t download it, don’t take a picture of the screen. In
   many countries having the picture is a crime, also for who wants to help.
2. **Is a child in danger right now?** Call the police where the child is: 112 in India and the EU, 999 in the UK, 911 in the US.
   In India also Childline, 1098.
3. **Is it what was reported, or may it be?** If it plainly isn’t, settle the report, and that is all: nothing was stopped. Otherwise **stop
   it**: pause the account, with the rule `child` and plain words that don’t say what was reported. When in doubt, go on with 4 and 5.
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

Somebody got at what isn’t theirs, or it was lost or changed: a server was entered, a key leaked, one person saw another’s chats, a
laptop with access is gone. One page, for whoever notices first. The clock starts when somebody of us has good reason to believe it, not
when everything is known.

**Who leads:** whoever is named under `privacy` in `site/company.json`, until they hand it to somebody by name. One person leads, another
writes down.

**1. In the first hour**

- Write down the time, who noticed what and how. From now on everything gets a line with its time.
- Stop it: take the way in away, and nothing else. Change the keys that may be known: the AWS key, Beetle’s secret at Silicon Accounts,
  Apple’s and Google’s keys for notifications, PostHog’s, the SSH key. To end every sign-in, ask Silicon Accounts to end Beetle’s.
- Don’t delete, don’t restart more than you must, don’t clean up. Take a copy of the disk in AWS first.
- Another app of Silicon, or a company that works for us, may be where it happened: tell them, and ask in writing what they know.

**2. In the first six hours**

- Tell **CERT-In** what is known by then: incident@cert-in.org.in, or 1800-11-4949. The form is on their site. "We don’t know yet" is a
  fine answer.
- Find out: whose data, how many people, in which countries, which kinds (chats, files, where somebody is, health, sign-ins), whether it
  could be read, whether it is still going on. The server’s own log goes back a year, and so does the admin panel’s.

**3. In the first three days**

| Within | Whom | When | Rule |
| --- | --- | --- | --- |
| **6 hours** | CERT-In | a leak, a break-in, or an attack on accounts or servers | directions of 28 April 2022 |
| **72 hours** | the data protection authority of **each** EU country where people are affected: a company without an office there can’t tell just one | unless nobody is likely to come to harm. Later parts may follow | GDPR article 33 |
| **72 hours** | the ICO in the UK, ico.org.uk | the same | UK GDPR article 33 |
| **without delay** | the people it is about | when the harm may be serious | GDPR article 34 |
| **without delay**, details within 72 hours | the Data Protection Board of India, and **everybody** affected, however small the harm | from 13 May 2027 | DPDP Rules, rule 7 |
| as each asks | organizations whose people or silicons are affected; Apple and Google when it is about their sign-in or notifications; states of the US by their own rules | | |

**4. What people are told.** In Beetle and by email, in plain words, and never together with anything else:

> On {day} somebody could see {what} of yours in Beetle. We noticed on {day} and have stopped it. What it may mean for you: {…}. What we
> have done: {…}. What you can do: {…}. Questions: {name}, {address}.

No "out of an abundance of caution", no "a small number of users". What we don’t know yet, we say that we don’t know.

**5. Afterwards, within two weeks.** What happened, why it could, what was changed so that it can’t again. Every leak goes into a list, also
one that nobody had to be told of: what, when, whom we told, and why not (GDPR article 33(5)). The list is not in this repository.

**Once a year** somebody goes through this page with a made-up leak and a clock.

## For the stores

Both stores ask for more than code can answer. This is what is true of Beetle today. When the privacy page changes, these change.

**Everywhere:** privacy policy `/privacy`, terms `/terms`, deleting the account `/delete-account` (and Settings → Your data), safety of
children `/child-safety`, support and contact: `site/company.json`.

**Never "free"**, in no description, answer or note to who reviews it: Beetle is a paid service that doesn’t charge yet. Nothing is sold in the
apps today, so the questions about purchases are answered with no. What changes then: [the day Beetle charges](#the-day-beetle-charges).

### App Store: privacy

Everything is **linked to the person**, nothing is used for **tracking**, and nothing for advertising. What a phone is asked for only once
somebody lets a silicon have it is collected all the same, because it leaves the phone then.

| Apple’s kind | What it is | For |
| --- | --- | --- |
| Name, User ID, Email or text messages | the account; messages to people and silicons | App functionality |
| Photos or videos, Audio data, Other user content | what somebody sends, voice notes, calls, files, documents | App functionality |
| Precise location, Coarse location | places for reminders, "where am I", when allowed. The country, for analytics | App functionality; coarse also Analytics |
| Contacts, Health, Fitness | when allowed to a silicon | App functionality |
| Device ID | the address for notifications; the mark of a computer, iPhone or iPad, so that it isn’t listed twice | App functionality |
| Customer support | reports, and letters to us | App functionality |
| Product interaction, Other usage data | [analytics.md](analytics.md) | Analytics |
| Crash data, Performance data, Other diagnostic data | that something broke and where; how fast it is | Analytics |
| Other data | calendar and reminders, when allowed; the birthday | App functionality |

**The mark** (`machine`, one of each device and account) is made on the device and sent as a hash. On an iPhone, iPad and Mac it comes from a
random id of our own in the Keychain, and **never from a number of the device’s**: Apple’s
[developer agreement](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/), 3.3.3(B), 29 October 2026, forbids to
use "any permanent, device-based identifier, or any data derived therefrom, for purposes of uniquely identifying a device", and 3.2 asks
that of every app, also of one from our own site. On
Windows it comes from `MachineGuid` and the Windows user’s SID; Android sends none. It is no tracking in Apple’s sense: it stays with us, and only
puts a device in the place of its old entry and ends that one’s sign-in.

`PrivacyInfo.xcprivacy` has ten of these, Device ID among them, and the mark needs nothing new there. To add: `EmailsOrTextMessages`, `CoarseLocation`, `ProductInteraction`, `OtherUsageData`, `CrashData`,
`PerformanceData`, `OtherDiagnosticData`, `CustomerSupport`, `OtherDataTypes`, each `NSPrivacyCollectedDataType…` with `Linked` true and `Tracking`
false; the analytics ones with the purpose `NSPrivacyCollectedDataTypePurposeAnalytics`, and `UserID` with it as well. The widget,
share and notification parts have a file of their own where they use such a system call.

**Health** (guideline 5.1.3): only for what somebody asked a silicon, never for analytics or adverts, and the AI company is named before. Say
so in the notes for the review.

### App Store: age, and the rest

- **Age rating: 18+**, set by hand above what the questions come to. To answer: messaging and chat **yes**; people’s own content **yes**, with
  reporting, blocking and somebody who looks at it; social media **no** (no public profiles and no feed); unrestricted access to the web
  **yes** (a silicon can look things up and open pages); sharing where one is **yes**; gambling, contests, medical treatment **no**; adverts
  **no**; age assurance **yes** (the birth date, and the system’s signal); parental controls **no**.
- **Terms:** our own, `/terms`, which have what [Apple asks for](https://www.apple.com/legal/internet-services/itunes/dev/minterms/) in them.
- **Notes for the review:** an account to try, with a silicon that answers; where reporting, blocking and deleting are; that somebody under
  18 is turned away; which parts of the phone are asked for, and that each is off until somebody allows it for one silicon.
- **Digital Services Act:** Apple asks whether we are a trader. Yes, with the company’s address, telephone and email, which Apple shows in
  the EU.

### Google Play

The Android app comes from our own site today. For the day it goes into the Play Store:

- **Data safety:** the same kinds as above. "Device or other IDs": yes, the address for notifications, for the app to work. The Android app sends
  no mark: [persistent device identifiers may not be linked](https://support.google.com/googleplay/android-developer/answer/10144311) to
  other data of a person, and `ANDROID_ID` [is one of them](https://developer.android.com/identity/user-data-ids).
  "Is data encrypted on its way?" yes. "Can people ask for deletion?" yes, `/delete-account`.
  "Shared with others?" what goes to an AI company the person connected themself, at their wish, and to companies that work for us, isn’t
  "sharing" in Google’s sense; say so where there is room.
- **Target audience: 18 and over** only. Not for families.
- **Child safety standards:** `/child-safety`, and the name and address under `safety` in `site/company.json`.
- **People’s content, AI-made content:** report and block in the app, also on a message of a silicon.
- **Permissions that need a reason of their own:** where somebody is while the app is closed (reminders at a place), Health Connect, full-screen
  notices (calls), exact alarms. And installing packages: an app from the store may not update itself, so that version leaves it out.
- **Content rating:** the same answers as at Apple.

## For the release

In this order. What a person has to decide or sign is under [What only the company can do](#what-only-the-company-can-do).

**Before**

1. `site/company.json`: `node server/trust-company.js --check` says what is missing, and `deploy/push.sh` stops on it. Nothing is, since 2 January 2027.
2. The first versions of the pages are named by their day, `2027-01-02`. When Beetle goes out on another day, rename the five files to it and
   change `from` in `site/company.json`: from then on they are never changed, only followed by another.
3. **The same release** has the celebration of birthdays and its switch in Settings: the birth date step promises both.
4. The analytics’ default has India in it: `BEETLE_ASK_FIRST=EEA,GB,CH,IN`. Is the setting on the server, it has to say the same.

5. **Nothing of somebody under 18 in an organization either:** its log and activity let go of them too (`also` in `trust-leave.js`, with `why: 'age'`).
   The privacy page promises it, so it goes out with that. It is in since 2 January 2027 (`server/org-forget.js`), and `test/org-forget.test.js`
   looks through every file for what is left.
6. **A device that is gone is deleted,** and not only left out of the list: 60 days after it was last here (`phone.js`). The page says so since the
   mark came, and both go out together.
7. **Copies made by hand.** The privacy page says that copies of the server are gone after 7 days. The nightly ones go by themselves
   (`10-beetle` in the infrastructure repository). One that somebody makes before a push, as a way back, has people's records in it
   too: whoever made it deletes it within the 7 days.

**On the server**, in `/etc/beetle.env`

| Setting | |
| --- | --- |
| `BEETLE_TERMS_BY` | The day older apps stop for whoever was here before and hasn’t passed the steps. Five or six weeks after the last app is out, like `2027-03-01`. Empty: they never stop |
| `BEETLE_ADMIN_SAFETY`, `BEETLE_ADMIN_NOTICES` | The uuids of who opens reports about a child’s safety, and of who is told of a new report |
| `BEETLE_ACCOUNTS_HOOK_SECRET` | What registering the webhook answers, the whole `whsec_…` |
| `BEETLE_LIMITS` | Only to change a limit |

8. **The setup script runs again** with `deploy/push.sh`: it installs the root helper, which can now remove the Home of somebody who left, and
   keeps the server’s log for a year. Both need it.
9. With its first start Beetle writes down who was here before (`data/trust/begun.json`), and when the cleaning began
   (`data/trust/cleaning.json`): what lies in the trash by then goes 30 days later, and nothing at once.

**At Silicon Accounts**, in any order with the release

10. **The webhook:** `silicon-accounts app webhook set https://<beetle>/api/hooks/accounts`, and its secret as above. It brings `account.deleted`, and
   `account.updated` when a date of birth was corrected.
11. **The birth date**, once Silicon Accounts can do it and Silicon Interfaces knows the key `min_age`: in the sign-in settings of Beetle’s registration
   `"required_fields": ["dob"]` and `"min_age": 18`.

**What people see who are here already**

- Nobody is signed out. At the next visit, in an app that can show it: the birth date, then the terms. Messages and calls go on coming
  meanwhile.
- At their next sign-in Silicon Accounts asks for the date, if they never gave one, and for a yes to give it to Beetle. Whoever did
  Beetle’s own step before is asked again there, because Beetle didn’t keep the year.
- Somebody whose given date says that they are under 18 is signed out, and turned away.

**Afterwards, on the live server:** the five pages open signed in and out; a new account passes the steps; a report from a
made-up account arrives in the panel and its notice on the phone; a copy is made and opens; an account is deleted and taken back.

**When the Apple developer account moves to the company** (today the store names a person as the seller)

- Before: the company is enrolled, with its D-U-N-S number. Then the app is **transferred**, not made anew, so that it stays on people’s
  phones.
- To change then: the name of the seller, the address and telephone for the EU, contact for the review, the copyright line, the agreements and
  the bank details, the keys for notifications and their `BEETLE_APNS_…` settings, and the team’s number in the apps’ groups and in
  `deploy`. Sign in with Apple belongs to Silicon Accounts: its people’s ids change with the team, so that one is moved with Accounts, and
  not with Beetle.
- TestFlight’s testers don’t come along. They are asked again.
- The terms are with Silicon Research all along, and need no change.

## The day Beetle charges

Beetle is a paid service that doesn’t charge yet, and `/terms#price` says so. No text of ours calls it free, in the stores neither. This
is what has to be different on the day it does. Looked up on 2 January 2027. Nothing of it is needed before.

**To decide first**

1. **What is sold, and to whom:** a subscription or something else, for how long, in which countries. Organizations are easier: most of
   what follows protects consumers.
2. **What becomes of people who don’t say yes to the price.** The terms promise that nobody pays without a yes. So nobody is moved into
   paying: their silicons rest, nothing is deleted, and they have at least the 30 days to take a copy.
3. **Who sells:** we do, with a payment company, or a company that sells for us and takes care of the taxes. In the EU the tax of the
   buyer’s country is due [from the first sale](https://www.revenue.ie/en/vat/vat-ecommerce/non-union-scheme/index.aspx), without a lower limit for a seller from outside.
4. **On the iPhone it has to be sold through Apple too.** An app may let people use what they bought on the web only if it also
   [sells it inside the app](https://developer.apple.com/app-store/review/guidelines/) (3.1.3(b)), and outside the US it may not point to our site for paying. Free of that is only what
   we sell directly to organizations for their people (3.1.3(c)). Our Android app comes from our own site, so Google’s rule for
   [paying through Play](https://support.google.com/googleplay/android-developer/answer/9858738) is for the day it is on Google Play.

**In the terms:** a new version, `kind: substance`, put up 30 days before

| Part | What it has to say then |
| --- | --- |
| `#price` | The whole price with tax, for how long, when it is taken, that it renews by itself, and how to end it. That the AI company’s price comes on top. How a change of the price is told: 30 days before, and with a new yes. California wants 7 to 30 days ([17602(g)](https://california.public.law/codes/business_and_professions_code_section_17602)) |
| New: changing one’s mind | In the EU 14 days to withdraw, without a reason. They **can’t be excluded** for a service that adapts to whoever uses it, not even with a tick: [the EU’s Court, 9 July 2026, C-234/25](https://curia.europa.eu/site/upload/docs/application/pdf/2026-07/cp260097en.pdf). Who withdraws pays for the days used. Simplest: the same for everybody, everywhere |
| New: paying back | When, how fast, and by which way. What was bought from Apple, Apple pays back |
| `#leaving` | Deleting the account ends the paying. Not with Apple: there [the app has to say so](https://developer.apple.com/support/offering-account-deletion-in-your-app/) and lead to where one ends it. And our 14 days to take back a deletion mustn’t be mixed up with the 14 days to withdraw |
| `#stopping` | What is paid back when we pause or close an account, and when we were wrong |
| `#liability` | Who pays may ask for repair, a lower price or their money back when Beetle doesn’t do what was promised |
| `#organizations` | Who in it may buy, what counts as one person, and what happens when nobody pays: who tells its people, and how long they can take their things |
| `#changes` | When a change makes Beetle worse for somebody who pays, they may end it within 30 days and get back what is left ([EU 2019/770](https://eur-lex.europa.eu/eli/dir/2019/770/oj), article 19) |

**On the screens**

- The price and what it is for right above the button, and the button says that it costs: "Order and pay", not "Continue". No tick set beforehand,
  nothing added on the way, no "ends in 10 minutes" ([India’s rules for online shops](https://ibclaw.in/?p=60798), 4(9), and its rules on dark patterns; EU 2011/83, article 8).
- **Ending it online, as easily as it began**, and no fee for that (India, 4(8); California; UK).
- **A button "Withdraw from contract here"** for people in the EU, [since 19 June 2026](https://www.klgates.com/New-EU-Withdrawal-Button-Requirement-Practical-Implications-and-Recommendations-for-US-and-Global-Online-Sellers-7-8-2026): easy to see, without signing in, then "Confirm withdrawal", then
  an email that it arrived. It holds for sellers from outside the EU too.
- **Reminders before it renews**, and a second 14 days after a trial or at each renewal for a year or more: [UK, from January 2027](https://www.lw.com/en/insights/new-requirements-accelerated-for-uk-consumer-subscription-contracts). Once a year in
  California. In India the bank tells them [24 hours before each payment](https://rbi.org.in/Scripts/NotificationUser.aspx?Id=13374&Mode=0).
- An invoice, and a confirmation with the terms in it, by email.

**On the other pages, and in the code**

- `/privacy`: the payment company in the list of who handles data, what it gets, and its cookies. We never see a card’s number.
- `/privacy` and `/delete-account`: **invoices stay for eight years** ([India’s company law](https://www.incometaxindia.gov.in/w/section-128-81), section 128), also after somebody deleted their account. Today both
  pages say that all else goes after 14 days. `trust-leave.js`, the copy of one’s data and `trust-words.js` (`DATA.leave.stays`) too.
- Analytics: what somebody pays isn’t in docs/analytics.md and may not be counted before it is there and on the page.
- Stores: *Purchases* in Apple’s privacy answers and in `PrivacyInfo.xcprivacy`, *Financial info* at Google if it goes there. The bank and tax forms at
  Apple, for which the account has to be the company’s by then.
- The grievance officer: 48 hours to confirm a buyer’s complaint and a month to answer it. `/rules` promises it faster already: 24 hours and 7 days.

**For a lawyer, before that day:** all of this, the tax in each country, and the European rules on accessibility for what is sold online,
which nobody has looked into yet.

## Not verified

- [The day Beetle charges](#the-day-beetle-charges): the EU’s directives couldn’t be opened, so they are told from the Court’s press release and from what law firms
  write. The day the UK’s rules began, 1 January 2027, is from law firms; the government’s page says January. India’s rules for online
  shops and California’s law were read on private sites, and India’s notice of payments only as a search engine quotes it.
- The pages of the ICO and of legislation.gov.uk couldn’t be opened. What is said about the UK rests on Ofcom and gov.uk.
- The Indian act was read on a private site; the ministry’s page refused.
- Rule 11 of India’s POCSO Rules 2020, and how a company outside the US registers with NCMEC.
- Whether India brings the date of 13 May 2027 forward: a proposal for November 2026 was not in force when last seen.
- [Rules that are coming](#rules-that-are-coming) rests on what others wrote about them: law firms, trade bodies, the press. So does the
  end of the grace for article 50(2).
- CERT-In’s telephone number and the questions of the stores’ forms, which change more often than this page.
