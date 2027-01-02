# What Beetle counts, and why

Last updated: 2 January 2027, list 2. All of it is built on the server, and every place that tells of something is in
([the hooks](#the-hooks)). Nothing is counted until the host has a token and the day it begins ([in which
order](#in-which-order)).

Beetle counts so that the people who make it can answer two questions. **Does talking with a silicon become a habit, and
if not, where does it stop?** And: **what do people use, what do they look for and not find, and is it fast enough?** So
all of Beetle is counted: every screen, every control, every feature, every turn of a silicon, as names and numbers.
What people write and say is not, ever.

The numbers live in PostHog. Beetle keeps no second count of its own, so there is one place to look and no two answers.

**Not in this file, on purpose:** figures, targets, guesses about what goes wrong, and ids of real accounts. The product
manager keeps those.

## The rules

1. **Chats are private.** What people or silicons write or say never goes to PostHog, in no form. Neither do names,
   emails, `c:` or `si:` ids, file names, file contents, words searched for, pictures, prompts, DNA, transcripts, links,
   keys, or anything from a phone or computer that was opened to a silicon. Nobody's birthday and no festival's name.
2. **No recording.** No session replay and no automatic capture of clicks or page text: both would pick up messages. A
   control is counted by a name from our own code, never by the words on it.
3. **Only what is on the list goes out.** The list is code ([The events](#the-events)). An event, a property or a value
   that is not on it is refused. There is no property that holds free text.
4. **A person is their account's uuid**, and nothing else. Beetle's own server puts a name to it, for Beetle's team
   alone. A visitor of the site is a random id in a cookie of ours.
5. **People are asked or told first** ([Asking](#asking)). In the EEA, the UK, Switzerland, India, and wherever the
   country is not known, nothing is counted before a yes, and a visitor gets no id. Everywhere else it begins once the
   card was shown. What happened before is not sent later. A browser that asks not to be tracked has said no on our
   site.
6. **Nobody under 18.** Nothing is sent about an account before it passed the age step.
7. **Anyone can turn it off, delete it, and get a copy**, on every platform. The answer belongs to the account and holds
   on all its devices. A no also deletes what was counted before. An organization's owner can turn it off for everyone
   in it.
8. **Nothing is sold, and there are no adverts.** Nobody is followed on other companies' sites or apps. The cookies are
   ours and no other site reads them.
9. **Counting never gets in the way.** It is never waited for. If PostHog is slow, broken or gone, nobody can tell. The
   card covers nothing and blocks nothing.
10. **One way out.** Only Beetle's server talks to PostHog. Apps and pages tell Beetle's server, which checks.
11. **No key, no counting.** Without `BEETLE_POSTHOG_TOKEN` nothing is sent, and nothing from before the day in
    `BEETLE_POSTHOG_FROM`. Dev mode never sends.

What to know about rule 4: a uuid without a name is still personal data, because Beetle can put the name to it. So the
card, the switch, the deletion and the privacy page are duties, not courtesies.

## What kind of product this is

People bring the AI account they already pay for, and Beetle gives it a home, a name and a place in their day. So Beetle
is measured like software that people keep using or stop using. It is not measured like a shop (sales) or a site with
adverts (visits). For an organization the one who decides and the ones who use it are different people, so what counts
there is how many of its people really use it, not how many were invited.

The order is always the same: first people stay, then they bring others, then it earns. A later number is only looked at
when the one before it holds. Bringing more people to something they leave is waste.

## The one number: regulars

> **Regulars** = of all accounts whose first answer from a silicon was before the last seven days began, the share that
> talked with a silicon on **three or more different days** of those seven.

- It is a share, so it does not grow just because more people come.
- It counts days, not messages. Ten messages on one day is a try. Three days in a week is a habit, and it allows for
  weekends and a day off.
- It needs the silicon to have answered. Opening Beetle is not enough, and neither is a silicon that writes first.
- It can go down, and someone has to do something when it does.
- Everybody who ever started stays in it, also those who left. That makes it slow and hard to flatter. When there are at
  least 50 new accounts a month, read it by the month people started in.

The line it is held to, and why it is there, is with the product manager. **The line is set before the numbers come
in.**

### The numbers around it

| Number | It tells |
| --- | --- |
| Activated: new accounts that talked on two different days of their first seven | Whether the first week works. It is the earliest sign of a regular. |
| Each step of the way in, and how long the first answer took | Where to look when activation is low |
| Answers that failed, by reason | Whether the heart of Beetle works: a message goes in, an answer comes back |
| Accounts that went quiet, left, or came back | Who to talk to this week |
| Organizations in use, and the share of their people who are active | Whether it spreads inside a team |

### What we don't look at

Page views, downloads, accounts made in total, silicons made in total, messages sent in total, time spent in the app, by
themselves. They only go up, or they look good when something is wrong. Long time in the app can mean a slow silicon.
All of them can be worked out from the events. None of them goes on a dashboard as a number to be proud of.

## The words, exactly

Everyone uses these words in this sense, in dashboards, in the admin panel and in talk. Changing one is a decision of
the product manager, and the change is written here with its date.

| Word | It means |
| --- | --- |
| **Account** | One account of Silicon Accounts. We count accounts, not human beings. Someone with an individual account and two work accounts is three accounts, and PostHog is never told that they belong together. |
| **Talked** | The account wrote to a silicon, or was on a call with one, and the silicon answered. Wherever they wrote from. |
| **Day** | A day in the account's own time zone |
| **Signed in** | The first sign-in of an account at this Beetle |
| **Connected** | Its first AI account was signed in. Guests and members of an organization skip this step: the Home they use is connected already. |
| **Made** | Its first silicon runs. Guests skip this one. |
| **First answer** | The first day it talked. From here on it has **started**. |
| **Activated** | It talked on two different days of the seven that began with its sign-in |
| **Active** | It talked in the last 7 days |
| **Regular** | It talked on three or more different days of the last 7 |
| **Stayed until week *n*** | It talked in the *n*th seven days after its first answer |
| **Quiet** | It started, and last talked 7 to 27 days ago |
| **Gone** | It started, and has not talked for 28 days. Nobody is gone for ever. |
| **Back** | It was gone, and talked in the last 7 days |
| **Stuck** | It signed in more than 3 days ago and has had no answer yet |

For an organization:

| Word | It means |
| --- | --- |
| **Made** | The organization exists in Beetle |
| **Joined by others** | A second account accepted |
| **Activated** | Two or more of its accounts talked in its first 28 days |
| **Active** | Two or more of its accounts talked in the last 7 days |
| **In use** | Of all its members, the share that is active. The number of members comes from Silicon Organizations, not PostHog. |
| **Quiet, gone** | As above, when none of its accounts talked |

An organization of one person is counted as an account, and not as an active organization.

Beetle's own team uses Beetle all day. Its accounts (those of the organization that may open the admin panel,
`BEETLE_ADMIN_ORG`, and the host's owners) are marked `who: team` and left out of every number here.

Accounts that were here before counting began have no first sign-in on record. They are in every number except the way
in. So are those who were told, or passed the age step, more than a day after they signed in.

**Where a yes comes first, the way in can't be measured.** People are asked there only after a silicon's first answer,
so whoever never got one is in no number at all. If those who said yes were counted in the way in, it would look as if
everybody arrived. So their first sign-in says `counted: later`, and it is left out of the way in, of *stuck* and of
where people come from. In everything else they count like anybody, from their yes on.

## The path

**Alone**

| Step | The question it answers |
| --- | --- |
| 1. Sees a page of the site | Which pages do people read, and where do they come from? |
| 2. Begins to sign in | From which door? |
| 3. Signs in | Do people who begin also arrive? |
| 4. Connects an AI account | Does it work the first time, for each provider? |
| 5. Makes a silicon that runs | Do people finish making one, and does it start? |
| 6. Gets the first answer | How long did it take since step 3? |
| 7. Talks on a second day within the first week | Was the first time worth a second? (activated) |
| 8. Talks on three days of a week | Is it a habit? (regular) |
| 9. Invites someone | Is it worth telling a friend about? |

**Invited** (a guest or a member): opens the invitation, signs in, accepts, gets the first answer, comes back. Steps 4
and 5 fall away, so their way in is always shown apart from the one above.

**An organization:** somebody makes it → its Home is connected → its first silicon runs → a second person joins → two
people talk within its first 28 days → half of its members are active.

## The events

There are 20: sixteen about an account, one about a visitor of the site, and three that are only sums. Those marked
*window* come from a page or an app, through Beetle's server. For those marked *place* PostHog looks up the country, and
nothing finer.

### What goes with every event about an account

| Property | Values | Why |
| --- | --- | --- |
| `platform` | `web` `ios` `android` `macos` `windows` `other` | Where it happened. `other`: from another app, such as Silicon DM. |
| `version` | `1.4.0`: numbers and dots only. Left out on the web. | Which release does well or badly |
| `account` | `individual` `work` `guest` | The three ways in are different |
| `org` | a uuid Beetle's server made up for the organization, for work accounts. Its id, which is a name, stays here. | To count by organization |
| `who` | `person` `team` | To leave ourselves out |
| `on_day` | a whole number: days since 1 January 1970, in the account's time zone | Days are what we count, and a day is theirs, not the server's |
| `list` | a whole number: the version of this list | So that a changed definition is never mixed with the old one |

And for PostHog itself, with every event that is not marked *place*: `$geoip_disable: true`. Those marked *place* carry
the internet address (`$ip`), for PostHog to look up the country and throw the address away ([by
hand](#to-set-in-posthog-by-hand-before-the-first-event)).

Where a list of values has `other` in it, a word we don't know becomes `other`. Anywhere else it is refused.

### About an account

| Event | When exactly | Properties of its own | The question |
| --- | --- | --- | --- |
| `signed_in` | A new sign-in ended well. Signing in again on the same device says nothing. A first one waits up to a day for the age step and the answer, and is then dated when it was. | `visit`: `first` `again` · `counted`: `start` `later` (only since a yes, after a silicon's first answer) · `door`: `home` `power_users` `guides` `blog` `about` `all_features` `get` `invite` `app` `other` · *came*, all of it optional | Who arrives, through which door, and from where? |
| `setup_step_seen` *window* | A step of setting up is on screen for the first time. Once for each step, and never after the first answer. | `step`: `welcome` `connect` `new_silicon` `first_chat` | Where do people stop who never get an answer? |
| `ai_account_tried` | Signing in to an AI account ended, or nothing came for 30 minutes | `outcome`: `connected` `failed` `left` · `provider`: `claude` `chatgpt` `antigravity` `other` | Does connecting work, for each provider? |
| `silicon_started` | A new silicon's first start ended. Later updates of it say nothing. | `outcome`: `running` `failed` · `stage` (when it failed): `account` `files` `check` `apps` `start` · `source`: `form` `request` `adopted` · `took` | Does making one work, and how long do people wait? |
| `silicon_talked` | The first time in a day that a silicon answered them. Once a day for each `way`. | `way`: `chat` `group` `call` · `whose`: `own` `organization` `shared` | **The one number**, staying, leaving |
| `answer_failed` | They wrote to a silicon alone and no answer came. At most once an hour for each `reason`. In a group nobody has to answer, and with a silicon on another Beetle we may not hear of it: there none is no failure. | `reason`: `signed_out` `limit` `error` `silent` · `provider` as above | Do people leave after this? Who needs help today? |
| `beetle_opened` *place* | The first time in a day that Beetle is in front of them. Once a day for each platform. | `notices`: `on` `off` `unknown` (can this device tell them something?) | Who comes and doesn't talk? Which versions are in use, and where? |
| `features_used` | Once a week, for accounts that opened Beetle in it | `features`: a list of ids from `server/features.js`, and nothing else. Without `health` and `where`: that someone shares these is already private. | What do people who stay use, and what does nobody find? |
| `call_ended` | A call they made or were rung for is over, as Silicon Ring has it | `how`: `answered` `missed` `declined` `unanswered` · `whom`: `silicon` `people` `both` · `minutes`: `0` `1_5` `6_20` `21_up` · `seconds` · `call`: `audio` `video` | Do calls reach people, and do they last? |
| `invite_made` | They shared a silicon, a group or an organization. Once a day for each. | `what`: `silicon` `group` `organization` | Is it worth telling someone? |
| `invite_accepted` | Someone took up such an invitation, or asked by it to be let in. Once for each. | `what` as above | Do invitations work? |
| `organization_made` | An organization came into being in Beetle | – | The start of an organization's path |
| `organization_changed` | Something changed in an organization, by this account. `member_joined`: their account in it was used for the first time, and they didn't make it. | `what`: `member_invited` `member_joined` `member_left` `member_removed` `role_changed` `team_made` `team_changed` `team_removed` `silicon_shared` `right_changed` `home_connected` `setting_changed` · `role`: `owner` `admin` `team_admin` `member` | Do organizations set themselves up, and who does it? |
| `app_broke` *window* | An app or page hit an error nobody caught, or ended badly last time. Once a day for each place. | `kind`: `error` `crash` · `place`: one of our own files and a line, `app.js:120`, or `start` `running` · `build`, on the web | Which release breaks, and where? Never the error's words, which could hold a name. |
| `session_ended` *window* *place* | They used Beetle, and then not for half an hour. One that goes on for three hours is sent in parts, with the same `session`. | `session`: a random id · *device* · `seconds`: how long it was in front · `screens`: in their order · `pages`: of our site, in their order · `controls`: each with how often · `uses` `settings` `times` `notices` `calls`: lists of [records](#records) | What do people use, what do they look for and not find, where do they stop, is it fast enough? |
| `turns_ended` | The turns of silicons for this account in an hour, when there were any | `turns`: a list of [turns](#records) | How fast and how good are answers, by model and provider? What do silicons do by themselves? |

`silent` means: ten minutes went by without a single step or word. A silicon that works for an hour and shows it is not
silent. If an answer comes after all, they talked that day.

`took` is always one of `under_5s` `under_15s` `under_60s` `under_5m` `longer`. Every other length is in milliseconds
(`ms`) or `seconds`, and of every such number and every size two digits are kept: 12,345 is sent as 12,000.

### About a visitor

Somebody on our site who is not signed in. Robots are left out.

| Event | When exactly | Properties of its own | The question |
| --- | --- | --- | --- |
| `site_visited` *window* *place* | They were on our site, and then not for half an hour, or they signed in | `session`: a random id · `visit`: `first` `again` · *device* · *came* · `seconds` · `pages`: in their order, each one of ours or `other` · `controls`: each with how often | Where do people come from, what do they read, and which of it brings people who stay? |

With it go `platform` (`web`) and `list`, and nothing else.

*Came* is where somebody came from: with `site_visited` on this visit, with `signed_in` the very first time.

| Came | Values |
| --- | --- |
| `source` | `search` `social` `ai` `other_site` `beetle` `direct` |
| `site` | the name of the site, `google.com`, and never the page or what was searched for |
| `campaign_source` `campaign_medium` `campaign` `campaign_content` | the marks on a link of ours: `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`. Small letters, 40 at most. One that looks like an address or a number of somebody's is not taken, and none with a festival in it. |

When they sign in, the cookie goes, so two people who use one browser are never taken for one. Their visits are joined
to the account as soon as that may be counted: PostHog is sent `$identify` with the visitor's id. If that is not within
a day, the visits are deleted.

### Records

What happens often is no event of its own. It is a small record in a list, and the list goes out with the session. A
window tells these:

| Record | Properties | It means |
| --- | --- | --- |
| `screen` | – | A screen was opened. A name from our list. |
| `page` | – | A page of our site was opened |
| `control` | – | A control was used. A name from our list, never the words on it. |
| `feature` | `result`: `done` `cancelled` `failed` · `ms` · `size` (bytes, or how many) · `code` (one of our error codes) | Something was done with a feature, by its name |
| `setting` | `value` | A setting was changed, by its name. Its new value only when that is a choice from our own list. |
| `time` | `ms` | How long something took: starting, opening a chat, sending |
| `notification` | `was`: `shown` `opened` | A notification was shown or opened, by its kind. Never what it said. |
| `call` | `ms` · `quality`: `good` `fair` `poor` `unknown` · `ended`: `left` `over` `lost` `failed` · `people` (how many) · `why` (when it failed): `no_microphone` `no_connection` `other` | How a call was on this device: `audio` `video` |
| `step` | – | Becomes `setup_step_seen` |
| `broke` | `place` · `build` | Becomes `app_broke`: `error` `crash` |

The names are in **`server/measure-names.json`**: screens, controls, features, settings with their values, times and
notifications, each with what it means. A name that is not there is not counted. Add it there first.

*Device* is what a window says of the device it runs on:

| Device | Values |
| --- | --- |
| `device` | `phone` `tablet` `computer` `other` |
| `system` | `ios` `ipados` `macos` `windows` `android` `linux` `chromeos` `other` |
| `system_version` | numbers and dots |
| `browser` | `chrome` `safari` `firefox` `edge` `samsung` `other`: on the web only |
| `language` | `en-IN` |
| `zone` | the time zone, `Asia/Kolkata` |
| `window` | `compact` `medium` `wide`: under 600, under 1024, and more, in the units the system lays out in |
| `connection` | `wifi` `wired` `cellular` `slow` `other` |
| `look` | `light` `dark` |

Not the name of the device, not its model, no id of it, no address on a network, no list of anything on it.

One turn of a silicon, as the server sees it, so no window has to tell it:

| Turn | Values |
| --- | --- |
| `way` | `chat` `group` `call` `alone`: nobody had written, it began by itself |
| `whose` | `own` `organization` `shared` |
| `outcome` | `answered` `stopped` `failed` `silent` |
| `reason` | `signed_out` `limit` `error` `silent` |
| `provider` | `claude` `chatgpt` `antigravity` `other` |
| `model` | the model's public name, such as `claude-opus-5-6`. An account's own name in front of it is cut off, and a model that only somebody has is `other`. |
| `first_ms` | until the first word or step |
| `ms` | until it was done |
| `tools` | how many it used. Not which. |

### Sums, about nobody

The server adds these up in memory and sends the sums at every full hour. Each has `times` (how often) and `list`. They
are sent with `process_person_profile: false` and a new random id each time, so they belong to no account and make no
person in PostHog. What someone did who said no, or was not asked or told yet, is not in the sums either.

| Event | What is added up | Properties | The question |
| --- | --- | --- | --- |
| `sign_in_steps` | Sign-ins, before we know whose they are, from browsers that may be counted | `step`: `started` `finished` `refused` `expired` `failed` · `platform` · `door` as above | Do people who begin also arrive? |
| `answers` | Every answer a silicon gave or failed to give, except to our own team | `outcome`: `answered` `stopped` `failed` `silent` · `reason` (when it failed or was silent) as above · `provider` as above · `took` | Is the heart of Beetle healthy and fast? |
| `requests` | What Beetle's server was asked | `result`: `ok` `refused` `broken` · `route`: as written in our code, such as `POST /api/silicons/:h/chat`, only for broken or slow ones, otherwise `all` · `code` (for the same ones, when it was not ok): one of our own error codes, or `other` · `speed`: `quick` `slow` `very_slow` · `build` | Does a release make Beetle slower or break something? |

`speed`: `quick` is under a second, `very_slow` is five or more. A request from nobody we know (a page before signing
in, a check from outside) is in `requests` too. It says how our server did and nothing about who asked. Streams, files
on their way up or down and what silicons ask for are not in it.

### What we don't count

- **Which tools a silicon used, which apps it has, what a chat is called or about, how long a message is.** Too close to
  what people do in there. How many tools, and how long a turn took, is enough to see whether silicons work.
- **Who talks with whom.** An invitation says that there was one, and not to whom. A group is never named, nor how many
  are in it. A call says how many were on it.
- **Festivals and birthdays.** Which festival somebody sees says something of their faith and of where they are from,
  and a birthday is theirs. So no screen, control, setting, page, file, address or mark is counted whose name has one in
  it, and neither is who was shown one or turned it off. The server refuses the names it knows (`isDay` in
  `measure-list.js`). A name can be missing there, so a celebration is given no name to count by in the first place.
- **The model of a phone, or an advertising id.** The system and the size of the window answer our questions.
- **PostHog's group analytics:** a paid extra that then bills every event about an account. Counting by `org` in a query
  gives the same answers.

## Asking questions

Numbers say where something happens. Only people say why. So every question goes this way:

1. **Goal.** Which number should move, and for whom?
2. **Look.** Where on the path does it stop? Use the dashboards, never one chart alone. Check releases and errors first:
   many a drop is a broken release.
3. **Talk.** Call some of the people it happened to. The admin panel has the list. Ask what they did, step by step, and
   why, three times over.
4. **Bet.** Write it down before anything is built:

   > For **[who]**, if we **[change]**, then **[what they will do]**, because **[reason]**. It will move **[one
   > number]** from **[now]** to **[then]** by **[date]**. It must not worsen **[guard]**. If it doesn't move, we learn
   > **[what]** and do **[what]**.

5. **Try**, in the cheapest way that could prove us wrong.
6. **Write down what happened**, also when nothing did. Add who the people were: what failed with them may work with
   others.

Bets and results are kept in one list by the product manager. Guesses are written down before the result is known.

### What small numbers can tell

To tell two versions apart by numbers alone, each needs enough people. This is the smallest difference that a fair test
would find four times out of five, starting from a step that half the people get past:

| People in each version | 50% would have to become at least |
| --- | --- |
| 25 | 86% |
| 50 | 77% |
| 100 | 69% |
| 400 | 60% |
| 1,000 | 56% |
| 4,000 | 53% |

Most changes do far less than that. So:

- **Under 100 people in each version: no A/B test.** It would mostly show chance, and we would believe it. PostHog's own
  calculator also waits for 100.
- **A share of a few people swings wildly.** 4 of 10 could be anything from 17% to 69%. Show the count beside every
  share, and the names of steps instead of percentages when fewer than 20 people are in it.
- **Watching five people do something finds about 85% of what gets in their way**, when it gets in the way of one in
  three. It can't say how often that is.
- **What works instead:** watch people use it, every few weeks. Call those who got stuck, went quiet or came back.
  Change one thing for everyone, and compare the weeks before and after, with releases marked. For a big change, show it
  to a few people first and sit beside them. Take something away and see who misses it.

### When there are enough people

- **Flags are ours.** A test is a name, its versions and a share in one file on the server. Which version an account
  gets is worked out from its uuid and the test's name, so it never changes and nothing has to be asked. In an
  organization everyone gets the same one, because they talk to each other.
- The event `test_seen` (`test`, `version`) is added then, sent when somebody really meets the difference.
- PostHog's experiments do the sums. They are built on its flags, and a flag is asked for over the network or read with
  a second secret key. That is worth it when a test is, and not before.
- Number of people, length (whole weeks), the one number and the guards are fixed before it starts. Nobody decides by
  peeking halfway.
- First an A/A test: two groups, no difference. If it finds one, the counting is wrong.

### What we never test

- What a silicon says, knows or does. Tests are for Beetle's own screens and words.
- Anything that pretends: no button for something that doesn't exist, no false hurry, no lie about what others do.
- Prices, privacy, or how hard it is to leave.

Whoever turns counting off is in no test either. Settings says that tests happen.

### Asking people

- **Talking** is the main way. Notes stay with the team and are never put into PostHog.
- **One question in Beetle**, later: "How would you feel if you could no longer use Beetle?", to accounts that started
  at least two weeks ago, once. Only the choice (`very` `somewhat` `not`) would become an event. Words they add stay on
  Beetle's server.
- What people write to us by themselves is read by a human, always.

### Groups of accounts

These are worth saving as cohorts in PostHog, all made from the words above: new this month · activated · regulars ·
quiet · gone · back · stuck · by way in (alone, guest, work) · on a phone and a computer, on one only.

Things that go together are not proof. If people with the phone app stay more, they may have the app because they like
Beetle.

## The dashboards

Seven pages in PostHog, each for somebody. Every chart shows a count beside a share, and releases as marks on the chart.

| Page | For | Shows (queries below) |
| --- | --- | --- |
| **1. Do people stay?** | everyone, every Monday | `regulars_now`, `regulars_weeks`, `stayed`, accounts by state (`accounts`) |
| **2. The way in** | whoever designs the first day | `way_in`, `last_step`, `connecting`, `sign_in_steps`, `invites` |
| **3. Organizations** | product, sales | `organizations`, `organization_steps` |
| **4. Health** | whoever releases | `answers_days`, `failed_reasons`, `requests_bad`, `broke`, `versions`, `calls`, `volume` |
| **5. What they use** | whoever designs | `features`, `screens`, `controls`, `uses`, `settings_changed`, `notices` |
| **6. Fast and good** | whoever builds | `turns_models`, `speed`, `call_quality` |
| **7. Where they come from** | whoever writes | `sources`, `site_pages`, `places`, `languages`, `devices` |

**What the admin panel reads.** `regulars_now` at the top. `accounts` for its list of people, with the names put in on
our server, sorted by who needs a call: stuck, blocked today, quiet, back. `organizations`, next to the number of
members that our server knows. `blocked_today` and `versions` for helping someone, with a look at `blocked.js` whether
it works again by now. `answers_days` as a light: fine or not. For everything else it has a link to PostHog.

The panel shows how old its numbers are. When PostHog doesn't answer, it shows the last ones with their time, and the
rest of the panel works as always.

**Alerts** (the free plan has five): nothing came in for a day · share of failed answers · broken requests · AI accounts
signed out, many at once · sign-ins that fail. Where each goes off is set in PostHog.

**Every Monday, 20 minutes:** the one number, what changed on the path, what was released, three people to call, one
bet.

### The queries

They are written in PostHog's SQL (HogQL). Each was tried on invented data in ClickHouse, which PostHog runs on, and is
shown to PostHog itself before it goes on a page: it says whether it understands it. The project's time zone is UTC.
`on_day` is a day number, so `dateDiff('day', toDate('1970-01-01'), today())` is today's.

```sql
-- name: regulars_now
SELECT
  countIf(n >= 3) AS regulars,
  countIf(n >= 1) AS active,
  count() AS started,
  round(100 * countIf(n >= 3) / count()) AS percent
FROM (
  SELECT
    arrayCount(d -> d > today_number - 7, days) AS n,
    arrayMin(days) AS first_day,
    today_number
  FROM (
    SELECT
      distinct_id,
      groupUniqArray(toInt(properties.on_day)) AS days,
      dateDiff('day', toDate('1970-01-01'), today()) AS today_number
    FROM events
    WHERE event = 'silicon_talked' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 365 DAY
    GROUP BY distinct_id
  )
)
WHERE first_day <= today_number - 7
```

```sql
-- name: regulars_weeks
-- The last 12 whole weeks. A week only counts accounts that had started before it began.
SELECT
  addDays(toDate('1970-01-01'), monday) AS week,
  countIf(n >= 3) AS regulars,
  countIf(n >= 1) AS active,
  count() AS started,
  round(100 * countIf(n >= 3) / count()) AS percent
FROM (
  SELECT monday, arrayMin(days) AS first_day, arrayCount(d -> d >= monday AND d < monday + 7, days) AS n
  FROM (
    SELECT
      distinct_id,
      days,
      arrayJoin(arrayMap(i -> dateDiff('day', toDate('1970-01-01'), toMonday(today())) - 7 * i, range(1, 13))) AS monday
    FROM (
      SELECT distinct_id, groupUniqArray(toInt(properties.on_day)) AS days
      FROM events
      WHERE event = 'silicon_talked' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 365 DAY
      GROUP BY distinct_id
    )
  )
)
WHERE first_day < monday
GROUP BY monday
ORDER BY monday
```

```sql
-- name: stayed
-- Of the accounts whose nth week after their first answer is over: how many talked in it. Week 0 is always everyone.
SELECT
  week_after,
  countIf(arrayExists(d -> d >= first_day + 7 * week_after AND d < first_day + 7 * week_after + 7, days)) AS talked,
  count() AS could
FROM (
  SELECT days, arrayMin(days) AS first_day, arrayJoin(range(0, 13)) AS week_after
  FROM (
    SELECT distinct_id, groupUniqArray(toInt(properties.on_day)) AS days
    FROM events
    WHERE event = 'silicon_talked' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 365 DAY
    GROUP BY distinct_id
  )
)
WHERE first_day + 7 * week_after + 7 <= dateDiff('day', toDate('1970-01-01'), today())
GROUP BY week_after
ORDER BY week_after
```

```sql
-- name: way_in
-- New accounts by the week they first signed in, without those who were asked later. `too_early`: their first seven days are not over.
SELECT
  toMonday(came) AS week,
  kind,
  count() AS signed_in,
  countIf(connected > 0) AS connected,
  countIf(running > 0) AS made,
  countIf(length(days) > 0) AS first_answer,
  countIf(arrayCount(d -> d < came_day + 7, days) >= 2) AS activated,
  countIf(came > now() - INTERVAL 7 DAY) AS too_early,
  medianIf(dateDiff('minute', came, answered_at), length(days) > 0) AS minutes_to_first_answer
FROM (
  SELECT
    distinct_id,
    argMin(properties.account, timestamp) AS kind,
    minIf(timestamp, event = 'signed_in' AND properties.visit = 'first') AS came,
    minIf(toInt(properties.on_day), event = 'signed_in' AND properties.visit = 'first') AS came_day,
    countIf(event = 'ai_account_tried' AND properties.outcome = 'connected') AS connected,
    countIf(event = 'silicon_started' AND properties.outcome = 'running') AS running,
    minIf(timestamp, event = 'silicon_talked') AS answered_at,
    groupUniqArrayIf(toInt(properties.on_day), event = 'silicon_talked') AS days
  FROM events
  WHERE event IN ('signed_in', 'ai_account_tried', 'silicon_started', 'silicon_talked')
    AND properties.who = 'person' AND timestamp >= now() - INTERVAL 90 DAY
  GROUP BY distinct_id
  HAVING countIf(event = 'signed_in' AND properties.visit = 'first' AND properties.counted = 'start') > 0
)
GROUP BY week, kind
ORDER BY week, kind
```

```sql
-- name: last_step
-- The last step that was seen by new accounts that have no answer yet.
SELECT last_step, kind, count() AS accounts
FROM (
  SELECT
    distinct_id,
    argMin(properties.account, timestamp) AS kind,
    if(countIf(event = 'setup_step_seen') = 0, 'none', argMaxIf(properties.step, timestamp, event = 'setup_step_seen')) AS last_step
  FROM events
  WHERE event IN ('signed_in', 'setup_step_seen', 'silicon_talked')
    AND properties.who = 'person' AND timestamp >= now() - INTERVAL 90 DAY
  GROUP BY distinct_id
  HAVING countIf(event = 'signed_in' AND properties.visit = 'first' AND properties.counted = 'start') > 0 AND countIf(event = 'silicon_talked') = 0
)
GROUP BY last_step, kind
ORDER BY accounts DESC
```

```sql
-- name: connecting
SELECT
  properties.provider AS provider,
  uniqExact(distinct_id) AS tried,
  uniqExactIf(distinct_id, properties.outcome = 'connected') AS connected,
  countIf(properties.outcome = 'failed') AS failures,
  countIf(properties.outcome = 'left') AS left_halfway
FROM events
WHERE event = 'ai_account_tried' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY provider
ORDER BY tried DESC
```

```sql
-- name: sign_in_steps
SELECT
  toMonday(timestamp) AS week,
  properties.door AS door,
  ifNull(sumIf(toInt(properties.times), properties.step = 'started'), 0) AS started,
  ifNull(sumIf(toInt(properties.times), properties.step = 'finished'), 0) AS finished,
  ifNull(sumIf(toInt(properties.times), properties.step IN ('refused', 'expired', 'failed')), 0) AS not_finished
FROM events
WHERE event = 'sign_in_steps' AND timestamp >= now() - INTERVAL 90 DAY
GROUP BY week, door
ORDER BY week, started DESC
```

```sql
-- name: invites
SELECT
  toMonday(timestamp) AS week,
  properties.what AS what,
  uniqExactIf(distinct_id, event = 'invite_made') AS accounts_that_invited,
  uniqExactIf(distinct_id, event = 'invite_accepted') AS accounts_that_came
FROM events
WHERE event IN ('invite_made', 'invite_accepted') AND properties.who = 'person' AND timestamp >= now() - INTERVAL 90 DAY
GROUP BY week, what
ORDER BY week, what
```

```sql
-- name: accounts
-- One row for each account: the admin panel's list, and the count of each state.
SELECT
  distinct_id AS account,
  kind,
  multiIf(
    length(days) = 0 AND came_day > 0 AND came_day < today_number - 3, 'stuck',
    length(days) = 0 AND came_day > 0, 'new',
    length(days) = 0, 'opens_only',
    last_day > today_number - 7 AND arrayMin(days) <= today_number - 35
      AND arrayCount(d -> d > today_number - 35 AND d <= today_number - 7, days) = 0, 'back',
    arrayCount(d -> d > today_number - 7, days) >= 3, 'regular',
    last_day > today_number - 7, 'active',
    last_day > today_number - 28, 'quiet',
    'gone') AS state,
  arrayCount(d -> d > today_number - 7, days) AS days_of_7,
  arrayCount(d -> d > today_number - 28, days) AS days_of_28,
  if(length(days) = 0, NULL, addDays(toDate('1970-01-01'), last_day)) AS last_talked,
  last_opened,
  last_platform,
  last_version
FROM (
  SELECT
    distinct_id,
    dateDiff('day', toDate('1970-01-01'), today()) AS today_number,
    argMax(properties.account, timestamp) AS kind,
    groupUniqArrayIf(toInt(properties.on_day), event = 'silicon_talked') AS days,
    ifNull(maxIf(toInt(properties.on_day), event = 'silicon_talked'), 0) AS last_day,
    ifNull(minIf(toInt(properties.on_day), event = 'signed_in' AND properties.visit = 'first' AND properties.counted = 'start'), 0) AS came_day,
    maxIf(toDate(timestamp), event = 'beetle_opened') AS last_opened,
    argMaxIf(properties.platform, timestamp, event = 'beetle_opened') AS last_platform,
    argMaxIf(properties.version, timestamp, event = 'beetle_opened') AS last_version
  FROM events
  WHERE event IN ('signed_in', 'silicon_talked', 'beetle_opened')
    AND properties.who = 'person' AND timestamp >= now() - INTERVAL 365 DAY
  GROUP BY distinct_id
)
ORDER BY state, last_talked DESC
LIMIT 5000
```

```sql
-- name: organizations
-- `made_on` and `activated` are empty for organizations that were there before counting began.
SELECT
  org,
  if(made_day = 0, NULL, addDays(toDate('1970-01-01'), made_day)) AS made_on,
  length(accounts) AS accounts_ever,
  arrayCount(days -> arrayExists(d -> d > today_number - 7, days), accounts) AS active,
  arrayCount(days -> arrayCount(d -> d > today_number - 7, days) >= 3, accounts) AS regulars,
  if(made_day = 0, NULL, arrayCount(days -> arrayExists(d -> d < made_day + 28, days), accounts) >= 2) AS activated,
  if(last_day = 0, NULL, addDays(toDate('1970-01-01'), last_day)) AS last_talked
FROM (
  SELECT
    org,
    dateDiff('day', toDate('1970-01-01'), today()) AS today_number,
    groupArray(talked_days) AS accounts,
    max(made) AS made_day,
    max(last_talked_day) AS last_day
  FROM (
    SELECT
      properties.org AS org,
      distinct_id,
      groupUniqArrayIf(toInt(properties.on_day), event = 'silicon_talked') AS talked_days,
      ifNull(maxIf(toInt(properties.on_day), event = 'silicon_talked'), 0) AS last_talked_day,
      ifNull(maxIf(toInt(properties.on_day), event = 'organization_made'), 0) AS made
    FROM events
    WHERE event IN ('organization_made', 'silicon_talked', 'beetle_opened') AND notEmpty(properties.org)
      AND properties.who = 'person' AND timestamp >= now() - INTERVAL 365 DAY
    GROUP BY org, distinct_id
  )
  GROUP BY org
)
ORDER BY active DESC
LIMIT 1000
```

```sql
-- name: organization_steps
-- What organizations set up, and how many of them. 90 days.
SELECT
  properties.what AS what,
  uniqExact(properties.org) AS organizations,
  uniqExact(distinct_id) AS accounts,
  count() AS times
FROM events
WHERE event = 'organization_changed' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 90 DAY
GROUP BY what
ORDER BY organizations DESC, times DESC
```

```sql
-- name: answers_days
SELECT
  toDate(timestamp) AS date,
  sum(toInt(properties.times)) AS asked,
  ifNull(sumIf(toInt(properties.times), properties.outcome = 'answered'), 0) AS answered,
  ifNull(sumIf(toInt(properties.times), properties.outcome IN ('failed', 'silent')), 0) AS failed,
  ifNull(sumIf(toInt(properties.times), properties.outcome = 'answered' AND properties.took IN ('under_5s', 'under_15s', 'under_60s')), 0) AS within_a_minute
FROM events
WHERE event = 'answers' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY date
ORDER BY date
```

```sql
-- name: failed_reasons
SELECT
  properties.reason AS reason,
  properties.provider AS provider,
  sum(toInt(properties.times)) AS times
FROM events
WHERE event = 'answers' AND properties.outcome IN ('failed', 'silent') AND timestamp >= now() - INTERVAL 7 DAY
GROUP BY reason, provider
ORDER BY times DESC
```

```sql
-- name: blocked_today
-- Accounts whose AI account was signed out or used up in the last day. Whether it works again is known to Beetle's server.
SELECT
  distinct_id AS account,
  argMax(properties.reason, timestamp) AS last_reason,
  argMax(properties.provider, timestamp) AS last_provider,
  max(timestamp) AS failed_at
FROM events
WHERE event = 'answer_failed' AND properties.reason IN ('signed_out', 'limit')
  AND properties.who = 'person' AND timestamp >= now() - INTERVAL 1 DAY
GROUP BY distinct_id
ORDER BY failed_at DESC
```

```sql
-- name: versions
-- The newest version each account opened in the last week, on each platform.
SELECT platform, version, count() AS accounts
FROM (
  SELECT
    distinct_id,
    properties.platform AS platform,
    argMax(properties.version, timestamp) AS version
  FROM events
  WHERE event = 'beetle_opened' AND properties.who = 'person' AND properties.platform != 'web' AND timestamp >= now() - INTERVAL 7 DAY
  GROUP BY distinct_id, platform
)
GROUP BY platform, version
ORDER BY platform, accounts DESC
```

```sql
-- name: requests_bad
SELECT
  properties.route AS route,
  properties.build AS build,
  ifNull(sumIf(toInt(properties.times), properties.result = 'broken'), 0) AS broken,
  ifNull(sumIf(toInt(properties.times), properties.result != 'broken'), 0) AS slow
FROM events
WHERE event = 'requests' AND properties.route != 'all' AND timestamp >= now() - INTERVAL 7 DAY
GROUP BY route, build
ORDER BY broken DESC, slow DESC
LIMIT 50
```

```sql
-- name: broke
SELECT
  properties.platform AS platform,
  if(empty(ifNull(properties.version, '')), properties.build, properties.version) AS version,
  properties.kind AS kind,
  properties.place AS place,
  uniqExact(distinct_id) AS accounts
FROM events
WHERE event = 'app_broke' AND timestamp >= now() - INTERVAL 14 DAY
GROUP BY platform, version, kind, place
ORDER BY accounts DESC
LIMIT 50
```

```sql
-- name: calls
-- Whether calls reach somebody, and how long they last, as Silicon Ring has them.
SELECT
  properties.platform AS platform,
  properties.whom AS whom,
  countIf(properties.how = 'answered') AS answered,
  countIf(properties.how IN ('missed', 'unanswered')) AS not_reached,
  countIf(properties.how = 'declined') AS declined,
  medianIf(toInt(properties.seconds), properties.how = 'answered') AS usual_seconds
FROM events
WHERE event = 'call_ended' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY platform, whom
ORDER BY platform, whom
```

```sql
-- name: call_quality
-- How calls were on people's own devices.
SELECT
  platform,
  JSONExtractString(one, 'call') AS kind,
  count() AS calls,
  countIf(JSONExtractString(one, 'quality') = 'poor') AS poor,
  countIf(JSONExtractString(one, 'ended') = 'lost') AS lost,
  countIf(JSONExtractString(one, 'ended') = 'failed') AS failed,
  countIf(JSONExtractString(one, 'why') = 'no_microphone') AS no_microphone
FROM (
  SELECT properties.platform AS platform, arrayJoin(JSONExtractArrayRaw(assumeNotNull(properties.calls))) AS one
  FROM events
  WHERE event = 'session_ended' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 30 DAY
)
GROUP BY platform, kind
ORDER BY platform, kind
```

```sql
-- name: turns_models
-- The turns of silicons by model: how long until the first word and until the end, and how many failed.
SELECT
  provider,
  model,
  count() AS turns,
  countIf(way = 'alone') AS by_themselves,
  round(100 * countIf(outcome IN ('failed', 'silent')) / count(), 1) AS failed_percent,
  round(100 * countIf(outcome = 'stopped') / count(), 1) AS stopped_percent,
  round(medianIf(first_ms, first_ms > 0) / 1000, 1) AS first_word_s,
  round(medianIf(ms, outcome = 'answered') / 1000, 1) AS answer_s,
  round(quantileIf(0.9)(ms, outcome = 'answered') / 1000, 1) AS slow_answer_s,
  round(avg(tools), 1) AS tools
FROM (
  SELECT
    JSONExtractString(one, 'provider') AS provider,
    JSONExtractString(one, 'model') AS model,
    JSONExtractString(one, 'way') AS way,
    JSONExtractString(one, 'outcome') AS outcome,
    JSONExtractInt(one, 'first_ms') AS first_ms,
    JSONExtractInt(one, 'ms') AS ms,
    JSONExtractInt(one, 'tools') AS tools
  FROM (
    SELECT arrayJoin(JSONExtractArrayRaw(assumeNotNull(properties.turns))) AS one
    FROM events
    WHERE event = 'turns_ended' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 7 DAY
  )
)
GROUP BY provider, model
ORDER BY turns DESC
LIMIT 50
```

```sql
-- name: speed
-- How long things take on people's own devices. Nine of ten were no slower than `slow_ms`.
SELECT
  what,
  platform,
  count() AS times,
  median(ms) AS usual_ms,
  quantile(0.9)(ms) AS slow_ms
FROM (
  SELECT platform, JSONExtractString(one, 'time') AS what, JSONExtractInt(one, 'ms') AS ms
  FROM (
    SELECT properties.platform AS platform, arrayJoin(JSONExtractArrayRaw(assumeNotNull(properties.times))) AS one
    FROM events
    WHERE event = 'session_ended' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 7 DAY
  )
)
GROUP BY what, platform
ORDER BY what, platform
```

```sql
-- name: sources
-- Where people came from the very first time, who of them signed in, and who of those talked, on one day and on a second one. Who was asked later is among the visitors alone.
SELECT
  source,
  name,
  sum(visitor) AS visitors,
  sum(account) AS signed_in,
  countIf(days > 0) AS talked,
  countIf(days > 1) AS talked_again
FROM (
  SELECT
    ifNull(properties.source, 'not_known') AS source,
    coalesce(properties.campaign, properties.campaign_source, properties.site, '') AS name,
    1 AS visitor,
    0 AS account,
    0 AS days
  FROM events
  WHERE event = 'site_visited' AND properties.visit = 'first' AND timestamp >= now() - INTERVAL 90 DAY
  UNION ALL
  SELECT
    ifNull(argMinIf(properties.source, timestamp, event = 'signed_in' AND properties.visit = 'first'), 'not_known') AS source,
    ifNull(argMinIf(coalesce(properties.campaign, properties.campaign_source, properties.site, ''), timestamp, event = 'signed_in' AND properties.visit = 'first'), '') AS name,
    0 AS visitor,
    1 AS account,
    uniqExactIf(toInt(properties.on_day), event = 'silicon_talked') AS days
  FROM events
  WHERE event IN ('signed_in', 'silicon_talked') AND properties.who = 'person' AND timestamp >= now() - INTERVAL 90 DAY
  GROUP BY distinct_id
  HAVING countIf(event = 'signed_in' AND properties.visit = 'first' AND properties.counted = 'start') > 0
)
GROUP BY source, name
ORDER BY signed_in DESC, visitors DESC
LIMIT 100
```

```sql
-- name: site_pages
-- The pages visitors read, and on which one they left.
SELECT
  page,
  uniqExact(visitor) AS visitors,
  count() AS seen,
  countIf(place = last) AS left_here
FROM (
  SELECT visitor, last, place, replaceAll(arrayElement(list, place), '"', '') AS page
  FROM (
    SELECT visitor, list, length(list) AS last, arrayJoin(range(1, length(list) + 1)) AS place
    FROM (
      SELECT distinct_id AS visitor, JSONExtractArrayRaw(assumeNotNull(properties.pages)) AS list
      FROM events
      WHERE event = 'site_visited' AND timestamp >= now() - INTERVAL 30 DAY
    )
  )
)
GROUP BY page
ORDER BY visitors DESC, seen DESC
LIMIT 100
```

```sql
-- name: places
-- Countries, once PostHog looks them up.
SELECT
  properties.$geoip_country_name AS country,
  uniqExactIf(distinct_id, event != 'site_visited') AS accounts,
  uniqExactIf(distinct_id, event = 'site_visited') AS visitors
FROM events
WHERE event IN ('beetle_opened', 'session_ended', 'site_visited') AND (event = 'site_visited' OR properties.who = 'person')
  AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY country
ORDER BY accounts DESC, visitors DESC
LIMIT 100
```

```sql
-- name: languages
SELECT
  properties.language AS language,
  uniqExactIf(distinct_id, event = 'session_ended') AS accounts,
  uniqExactIf(distinct_id, event = 'site_visited') AS visitors
FROM events
WHERE event IN ('session_ended', 'site_visited') AND (event = 'site_visited' OR properties.who = 'person')
  AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY language
ORDER BY accounts DESC, visitors DESC
LIMIT 100
```

```sql
-- name: devices
-- What people use Beetle on.
SELECT
  properties.system AS system,
  properties.device AS device,
  properties.browser AS browser,
  properties.window AS window_size,
  uniqExact(distinct_id) AS accounts
FROM events
WHERE event = 'session_ended' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY system, device, browser, window_size
ORDER BY accounts DESC
LIMIT 100
```

```sql
-- name: features
-- Who uses what, among regulars and among everyone else. It shows what goes together, not what causes what.
SELECT
  feature,
  countIf(n >= 3) AS regulars,
  countIf(n < 3) AS others
FROM (
  SELECT
    n,
    replaceAll(arrayJoin(JSONExtractArrayRaw(assumeNotNull(last_list))), '"', '') AS feature
  FROM (
    SELECT
      distinct_id,
      argMaxIf(properties.features, timestamp, event = 'features_used') AS last_list,
      uniqExactIf(toInt(properties.on_day), event = 'silicon_talked'
        AND toInt(properties.on_day) > dateDiff('day', toDate('1970-01-01'), today()) - 7) AS n
    FROM events
    WHERE event IN ('features_used', 'silicon_talked') AND properties.who = 'person' AND timestamp >= now() - INTERVAL 14 DAY
    GROUP BY distinct_id
    HAVING countIf(event = 'features_used') > 0
  )
)
GROUP BY feature
ORDER BY regulars DESC, others DESC
```

```sql
-- name: screens
-- The screens people open, and on which one a session ends.
SELECT
  screen,
  uniqExact(account) AS accounts,
  uniqExact(session) AS sessions,
  count() AS opened,
  countIf(place = last) AS ended_here
FROM (
  SELECT account, session, last, place, replaceAll(arrayElement(list, place), '"', '') AS screen
  FROM (
    SELECT account, session, list, length(list) AS last, arrayJoin(range(1, length(list) + 1)) AS place
    FROM (
      SELECT distinct_id AS account, properties.session AS session, JSONExtractArrayRaw(assumeNotNull(properties.screens)) AS list
      FROM events
      WHERE event = 'session_ended' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 30 DAY
    )
  )
)
GROUP BY screen
ORDER BY accounts DESC, opened DESC
LIMIT 200
```

```sql
-- name: controls
-- The controls people use. One that is in server/measure-names.json and not in here is one nobody finds, or nobody needs.
SELECT
  tupleElement(pair, 1) AS control,
  uniqExact(account) AS accounts,
  sum(tupleElement(pair, 2)) AS times
FROM (
  SELECT distinct_id AS account, arrayJoin(JSONExtractKeysAndValues(assumeNotNull(properties.controls), 'Int64')) AS pair
  FROM events
  WHERE event = 'session_ended' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 30 DAY
)
GROUP BY control
ORDER BY accounts DESC, times DESC
LIMIT 300
```

```sql
-- name: uses
-- What is done with each feature, how it ends, and how long it takes.
SELECT
  JSONExtractString(one, 'feature') AS feature,
  uniqExact(account) AS accounts,
  countIf(JSONExtractString(one, 'result') = 'done') AS done,
  countIf(JSONExtractString(one, 'result') = 'cancelled') AS cancelled,
  countIf(JSONExtractString(one, 'result') = 'failed') AS failed,
  medianIf(JSONExtractInt(one, 'ms'), JSONHas(one, 'ms')) AS usual_ms,
  medianIf(JSONExtractInt(one, 'size'), JSONHas(one, 'size')) AS usual_size
FROM (
  SELECT distinct_id AS account, arrayJoin(JSONExtractArrayRaw(assumeNotNull(properties.uses))) AS one
  FROM events
  WHERE event = 'session_ended' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 30 DAY
)
GROUP BY feature
ORDER BY accounts DESC
```

```sql
-- name: settings_changed
SELECT
  JSONExtractString(one, 'setting') AS setting,
  JSONExtractString(one, 'value') AS value,
  uniqExact(account) AS accounts,
  count() AS times
FROM (
  SELECT distinct_id AS account, arrayJoin(JSONExtractArrayRaw(assumeNotNull(properties.settings))) AS one
  FROM events
  WHERE event = 'session_ended' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 90 DAY
)
GROUP BY setting, value
ORDER BY accounts DESC, times DESC
LIMIT 200
```

```sql
-- name: notices
-- Which notifications are opened, and which only disturb.
SELECT
  JSONExtractString(one, 'notification') AS notification,
  platform,
  countIf(JSONExtractString(one, 'was') = 'shown') AS shown,
  countIf(JSONExtractString(one, 'was') = 'opened') AS opened
FROM (
  SELECT properties.platform AS platform, arrayJoin(JSONExtractArrayRaw(assumeNotNull(properties.notices))) AS one
  FROM events
  WHERE event = 'session_ended' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 30 DAY
)
GROUP BY notification, platform
ORDER BY shown DESC
```

```sql
-- name: volume
-- What we use of the plan this month.
SELECT event, count() AS events
FROM events
WHERE timestamp >= toStartOfMonth(now())
GROUP BY event
ORDER BY events DESC
```

## Health and cost

| What | Seen in | Not in PostHog |
| --- | --- | --- |
| A message gets no answer | `answers`, `answer_failed`, `turns_ended` | The error's own words stay in the silicon's log, for its custodian |
| Answers are slow | `first_ms` and `ms` in `turns_ended`, `took` of `answers` | |
| An AI account is signed out or used up | `answer_failed` with `signed_out` or `limit` | |
| Beetle's server breaks or is slow | `requests`, by `build` | The error itself is in the server's own log |
| Beetle feels slow | `times` in `session_ended`: starting, opening a chat | |
| Calls fail | `call_ended` with `missed`, `unanswered`; `calls` in `session_ended` with `failed`, `lost`, `poor` | |
| Apps break | `app_broke` | The full report. For iPhone and iPad it is in Xcode's Organizer. |
| Old apps in use | `versions` | |
| Counting itself broke | the alert "nothing came in for a day" | The admin panel shows when the last events went out, how many wait, how many were dropped, and how many people said yes or no |

Is Beetle up at all? PostHog can't say that, because a server that is down sends nothing. `/healthz` is there for it,
asked from outside.

**What it costs.** PostHog's free plan has 1 million events a month, 1 project, 5 alerts, 1 year of history and needs no
card. It counts events, and not how much is in one. That is why a whole session is one event:

| For one person on a day they use Beetle | Events |
| --- | --- |
| Sessions, on all their devices | 3 to 5 |
| Turns, one event for each hour with any | 3 to 6 |
| Opened, talked | 2 to 4 |
| Everything else: signing in, calls, invitations, features, errors, organizations | 1 |
| **Together, about** | **14** |

The sums are at most some tens of thousands a month, and a visit to the site is one event. So a million holds about
2,200 people who are there every single day, and more when many come on some days only. With an event for every tap it
would hold a few dozen.

Beyond the million PostHog drops events and Beetle doesn't notice. The paid plan costs nothing until the million is
used, then about $0.00025 for each event about an account, and keeps 2 years. Because history ends after a year, the
product manager writes down the week's numbers every Monday.

## Asking

One small card asks, and it is the only thing anybody has to look at.

- **Where it is.** On the web and on a computer in the sidebar, above the foot bar. On a phone at the foot of the list
  of chats. On our site in a corner. It never covers anything, never blocks anything, and never comes up by itself over
  a chat or a call.
- **When it comes.** The card that tells is there from the start. The card that asks waits until a silicon has answered
  them for the first time: a birthday, the terms and one more question in a row are too much, and before that nobody
  knows yet what Beetle is. Until then nothing is counted about them, so we never learn how they set it up. Who wants to
  can turn it on in Settings before. On our site either card is there at once.
- **What is on it.** A title, three sentences, two buttons and a link to the privacy page. The two buttons are the same
  size, the same weight and the same colour. Neither is hidden, greyed or asked about again.
- **When it goes.** With an answer. A line says what it did, for a few seconds in the card's place. Until there is an
  answer the card stays where it is, also on the next day. There is no cross to close it, because that would be a third
  answer.
- **Who gets which.** The server decides and says so. An app never works it out.

| Where they are | The card | When counting begins |
| --- | --- | --- |
| The EEA, the UK, Switzerland, India, wherever the country is not known, and in Beetle wherever a browser asks not to be tracked (`Sec-GPC: 1`, `DNT: 1`) | `ask` | After a yes. Before it nothing is counted, and a visitor gets no id. |
| Anywhere else | `tell` | Once the card was in front of them for four seconds, or with a yes. A no stops it and deletes what there was. |
| On our site, in a browser that asks not to be tracked | none | Never: it has said no by itself. What there was of an earlier visit is deleted. |

**The countries** are a setting, `BEETLE_ASK_FIRST`: two letters for each, `EEA` for all of it, or `ALL`. Unless a host
says otherwise it is `EEA,GB,CH,IN`. India is on it from the start: its law on personal data asks for consent and is
known to be coming, and who is asked today need not be asked again then. Should a country join later, whoever was told
there and not asked is shown the card that asks, and is not counted until they say yes.

**Where somebody is** comes from two time zones: the device's own, and the one set at Silicon Accounts. One of them in a
country that asks first is enough. Only whether a yes has to come first is written down, and not the zone. Somebody who
travels to such a country is asked there. The internet address is not looked at for this.

**The answer** belongs to the account and holds on all its devices. Kept with it, on our server alone: yes or no, which
version of the words, when, on what, whether they were asked or told, and their earlier answers.

**Our site and Beetle are two things to agree to.** A visitor's answer is kept in their browser, for a year. When they
sign in, a yes there is no yes here, and having been told there is not having been told here: the account gets its own
card. A no is carried over, unless the account has an answer already. The same the other way round: a no in Beetle on
the web holds for the site in that browser, a yes does not.

**Privacy choices** stands at the foot of every page of the site, for whoever is not signed in. It opens the card again,
whatever was answered, and says above the buttons how it stands now. Where the browser has said no, it says so, and has
one button to close it. Whoever is signed in has it in Settings.

**When the words change** in what they promise, `WORDS` in `server/measure-asking.js` goes up. Whoever said yes, or was
told, is then shown the card again, and nothing is counted before that. Whoever said no is not asked again.

### The words, as they are shown

They come from the server with every answer, so they are the same everywhere and no app holds its own. Why they are as
they are is in [`docs/sensitive-words.md`](sensitive-words.md), and a new wording is made there first.

| In Beetle | The card that asks | The card that tells |
| --- | --- | --- |
| Title | Help us make Beetle better? | Using Beetle helps improve it |
| Text | With your OK, Beetle tells us how you use it: which parts, on what device, and what breaks. Never what’s in your chats, calls or files. You can change your mind any time in Settings. | Beetle tells us how you use it: which parts, on what device, and what breaks. Never what’s in your chats, calls or files. Turn it off here, or any time in Settings. |
| Link | What we’d see | What we see |
| No | No thanks | Turn it off |
| Yes | Yes, that’s OK | Keep it on |
| After a no | OK, it stays off. We won’t ask again. | It’s off. We’re deleting what we had. |
| After a yes | Thank you. You can turn it off any time in Settings. | Thank you. You can turn it off any time in Settings. |

| On our site | The card that asks | The card that tells |
| --- | --- | --- |
| Title | Help us make this site better? | Your visit helps us improve this site |
| Text | With your OK, we see which pages you read, how you found us and on what device. A cookie of ours remembers this browser for a year. You can change your mind at the foot of any page. | We see which pages you read, how you found us and on what device. A cookie of ours remembers this browser for a year. Turn it off here, or at the foot of any page. |
| Link | What we’d see | What we see |
| No | No thanks | Turn it off |
| Yes | Yes, that’s OK | Keep it on |
| After a no | OK, it stays off. | It’s off. We’re deleting what we had. |
| After a yes | Thank you. You can change your mind at the foot of any page. | Thank you. You can turn it off at the foot of any page. |

A screen reader says what is on the button and what it does: *No thanks, don’t share how I use Beetle*, *Yes, that’s OK,
share how I use Beetle*, *What we’d see, on our privacy page*, *Turn it off, don’t share how I use Beetle*, *Keep it on,
share how I use Beetle*, *What we see, on our privacy page*, *No thanks, don’t share how I use this site*, *Yes, that’s
OK, share how I use this site*, *Turn it off, don’t share how I use this site*, *Keep it on, share how I use this site*.
The line afterwards is read out once, calmly, and the focus stays where it is.

If something was counted before, for example because they were told elsewhere and came to a country that asks first, a
no on the card that asks says *It’s off. We’re deleting what we had.*

| Privacy choices | |
| --- | --- |
| At the foot of the page | Privacy choices |
| How it stands | It’s on in this browser. · It’s off in this browser. |
| The browser asks not to be tracked | We look at which pages people read, to improve this site. Your browser asks sites not to, so it’s off here. |
| To close that | Close |

| Settings → Privacy | |
| --- | --- |
| The switch | Share how I use Beetle |
| Below it | Which parts, on what device, and what breaks, so we know what to fix. Never what’s in your chats, calls or files. |
| After that, in a work account | This is for Beetle’s team. What {organization}’s admins see is separate, and this switch doesn’t change it. |
| Its link | What we see |
| Turned on, turned off | Thank you. · It’s off. We’re deleting what we had. |
| An organization turned it off | Your organization turned this off for everyone. |
| The copy | Get a copy |
| Below it | Everything we have about how you use Beetle, as a file. |
| No copy, within the hour | You had a copy less than an hour ago. Please try again a little later. |
| No copy, now | We can’t make your copy right now. Please try again later. |
| No copy, on our site | We have nothing from this browser. |
| Deleting | Delete what we have |
| Below it, while the switch is on | It starts over after that. To stop it, turn it off above. |
| Below it, while it is off | It’s off, so nothing new is added. |
| The question | Delete what we have about how you use Beetle? |
| Its buttons | Keep it · Delete it |
| Afterwards | We’re deleting it. That can take a few days. |

| An organization’s settings, for its owners | |
| --- | --- |
| The switch | Let people here share how they use Beetle |
| Below it | Which parts, on what device, and what breaks, so we know what to fix. Never what’s in chats, calls or files. It’s for Beetle’s team, and separate from your Activity page. Everyone can turn it off for themself. |
| Its link | What we see |
| Turned on | Thank you. It’s up to each person again. |
| Turned off | It’s off for everyone here. We’re deleting what we had. |

Nowhere do we say that an organization "doesn't see it". We don't hand over what is counted, but its owners and admins
have a page of their own, *Activity*, with the days, devices, silicons and numbers of each person there. No switch of
this document changes that page.

## Privacy

### How we read the rules

This is not legal advice, and somebody who knows the law should read this part once.

- **The EU's rule on cookies** is about reading or storing something on someone's device, whatever it is for. What a
  window tells about itself falls under it as much as a cookie does. So where that rule holds, all of it waits for a
  yes, and a no costs nothing.
- **India's law on personal data** asks for consent, and it is known to be coming. There too nothing is counted before a
  yes, from the first day.
- **Anywhere else** the ground is our legitimate interest in knowing whether Beetle works: no names, told beforehand, as
  easy to refuse as to accept.
- **The data goes to the US** (PostHog's US Cloud). PostHog's data processing agreement covers that and can be signed on
  the free plan. It has to be signed before the first event.
- **How old a visitor of the site is, we don't know.** What they read is joined to an account only once that account has
  passed the age step and may be counted itself. If that is not within a day, or it turns out to be somebody under 18,
  their visits are deleted.
- **See, correct, delete:** Settings has a copy, a deletion and the switch. On the site *Privacy choices* turns it off
  and deletes, and the privacy page links to the copy (`/api/measure/copy`).

### To set in PostHog, by hand, before the first event

| What | Where |
| --- | --- |
| Time zone: UTC | Settings → Project → General |
| IP data capture: discard | Settings → Project → General. PostHog looks up the country first and lets go of the address then. |
| The GeoIP transformation on. After it a second one, *Filter Properties*, that drops everything the lookup adds but the country, on the event and on the person. Its list is below. | Data pipeline → Transformations. Until this stands, `BEETLE_MEASURE_PLACE` is not set, and no address is sent. |
| Session replay, autocapture, heatmaps, web vitals, error tracking: off | Settings, each in its own part |
| The data processing agreement, signed by somebody who may sign for us | the organization's legal page |
| Only Beetle's team has access, each with two-step sign-in | the organization's members |

The list for *Filter Properties*. Only the country's name and its two letters are left:

```text
$geoip_city_name, $geoip_city_confidence, $geoip_subdivision_1_name, $geoip_subdivision_1_code, $geoip_subdivision_2_name, $geoip_subdivision_2_code, $geoip_continent_name, $geoip_continent_code, $geoip_postal_code, $geoip_latitude, $geoip_longitude, $geoip_accuracy_radius, $geoip_time_zone, $set.$geoip_city_name, $set.$geoip_city_confidence, $set.$geoip_subdivision_1_name, $set.$geoip_subdivision_1_code, $set.$geoip_subdivision_2_name, $set.$geoip_subdivision_2_code, $set.$geoip_continent_name, $set.$geoip_continent_code, $set.$geoip_postal_code, $set.$geoip_latitude, $set.$geoip_longitude, $set.$geoip_accuracy_radius, $set.$geoip_time_zone, $set_once.$initial_geoip_city_name, $set_once.$initial_geoip_city_confidence, $set_once.$initial_geoip_subdivision_1_name, $set_once.$initial_geoip_subdivision_1_code, $set_once.$initial_geoip_subdivision_2_name, $set_once.$initial_geoip_subdivision_2_code, $set_once.$initial_geoip_continent_name, $set_once.$initial_geoip_continent_code, $set_once.$initial_geoip_postal_code, $set_once.$initial_geoip_latitude, $set_once.$initial_geoip_longitude, $set_once.$initial_geoip_accuracy_radius, $set_once.$initial_geoip_time_zone
```

### For the privacy policy

This is what the code does, for whoever writes the policy, the terms and the questions in the app stores. What is not
here is not collected for this.

| What is collected | Events | Why |
| --- | --- | --- |
| **That an account came and how:** first sign-in, the page or link it came by, the site it came from and the marks on a link of ours | `signed_in`, `sign_in_steps` | To know which ways in work |
| **Setting up:** which step was on screen, whether connecting an AI account and starting a silicon worked | `setup_step_seen`, `ai_account_tried`, `silicon_started` | To find where people get stuck |
| **Days of use:** on which days somebody opened Beetle and talked with a silicon, and whether notifications are on | `beetle_opened`, `silicon_talked` | To know whether Beetle is useful |
| **How Beetle is used:** screens, controls, features with their size, length and result, settings that were changed, notifications shown and opened | `session_ended`, `features_used` | To make better what is used, and to drop or explain what isn't |
| **Answers of silicons, as numbers:** how long until the first word and the end, which model and provider, how many tools, whether it was stopped or failed and why | `turns_ended`, `answers`, `answer_failed` | To keep answers fast and working |
| **Calls, as numbers:** audio or video, length, quality, how it ended, whether with silicons or people, how many | `call_ended`, `session_ended` | To keep calls working |
| **Inviting and organizations:** that something was shared or taken up, that an organization or team was made or changed, which role; a random number we made up for the organization | `invite_made`, `invite_accepted`, `organization_made`, `organization_changed` | To know whether Beetle helps teams |
| **The device:** kind, system and its version, browser, app version, language, time zone, size class of the window, kind of connection, light or dark | with `session_ended`, `site_visited` | To make Beetle work well on what people have |
| **The country,** looked up from the internet address, which is then thrown away. No region and no city | with `beetle_opened`, `session_ended`, `site_visited` | To know where Beetle is used, and in which languages it should speak |
| **Speed and errors:** how long starting and opening took, and where in our code something broke | `session_ended`, `app_broke`, `requests` | To repair Beetle |
| **On our site, without an account:** pages seen in their order, controls used, where they came from, whether they were there before | `site_visited` | To know what people want to know, and which of it brings people who stay |

**Never collected for this:** what people or silicons write or say; names, emails, phone numbers, ids and pictures;
files, their names and contents; words searched for; links; prompts and DNA; recordings and transcripts; who talks with
whom; birthdays, and which festivals Beetle celebrates with somebody; keys and passwords; anything from a phone or
computer that was opened to a silicon; health and where somebody is on the map. No screen is recorded.

| | |
| --- | --- |
| **Who handles it** | Beetle's own server, which checks it and sends it on. PostHog Inc., San Francisco, keeps and adds it up for us on servers in the US, under a data processing agreement. Nobody else. |
| **Who sees it** | Only Beetle's team. Our server can put a name to an account's number, to help somebody or to ask how it is going. An organization gets none of it from us. What its owners and admins see of how Beetle is used there is a page of their own, whether this is on or off. |
| **How long** | One year, then PostHog deletes it. Somebody who has not been here for a year is deleted whole. After a no or "Delete", it is gone there within days, and from backups within about two weeks. The answer itself (yes or no, when, to which words) is kept on our server as long as the account is here, because we have to be able to show it. So is that a silicon has answered them once, until they say no: before that they are not asked. |
| **The internet address** | In our server's memory for as long as the session lasts, three hours at most, and never written down there. PostHog gets it with the event, looks up the country and discards it. |
| **On the device** | For an account nothing beyond its sign-in. On our site two cookies of ours, both for a year: `beetle_count` with the answer, and `beetle_visitor` with a random id and where they came from the first time. The second only once they may be counted, and it goes with a no or when they sign in. In a browser that asks not to be tracked there is neither. |
| **Not done** | Nothing is sold or given to anybody for their own use. No adverts, no profiles for adverts, no following on other companies' sites or apps, nothing that decides about a person. No training of models. |
| **Their rights** | Settings → Privacy: the switch, a copy as a file, deletion. On the site: *Privacy choices*, at the foot of every page. A browser that asks not to be tracked is a no on the site, and in Beetle it is asked first. For everything else, write to us. |
| **Under 18** | Nothing is sent about an account before it passed the age step. |

For the app stores: *product interaction*, *other usage data*, *coarse location*, *crash data* and *performance data*,
linked to the person, for analytics, and not for tracking.

## How it is built

No SDK anywhere. The server knows nearly everything that matters, because every message, call and sign-in passes through
it. An SDK in an app would send straight to PostHog, past our check and past the off switch, and would bring device
details along. The one thing an SDK does better is a full crash report. For iPhone and iPad, Apple collects those
(TestFlight, App Store). The apps for Mac, Android and Windows come from our own site, so nobody does it for us. There
`app_broke` says that a release breaks, and where it was. If that is not enough, the app asks the person whether it may
send the full report, to Beetle's server and not to PostHog, because a report can hold anything.

### Files

| File | What is in it |
| --- | --- |
| `server/measure-list.js` | **The list**: each event, its properties, the allowed values, and the question it answers. Nothing else. |
| `server/measure-names.json` | **The names** of screens, controls, features, settings, times and notifications. One file for all apps. |
| `server/measure.js` | `say(session, event, properties, req)` and `add(event, properties)` for sums. Checks against the list, adds what goes with every event, holds "once a day" and "once an hour", the turns, and what a no does. Helpers that keep a hook to one line. |
| `server/measure-asking.js` | **The words** of the card and of Settings, who has to say yes first, and what an answer means |
| `server/measure-window.js` | `/api/measure`: the card's state, the answers, what windows tell, the copy, visitors and their cookies |
| `server/measure-zones.js` | Which country a time zone is in |
| `server/measure-hooks.js` | **The hooks**: every place where Beetle's server tells of something. It listens, and the other files know nothing of counting. |
| `server/posthog.js` | The queue, the sending, the deleting and the copy. Knows nothing of Beetle. |
| `server/measure-people.js` | `data/records/people/<uuid>.json`: uuid, id, since when, what they were shown and answered. `idOf(uuid)` tells the admin panel whose a uuid is, also for guests, who have no Home. **`whose(account)`** is the one function that says `account`, `org`, `role` and `who`; what organizations know comes from the hooks (`whoseIs(fn)`). **`ageIs(fn)`** is given the way to ask whether somebody passed the age step (`server/routes-trust.js`): without it nobody has, and nothing is sent. Beside the records: the uuid made up for each organization, and which of them turned it off. |
| `server/admin-numbers.js` | The queries above, under the same names, and the asking. It belongs to the admin panel ([`docs/admin.md`](admin.md)). |
| `web/measure.js`, `web/measure.css` | The card and the records on the web and on our site. Its top says what the page has to call. |
| `tools/dev/posthog-dashboards.js` | Makes the dashboards and the alerts from this document |
| `test/measure.test.js`, `test/measure-hooks.test.js`, `test/standins/posthog.js`, `test/standins/measure.js` | The tests, of the parts and of a whole Beetle, a PostHog that runs on this machine, and Beetle's answers about counting for whoever works on an app |

Settings of the host, in `server/config.js`. Without them nothing is sent, asked or deleted.

| Setting | What for |
| --- | --- |
| `BEETLE_POSTHOG_TOKEN` | Sending: the project's token |
| `BEETLE_POSTHOG_SEND_URL` | Sending: `https://us.i.posthog.com` unless set |
| `BEETLE_POSTHOG_FROM` | The day it begins: `2027-02-01` (midnight UTC), or a moment, `2027-02-01T09:00+01:00`. Nothing is sent from before it, and no card is shown. Left out: at once. If it can't be read, nothing is sent at all. |
| `BEETLE_ASK_FIRST` | Where a yes has to come first: `EEA,GB,CH,IN` unless set. Countries by two letters, `EEA`, or `ALL`. |
| `BEETLE_MEASURE_PLACE` | `1`: PostHog may look up the country. Only once it is [set up there](#to-set-in-posthog-by-hand-before-the-first-event) to keep nothing but the country. Without it no address is sent. |
| `BEETLE_POSTHOG_PROJECT`, `BEETLE_POSTHOG_URL` | For reading and deleting: the project's number, and `https://us.posthog.com` unless set |
| `BEETLE_POSTHOG_READ_KEY` | A key that may only read (`query:read`): for the admin panel, and for the copy somebody asks for |
| `BEETLE_POSTHOG_DELETE_KEY` | Deleting what was counted: a key that may change persons, and nothing else (`person:write`). Without it a deletion waits. |
| `BEETLE_MEASURE_SHOW` | `1` prints what goes out, or why it doesn't. For trying it in dev mode. |

The project token is made to be public, but no app needs it here, so it is written down nowhere. Whoever has it can send
false numbers.

### The hooks

All of them are in `server/measure-hooks.js`. The other files only say that something happened, to whoever listens, and
know nothing of counting. What goes on from there are words of the list and numbers, never an object that holds more. It
all happens after the work is done, and a mistake in it reaches nobody: on a live server it is a line in the log.

| The place | How it says so | What is told |
| --- | --- | --- |
| `index.js`: `on`, where every address is registered | `hooks.counted(method, pattern, handler, opts)` stands around each one: `SAYS` there has the addresses something is said of, `SAYS_FAILED` those where a failure is | `invite_made`, `invite_accepted`, `organization_made`, `organization_changed`, `ai_account_tried`, `beetle_opened` with `features_used`; that somebody wrote to a silicon and waits; and `requests`, with the address as written in the code, never the one asked for, which holds ids |
| `index.js`: what starts a silicon | `hooks.starting(fn)` | `silicon_started`, for the first start alone, whoever asked for it |
| `auth.js`: how a sign-in goes | `onSignIn(fn)`: started, finished, refused, expired, failed, and taken up by an app | `sign_in_steps`, and `signed_in` with the door and who they were on our site. Where they came from travels with the sign-in, which the server keeps: `/auth/start?from=/guides`, or `back`. |
| `supervisor.js`: a silicon's turn | `onTurn(fn)`: each step, and the end | how long until the first step and until it was done, the model, how many tools, and what went wrong (`blocked.classify`): `silicon_talked`, `answer_failed`, `answers`, `turns_ended`. A turn nobody waits for is its custodian's, or whose work it is in an organization, as `alone`. |
| `feed.js`: what comes in for somebody | `onHeard(fn)`: a new message, a call | the answer itself, as soon as it is in the chat; `call_ended`, and `silicon_talked` by `call` |
| `orgs.js` | asked, when it is needed | `account`, `org` and `role` |
| `routes-trust.js`: the age step, leaving, and the copy of one's data | `people.ageIs`, `measure.welcome`, `measure.forget`, `measure.copyFor` | nothing about anybody before they passed it, and nothing left of who goes |
| `index.js`: beginning and ending | `hooks.register(on)`, `hooks.start()`, `hooks.close()` | the addresses of `/api/measure`; what waits goes among the goodbyes |

**When an answer counts.** A message of the silicon in the chat is the answer, and from then on they can be shown the
card that asks. The turn goes on, and its numbers are told when it is over. Many silicons answer everybody in one
session and read a message while they are at something else: then no turn ends for it, and a minute after the last sign
of work it is settled without. A failure after an answer is no failed answer.

**What nobody has to do:** tell the hooks of a new address. It is in `requests` by itself. Only if something should be
said of it does it need a line in `SAYS`, and a test makes sure that every address named there is one there is.

### Checking

`say` refuses the whole event when the name is not on the list, a property is not on it, a needed one is missing, or a
value is not allowed. A value is one of a few words, a whole number, a uuid, a version (numbers and dots), the id of our
own build, or something that stands in our own code: a page, a route, a feature, an error code, a file with a line.
Those are looked up, not just compared with a pattern. Two come from outside and are cut to what they may be: the name
of the site somebody came from, and the marks on a link of ours. There is no kind for free text, and a test makes sure
that none is ever added. In tests and in dev mode a refusal is an error. On the live server it is one line in the log
with the names of the event and the property, never the value, and the same line once an hour at most.

### Sending

- `say` only puts the event in a list in memory and returns. It never throws, returns no promise, and nobody waits for
  it.
- Every 10 seconds, or at 100 events, one request goes to `POST /i/v1/analytics/events`, packed with gzip, with 10
  seconds to answer. Never two at once. When nothing waits, nothing is sent and no timer runs.
- **Each event keeps its `uuid`** on every try, so nothing counts twice. For "once a day" events it is made from the
  account, the event, the day and the rest of what makes it one. After a restart the same event may go again, and
  PostHog drops the double if it is still the same date in UTC. If not, it does no harm: the queries count days and
  accounts, not events.
- No answer, 408, 429 or 5xx: again after 5 seconds, then 10, 20 and so on up to 15 minutes, with some chance in it, or
  when `Retry-After` says. From the answer's `results` only those marked `retry` go again.
- 400, 401, 413: dropped, with one line in the log. 402 (the plan is used up): dropped, and next tried after an hour.
- At most 5,000 events wait. Then the oldest go, and are counted as dropped.
- When Beetle stops, it has one second to send what is left, next to its other goodbyes. What it can't send goes to
  `data/measure/queue.jsonl` and out after the start. A crash loses at most ten seconds, and the sums of that hour.

### Off, deleting, and the copy

- A no means: nothing more is sent, what waits about the account goes (events, turns, sessions), and PostHog is told to
  delete the person and their events (`persons/bulk_delete`, with `delete_events`). It is asked until it says yes, over
  restarts too, and once more an hour later, because something may still have been on its way. Backups at PostHog go
  about two weeks later. Who was never sent is not made known there by asking.
- "Delete what we have" does the same and leaves the answer as it is.
- A yes after that starts from nothing, once that deletion is done.
- An account that is removed from Beetle, or has not been seen for a year, is deleted there in the same way, and so is a
  visitor after a year. Of an account that is removed nothing stays on our server either: not its answer, and not that
  it was here. PostHog lets events go after a year by itself, but it keeps the person until someone deletes them. A paid
  plan keeps two years, so the privacy page changes first.
- An organization's owner can turn it off for everyone in it. Nobody can turn it on for someone else.
- **The copy** is a file with what PostHog has about them, as it is there, and all that our server keeps about them for
  this. What they did in the last few hours may not be in it yet, and it says so. Once an hour for each person. It needs
  the key that reads.

### Reading

That is the admin panel's work, in `server/admin-numbers.js`. What it has to know:

- `POST <BEETLE_POSTHOG_URL>/api/projects/<project>/query/` with `{ query: { kind: "HogQLQuery", query }, name }`.
  Without a `LIMIT` at most 100 rows come.
- PostHog allows 3 questions at once, 240 a minute and 10 seconds for each. So: at most 2 at once, each answer kept 15
  minutes, and asked again only when someone looks. On 429 it waits as long as `Retry-After` says, and shows the last
  answer with its time.
- A sum with nothing in it may come as `null`. It means 0.
- Accounts without a name (they turned it off meanwhile, or were removed) are not shown.

PostHog advises its *Endpoints* (a saved query with its own address) for anything that is asked again and again, and
says the query API will cost money some day. All queries are in one file, so moving is a small job when that day comes.
The key then needs `endpoint:read` too.

### How it is tested without the network

`test/standins/posthog.js` is a small server that keeps what it was sent and can be told to be slow, silent, broken or
full.

- **The leak test.** A whole life: read the site, sign in, connect, make a silicon, write, call, share, fail. All names,
  texts, handles and files have a mark in them. Nothing that reaches the stand-in may have the mark, `c:`, `si:` or `@`
  in it, nor an address but the one PostHog looks the country up by.
- **A whole Beetle** (`test/measure-hooks.test.js`), with real sign-ins, an organization, silicons that answer and
  PostHog's stand-in: nothing of anybody before the age step and the card, every change of an organization, calls, the
  leak test once more on all that arrived, a PostHog that never answers, and no token.
- **The list test.** Every event in the code is on the list, and every one on the list is sent somewhere. Each has a
  question. No property takes free text. This document names the same events, records, properties, values, settings and
  words of the card, and has the same queries as `admin-numbers.js`.
- **The quiet test.** With a PostHog that never answers, refuses or is gone, sending a message takes no longer and
  nothing fails.
- **Once means once**, over midnight in the account's time zone, and over a restart.
- **Asked first, told first:** the card that asks only after a silicon's first answer; each country that asks first, an
  unknown one, a browser that asks not to be tracked, other words, a yes, a no, a move to another country, an
  organization, no age step. Nothing from before it, and nothing from before the day.
- **Off means off**, on a second device too, and it deletes.
- **Visitors:** no cookie and no id before they may be counted; joined once, to one account; gone after a no. Their yes
  is none for the account, their no is one. A browser that asks not to be tracked leaves nothing behind.
- **The page**, in a real browser: the card, the two answers, and what leaves the page.
- **The dashboards:** made on the stand-in, and a second run changes nothing.
- **No token, or dev mode:** no request at all. `BEETLE_MEASURE_SHOW=1` prints what would have gone out.
- **Idle:** `test/idle.test.js` holds as it is. A Beetle where nothing happens sends nothing.
- The queries run by hand on invented data in ClickHouse, and the numbers are compared with a second count. PostHog then
  says whether it understands them, which it does while its project is still empty.

### What each app needs

Everything is at one address, **`/api/measure`**, with the app's sign-in as for any other. Nothing in an app decides who
is asked, keeps an answer, or talks to PostHog. An app that can't reach it shows nothing about it and holds nobody up.

**1. How it stands.** Ask when the app comes to the front after a sign-in or a start, and after an answer. Best each
time it comes to the front: where a yes has to come first, the card is there only after a silicon's first answer, and
this is how the app finds out. `zone` is the device's time zone. Leave it out and a yes always has to come first.

`GET /api/measure?zone=Asia/Kolkata`

```json
{
  "card": "ask", "counting": false, "on": false, "settled": null, "words": 1,
  "text": {
    "card": { "title": "…", "text": "…", "yes": "…", "no": "…", "more": { "text": "…", "link": "/privacy#counting" }, "spoken": { "yes": "…", "no": "…", "more": "…" }, "said": { "yes": "…", "no": "…" } },
    "settings": { "title": "…", "about": "…", "more": {}, "organization": "…", "copy": {}, "remove": {}, "on": "…", "off": "…" }
  }
}
```

| | |
| --- | --- |
| `card` | `ask`, `tell`, or `null`: no card now. Take one away that is up. It can be `ask` later, without anybody having answered anything. |
| `counting` | Whether the app may tell anything. `false`: it collects nothing. |
| `on` | How the switch in Settings stands |
| `settled` | Why there is no switch: `not_here` and `age`: leave the rows out of Settings. `organization`: the switch is off and can't be pressed, with `text.settings.organization` below it. Otherwise `null`. |
| `words` | The number of these words. Hand it back with an answer. |
| `text` | The words to show, and no others. `link` is an address on the same Beetle: open it in the browser. |

**2. The card.** `text.card` on a small card: title, text, two buttons of the same look, the link. Its place is above
([Asking](#asking)). The first button is `no`, the second `yes`, side by side. They are read out in this order too. It
is a part of the list and not a window over it, and nothing moves the focus to it. `spoken` is what a screen reader says
for the two buttons and the link.

| What happens | Say |
| --- | --- |
| `tell` was in front of them for four seconds (`ask` has no need of it) | `PUT /api/measure` `{ "shown": 1, "zone": "America/New_York" }`. The `1` is `words`. |
| They pressed one | `PUT /api/measure` `{ "answer": "yes", "words": 1, "zone": "Asia/Kolkata" }`, or `"no"` |

Both answer as 1 does. Draw what it says: after an answer the card is gone. After `shown` with `tell`, `card` is still
`tell` and `counting` is `true`: the card stays until they press one. When it can't be sent, the card stays. After an
answer, `said.yes` or `said.no` of the card that was up takes its place for a few seconds, and is read out without
moving the focus.

**3. Settings → Privacy.** Three rows, with `text.settings`:

- The switch: `on`. Pressed: `PUT` as above with `yes` or `no`. After a no, `off` is said once, as the app says such
  things, and after a yes the text `on`.
- `copy`: `GET /api/measure/copy` answers a file, `what-beetle-counted.json`. Hand it to the system's way of saving or
  sharing. 429: they had one within the hour; 503: not now. Show the message that comes with it.
- `remove`: ask with `ask`, `no` and `yes`, then `DELETE /api/measure?zone=…`, then say `done`. The row stays while the
  switch is off: there can still be something to delete.

**An organization's owner** has one more switch, among the organization's settings: `GET /api/measure/organization`
answers `{ "on": true, "here": true, "text": { "title": "…", "about": "…", "more": {}, "on": "…", "off": "…" } }`, and
`PUT` with `{ "on": false }` turns it off for everyone in it. `here: false`: this Beetle counts nothing, leave the row
out. For anybody else both are a 403.

**4. What a window tells.** While `counting` is true, collect records in memory and send them at most once a minute, and
when the app goes to the back:

`POST /api/measure`

```json
{
  "session": "8b0f1e7e-4f0e-4f5b-9a51-0a1b2c3d4e5f",
  "front": 42,
  "about": { "device": "phone", "system": "android", "system_version": "16", "language": "en-IN", "zone": "Asia/Kolkata", "window": "compact", "connection": "wifi", "look": "dark" },
  "did": [
    { "screen": "chats" },
    { "control": "list.search" },
    { "feature": "photo", "result": "done", "ms": 1840, "size": 2345678 },
    { "setting": "look", "value": "dark" },
    { "time": "open_chat", "ms": 210 },
    { "notification": "message", "was": "opened" },
    { "call": "audio", "ms": 61000, "quality": "good", "ended": "left", "people": 2 },
    { "step": "welcome" },
    { "broke": "crash", "place": "running" }
  ]
}
```

It answers `{ "ok": true, "counting": true }`, always and quickly. `counting: false`: throw away what was collected,
collect nothing more, and ask 1 again.

- `session`: a random uuid, made anew with each start and after half an hour in the back. Not written down.
- `front`: seconds in front since the last one that was sent.
- `about`: goes with every request. What it may say is in the table [Device](#records). Leave out what you don't know.
- `did`: in the order it happened, 200 at most. Each record has the property that gives it its name, and those of the
  table [Records](#records). The names are in `server/measure-names.json`. Put the name on the control in the code,
  never work it out from its text. Copy the file into the app, or keep the names in one file of it.
- Nothing is written to disk. What can't be sent goes along with the next one, once, and is then thrown away.
- Never a title, a name, a text, an id, a file name, an address or an error's message, in no field. There is none it
  would fit in, and the server refuses what is not on the list.
- **Errors:** `place` is `start` when it ended while starting, and `running` otherwise. Only the web says a file and a
  line.
- **Notifications:** `POST /api/feed/:tab/here` takes `"notices": "on"` or `"off"` beside `here`: whether this device
  can tell them something. Left out it is not known.
- **The start:** `{ "time": "start", "ms": … }` from being opened until the list of chats can be used, and `open_chat`
  from the tap until the messages are there.

**5. Trying it.** `node test/standins/measure.js` gives Beetle's real answers for somebody who is made up, and prints
each record it took, or refused and why:

```
node test/standins/measure.js --port 4790 --as ask --beetle http://127.0.0.1:4747
```

`--as` is `ask`, `new` (where a yes comes first, before a silicon's first answer: no card yet), `tell`, `yes`, `no`,
`organization`, `young`, `off` or `visitor`. With `--beetle` everything else is passed on to a Beetle that runs here, so
the app can use it as its Beetle. For an app's own tests: `GET /standin` answers all that was asked and every event that
came of it, and `POST /standin/as` `{ "as": "tell" }` begins again as somebody else. In dev mode a real Beetle says in
`refused` what it didn't take.

**What is each app's own:**

| | The card | Other |
| --- | --- | --- |
| Web | `web/measure.js` draws it. The sidebar puts `measure.card()` above its foot bar, and the site's pages call `measure.site()`, which puts it in a corner and *Privacy choices* at the end of the page's `<footer>`. For a visitor `text.choices` has the words for that, and `settled` can also be `browser`: it asks not to be tracked. | A link to sign in says where it was: `/auth/start?from=/guides/first-silicon`, by the path of our own page alone. Controls carry `data-count="composer.send"`, screens are said with `measure.screen('chats')`, and so on: the top of `web/measure.js` has it all. When another account takes the page over, `measure.leave()` comes right before and `measure.read()` right after, so nothing of one is told as the other's. On our site one second in front is enough, because people move on quickly there. |
| iPhone, iPad | At the foot of the list of chats; on iPad in the sidebar | `broke` from MetricKit's crash reports at the next start. `PrivacyInfo.xcprivacy` and the App Store's questions: [what to say](#for-the-privacy-policy). No tracking, so no question by the system. |
| Mac | In the sidebar, above the foot bar | `broke` as above |
| Android | At the foot of the list of chats | `broke` from `ApplicationExitInfo` at the next start. Google Play's Data safety form says the same as the privacy policy. |
| Windows | In the sidebar, above the foot bar | `broke`: a mark that is set when it starts and taken away when it ends well |

Apps that are out there already show no card. In places where a yes has to come first nothing is counted about somebody
who only uses such an app, and elsewhere neither, because they were not told. One answer on the web or in a newer app is
enough for all of them.

### To add an event

1. Write the question. Who will do what differently when they know the answer? If nobody, stop here.
2. Look whether an event we have already answers it. A new screen, control or feature needs only its name in
   `server/measure-names.json`.
3. Does it happen often? Then it is a record in a session or a turn, and no event.
4. Add it to `server/measure-list.js`: name (`thing_happened`), when, properties, allowed values, the question. No free
   text.
5. Add it to the tables above, and to those [for the privacy policy](#for-the-privacy-policy). If it is a new kind of
   thing, the policy changes first, and `WORDS` goes up when the card promised something else.
6. Put one line into `server/measure-hooks.js`: into `SAYS`, if an address does it, or where it listens.
7. Write its query here and in `server/admin-numbers.js`, and put it on a dashboard. An event that is on none goes away
   after three months.
8. Run `node --test test/measure.test.js test/measure-hooks.test.js`.

Changing what an event means: a new name, or raise `list`. Never the same name with a new meaning.

### Who owns what

| Part | Files | |
| --- | --- | --- |
| Analytics | `server/measure*`, `server/posthog.js`, `web/measure.js` and `.css`, its tests and stand-ins, this document | Also the lines in the files of others that say something happened |
| Organizations | `orgs.orgOf` and `orgs.person`, which the hooks ask whose an account is | Checks the words for organizations above against what was built |
| Admin panel | `server/admin-numbers.js` and its other files. Asks `server/measure-people.js` whose a uuid is. | Takes the queries from here word for word, under the same names, and keeps no number of its own. A new or changed query is written here first. |
| Privacy policy, terms, the age step | The pages, and the way to ask whether somebody passed the step | Starts from the tables [for the privacy policy](#for-the-privacy-policy). What they promise can't change without analytics. |
| Apps | The card, the rows in Settings and the records, each in its own app | [What each app needs](#what-each-app-needs) |
| Releases | Marks each release in PostHog | Needs a key that can write |

### In which order

1. *Done.* The list, the checks, the asking, the queue, the deleting, the stand-ins, the tests, the script for the
   dashboards, and the hooks with the organizations and the age step. Nothing is sent yet.
2. Each app gets the card, the rows and the records. The privacy policy, the terms and the age step are written from
   this.
3. In PostHog: [the settings above](#to-set-in-posthog-by-hand-before-the-first-event). Nothing is sent there for trying
   but the one event for the country, which is deleted again: the free plan has one project, and what is in it counts.
4. **Release day.** The token and the day are set on the server with the release, not before. With the first start after
   it the card comes up.
5. **The dashboards**, when the first events are there: `tools/dev/posthog-dashboards.js`, run by hand from a laptop. It
   first says what it would do, and does it with `--write`. A second run changes nothing. It needs its own key that can
   write: `dashboard:write`, `insight:write`, `alert:write`. That key never goes to the server. The panel's key can only
   read. Where the alerts go off is in a file of the product manager's that the script is given, and not in here.
6. After two weeks: do the numbers agree with what we know? Talk with a few people and compare. If they don't, the
   counting is fixed first. The line stays as it was written down.

Nothing from before the first day is added later. People had not been told.

## Where this comes from

"Designing with Data" (Rochelle King, Elizabeth Churchill, Caitlin Tan), read whole: from goals to bets to tests, what
small groups can tell, and what is fair to the people in a test. "Lean Analytics" (Alistair Croll, Benjamin Yoskovitz),
of which we had a summary and not the book itself: one number at a time, and stages. PostHog's documentation as of 2
January 2027: limits, prices and addresses can change, so look again when building.
