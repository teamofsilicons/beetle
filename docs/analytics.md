# What Beetle counts, and why

Last updated: 2 January 2027. The list, the checks, the sending, the off switch and the script for the dashboards are
built. The places that call them are not ([the hooks](#the-hooks)), so Beetle counts nothing today.

Beetle counts so that the people who make it can answer one question: **does talking with a silicon become a habit, and
if not, where does it stop?** Everything below serves that. What answers no question is not counted.

The numbers live in PostHog. Beetle keeps no second count of its own, so there is one place to look and no two answers.

**Not in this file, on purpose:** figures, targets, guesses about what goes wrong, and ids of real accounts. The product
manager keeps those.

## The rules

1. **Chats are private.** No message, name, email, `c:` or `si:` id, file name, description, prompt, DNA, call,
   transcript, link or search word ever goes to PostHog. No screen recording. No automatic capture of clicks or page
   text.
2. **Only what is on the list goes out.** The list is code ([The events](#the-events)). An event or a property that is
   not on it, or a value that is not allowed, is refused whole. There is no property that holds free text.
3. **A person is their account's uuid**, and nothing else. Beetle's own server puts a name to it, for Beetle's team
   alone.
4. **Nobody is counted before they were told.** Nothing is sent about an account until it was shown the notice. An older
   app that can't show it changes nothing about that. What happened before is not sent later.
5. **Anyone can turn it off**, on every platform, for good. It is kept with the account on the server, so it holds on
   all their devices. Turning it off also deletes what was counted before.
6. **Visitors of the site are never told apart.** Beetle adds up pages and sends sums. No cookie, no id, no banner.
7. **Counting never gets in the way.** It is never waited for. If PostHog is slow, broken or gone, nobody can tell.
8. **One way out.** Only Beetle's server talks to PostHog. Apps and pages tell Beetle's server, which checks.
9. **No key, no counting.** Without `BEETLE_POSTHOG_TOKEN` nothing is sent, and nothing from before the day in
   `BEETLE_POSTHOG_FROM`. Dev mode never sends.

What to know about rule 3: a uuid without a name is still personal data, because Beetle can put the name to it. So the
off switch, the deletion and the privacy page are duties, not courtesies.

What to know about rule 6: without telling visitors apart there is no number of "unique visitors", and no path of one
visitor through the site. That is the price of having no banner, and it is a fair one.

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

Page views, downloads, accounts made in total, silicons made in total, messages sent in total, time spent in the app.
They only go up, or they look good when something is wrong. Long time in the app can mean a slow silicon. Some of them
can be worked out from the events. None of them goes on a dashboard.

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
in. So are those who came with an older app and were shown the notice more than a day later.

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

There are 17: thirteen about an account, and four that are only sums. All come from the server, except the two marked
*window*.

### What goes with every event about an account

| Property | Values | Why |
| --- | --- | --- |
| `platform` | `web` `ios` `android` `macos` `windows` `other` | Where it happened. `other`: from another app, such as Silicon DM. |
| `version` | `1.4.0`: numbers and dots only. Left out on the web. | Which release does well or badly |
| `account` | `individual` `work` `guest` | The three ways in are different |
| `org` | the organization's uuid, for work accounts and guests of one | To count by organization |
| `who` | `person` `team` | To leave ourselves out |
| `on_day` | a whole number: days since 1 January 1970, in the account's time zone | Days are what we count, and a day is theirs, not the server's. The time zone itself is not sent. |
| `list` | a whole number: the version of this list | So that a changed definition is never mixed with the old one |

And for PostHog itself: `$geoip_disable: true`. PostHog only ever sees the address of Beetle's server.

Where a list of values has `other` in it, a word we don't know becomes `other`. Anywhere else it is refused.

### About an account

| Event | When exactly | Properties of its own | The question |
| --- | --- | --- | --- |
| `signed_in` | A new sign-in ended well. Signing in again on the same device says nothing. A first one waits up to a day for the notice, and is then dated when it was. | `visit`: `first` `again` · `door`: `home` `power_users` `guides` `blog` `about` `all_features` `get` `invite` `app` `other` | Who arrives, and through which door? |
| `setup_step_seen` *window* | A step of setting up is on screen for the first time. Once for each step, and never after the first answer. | `step`: `welcome` `connect` `new_silicon` `first_chat` | Where do people stop who never get an answer? |
| `ai_account_tried` | Signing in to an AI account ended, or nothing came for 30 minutes | `outcome`: `connected` `failed` `left` · `provider`: `claude` `chatgpt` `antigravity` `other` | Does connecting work, for each provider? |
| `silicon_started` | A new silicon's first start ended. Later updates of it say nothing. | `outcome`: `running` `failed` · `stage` (when it failed): `account` `files` `check` `apps` `start` · `source`: `form` `request` `adopted` · `took` | Does making one work, and how long do people wait? |
| `silicon_talked` | The first time in a day that a silicon answered them. Once a day for each `way`. | `way`: `chat` `group` `call` · `whose`: `own` `organization` `shared` | **The one number**, staying, leaving |
| `answer_failed` | They wrote to a silicon alone and no answer came. At most once an hour for each `reason`. In a group nobody has to answer. | `reason`: `signed_out` `limit` `error` `silent` · `provider` as above | Do people leave after this? Who needs help today? |
| `beetle_opened` | The first time in a day that Beetle is in front of them. Once a day for each platform. | `notices`: `on` `off` `unknown` (can this device tell them something?) | Who comes and doesn't talk? Which versions are in use? |
| `features_used` | Once a week, for accounts that opened Beetle in it | `features`: a list of ids from `server/features.js`, and nothing else. Without `health` and `where`: that someone shares these is already private. | What do people who stay use, and what does nobody find? |
| `call_ended` | A call they made or were rung for is over | `how`: `answered` `missed` `declined` `unanswered` `failed` · `whom`: `silicon` `people` `both` · `minutes`: `0` `1_5` `6_20` `21_up` · `why` (when it failed): `no_microphone` `no_connection` `other` | Do calls reach people, and do they last? |
| `invite_made` | They shared a silicon, a group or an organization. Once a day for each. | `what`: `silicon` `group` `organization` | Is it worth telling someone? |
| `invite_accepted` | Someone took up such an invitation | `what` as above | Do invitations work? |
| `organization_made` | An organization came into being in Beetle | – | The start of an organization's path |
| `app_broke` *window* | An app or page hit an error nobody caught, or ended badly last time. Once a day for each place. | `kind`: `error` `crash` · `place`: one of our own files and a line, `app.js:120`, or `start` `running` · `build`, on the web | Which release breaks, and where? Never the error's words, which could hold a name. |

`silent` means: ten minutes went by without a single step or word. A silicon that works for an hour and shows it is not
silent. If an answer comes after all, they talked that day.

`took` is always one of `under_5s` `under_15s` `under_60s` `under_5m` `longer`.

`call_ended` with `failed` is the one thing in it the server can't see. The window tells the server, and the server
sends.

### Sums, about nobody

The server adds these up in memory and sends the sums at every full hour. Each has `times` (how often) and `list`. They
are sent with `process_person_profile: false` and a new random id each time, so they belong to no account and make no
person in PostHog. What someone did who turned counting off, or was not told of it yet, is not in the sums either.

| Event | What is added up | Properties | The question |
| --- | --- | --- | --- |
| `site_pages` | Pages of the site that were served | `page`: one of our own pages, or `other` · `source`: `search` `social` `ai` `other_site` `beetle` `direct` | What do people read before they sign in? |
| `sign_in_steps` | Sign-ins, before we know whose they are | `step`: `started` `finished` `refused` `expired` `failed` · `platform` · `door` as above | Do people who begin also arrive? |
| `answers` | Every answer a silicon gave or failed to give, except to our own team | `outcome`: `answered` `stopped` `failed` `silent` · `reason` (when it failed or was silent) as above · `provider` as above · `took` | Is the heart of Beetle healthy and fast? |
| `requests` | What Beetle's server was asked | `result`: `ok` `refused` `broken` · `route`: as written in our code, such as `POST /api/silicons/:h/chat`, only for broken or slow ones, otherwise `all` · `code` (for the same ones, when it was not ok): one of our own error codes, or `other` · `speed`: `quick` `slow` `very_slow` · `build` | Does a release make Beetle slower or break something? |

`speed`: `quick` is under a second, `very_slow` is five or more.

`source` is worked out on the server from the page a visitor came from, and only the word is kept. Robots are left out.
So are browsers that ask not to be tracked (`Sec-GPC: 1` or `DNT: 1`). That is also how a visitor says no.

Why `answers` is a sum and not an event for each message: PostHog then knows the days on which an account talked, and
never when each message was written. It also keeps the number of events small, whatever people do all day.

### What we thought of and left out

- **Silicons deleted, settings changed, files opened, groups made:** no question needs them yet. `features_used` covers
  most.
- **Country, language, device model:** we would like to know, but don't need to.
- **How many messages in a day:** days say enough. If "deep" and "light" use turn out to matter, it comes as a range.
- **PostHog's group analytics:** a paid extra that then bills every event about an account. Counting by `org` in a query
  gives the same answers. It can be added later, but it would only know what was sent after that.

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

Five pages in PostHog, each for somebody. Every chart shows a count beside a share, and releases as marks on the chart.

| Page | For | Shows (queries below) |
| --- | --- | --- |
| **1. Do people stay?** | everyone, every Monday | `regulars_now`, `regulars_weeks`, `stayed`, accounts by state (`accounts`) |
| **2. The way in** | whoever designs the first day | `way_in`, `last_step`, `connecting`, `sign_in_steps`, `invites` |
| **3. Organizations** | product, sales | `organizations` |
| **4. Health** | whoever releases | `answers_days`, `failed_reasons`, `requests_bad`, `broke`, `versions`, `calls`, `volume` |
| **5. Site and features** | whoever writes, whoever designs | `site_pages`, `features` |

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

They are written in PostHog's SQL (HogQL). All 20 were tried on invented data in ClickHouse, which PostHog runs on, and
PostHog itself takes every one of them. The project's time zone is UTC. `on_day` is a day number, so `dateDiff('day',
toDate('1970-01-01'), today())` is today's.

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
-- New accounts by the week they first signed in. `too_early`: their first seven days are not over.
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
  HAVING countIf(event = 'signed_in' AND properties.visit = 'first') > 0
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
  HAVING countIf(event = 'signed_in' AND properties.visit = 'first') > 0 AND countIf(event = 'silicon_talked') = 0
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
  sumIf(toInt(properties.times), properties.step = 'started') AS started,
  sumIf(toInt(properties.times), properties.step = 'finished') AS finished,
  sumIf(toInt(properties.times), properties.step IN ('refused', 'expired', 'failed')) AS not_finished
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
    ifNull(minIf(toInt(properties.on_day), event = 'signed_in' AND properties.visit = 'first'), 0) AS came_day,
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
-- name: answers_days
SELECT
  toDate(timestamp) AS date,
  sum(toInt(properties.times)) AS asked,
  sumIf(toInt(properties.times), properties.outcome = 'answered') AS answered,
  sumIf(toInt(properties.times), properties.outcome IN ('failed', 'silent')) AS failed,
  sumIf(toInt(properties.times), properties.outcome = 'answered' AND properties.took IN ('under_5s', 'under_15s', 'under_60s')) AS within_a_minute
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
  sumIf(toInt(properties.times), properties.result = 'broken') AS broken,
  sumIf(toInt(properties.times), properties.result != 'broken') AS slow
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
SELECT
  properties.platform AS platform,
  properties.whom AS whom,
  countIf(properties.how = 'answered') AS answered,
  countIf(properties.how IN ('missed', 'unanswered')) AS not_reached,
  countIf(properties.how = 'declined') AS declined,
  countIf(properties.how = 'failed') AS failed
FROM events
WHERE event = 'call_ended' AND properties.who = 'person' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY platform, whom
ORDER BY platform, whom
```

```sql
-- name: site_pages
SELECT
  properties.page AS page,
  sum(toInt(properties.times)) AS seen,
  sumIf(toInt(properties.times), properties.source = 'search') AS from_search,
  sumIf(toInt(properties.times), properties.source = 'ai') AS from_ai,
  sumIf(toInt(properties.times), properties.source = 'social') AS from_social,
  sumIf(toInt(properties.times), properties.source = 'beetle') AS from_beetle
FROM events
WHERE event = 'site_pages' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY page
ORDER BY seen DESC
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
| A message gets no answer | `answers`, `answer_failed` | The error's own words stay in the silicon's log, for its custodian |
| Answers are slow | `took` of `answers` | |
| An AI account is signed out or used up | `answer_failed` with `signed_out` or `limit` | |
| Beetle's server breaks or is slow | `requests`, by `build` | The error itself is in the server's own log |
| Calls fail | `call_ended` with `failed`, `missed`, `unanswered` | |
| Apps break | `app_broke` | The full report. For iPhone and iPad it is in Xcode's Organizer. |
| Old apps in use | `versions` | |
| Counting itself broke | the alert "nothing came in for a day" | The admin panel shows when the last events went out, how many wait and how many were dropped |

Is Beetle up at all? PostHog can't say that, because a server that is down sends nothing. `/healthz` is there for it,
asked from outside.

**What it costs.** PostHog's free plan has 1 million events a month, 1 project, 5 alerts, 1 year of history and needs no
card. An account that is there every day makes about 6 events a day, and the sums at most some tens of thousands a
month. That leaves room for roughly 5,000 accounts that come every day. Beyond it PostHog drops events and Beetle
doesn't notice. The paid plan costs nothing until the million is used, then about $0.00025 for each event about an
account, and keeps 2 years.

Because history ends after a year, the product manager writes down the week's numbers every Monday.

## Privacy

### What we need for people in the EU

This is how we read the rules. It is not legal advice, and somebody who knows the law should read this part once.

- **Visitors.** The EU's rule on cookies is about reading or storing something on someone's device. Its data protection
  board says that following someone by their address or browser can fall under it too ([Guidelines
  2/2023](https://www.edpb.europa.eu/system/files/2024-10/edpb_guidelines_202302_technical_scope_art_53_eprivacydirective_v2_en_0.pdf),
  43 and 54–55). So Beetle follows nobody: it adds up what it served and keeps the sum. Whoever asks not to be tracked
  is not even in the sum. We see no need for a banner then.
- **People with an account.** The ground is our legitimate interest in knowing whether Beetle works: little data, no
  names, told beforehand, easy to refuse. They are told on the sign-in page, on the privacy page and in Settings.
- **What a window tells** (the two *window* events, and a call that failed) comes from the person's own device, and that
  is closer to what the cookie rule means. Until somebody who knows the law has said it is fine, it is not sent for
  people in the EU, Norway, Iceland, Liechtenstein, the UK or Switzerland.
  - **How the server knows that, without keeping it.** A sign-in brings the time zone somebody set at Silicon Accounts.
    The server looks at it in the moment a page asks or tells something. It writes nothing about it into the account's
    record and sends nothing of it. The internet address is not looked at.
  - It rather takes too many for Europeans than too few: every zone that begins with `Europe/`, the parts of these
    countries elsewhere (`Atlantic/Canary`, `America/Martinique`, `Asia/Nicosia` and so on), and everybody whose zone is
    missing or names no place, such as `UTC`.
  - The page is told that it may say nothing (`window: false`), so nothing leaves the device in the first place. The
    server would not pass it on either.
- **The data goes to the US** (PostHog's US Cloud). PostHog's data processing agreement covers that and can be signed on
  the free plan. It has to be signed before the first event.
- **See, correct, delete:** the off switch deletes. For a copy, the team exports an account's events in PostHog.

### To set in PostHog, by hand, before the first event

Time zone UTC · "Discard client IP data" on · session replay, autocapture, heatmaps and web vitals off · the data
processing agreement signed · only Beetle's team has access, each with two-step sign-in.

### Words for the privacy page

> **What Beetle counts**
>
> We want to know whether Beetle is useful and where it breaks. So Beetle counts a few things, and we look at the sums.
>
> **When you use Beetle** we count: the days you talk with a silicon, and whether an answer came. The days you open
> Beetle, on which kind of device and which version, and whether it may notify you. From which of our pages you signed
> in, and how far you got with setting up. Which AI services you connected, such as Claude or ChatGPT, and whether that
> worked. Which of Beetle's features you use. How calls end and roughly how long they last. That you invited someone,
> but not whom. Which organization you belong to, as a number without its name. Errors in the app.
>
> **When you read our site** we count how often each page was opened, and whether people came from a search or another
> site. We don't know who you are and don't try to find out. There are no cookies for this.
>
> **What we never count:** what you or your silicon write or say. Names, emails, ids, pictures, files and their names.
> What your silicon is for, and what it knows. Links and searches. Your calls. Where you are. We don't record your
> screen.
>
> **Who sees it.** The numbers are kept by PostHog, a company in the US that does this for us. It gets a random-looking
> number in place of your name, and never your internet address. Only Beetle's team can put your name to that number, to
> help you or to ask how it is going. Your organization can't see it. We don't sell it, and nobody uses it for adverts.
>
> **Turn it off.** Settings → Privacy → Count how I use Beetle. It works for all your devices at once, and deletes what
> was counted so far. Beetle works just the same without it. On our site, turn on "Do Not Track" or "Global Privacy
> Control" in your browser.
>
> **How long.** One year. After that PostHog deletes it.
>
> Sometimes we try two versions of a screen to see which works better. Never with what your silicon says or does.

Words for Settings, the same on every platform. **Count how I use Beetle** – *Days, versions and errors, so we can make
it better. Never what you write, your names or your files.* – link: *What is counted*.

Words below the sign-in button: *Beetle counts how it is used, never what you write. What is counted*

**The notice**, for everyone who was not told when they signed in: the same words in a bar on top, with **Turn off** and
**OK**. Before the day in `BEETLE_POSTHOG_FROM` it begins *From 1 February on, Beetle counts …*. It counts as shown when
it was in front of them for four seconds, or they pressed OK. It is never put over a call. When what it says changes,
`NOTICE` in `server/measure.js` goes up, and nobody is counted until they were shown the new one. An app says which one
it showed.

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
| `server/measure.js` | `say(session, event, properties, req)` and `add(event, properties)` for sums. Checks against the list, adds what goes with every event, holds the notice, the off switch, "once a day" and "once an hour". Helpers that keep a hook to one line. |
| `server/posthog.js` | The queue, the sending and the deleting. Knows nothing of Beetle. |
| `server/measure-people.js` | `data/records/people/<uuid>.json`: uuid, id, since when, told, off or on. `idOf(uuid)` tells the admin panel whose a uuid is, also for guests, who have no Home. **`whose(account)`** is the one function that says `account`, `org` and `who`: the organizations' work fills it in. |
| `server/admin-numbers.js` | The queries above, under the same names, and the asking. It belongs to the admin panel ([`docs/admin.md`](admin.md)). |
| `web/measure.js` | The notice, the two *window* events on the web, and the switch for Settings |
| `tools/dev/posthog-dashboards.js` | Makes the dashboards and the alerts from this document |
| `test/measure.test.js`, `test/standins/posthog.js` | The tests, and a PostHog that runs on this machine |

Settings of the host, in `server/config.js`. Without them nothing is sent, asked or deleted.

| Setting | What for |
| --- | --- |
| `BEETLE_POSTHOG_TOKEN` | Sending: the project's token |
| `BEETLE_POSTHOG_SEND_URL` | Sending: `https://us.i.posthog.com` unless set |
| `BEETLE_POSTHOG_FROM` | The day it begins: `2027-02-01` (midnight UTC), or a moment, `2027-02-01T09:00+01:00`. Nothing is sent from before it, and the notice names it while it is ahead. Left out: there is no such day, and it begins for each account with the notice. If it can't be read, nothing is sent at all. |
| `BEETLE_POSTHOG_PROJECT`, `BEETLE_POSTHOG_URL` | For reading and deleting: the project's number, and `https://us.posthog.com` unless set |
| `BEETLE_POSTHOG_READ_KEY` | The admin panel's: a key that may only read |
| `BEETLE_POSTHOG_DELETE_KEY` | Deleting what was counted: a key that may change persons, and nothing else (`person:write`). Without it a deletion waits. |
| `BEETLE_MEASURE_SHOW` | `1` prints what goes out, or why it doesn't. For trying it in dev mode. |

The project token is made to be public, but no app needs it here, so it is written down nowhere. Whoever has it can send
false numbers.

### The hooks

Where the server already knows that something happened. Each is one line, after the work is done, and hands over values
from the list, never an object that holds more. None of them is in place yet.

| Event | The place | The line |
| --- | --- | --- |
| `signed_in` | `auth.js`: `open` and `appRedeem`, for a new sign-in and not for one more on the same device | `measure.arrived(account, { door, told, req })`. Both travel with the sign-in's `state`, which the server keeps: `door` is `measure.door(where they were)`, `told` the number of the notice the sign-in page showed. |
| `sign_in_steps` | `auth.js`: `interfaceStart`, `interfaceCallback`, `appStart`, `appRedeem` | `measure.add('sign_in_steps', { step, door, platform: measure.from(req).platform })` |
| `ai_account_tried` | `home.js`: `connect`, and `next` when it ended | `measure.trying(session, provider, req)`, then `measure.tried(session, provider, 'connected')`. Half an hour without an end is `left` by itself. |
| `silicon_started` | the deploy route in `index.js`, and adopting | `measure.say(session, 'silicon_started', { outcome, source, took: measure.took(ms) }, req)`, with `stage` when it failed |
| `silicon_talked`, `answer_failed`, `answers` | where a message to a silicon is taken; `supervisor.js`, at each step and where a turn ends (`endTurn`). It sees every client. | `measure.wrote(session, { chat, whose, provider }, req)` · `measure.working(chat)` · `measure.answered(chat, { outcome, reason, provider })`. `chat` only finds the one who waits and goes nowhere. `blocked.classify` gives the reason. A message from another app comes with no `req`. |
| the same in groups | `feed.js`: their message, and a silicon's within ten minutes | `measure.wrote(session, { chat, way: 'group', whose }, req)` · `measure.answered(chat)` |
| `beetle_opened`, `features_used` | `feed.here`: every page and app says each half minute whether it is in front | `measure.opened(session, { notices }, req)`. `explored.js` is given to `measure.know({ features })` and asked once a week. |
| `call_ended`, and `silicon_talked` by `call` | `ringing.js` and `calllog.js`, when Ring's log says a call is over | `measure.say(id, 'call_ended', { how, whom, minutes: measure.minutes(ms) })` |
| `invite_made`, `invite_accepted` | `routes-social.js`, `group-links.js`, and organizations | `measure.say(session, 'invite_made', { what }, req)` |
| `organization_made` | organizations | `measure.say(session, 'organization_made', {}, req)` |
| `site_pages` | `site.serve`, for a page that is ours | `measure.page(req, path)` |
| `requests` | `handle` in `index.js`, not for what streams or uploads. The route as written in the code, never the address asked for, which holds ids: `on` has to keep it. | `measure.request(route, { status, code, ms, who: session })` |
| `setup_step_seen`, `app_broke` | `web/app.js` | `measure.start(onCall)` once signed in, `measure.step('welcome')` and so on |
| beginning and ending | `index.js` | `measure.register(on)`, `measure.know({ routes, pages })` and `measure.start()` before it listens; `await measure.close()` among its goodbyes |
| off for an organization; an account removed | organizations; wherever that will be | `measure.turnOrg(org, false)` · `measure.forget(uuid)` |

### Checking

`say` refuses the whole event when the name is not on the list, a property is not on it, a needed one is missing, or a
value is not allowed. A value is one of a few words, a whole number, a uuid, a version (`^\d+(\.\d+){1,3}$`), the id of
our own build, or something that stands in our own code: a page, a route, a feature, an error code, a file with a line.
Those are looked up, not just compared with a pattern. There is no kind for free text, and a test makes sure that none
is ever added. In tests and in dev mode a refusal is an error. On the live server it is one line in the log with the
names of the event and the property, never the value, and the same line once an hour at most.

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

### Off, and deleting

- `GET /api/measure` answers how it stands: whether anything is counted here, whether they want it, whether they were
  shown the notice, whether a window may tell anything. `PUT` takes `{ on }` from the switch and `{ shown }` from the
  notice. It is kept in the account's record. `say` and the sums look there first.
- Off means: nothing more is sent, waiting events of the account leave the queue, and PostHog is told to delete the
  person and their events (`persons/bulk_delete`, with `delete_events`). It is asked until it says yes, over restarts
  too, and once more an hour later, because something may still have been on its way. Backups at PostHog go about two
  weeks later. Who was never sent is not made known there by asking.
- On again starts from nothing, once that deletion is done.
- An account that is removed from Beetle, or has not been seen for a year, is deleted there in the same way. PostHog
  lets events go after a year by itself, but it keeps the person until someone deletes them. A paid plan keeps two
  years, so the privacy page changes first.
- An organization's owner can turn it off for everyone in it. Nobody can turn it on for someone else.

### From a window

`POST /api/measure` `{ event, … }` takes only events marked *window* in the list, and `call_ended` with `failed`, from
someone who is signed in. At most 20 in a minute for each account. It always answers `{ ok: true }`, so an app never has
to care. The server adds the platform and version from the request, and the app can't say otherwise.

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

- **The leak test.** A whole life: sign in, connect, make a silicon, write, call, share, fail. All names, texts, handles
  and files have a mark in them. Nothing that reaches the stand-in may have the mark, `c:`, `si:`, `@` or an address in
  it. With the hooks it is done once more on a whole Beetle with stand-ins.
- **The list test.** Every event in the code is on the list, and every one on the list is sent somewhere. Each has a
  question. No property takes free text. This document names the same events, properties and values, and has the same
  queries as `admin-numbers.js`.
- **The quiet test.** With a PostHog that never answers, refuses or is gone, sending a message takes no longer and
  nothing fails.
- **Once means once**, over midnight in the account's time zone, and over a restart.
- **Off means off**, on a second device too, and it deletes. **Told first:** nothing before the notice, nothing from
  before the day, nothing for an app that showed an older one.
- **The page**, in a real browser: the notice comes once, and nothing leaves the page before it, after "Turn off", or in
  Europe.
- **The dashboards:** made on the stand-in, and a second run changes nothing.
- **No token, or dev mode:** no request at all. `BEETLE_MEASURE_SHOW=1` prints what would have gone out.
- **Idle:** `test/idle.test.js` holds as it is. A Beetle where nothing happens sends nothing.
- The queries run on invented data in ClickHouse, by hand (`tools/dev/`), and once in PostHog. Its project is empty
  until the first day, and it still says whether it understands a query.

### What each app needs

| | Settings, Privacy: the switch and the link | Other |
| --- | --- | --- |
| Web | `web/hub-sections.js` | `web/measure.js`; the line on the sign-in page |
| iPhone, iPad | `SettingsParts.swift`, `SettingsFind` | `app_broke` from MetricKit's crash reports. `PrivacyInfo.xcprivacy` and the App Store's questions: product interaction and crash data, linked to the person, for analytics, not for tracking. |
| Mac | `SettingsThings.swift` | `app_broke` as above |
| Android | `SettingsPart`, `SettingsSearch` | `app_broke` from `ApplicationExitInfo` at the next start |
| Windows | `SettingsParts.cs` | `app_broke`: a mark that is set when it starts and taken away when it ends well |

Apps that are out there already need nothing: the server sees them as it is. The switch on the web works for them too.

### To add an event

1. Write the question. Who will do what differently when they know the answer? If nobody, stop here.
2. Look whether an event we have already answers it.
3. Add it to `server/measure-list.js`: name (`thing_happened`), when, properties, allowed values, the question. No free
   text.
4. Add it to the tables above, and to the words for the privacy page if it is a new kind of thing.
5. Put one `measure.say(…)` where the server knows it happened, after the work is done.
6. Write its query here and in `server/admin-numbers.js`, and put it on a dashboard. An event that is on none goes away
   after three months.
7. Run `node --test test/measure.test.js`.

Changing what an event means: a new name, or raise `list`. Never the same name with a new meaning.

### Who owns what

| Part | Files | |
| --- | --- | --- |
| Analytics | `server/measure*.js`, `server/posthog.js`, `web/measure.js`, its tests, this document | Also puts the one-line hooks into the files of others |
| Organizations | Tells `measure.js`, in one function, an account's `account` and `org` | Checks the words for organizations above against what was built |
| Admin panel | `server/admin-numbers.js` and its other files. Asks `server/measure-people.js` whose a uuid is. | Takes the queries from here word for word, under the same names, and keeps no number of its own. A new or changed query is written here first. |
| Words | The privacy page (`site/words`), the link at the foot of every page, the words in Settings | Starts from the words above. What they promise can't change without analytics. |
| Apps | The switch in Settings and `app_broke`, each in its own app | The same words everywhere |
| Releases | Marks each release in PostHog | Needs a key that can write |

### In which order

1. *Done.* The list, the checks, the queue, the off switch, the notice, the stand-in, the tests and the script for the
   dashboards. Nothing is sent yet.
2. Organizations are merged. The words for them above are checked, and `whose` is filled in.
3. The hooks, one file after another. The switch on the web.
4. The privacy page and the line on the sign-in page.
5. In PostHog: the settings above. Nothing is sent there for trying: the free plan has one project, and what is in it
   counts.
6. **The day it begins** is set on the server, with the token. Until then the notice says it ahead.
7. **The dashboards**, when the first events are there: `tools/dev/posthog-dashboards.js`, run by hand from a laptop. It
   first says what it would do, and does it with `--write`. A second run changes nothing. It needs its own key that can
   write: `dashboard:write`, `insight:write`, `alert:write`. That key never goes to the server. The panel's key can only
   read. Where the alerts go off is in a file of the product manager's that the script is given, and not in here.
8. Each app gets the switch and the notice with its next release. Until then whoever only uses an older app is not
   counted. One look at Beetle on the web is enough.
9. After two weeks: do the numbers agree with what we know? Talk with a few people and compare. If they don't, the
   counting is fixed first. The line stays as it was written down.

Nothing from before the first day is added later. People had not been told.

## Where this comes from

"Designing with Data" (Rochelle King, Elizabeth Churchill, Caitlin Tan), read whole: from goals to bets to tests, what
small groups can tell, and what is fair to the people in a test. "Lean Analytics" (Alistair Croll, Benjamin Yoskovitz),
of which we had a summary and not the book itself: one number at a time, and stages. PostHog's documentation as of 2
January 2027: limits, prices and addresses can change, so look again when building.
