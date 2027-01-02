# Sensitive words

What Beetle says when it asks for something personal, says what it keeps, says no, or is about to delete something. All
other words of Beetle are written elsewhere. The lines can be copied as they stand.

How to read it: **Now** is what the code or a plan says today. **Wonder** is what somebody may feel or ask themself there.
**New** is what to put in. A dash means that the place has no such line. `{…}` is filled in by the code.

## 1. The voice for such moments

Speak like a good person at a counter: friendly, short, and in no hurry. If you wouldn’t say a line aloud to somebody in
front of you, don’t write it.

1. **Say first what it is for**, then what we ask. One question at a time.
2. **Name what it touches in everyday words.** "Which parts you use", not "usage", "events" or "screens and features".
3. **Calm the one worry people really have**, once, next to the buttons. Three reassurances sound like a warning.
4. **A no is a normal answer.** It is as easy as the yes, stands beside it, looks the same, and gets a friendly reply.
5. **Say what comes next**, and whether it can be undone. Before something is lost, the button says what it does: "Delete it", and not a bare "OK".
6. **When we failed, say so**, and what is safe. When they have to do something, say what. Never that it’s their fault.
7. **When we refuse or take something away: no jokes, no cheer.** What happened, until when, what they can do.
8. **Every "never", "only" and "always" has to be true of the code.** If a softer line would leave a wrong idea, keep the
   harder one. If the true line sounds bad, change the thing and not the line.

| Not this | But this |
| --- | --- |
| Beetle counts how you use it | Using Beetle helps improve it |
| No adverts, and nothing is sold. | Never what’s in your chats, calls or files. |
| Invalid date | That date doesn’t fit. Please check the day, the month and the year. |
| This can’t be undone! Are you sure? | It’s gone for everyone in this chat. |
| Access denied | That’s off on your Mac. You can turn it on there. |
| Something went wrong | That didn’t go out. Your message is still here. |

Words to leave out of such moments: count, track, monitor, collect, data, usage, consent, permission needed, user. In a
product with AI, "learn" and "improve" make people think of training, so they never stand without the line about chats.

## 2. Helping to improve Beetle

Words in the code: `TEXT` in `server/measure-asking.js`. Why there are two cards, and who sees which:
[analytics.md](analytics.md), "Asking".

**Wonder:** *Are they reading my chats? Is this the price of using it? What happens if I say no?* The old lines answered
questions nobody had asked (adverts, selling) and used "count", which sounds like being watched.

**Why the new ones:** the title says what it is good for. The text says what it is, in three things anybody can picture,
and answers the one real worry. The last sentence makes either answer a small one. Nothing is softened: that it is about
*them* ("how you use it") and that we get it ("tells us") stays in both.

### In Beetle, where a yes comes first

| | Now | Version A (take this one) | Version B |
| --- | --- | --- | --- |
| Title | May Beetle count how you use it? | **Help us make Beetle better?** | **May we see how you use Beetle?** |
| Text | It shows us what helps and what breaks. Never what you or your silicons write. No adverts, and nothing is sold. | With your OK, Beetle tells us how you use it: which parts, on what device, and what breaks. Never what’s in your chats, calls or files. You can change your mind any time in Settings. | It shows us what to fix and what to build next: which parts get used, on what device, and what breaks. Never what’s in your chats, calls or files. Settings can stop it any time. |
| Link, after the text | What is counted | What we’d see | What we’d see |
| No | No, don’t | No thanks | No |
| Yes | Yes, count | Yes, that’s OK | Yes |
| Screen reader: the card | its title | its title | its title |
| Screen reader: link | – | What we’d see, on our privacy page | the same |
| Screen reader: no | – | No thanks, don’t share how I use Beetle | No, don’t share how I use Beetle |
| Screen reader: yes | – | Yes, that’s OK, share how I use Beetle | Yes, share how I use Beetle |
| Afterwards, no | – | OK, it stays off. We won’t ask again. | the same |
| Afterwards, yes | – | Thank you. You can turn it off any time in Settings. | the same |

### In Beetle, where it is on until somebody turns it off

| | Now | Version A (take this one) | Version B |
| --- | --- | --- | --- |
| Title | Beetle counts how you use it | **Using Beetle helps improve it** | **We look at what gets used** |
| Text | It shows us what helps and what breaks. Never what you or your silicons write. No adverts, and nothing is sold. | Beetle tells us how you use it: which parts, on what device, and what breaks. Never what’s in your chats, calls or files. Turn it off here, or any time in Settings. | Which parts of Beetle, on what device, and what breaks, so we fix the right things first. Never what’s in your chats, calls or files. Not for you? Turn it off here or in Settings. |
| Link, after the text | What is counted | What we see | What we see |
| No | Don’t count me | Turn it off | Turn it off |
| Yes | That’s fine | Keep it on | OK |
| Screen reader: the card | its title | its title | its title |
| Screen reader: link | – | What we see, on our privacy page | the same |
| Screen reader: no | – | Turn it off, don’t share how I use Beetle | the same |
| Screen reader: yes | – | Keep it on, share how I use Beetle | OK, share how I use Beetle |
| Afterwards, no | – | It’s off. We’re deleting what we had. | the same |
| Afterwards, yes | – | Thank you. You can turn it off any time in Settings. | the same |

**Why A:** it asks for a favour and shows what comes of it, and its buttons say what each does. B is cooler and a little
shorter. Take B if "help us" turns out to sound like begging.

What a screen reader says for a button begins with the words on the button, so that somebody who speaks to their computer
can press it by what they see. The line afterwards takes the card’s place for a few seconds and is read out once, calmly
(`role="status"`), without moving the focus. The link opens a new tab in Beetle.

**Length:** in the sidebar (296 px) the titles fit on one line and the cards are at most one line taller than today’s.

### On our site

| | Where a yes comes first | Elsewhere |
| --- | --- | --- |
| Title | **Help us make this site better?** | **Your visit helps us improve this site** |
| Text | With your OK, we see which pages you read, how you found us and on what device. A cookie of ours remembers this browser for a year. You can change your mind at the foot of any page. | We see which pages you read, how you found us and on what device. A cookie of ours remembers this browser for a year. Turn it off here, or at the foot of any page. |
| Link, after the text | What we’d see | What we see |
| No | No thanks | Turn it off |
| Yes | Yes, that’s OK | Keep it on |
| Screen reader: no | No thanks, don’t share how I use this site | Turn it off, don’t share how I use this site |
| Screen reader: yes | Yes, that’s OK, share how I use this site | Keep it on, share how I use this site |
| Afterwards, no | OK, it stays off. | It’s off. We’re deleting what we had. |
| Afterwards, yes | Thank you. You can change your mind at the foot of any page. | Thank you. You can turn it off at the foot of any page. |

- **Foot of every page:** Privacy choices. It opens the card again as it stands now: the one that tells while it is on,
  otherwise the one that asks. Whoever turns it off there reads "It’s off. We’re deleting what we had."
- **A copy, when there is nothing:** We have nothing from this browser.
- **How it stands,** above the buttons in Privacy choices: It’s on in this browser. · It’s off in this browser.
- **A browser that asks not to be tracked** gets no card. Privacy choices then says: "We look at which pages people read, to
  improve this site. Your browser asks sites not to, so it’s off here." / Close. Without the first sentence nobody knows
  what "it" is.
- The site doesn’t say "We won’t ask again": that answer is kept in this browser only, and only for a year.

### Settings → Privacy

| Place | Now | New |
| --- | --- | --- |
| The switch | Count how I use Beetle / Screens, features, speed and errors, so we can make it better. Never what you write, your names or your files. / What is counted | **Share how I use Beetle** / Which parts, on what device, and what breaks, so we know what to fix. Never what’s in your chats, calls or files. / What we see |
| The same, in an organization | – | … Never what’s in your chats, calls or files. This is for Beetle’s team. What {organization}’s admins see is separate, and this switch doesn’t change it. / What we see |
| Right below it, in an organization | – | **What {organization}’s admins see about you** / The same page they see, with only you on it. We keep it for 90 days. |
| Turned on, said once | – | Thank you. |
| Turned off, said once | Beetle no longer counts how you use it. What was there is being deleted. | It’s off. We’re deleting what we had. |
| Turned off by an organization | Your organization turned this off for everyone in it. | Your organization turned this off for everyone. |
| A copy | Get a copy / Everything that was counted about you, as a file. | **Get a copy** / Everything we have about how you use Beetle, as a file. |
| A copy, asked again too soon | – | You had a copy less than an hour ago. Please try again a little later. |
| A copy, when it fails | – | We can’t make your copy right now. Please try again later. |
| Deleting | Delete what was counted / Counting goes on, unless you turn it off. | **Delete what we have** / It starts over after that. To stop it, turn it off above. |
| Deleting, while the switch is off | – | **Delete what we have** / It’s off, so nothing new is added. |
| Deleting, the question | Delete what was counted about you? / Delete | Delete what we have about how you use Beetle? / Keep it · Delete it |
| Deleting, afterwards | It is being deleted. That can take a few days. | We’re deleting it. That can take a few days. |
| Screen reader: the switch | its title | Share how I use Beetle, on / off |

**In an organization, never "your organization doesn’t see it".** We don’t hand it over, but its owners and admins have a page
that shows much the same about a person, by name: on which days, on what kind of device, which silicons and how much. A
sentence that is true of our numbers alone would calm somebody about the very thing their admins can see.

### An organization’s settings, for its owners

**Wonder:** *Am I giving my people away? Do I get to see what they do?* The switch doesn’t share anything in their name: on
means that each of them decides. So its title says "let". Off doesn’t touch the organization’s own Activity page, so the
text keeps the two apart.

| Place | Now | New |
| --- | --- | --- |
| The switch | Share how people here use Beetle / Which parts, on what device, and what breaks, so we know what to fix. Never what’s in chats, calls or files. Everyone can turn it off for themself. | **Let people here share how they use Beetle** / Which parts, on what device, and what breaks, so we know what to fix. Never what’s in chats, calls or files. It’s for Beetle’s team, and separate from your Activity page. Everyone can turn it off for themself. / What we see |
| Turned on, said once | Thank you. Everyone decides for themself again. | Thank you. It’s up to each person again. |
| Turned off, said once | It’s off for everyone here. We’re deleting what we had. | the same |
| Screen reader: the switch | – | Let people here share how they use Beetle, on / off |

No question before "off": nobody in the organization loses anything by it, and a no is as easy here as anywhere.

### The top of `/privacy#counting`

The link in the cards leads here, so its first half has to be as light as the card. It names every kind of thing, and the
table further down has each of them in full. Each line begins with what it is about, so that somebody can look for the one
they wonder about.

> **What we see when you use Beetle**
>
> We see how Beetle gets used, so we can fix what breaks and build what helps. Here it is in short, and the table below has
> every detail:
>
> - **What you use:** which screens, features and settings, on which days and for how long, how fast they are, and what
>   breaks.
> - **How you got started:** whether connecting an AI account and starting a silicon worked, and where you got stuck.
> - **Silicons’ answers and your calls, as numbers:** how long they took, which AI model, whether it worked.
> - **Notifications:** whether they’re on, and that one was shown or opened. Never what it said.
> - **Invitations:** that you made one or took one up. Never who it was for or from.
> - **Your device:** what kind it is, its system, language and time zone, and the country you’re in. We look the country up
>   from your internet address and don’t keep the address.
> - **How you first found us.**
> - **If your account belongs to an organization:** which one, your role in it, and that you changed something there, such as
>   a team. We don’t give your organization any of this. But its owners and admins have a page of their own, which shows
>   when you use Beetle there and how much, whether this is on or off. [What they see](#organizations)
>
> **What isn’t part of it:** what you and your silicons write, say and send. Not your messages, not your calls, not your
> files, and no names from them.
>
> We keep it with your account. That way we can see where somebody got stuck, and help. Only Beetle’s team sees it. It is
> stored for us by PostHog, in the United States, for one year at most. There are no adverts in it, and we don’t sell it.
>
> You can turn it off, get a copy or delete it in Settings → Privacy. If you turn it off, we delete what we had.
>
> **On our site** we see which pages you read, how you found us and on what device. Two cookies of ours remember this browser
> and your answer for a year. If you sign in to Beetle later, your visits are joined to your account, unless you said no.
> Does your browser ask sites not to track you? Then none of this happens on our site.

- **Below the table,** where the page says that PostHog gets a number and not a name: "PostHog gets a number for your account
  and one for your organization, and no names. Our own server can put names to them, when we want to help you or ask how
  it’s going."
- Adverts and selling belong here, where somebody is looking for exactly that, and not on a card.
- Whatever is counted one day and isn’t in this list goes into the list first.

### What I’d change in the flow

Decided already, and the words above count on it: only the country is looked up; a yes on the site isn’t carried over to the
account, a no is; a browser that asks not to be tracked is a no on the site, without a card; where a yes comes first, the
card comes after a silicon’s first answer.

- Show the card once a day at most, and never while somebody writes, calls or has a question of a silicon open.
- Let the card go without an answer: no answer means no, and it may come back another day, three times at most.

## 3. Age, terms and privacy

Words in the code: `server/trust-words.js`, on `work/26-trust`.

### When were you born?

What is true, and what the words below count on. Silicon Accounts asks for the whole date when somebody signs up or in,
and keeps it in their account. Who was signed in before that is asked by Beetle itself. From either, Beetle keeps that
they are of age, and the day and the month for their birthday. It never keeps the year, and of somebody it turns away it
keeps no date.

**Wonder:** *Why does a chat app want my birth date? Who sees it? Do I get birthday mail now?* And on the way back: *Did I
get it wrong?* The screen must not hint at an answer, so nothing on it names an age, and everybody sees the same next
screen.

| | Now | Version A (take this one) | Version B |
| --- | --- | --- | --- |
| Title | When were you born? | **When were you born?** | **When’s your birthday?** |
| Text | We ask everyone once. We only check your age, and don’t keep the date. | Your birth date lets us check your age, and wish you a happy birthday when the day comes. Beetle keeps the day and the month, not the year. | With the year, please, because we check your age with it. After that Beetle keeps only the day and the month, and celebrates with you when it’s your day. |
| Fields | Day · Month · Year (the month by its name) | the same | the same |
| Link under the fields | Why do you ask? | the same | the same |
| What it opens, on the same screen | The law has different rules for different ages, so we ask before anyone begins. We work out your age from the date, then forget the date. Nobody else sees it. | For two reasons. The law has different rules for different ages, so we ask everybody. And we like birthdays: on yours, Beetle looks a little festive for you, and your own silicons know about it. You can turn that off in Settings. We don’t show the day to anybody else, and Beetle doesn’t keep the year. | the same |
| … for an account in an organization | – | the same, without "and your own silicons know about it" | the same |
| Button | Continue | the same | the same |
| Something is missing | Please fill in the day, the month and the year. | the same | the same |
| No such date | That date doesn’t fit. Please check the day, the month and the year. | the same | the same |
| Too many tries | That’s a lot of tries. Please try again at {time}. | Please try again {when}, such as "in 3 hours". | the same |
| Screen reader: the fields | Day you were born / Month you were born / Year you were born | the same | the same |
| Look back, title | Born on 4 March 1990? | the same | the same |
| Look back, text | Please check it. You can’t change it here afterwards. | the same | the same |
| Look back, buttons | Change it · Yes, that’s right | the same | the same |
| Afterwards | – | nothing: the next step comes up | the same |

**Why A:** it gives both reasons in one breath, and the one we need comes first. The birthday is a true reason and a
friendly one, but it isn’t why somebody has to answer. B begins with the birthday, so the year comes as a surprise, and
whoever is turned away on the next screen was promised a celebration.

- **Not "we ask once".** Silicon Accounts asks again at their next sign-in, because Beetle didn’t keep the year.
- **Not "nobody sees it".** On the day their own silicons are told, and with them the AI company they think with. "We
  don’t show it to anybody else" is true.
- The date in the look back is written the way the person’s own language writes dates, with the month as a word: 03/04 is two
  different days.

### The same question in Silicon Accounts

Here it is asked for any app, and the whole date is kept. So nothing of Beetle’s "not the year" belongs on this page. Silicon
Accounts calls it "date of birth" wherever it shows it, so these pages do too.

**Wonder:** *I only wanted to sign in. Who gets this? Does every app see it now?*

| | New, signing up | New, when an app asks for it |
| --- | --- | --- |
| Title | **When were you born?** | **When were you born?** |
| Text | Some apps have to check your age, and some wish you a happy birthday. The date stays in your account, and an app sees it only after you’ve said yes to that. | {app} asks for your date of birth. We keep it in your account, and {app} sees it if you continue. No other app does, unless you say yes there too. |
| Link | Why do you ask? | Why do you ask? |
| What it opens | The law has different rules for different ages, so many apps have to ask. With the date in your account, you don’t have to type it in each of them. You’ll find it under Personal Info, and Connected Apps shows which apps may see it. | the same |
| Button | Continue | Continue |
| Something is missing, no such date, too many tries | as in Beetle | as in Beetle |
| Screen reader: the fields | as in Beetle | as in Beetle |
| Look back, title | **Born on 4 March 1990?** | the same |
| Look back, text | Please check it. You can’t always change it afterwards. | the same |
| Look back, buttons | Change it · Yes, that’s right | the same |
| In the list of what {app} gets | – | Your date of birth: 4 March 1990 |
| Personal Info, later | **Date of birth** / 4 March 1990 / Only apps you’ve said yes to can see it. | – |
| Changing it later isn’t allowed | You can’t change this to an earlier date yourself. If it’s wrong, write to [support] with your id, {id}. We can correct it once. | – |

"You can’t *always* change it" is the true line: some dates can be corrected freely and some can’t. Saying which would
tell people what to type.

**Turned away there.** Two different pages, because different things are true:

| | For one app; the account stays | For Silicon Accounts itself, if an age is ever set |
| --- | --- | --- |
| Title | **See you when you’re {min_age}** | **See you when you’re {min_age}** |
| Text | {app} is for people who are {min_age} or older, so you can’t use it yet. Your account stays yours, with your date of birth in it. We haven’t told {app} the date. | Silicon Accounts is for people who are {min_age} or older, so we can’t make you an account yet. We’ve deleted what you typed here, your date of birth too. |
| A wrong date | Typed the wrong date? Write to [support] with your id, {id}. We can correct it once. | Typed the wrong date? You can try again after {time}. |
| Button | OK | OK |

Never "We haven’t kept your date of birth" on the first of them: there it is kept.

**A work account** has a date of its own, which stays in Silicon Accounts. What the organization gets about its people is id,
name and photo.

| | New |
| --- | --- |
| Invited, without an account so far; under the field | It goes into your work account. Nobody at {organization} can see it. |
| Invited, with an account; the date is taken over and nobody is asked | Your date of birth goes along into your work account. Nobody at {organization} can see it. |

"Write to [support]" only appears once there is an address to write to. The address should be there before
anybody can be turned away: without it, whoever slipped on the year has no way back.

### The birthday, in Settings

**Wonder:** *Who will see that? Can I stop it?* Somebody who doesn’t like their birthday gets no "but why?".

| Place | New |
| --- | --- |
| The switch | **Celebrate my birthday** / On 4 March Beetle looks a little festive for you, and your own silicons know that it’s your day. We don’t show it to anybody else. |
| In an organization | **Celebrate my birthday** / On 4 March Beetle looks a little festive for you. We don’t show it to anybody else, and {organization}’s silicons aren’t told. |
| The day is wrong, under the switch | Is the day wrong? Change it in your [Silicon Account], and it changes here too. |
| Born on 29 February | … On 29 February, and on the 28th in other years, Beetle looks … |
| Turned off, said once | OK, no celebration. We’ve deleted the day. |
| Turned on, said once | OK, we’ll celebrate on 4 March. |
| Beetle doesn’t know the day | **Celebrate my birthday** / Tell us the day and the month, if you like. We don’t need the year. / Add it |
| Screen reader: the switch | Celebrate my birthday, on / off |
| Your data, and in the copy | **Your birthday: 4 March** / From the birth date you gave, Beetle kept the day and the month. |
| In the copy, beside the age (`server/my-data.js`) | That you are 18 or over, when you told us, and how. From your birth date we kept the day and the month, and not the year. |
| On `/privacy` | **Your birthday.** The day and the month, not the year, so that Beetle can celebrate with you. On that day your own silicons are told, and with them the AI company they think with. We don’t show it to anybody else, and it isn’t part of what we see of how you use Beetle. You can turn the celebration off in Settings, and then we delete the day. A silicon that has already heard it may remember it, so tell it if you’d rather it didn’t bring it up. When you delete your account, the day goes too. Silicon Accounts keeps the whole date in your account there. |
| On `/privacy`, in "What do you keep, and for how long?" | **Your settings,** such as which chats are silent, whom you blocked, and whether you see festivals / So that Beetle is the way you want it / While your account is here, or until you change them |

**What the words count on:**

- Off deletes the day. Only the "off" stays, so that the next sign-in doesn’t bring the day back.
- A wrong day is corrected in the Silicon Account, and only there. A second field in Beetle would be overwritten at the next
  sign-in.
- "Whether you see festivals", not "which": the choice is where I am, all of them, or off. "Which" sounds as if we kept
  somebody’s faith.
- A silicon that writes the day into its memories may say "happy birthday" a year after somebody turned that off. So it is
  told: "Don’t write the day down: Beetle tells you again when it comes." That makes it less likely and can’t rule it out, so
  the line on `/privacy` stays. Somebody who tells a silicon their birthday themself isn’t touched by it.
- What a silicon is told that day ends with: "It’s for them alone. Don’t mention it to anybody else." A silicon that other
  people talk to could otherwise tell them, and "we don’t show it to anybody else" would be hollow.

### Turned away

**Wonder:** *What did I do wrong? Is what I made gone? I only slipped on the year.* No joke, no "unfortunately", no
lecture, and not a word about the birthday.

| | Now | New |
| --- | --- | --- |
| Title | See you when you’re 18 | the same |
| Text, asked in Beetle | Beetle is for people who are 18 or older, so we can’t let you in yet. We haven’t kept your birth date. | the same: of somebody turned away Beetle keeps no date |
| Text, the date came from Silicon Accounts | the same as above | Beetle is for people who are 18 or older, so we can’t let you in yet. Your birth date is in your Silicon Account. Beetle hasn’t kept it. |
| With things here | What you made here will be deleted on {day}. Until then you can get a copy. | the same |
| A wrong date, asked in Beetle | Typed the wrong date? Write to [privacy] with your id, {id}, and we’ll look at it. | the same |
| A wrong date, from Silicon Accounts | the same as above | Typed the wrong date? Silicon Accounts can correct it once. Write to [support] with your id, {id}. |
| Button, with nothing here | OK | the same |
| Buttons, with things here | Get a copy · Sign out | the same |
| Screen reader | – | the whole text is read when the page opens; the focus is on the title |
| Coming back | – | The same page, with the same day and the same copy, every time |

### Terms, rules and privacy

**Wonder:** *How much is in there that I should worry about? What if I don’t want this?* And for people who were here before:
*Why now? What happened?*

| | Now | New |
| --- | --- | --- |
| Title, first time | Before you begin | **Before you begin** |
| Text | Your part and ours, in plain words. | What you can count on from us, and what we ask of you. |
| Title, already here | Beetle has terms now | **Beetle has terms now** |
| Text | You were here before we wrote them down. Your part and ours, in plain words. | You were here before we wrote them down. What you’ve made stays as it is. |
| Title, changed | Our terms have changed | **We’ve changed our terms** |
| Text | This is what is different: | Here’s what’s different: |
| Tick 1 | I agree to Beetle’s [terms] and its [rules]. | I agree to the [terms] and the [rules]. |
| Tick 2 | What I send to a silicon goes to the AI company it thinks with, such as Anthropic, OpenAI or Google. That is fine with me. | What I share with a silicon goes to the AI company it thinks with, such as Anthropic, OpenAI or Google. I’m OK with that. |
| Small, under tick 2 | – | That’s how a silicon thinks: with your messages and files, and with what you let it see, through the AI account connected in its Home. Calls with a silicon go through OpenAI. |
| Small, under both | What we keep about you, why and for how long is in our [privacy] page. | What we keep, why and for how long is on the [privacy] page. |
| Button | Go on | Continue |
| A tick is missing | – | Please tick what’s still open. If you’d rather not, there are other ways below. |
| Ways out, below | Get a copy or delete my account · Sign out | I’d rather not: get a copy or delete my account · Sign out |
| Screen reader: a missing tick | – | the line is read out, and the focus goes to the tick |

**Why:** "share" and not "send": what a silicon reads on somebody’s Mac or hears in a call goes the same way as a message,
and somebody who ticks this should know. The tick for the AI company stays on its own, names who gets what, and is never
joined with agreeing to the terms or with helping to improve Beetle. Both ticks start empty.

## 4. Signing in AI accounts

**Wonder:** *Do they get my password? What will it cost me? Can I get out again? Did I do something wrong, that it’s signed
out?* Money and passwords are named right where somebody signs in, and nowhere else.

| Place | Now | New |
| --- | --- | --- |
| Before signing in | You sign in on {site}’s own page. Beetle never sees your password. | You sign in on {site}’s own page. Beetle never sees your password. Your silicons then think with this account, and use up its limits. You can take it out any time. |
| With a key | Kept in your Home, used only by your silicons. | Kept in your Home, used only by your silicons. {site} may bill you for what they use. |
| With a key, in an organization | – | Kept in {organization}’s Home, used only by its silicons. {site} may bill {organization} for what they use. |
| Connected | – | {name} is connected. Your silicons can use it now. |
| The sign-in failed | That sign-in didn’t go through. / Start again | That sign-in didn’t go through. Nothing was changed. / Try again |
| The pasted code is wrong | That wasn’t accepted. Check it and try again. | {site} didn’t take that code. It may be cut off or too old. Please copy all of it once more. |
| Signed out, in a chat | Can’t answer: Claude is signed out. / Sign in | {silicon} can’t answer right now: Claude wants you to sign in again. Once you have, write to {silicon} again. / Sign in |
| Signed out, somebody else looks after it | … Ask {person} to sign it in again. | {silicon} can’t answer right now: its Claude account needs a new sign-in. {person} can do that. |
| Used up, in a chat | Can’t answer: Claude has reached its limit. Back at 14:00. / Add an account | {silicon} can’t answer right now: your Claude account has reached its limit. It’s back at 14:00. / Use another account |
| At the foot of the list | Home is signed out | Sign in to your AI account |
| Removing one | Remove {name}? / Your silicons stop using it. You can connect it again any time. / Remove | Remove {name} from your Home? / Your silicons stop using it. The account itself stays yours, and you can connect it again any time. / Keep it · Remove it |
| Removing the only one | It’s the only account in your Home. Your silicons can’t think until you connect another. | It’s the only one in your Home, so your silicons can’t think until you connect another. The account itself stays yours. / Keep it · Remove it |

**Why:** providers sign people out after a while. "Wants you to sign in again" says that it is normal and nobody’s mistake.
The chat says "write to it again" because a message that failed isn’t answered by itself later.

## 5. Phone and computer

Words in the code: `web/phone.js`, `web/devices.js`, `askSentence` and the list of parts in `server/phone.js`,
`PhoneWords.swift`, `PhoneSetup.swift`, `Access.kt`, `PhoneSetup.kt`, `Pc.cs`, `Running.swift`. The three choices, Always
allow, Ask each time and Deny, keep their names: they are the same everywhere ([device-choices.md](device-choices.md)), and
they say what they do.

### A silicon asks for a part

**Wonder:** *What does it see, all of it? Also at night, when I’m not looking? Where does it go? Can I take it back? Is it
offended, or broken, if I say no?*

| | Now | Version A: the silicon asks (take this one) | Version B: what it can and can’t |
| --- | --- | --- | --- |
| Title | Pebble asks for access | **Pebble would like to use your calendar** | **Your calendar, for Pebble?** |
| Under it | Pebble would like to use your calendar on Pixel, to plan your week. | On Pixel. Pebble says: “To plan your week.” | Pebble says: “To plan your week.” |
| The part | Calendar / Your events, and adding to them | **Calendar** / It can see, add, change and delete your events. | It can: see, add, change and delete your events. It can’t: see anything else on Pixel, unless you allow that too. |
| Small | – | Your yes is for Pebble only. You can change it any time in Devices. | You can change it any time in Devices. |
| Link | – | What happens with it? | – |
| What it opens, in the same place | – | Pebble looks at it when it needs it, and thinks about it with its AI company, just as with your messages. It may write down what matters in its files, and your other silicons can read those. Your yes itself counts for Pebble alone. | – |
| Answers | Not now · Deny · Ask each time · Always allow | Decide later · Deny · Ask each time · Always allow | the same |
| Screen reader | – | the title, then the reason, then the answers, each with what it does: Deny, Pebble can’t use it and won’t ask again / Ask each time, you see each thing first / Always allow, without asking | the same |
| Afterwards, Always allow | – | Pebble can use your calendar now. | the same |
| Afterwards, Ask each time | – | Pebble asks you each time. | the same |
| Afterwards, Deny | – | OK. Pebble can’t use your calendar. You can change that in Devices. | the same |
| Afterwards, Decide later | – | It waits for you in Devices. | the same |

**Why A:** it sounds like what it is, somebody you know asking for something. Its reason stands in quotation marks, as its
own words: a silicon can be wrong about them, and Beetle shouldn’t vouch for them. B calms people who are careful by showing
where it ends, but it is longer, and with three parts at once it gets too long for a phone.

**Length:** drawn in Beetle’s own dialog, A fits a phone of 375 px with one part and no scrolling. The title takes two lines
there, and the four answers two rows.

**Several parts at once:** "Pebble would like to use a few things on Pixel", and a switch for each part. Answers go for those
that are on. Nothing on: "Turn on at least one, or choose Deny."

**When it is somebody else’s silicon**, add below the reason: "Pebble belongs to {owner}." That is what people need most
there.

#### What each part says

Today these are fragments. As short sentences that begin the same way they answer "what does it see, all of it?".

| Part | Now | New |
| --- | --- | --- |
| Notifications | Notify you, ask you things, offer alarms and timers | It can notify you, ask you things, and offer alarms and timers. |
| Location | Where you are, and your places | It can see where you are, and the places you saved. |
| Bluetooth | The devices paired with your phone | It can see which devices are paired with your phone. |
| Wi-Fi | The Wi-Fi network your phone is on | It can see which Wi-Fi your phone is on. |
| Triggers | Rules that fire at a time, a place or a device | It can remind you, or be told, at a time, at a place or when a device connects. |
| Widgets | Widgets on your home screen | It can put widgets on your home screen. |
| Sensors | Steps, movement, light, pressure and altitude | It can see your steps and movement, and the light, air pressure and height around you. |
| Installed apps | Which apps you have, not what is in them | It can see which apps you have, not what’s in them. |
| Calendar | Your events, and adding to them | It can see, add, change and delete your events. |
| Reminders | Your reminders, and adding to them | It can see, add, change and delete your reminders. |
| Contacts | The people in your address book | It can see the people in your contacts. |
| Health | Steps, sleep, workouts and heart rate | It can see your steps, sleep, workouts and heart rate. It can’t change them. |
| Photos | The photos you pick | It can see the photos you pick, and no others. |
| Media | What is playing, play and pause, volume | It can see what’s playing, play or pause it, and change the volume. |
| Device settings | Torch, ringer, do not disturb and brightness | It can turn on the torch, and change the volume, the ringer, do not disturb and the brightness. |
| Clipboard | What you copied, and copying for you | It can see what you copied last, and copy something for you. |
| Terminal | Run commands on this computer | It can run commands on this computer, as if you typed them. |
| Files | Read and write files on this computer | It can read and change files on this computer. |
| Control apps | See and use other apps for you | It can see other apps and use them for you. |
| Screen | Take a picture of your screen | It can take a picture of everything on your screen. |
| Automation | Run Shortcuts and scripts that reach into other apps | It can run Shortcuts and scripts that reach into other apps. |

Where a phone’s system leaves less of it than the line says, the line that says so (`PhoneWords.limits`) stays below it.

### One thing at a time, on a computer

| Place | Now | New |
| --- | --- | --- |
| A command, title | Pebble wants to run this (Windows) / Pebble would like to run a command (Mac) | Pebble would like to run a command |
| A terminal, below | Once it is open, Pebble types in it without asking again. | Once it’s open, Pebble types in it without asking again. You can watch, and close it any time. |
| The first time, below (Windows) | Terminal: Pebble asks for the first time. What you choose holds from now on, and you can change it under This PC. Always allow and Ask each time both let this one go ahead. | This is the first time. Ask each time and Always allow both let it do this now. You can change your choice under This PC. |
| Answers | Don’t allow · Always allow · Allow | Don’t allow · Always allow · Allow this one |
| Only on the computer | To allow it, open Beetle on {computer}. | You can only allow this on {computer} itself, so nobody else can do it from far away. Open Beetle there. |
| Off in the phone’s settings | One more step, on your phone / {part} can only be turned on from the phone itself. Beetle sent it a notification: tap it there. | One more step, on your phone / {part} is off in the phone’s own settings. We’ve sent your phone a notification: tap it to turn it on. |
| It asks for a password | It asks for a password. Only you can type it. | A password is needed here. Only you can type it, and Pebble doesn’t see it. *(only if that is true in every terminal; otherwise keep today’s line)* |

### Before "Always allow" on a computer

Here the line has to stay hard. What the yes means is a lot, and a friendly line would hide that.

| | Now (Windows) | New, for Mac and Windows |
| --- | --- | --- |
| Terminal | Never ask for Pebble? / It runs any command as you, without asking: it can change or delete what you can, and send it anywhere. Picked folders are safer. | **Let Pebble run commands without asking?** / It can then do on this PC what you can: open, change and delete files, and send them anywhere. Allowing it in some folders only is safer. |
| Files | It reads and writes any of your files without asking, but for keys and saved passwords. Picked folders are safer. | **Let Pebble use all your files without asking?** / It can then read and change any of them, except keys and saved passwords. Allowing some folders only is safer. |
| Control apps | Let Pebble control apps? / It can see what is in your windows, click and type for you. … You see a sign while it does. | **Let Pebble use your apps without asking?** / It can then see what’s in your windows, and click and type for you. Terminals, password fields and Beetle itself stay closed to it. But some apps can run programs, and through those it can do more. You see a sign while it’s at it. |
| Automation | Its scripts can do in other apps whatever you can, and run without you seeing them first once Terminal is at Always allow too. | **Let Pebble run scripts without asking?** / They can do in other apps what you can. If Terminal is on Always allow too, you don’t see them first. |
| Buttons | Cancel · Always allow | Go back · Choose folders · Always allow |
| Mac, for the terminal | Never as an administrator, never with your password, never Beetle’s own settings. You always see what runs and can stop it. | the same. It is short, and says where it ends |

### The phone’s and the Mac’s own question

These lines stand inside the system’s dialog. People know that dialog well and read one line of it: say what it is good for,
with an example, and that they choose which silicon.

| For | Now | New |
| --- | --- | --- |
| Contacts | Your silicons can look up the people in your contacts, once you let them. | So a silicon can look somebody up when you ask it to. You choose which silicon may. |
| Calendar | Your silicons can read your calendar and add to it, once you let them. | So a silicon can see what’s on, and add or change events for you. You choose which silicon may. |
| Reminders | Your silicons can read your reminders and add to them, once you let them. | So a silicon can see your reminders, and add or change them for you. You choose which silicon may. |
| Health | Your silicons can read your steps, sleep, workouts and heart rate, once you let them. | So a silicon can answer “how did I sleep?”. It only reads, and you choose which silicon may. |
| Location, with Beetle open | Your silicons can remind you at places you name, and answer “where are you?”, once you let them. | So a silicon can remind you at a place, or answer “where am I?”. You choose which silicon may. |
| Location, all the time | Reminders at a place fire as you arrive or leave, even with Beetle closed. | So a reminder at a place reaches you there, even with Beetle closed. |
| Motion | Your silicons can know your steps and whether you are walking or driving, once you let them. | So a silicon can know your steps, and whether you’re walking or driving. You choose which silicon may. |
| Photos | Your silicons can see the photos or the album you choose, once you let them. | So a silicon can see the photos or the album you pick. You choose which silicon may. |
| Music | Your silicons can see what the Music app plays, and play or pause it, once you let them. | So a silicon can see what’s playing, and play or pause it. You choose which silicon may. |
| Focus | Your silicons can know when you don’t want to be disturbed, once you let them. | So a silicon can tell when you don’t want to be disturbed. You choose which silicon may. |
| Bluetooth | Your silicons can act when your car or headphones connect, once you let them. | So a silicon can do something when your car or headphones connect. You choose which silicon may. |
| Microphone | Beetle uses the microphone for calls, voice notes and what you record into a document. | For your calls and voice notes, and when you record into a document. |
| Camera | Beetle uses the camera for video calls, and for the photos and videos you send. | For your video calls, and the photos and videos you send. |
| Speech | Beetle turns what you say into a message for your silicon. | So you can say a message instead of typing it. |
| Local network | Beetle talks to a Beetle running on this network. | So this app can find a Beetle that runs on your own network. |
| Mac: folders | Your silicons can work with files here, once you let them. | So a silicon can work with your files here. You choose which silicon may. |
| Mac: other apps | A command you allowed a silicon to run wants to talk to another app. | the same |

Before the phone’s question for "all the time" (`PhoneSetup`): **Also when Beetle is closed?** / "So a silicon can remind you
when you reach or leave a place. Android asks next: choose Allow all the time." / Not now · Continue. After a no: "OK.
Reminders at a place come only while Beetle is open."

### Notifications

| Place | Now | New |
| --- | --- | --- |
| Settings | Notifications / For messages and calls that come while you’re elsewhere. | **Notifications** / So you don’t miss a message or a call while you’re elsewhere. |
| Asked inside Beetle, before the system asks | – | **Want to know when Pebble answers?** / We’ll notify you about messages and calls. What shows on a locked screen is up to you, in Settings. / Not now · Turn on |
| The browser said no | This browser is blocking notifications from Beetle. Allow them in its site settings. | Your browser doesn’t let us notify you. You can change that in its settings for this site. |
| The phone said no earlier | Turn on notifications / They’re off for Beetle. Settings opens next: turn Allow Notifications on. / Open Settings | the same, with Not now beside it |

### Devices, and looking back

| Place | Now | New |
| --- | --- | --- |
| Nothing there yet | Silicons can work on your Mac or PC once Beetle’s app is on it: open terminals, run commands, use your apps. You choose what each may do, and see everything it does. | Silicons can work on your Mac or PC once Beetle’s app is on it: open terminals, run commands, use your apps. You choose what each one may do, and can look back at it. |
| “Everyone” | “Everyone” includes silicons of other people. | “Everyone” also means silicons of other people who share one with you. *(or keep today’s line)* |
| In the list of what was done | {silicon} wanted to run this. You said no | {silicon} asked to run this. You didn’t allow it |
| Stop all | Stop everything on {computer}? / Every terminal and command silicons have there ends, with what it started. / Stop all | Stop everything on {computer}? / Everything silicons are doing there ends right away. What isn’t finished may be lost. / Let them work · Stop all |
| Taken back | – | Done. Pebble can’t use your calendar any more. What it has seen already, it may still know. |

The last line is worth having. Taking something back closes the door; it doesn’t make a silicon forget. People who take back
access because something felt wrong should hear that from us, and not find out.

## 6. Calls

**Wonder:** *I’m being recorded? By whom? Who can hear it? Does the person I call know?* This is the one place where Beetle
does something that people really don’t expect, so the first sentence says it outright, together with what it is good for.
Silicon Ring asks every app for this yes before somebody’s first call.

| | Now | New |
| --- | --- | --- |
| Title | Call Pebble | **Before your first call** |
| Text | Silicon Ring records and transcribes every call. Everyone on it can play it back and read the transcript. Video is not recorded. | Every call is recorded and written down, so you can look up later what was said. Everyone who was on it can do that too. Video isn’t recorded. |
| | Deepgram transcribes what is said. When a silicon is on the call, OpenAI hears it, and sees your video while your camera is on, or the screen you share. | Silicon Ring keeps the recording, and Deepgram writes down what’s said. When a silicon is on the call, OpenAI hears it, and sees your camera or your screen while you share them. |
| Buttons | Not now · Agree and call | Not now · Agree and call |
| While it rings | – | the same text, Not now · Agree and answer. The call keeps ringing |
| Screen reader | – | title, both texts, then the buttons |
| After Not now | – | nothing. It asks again before the next call |
| For who agreed before silicons could see | This has changed: silicons can now see video and shared screens on calls. | New since you agreed: silicons can now see your camera and your screen while you share them. |
| Settings → Calls, after a yes | Calls are recorded and transcribed / You said yes to this, and to silicons seeing your video while your camera is on. / Ask me again | **Calls are recorded and written down** / You said yes to this, and to silicons seeing your camera or your screen while you share them. / Ask me again |
| Settings → Calls, before it | Beetle tells you all of it before your first call, and asks. | the same |

Nothing here is softer than before: who records, who hears, who sees. It is another wording, so `TODAY` in
`web/call-notice.js` and its siblings in the apps goes up by one and everybody is asked once more. The line "New since you
agreed" is only for who agreed to a notice below 3.

| During a call | Now | New |
| --- | --- | --- |
| Camera on, a silicon is there | Pebble can see your video | the same |
| Sharing the screen | You’re sharing your screen. Pebble can see it | the same |
| Before sharing, where Beetle can say something first | – | Everyone on the call sees what’s on your screen, notifications too. |
| The camera isn’t allowed | Beetle can’t use your camera. | Your browser doesn’t let Beetle use the camera. / How to allow it |
| The microphone isn’t allowed | Beetle can’t use your microphone. Allow it for this site, then call again. | Your browser doesn’t let Beetle use the microphone. Allow it for this site, then call again. |
| A past call without a recording | This call could not be recorded. | This call wasn’t recorded. That’s on our side. |
| An old recording | The recording is in Silicon Ring’s archive. Getting it back takes up to 12 hours. | It’s in the archive by now. Getting it back takes up to 12 hours. / Get it back |

## 7. Organizations

Words in the plan: [organizations.md](organizations.md), section 4 and 11. "Acme" stands for the organization’s name.

**Wonder:** *Is my boss reading this?* That is the question, and nobody asks it aloud. So it is answered before joining,
without being asked, in the order in which people worry: what they see, what they might see, what they never see.

### What Acme can see

Now "Never the words" stands right above a line that says a work log can contain them. Read together, the first one isn’t
true. New, always open on the joining page:

> **What Acme can see**
>
> - **When and how much, not what.** Owners and admins see when you use Beetle here, on what kind of device, which silicons
>   you talk to and how much, and when you’re on calls. They don’t see your messages.
> - **With one exception.** A silicon keeps a log of its work, and what you wrote to it can be in there. Whoever looks after
>   that silicon can open the log, and opening it is noted.
> - **Your individual account stays yours.** Acme sees nothing in it.

Buttons: Not now · Join Acme. Screen reader: the heading, then three items.

Shorter, for a guest: "Acme sees when you talk to Pebble and how much, not what. But Pebble keeps a log of its work, and what
you write to it can be in there. Whoever looks after Pebble can open that log."

### The other places

| Place | Now | Wonder | New |
| --- | --- | --- | --- |
| Settings → Privacy, for a member | This is what Acme’s admins see about you. | *Is that all?* | **What Acme’s admins see about you** / The same page they see, with only you on it. We keep it for 90 days. |
| Activity, foot of the page | You see when and how much, never the words. What people did in other apps isn’t here. | – | This shows when and how much, not what was said. What people did in other apps isn’t here. |
| Opening a work log | – | *May I?* | What people wrote to Pebble can be in here. That you opened it is noted in Acme’s activity. / Go back · Open the log |
| Joining as a guest | You talk to it from your own account. You won’t be a member of Acme. | *Am I signing up for something?* | You talk to Pebble from your own account, and you don’t become a member of Acme. |
| Asked to join | Acme’s admins were asked. You’ll hear here and by email. / Take it back | *And now?* | We’ve asked Acme’s admins. You’ll hear here when there’s an answer. / Take it back |
| Not let in | – | *Why not?* | **Acme didn’t let you in** / If you think that’s a mistake, talk to whoever sent you the link. / OK |
| Asked to talk to one silicon | You asked to talk to Quill / You’ll hear here as soon as you’re let in. / OK | *And if it’s a no?* | **You asked to talk to Quill** / You’ll hear here when there’s an answer. / OK · Take it back |
| The answer is no | – | *Did Quill say that? Did I do something wrong?* | **You can’t talk to Quill** / We asked, and the answer was no. If you think that’s a mistake, talk to whoever sent you the link. / OK |
| A link that is over | This link doesn’t work any more. Ask whoever sent it for a new one. | – | the same |
| An app is blocked | Acme doesn’t allow all the apps Beetle needs. / Ask an owner or admin of Acme. | *What did I do?* | **Beetle can’t open Acme yet** / Acme hasn’t allowed {app}, and Beetle needs it. An owner or admin can turn it on. / Use another account · Try again |
| A silicon was taken away | You can’t use Pebble any more. | *Was I punished? By whom?* | **Pebble isn’t available to you any more** / Somebody at Acme changed who can use it. If you still need it, ask an owner or admin. / OK |
| The same, where we don’t know if they ever could | – | – | This silicon isn’t available to you. If you need it, ask an owner or admin. |
| The same, for the admin | Bea and 3 others can’t use Pebble any more. / Undo | – | the same |
| Somebody Pebble mustn’t talk to | I can only talk with people Acme let in. Ask whoever gave you my name. | *Is it rude?* | Hi, I’m Pebble. I can only talk with people Acme has let in. Whoever gave you my name can help with that. |
| Signed out by an admin | – | *Am I out?* | **You’ve been signed out of Acme** / One of its admins did that. You’re still a member, and can sign in again any time. / OK · Sign in |
| An admin signs somebody out | Sign out everywhere | *Does that keep them out?* | Sign Bea out everywhere? / Bea stays a member and can sign in again right away. To keep Bea out, remove Bea from Acme. / Cancel · Sign Bea out |
| Everybody is signed out | Sign everyone out… | – | Sign everyone out of Acme? / Everybody but you has to sign in again. What they wrote but didn’t send may be lost. / Cancel · Sign everyone out |
| Removed from the organization | You’re no longer in Acme. Your Acme chats aren’t available any more. / OK | *What happened? What about my own things?* | **You’re no longer in Acme** / Its chats and silicons are closed to you now. Your individual account is as it was. If you have questions, ask an owner or admin of Acme. / OK |
| Removing somebody | They’re signed out everywhere and lose Acme’s chats. Silicons they made stay. | *Will they know?* | Remove Bea from Acme? / Bea is signed out everywhere and loses Acme’s chats and silicons. What Bea made stays. Beetle tells Bea that they’re no longer in Acme, but not why, so a word from you helps. / Cancel · Remove Bea |
| Leaving | You lose Acme’s chats and silicons. Silicons you made stay with Acme. You can only come back with a new account. | *What do I lose?* | Leave Acme? / You lose Acme’s chats and silicons, and the silicons you made stay with Acme. bea.acme can’t come back: if you join again, you get a new id. Your individual account stays as it is. / Stay · Leave Acme |
| The only owner leaves, or steps down | Make someone else an owner first. / Offer ownership | – | Acme needs an owner. Hand it on first. Then you can leave, or stop being an owner. / Offer ownership |
| A vote about an owner, for the owners | – | *Is it done already?* | Ask the owners to remove Bea as an owner? / They vote until {day}, and {needed} of {of} have to say yes. Nothing changes before that. / Cancel · Ask them |
| The same, for the owner it is about | – | *This hurts.* | Alex asked the owners to end your ownership of Acme. They vote until {day}. Until then nothing changes. / See the vote |
| One Home for all silicons | Acme’s silicons share one Home and can read each other’s files. | *Is it safe to tell it something?* | the same |
| Making one | Don’t give a silicon something that people who use another one mustn’t learn. | – | So tell a silicon only what people who use the others may know too. |
| Only some may use it | Only these people can talk to Pebble. Other silicons of Acme could still read its files. | *Then it’s private?* | Only these people can talk to Pebble. Acme’s other silicons can still read its files, so don’t keep secrets in it. |
| Who can use it, always there | Owners and admins can always use it. | – | the same |
| Made in an admin’s name | Silicons they make are made in your name at Silicon Organizations. Beetle’s log says who asked. | *Am I liable for it?* | At Silicon Organizations it’ll say that you made them. Beetle notes who asked. |
| Silicon Organizations is away | Silicon Organizations isn’t answering. You can chat; changes have to wait. | – | You can chat as always. Changes to Acme have to wait: Silicon Organizations isn’t answering right now. |

**A no to one silicon.** Not "You weren’t let in to Quill": nobody comes *into* a silicon, they want to talk to it. The line
says that it is an answer and not a fault, and "we asked" keeps it from sounding as if Quill had said no. It doesn’t say who
did or why, and doesn’t promise that asking again helps.

**They/them:** where the plan says "they" about one named person next to a group, repeat the name instead, as above. It is
clearer, and nobody’s pronoun is guessed.

## 8. Losing something

**Wonder:** *What exactly goes? For whom? Can I get it back?* The title says what happens and to what, the text says what is
lost and what stays, and the buttons say both choices. "Cancel" only where nothing else could be meant.

| Place | Now | New |
| --- | --- | --- |
| Sign out, nothing waits | Sign out of Beetle? / Signing out deletes unsynced drafts and unsent messages from this browser. Synced drafts stay in your account. / Sign out | Sign out of Beetle? / Everything is there when you come back. / Stay · Sign out |
| Sign out, something wasn’t sent | the same | Sign out of Beetle? / 2 messages haven’t gone out yet, and would be lost. Everything else is there when you come back. / Stay · Sign out |
| Sign out on a Mac or PC | What silicons are running here stops, and unsent drafts on this Mac are removed. / What silicons were let into here is turned off. | Silicons stop working on this Mac, and choosing what they may do here starts over. Drafts that aren’t in your account yet are deleted. / Stay · Sign out |
| Signed out without asking for it | You were signed out. | You’ve been signed out. Sign in again and you’re back where you were. |
| Delete a message | Delete this message? / For everyone in this chat. / Delete | Delete this message? / It’s gone for everyone in this chat. Somebody may have read it already. / Keep it · Delete it |
| Delete a message to a silicon | the same | Delete this message? / It’s gone from the chat. {silicon} has read it, and may still remember it. / Keep it · Delete it |
| Delete a message that didn’t go out | Delete | Delete this message? / It hasn’t gone out, so nobody gets it. / Keep it · Delete it |
| Start fresh | Start fresh? / {silicon} starts over with a clear head. The messages stay here. / Start fresh | the same |
| Leave a group | Leave {group}? / Someone in the group can invite you back. / Leave | Leave {group}? / You won’t see it any more, and what you wrote stays. Somebody in the group can invite you back. / Stay · Leave |
| Leave as its only owner | You are its only owner. Choose who owns it next. | You’re its only owner. Who should look after it next? / Stay · Hand on and leave |
| Take somebody out | Take {name} out? / {name} won’t see this group any more. What they sent stays. / Take out | Take {name} out? / {name} won’t see this group any more. What {name} wrote stays. / Cancel · Take {name} out |
| Take back an invitation | Withdraw {name}’s invitation? / Withdraw | Take back {name}’s invitation? / {name} may have seen it already, but can’t come in with it any more. / Keep it · Take it back |
| A new link | Make a new link? / The old one stops working. / Make a new link | Make a new link? / The old one stops working. Who is in already stays in. / Cancel · Make a new link |
| Delete a group | Delete {group}? / Everyone is taken out, and nobody can read it any more. This can’t be undone. / Delete | Delete {group} for everyone? / Nobody can read it any more, you included, and it can’t be brought back. / Keep it · Delete it |
| Pause silicons | Pause all your silicons? / They stop answering until you start them again. Nothing is lost. / Pause all | the same |
| Remove a silicon | Remove {silicon}? / It’s stopped and taken out of your Home. Its conversations in Beetle go with it. / Type si:pebble to confirm / Remove | **Remove {silicon}?** / It stops, and its memory, its files and your chat with it go too. You can’t get them back. / Type si:pebble to confirm / Keep it · Remove {silicon} |
| … the tick below | Also delete the account si:pebble / Gone for good. Leave this off to bring it back later. | Give up its id, si:pebble, too / Leave this off if you may want to make a silicon with this id again. It would start with an empty memory. |
| … in an organization | – | … your chat with it go too, **for everyone who uses it**. |
| … afterwards | {silicon} was removed. | {silicon} is gone. |
| A new key | Create a new STK for {id}? / This revokes all previous STKs and signs this silicon out everywhere. Other copies will need the new key, even if deployment fails. | Give {id} a new key? / Its old keys stop working at once, and it’s signed out everywhere. Wherever else it runs, it needs the new one. / Keep the old one · Make a new key |
| Something typed and not saved | Refresh now? / What you typed here isn’t saved yet. / Refresh | Refresh now? / What you typed here isn’t saved yet and would be lost. / Keep writing · Refresh |
| A Home | there is no such button today | If there is ever one: Delete your Home? / All your silicons go, with their memories, files and chats. Your AI accounts themselves stay yours. / Type {id} to confirm / Keep it · Delete my Home |

**Worth fixing first:** "Leave this off to bring it back later" promises more than happens. Only the id comes back; the
memory and the files don’t.

## 9. When it’s our fault

**Wonder:** *Did I do that? Is it gone? Do I have to write it all again?* So three things, in this order: it’s not you, what
is safe, what to do. We say "on our side" only when it is. No "oops", and "sorry" only where something is really lost or
hurt, so that it still means something.

| Place | Now | New |
| --- | --- | --- |
| A message that didn’t go out | Not delivered · Retry | Not sent yet · Try again |
| … pressed, or read out | the error’s own words | This hasn’t gone out yet. It’s safe here. / Delete · Try again |
| No connection | Can’t reach Beetle. Check your connection. | You’re offline. What you write waits here and can go out later. *(where the outbox keeps it; elsewhere:)* We can’t reach Beetle. Is your internet on? |
| Beetle is away for a moment | Beetle isn’t answering right now. Try again in a moment. | Beetle isn’t answering right now. That’s on our side. Please try again in a moment. |
| Any other error | Something went wrong (500). Try again. | That didn’t work, and it’s on our side. Please try again. (500) |
| A voice note that is still there | Not sent | Not sent yet. It’s still here. / Delete · Try again |
| A voice note that is lost | Your voice note was not sent. | Your voice note didn’t go out, and we couldn’t keep it. We’re sorry. |
| The device is full | Beetle couldn’t save on this device. Free up space before closing this page. | We can’t save on this device right now. Before you close this page, please copy what you wrote, or make some room. |
| A silicon stopped halfway | The silicon stopped while it was working. | {silicon} stopped before it was done. That wasn’t you. Please ask it again. / Ask again |
| A silicon couldn’t begin | Could not start: {error} | {silicon} couldn’t start on this. Please try again. / What happened *(opens {error})* |
| A silicon didn’t get it | The silicon did not take the message. Restart it from its settings. | {silicon} didn’t get this. Please send it again. If that doesn’t help, restart {silicon} in its settings. |
| It is paused | This silicon is not running. Start it, then try again. | {silicon} is paused. Start it, and it can answer. / Start {silicon} |
| It isn’t running, and nobody paused it | the same | {silicon} isn’t running right now. Start it, and it can answer. / Start {silicon} |
| It takes unusually long, and is at work | – | Still on it. This one is taking longer. |
| The call broke off because we restarted | The call was cut off | The call was cut off on our side. Please call again. / Call again |
| The call failed | The call failed | The call didn’t go through. Please try again. / Call again |
| A file that isn’t there any more | That file isn’t there any more, or it wasn’t shared with you. | This file isn’t there any more, or it isn’t shared with you. You can ask {sender} for it. |
| We lost something of theirs | – | **We lost something of yours** / {what}, from {when}. We’re sorry. {What is still there.} {What we have done so that it doesn’t happen again.} / OK · Write to us |

**When we lose something,** each person it touches hears it from us, in Beetle, as soon as we know: what, from when, and what
is still there. Not "some users may have been affected". If we don’t know yet, we say that, and when we’ll say more.

## 10. Reports, blocking, and accounts we stop

Words in the code: `server/trust-words.js`, `server/trust-blocks.js`, `server/trust-limits.js`, on `work/26-trust`. `{…}` and
`[…]` as there.

### Reporting

**Wonder:** *Will they know it was me? Does anybody read it? Am I making a fuss?* Somebody who reports may be frightened, so
nothing here is brisk and nothing asks them to prove anything.

| Place | Now | New |
| --- | --- | --- |
| Title | Report | **What’s wrong?** |
| Text | A person of our team reads it. Whoever you report isn’t told it was you. | Somebody on our team reads every report. We don’t tell the person it’s about who sent it. |
| A child’s safety | Sexual content with a child, grooming, or a child in danger | A child shown in a sexual way, approached by an adult, or in danger |
| Intimate pictures | Real or made with AI, of you or of somebody else | the same |
| Pretending to be somebody | Somebody else’s name, face or voice, or an AI that says it is a person | Pretending to be somebody else / the same |
| Scam or spam | Tricks for money or passwords, or messages in bulk | Tricks to get money or passwords, or the same message to lots of people |
| The other kinds | – | keep them: they are short and say what they mean |
| Help, a child | If a child is in danger right now, call the police: … | the same |
| Help, danger | If somebody is in danger right now, call for help first: … findahelpline.com lists people to talk to, by country. | If somebody is in danger right now, call for help first: … You can talk to somebody too, also if it’s about you: findahelpline.com has numbers for many countries. |
| Help, intimate pictures | You don’t need to send us the picture. If you are under 18 in it, takeitdown.ncmec.org can help to stop it elsewhere, and stopncii.org if you are an adult. | You don’t need to send us the picture. To have it taken down elsewhere too: takeitdown.ncmec.org if you’re under 18 in it, stopncii.org if you’re older. |
| What is sent | This is what we get / Nothing else from your chats. / Leave the message out | **This is what we’ll see** / This, and nothing else from your chats. / Leave the message out |
| The field for their words | – | Anything you’d like to add? You don’t have to. |
| Buttons | – | Cancel · Send |
| Sent | Thank you. We have it. / Your number is {no}. You’ll hear here what came of it. | **Thank you for telling us** / We’ll answer you here. Your report is number {no}. / Block {name} · Done |
| Too many | You sent a lot of reports today. Try again later. | That’s a lot for one day, and we’re reading all of it. You can send more {when}. If somebody is in danger, please call for help now. |

| What came of it | Now | New |
| --- | --- | --- |
| Removed | We removed what you reported. | Thank you. We’ve taken it down. |
| Warned | We spoke to them about our rules. | Thank you. We’ve told them that this isn’t OK here. |
| Paused | We stopped them for now. | Thank you. We’ve stopped them for now. |
| Closed | They can’t use Beetle any more. | Thank you. They can’t use Beetle any more. |
| Passed on | We passed it on to those who have to know. | Thank you. We’ve passed it on to the people outside Beetle who deal with this. |
| Nothing | We looked at it, and it doesn’t break our rules. | We’ve looked at it, and it doesn’t break our rules. That doesn’t mean you have to put up with it: you can block {name}. |
| Not ours | It isn’t in Beetle, so we can’t act on it ourselves. | This didn’t happen in Beetle, so we can’t do anything about it ourselves. |
| Asking again | – | Do you see it differently? Tell us until {day}, and we’ll look again. |

### Blocking

| Place | Now | New |
| --- | --- | --- |
| The question | – | **Block {name}?** / You won’t get messages, calls or invitations from {name} in Beetle any more. We don’t tell {name}, but they may notice. / In groups you share, what {name} writes is folded up, and they still see what you write. Other apps that show Silicon DM still show their messages. / Cancel · Block {name} |
| Afterwards | – | {name} is blocked. / Undo |
| Afterwards, calls aren’t blocked yet | – | {name} is blocked. Calls may still get through for a moment. |
| They can use a silicon of theirs | – | {name} can still talk to {silicon}. / Leave it · Take {name} out |
| Unblock | – | Unblock {name}? / {name} can write to you and call you again. / Cancel · Unblock |
| Unblocking failed | Silicon Ring didn’t answer, so their calls would still be held back. Try again in a moment. | That didn’t work yet: calls from {name} still wouldn’t reach you. Please try again in a moment. |
| The blocked person tries | You can’t reach them from here. | You can’t reach {name} here. |
| Nobody blocked | – | You haven’t blocked anybody. |

Never say to the blocked person that they are blocked. But don’t promise the other one that it stays secret, either: people
notice.

### Too much in one day

"You invited a lot of people today. Try again later." sounds like a teacher, and "later" isn’t a time. All of them in one
form: **what is used up, and when it goes on.** {when} is a length, "in 3 hours", and not a time of day: Beetle doesn’t know for
sure where somebody is.

| For | New |
| --- | --- |
| Invitations · links · people asked into groups | That’s all the invitations for today. You can send more {when}. · … all the links … make more … · … all the people you can ask into groups today. You can go on {when}. |
| New chats · calls · people called | That’s all the new chats for today. You can start more {when}. · That’s a lot of calls in an hour. You can call again {when}. · That’s everybody you can call today. You can call more people {when}. |
| Copies · objections | That’s all the copies for today. You can make the next one {when}. · We have what you wrote, and we’re reading it. You can add more {when}. |
| The same, from a shared connection | Too many tries from this connection. Please try again {when}. |

### We stop an account

**Wonder:** *What? Why? Who decides that? What about my things?* Somebody reads this angry or frightened, perhaps after a
mistake of ours. So: we say that we did it, and don’t hide behind "has been". What is safe comes before what is closed. No
"violated", no "unfortunately", no thanks for their understanding. And nothing that sounds as if they could do nothing about
it.

| Place | Now | New |
| --- | --- | --- |
| A word about the rules | A word about our rules | **A word about our rules** / {reason} / This is only a word: nothing has changed in your account. / OK |
| Paused | Your account is paused / Your silicons have stopped, and you can’t use Beetle until this is settled. Nothing was deleted. | **We’ve paused your account** / Everything of yours is still here. But you can’t use Beetle for now, and your silicons have stopped. |
| … until a day | It ends by itself on {day}. | On {day} it all goes on by itself. |
| … until it is settled | – | It stays like this until we’ve settled it with you. |
| **Closed** | Your account is closed / You can’t use Beetle any more. What you have here is deleted on {day}. Until then you can get a copy. | **We’ve closed your account** / You can’t use Beetle any more. What you made is still here until {day}, and you can get a copy. After that it’s deleted. |
| The heading above the reason | Why | Why we did this |
| Objecting, the button | I don’t agree | I don’t agree |
| Objecting, paused | You can tell us why we are wrong, until {day}. Somebody reads it who can change it. | Tell us what we got wrong. Somebody on our team reads it, and can change it. You have until {day}. *("Somebody who didn’t decide this" as soon as two people do this work.)* |
| **Objecting, closed** | the same | Tell us what we got wrong. Somebody on our team reads it, and can change it. Write before {deleted_day}, and nothing is deleted until you have our answer. You can still write until {day}, but by then what you made is gone. |
| Sent | – | Thank you. We have it, and we’ll answer you here. |
| We stay with it | – | **We’ve looked again, and it stays as it is** / {answer} |
| We were wrong | – | **We were wrong. Your account is open again** / {answer} / We’re sorry. *(and, if something was deleted meanwhile: What you made was deleted on {day}, and we can’t bring it back.)* |
| Elsewhere | You can also go to a court. In India you can go to the Grievance Appellate Committee, at gac.gov.in. | You can also turn to somebody else: in India the Grievance Appellate Committee, at gac.gov.in, and anywhere a court. |
| Buttons | Get a copy · I don’t agree · Sign out | the same, all alike |
| A silicon paused | {name} is stopped | We’ve paused {name} |
| A silicon closed | {name} is closed | We’ve closed {name} |
| A link | A link of yours no longer works | We’ve switched off a link of yours |
| In the silicon’s settings | Beetle’s team stopped this silicon. Settings → Your data and rules says why, and lets you answer. | Beetle’s team stopped {name}. Settings → Your data and rules says why, and there you can tell us if we’re wrong. |

**The reason itself** is written by a person of our team for that one person. What belongs in it, in three sentences:

> On {day}, {what happened, as a fact: "your silicon wrote the same message to 400 people"}. Our rule is "{rule}". That’s why
> we {what we did}.

Not in it: who reported it, what we think of them, "repeatedly" or "seriously" without saying what, and a paragraph number
without its words.

### A copy, and deleting one’s account

**Wonder:** *Is it really all gone? What do they keep, and why don’t they say so?* The list of what stays sounds bad only
when it hides behind one long sentence. Sorted by where it stays, with the reason beside it, it is simply how letters,
sign-ins and safety copies work.

| Place | Now | New |
| --- | --- | --- |
| Title | Your data | the same |
| A copy | A copy of everything / Your chats, calls, silicons and settings, as a file. It takes a few minutes. / Make a copy | **A copy of what’s yours** / Your chats, calls, silicons and settings, as a file. It takes a few minutes. / Make a copy |
| Being made | Making it. You can go on. | We’re making it. You can go on using Beetle: it’ll be here when it’s done. |
| Ready | Ready until {day}. / Download | It’s ready, until {day}. Keep it somewhere safe: your chats are in it. / Download |
| Failed | It didn’t work. Try again. | That didn’t work, and it’s on our side. Please try again. / Try again |
| Deleting, title and text | Delete my Beetle account / You have {days} days to change your mind. Then it is gone for good. | **Delete my Beetle account** / You have {days} days to change your mind. After that we can’t bring it back. |
| Heading, what goes | – | What’s deleted |
| | Your silicons, with their memories, prompts, files and logs | Your silicons, with their memories, prompts, files and logs |
| | Your Home and the AI accounts in it | Your Home, and its link to your AI accounts. The accounts themselves stay yours |
| | Your list of chats, your settings, and what your phones and computers told Beetle | Your list of chats, your settings, your birthday, and what your phones and computers told Beetle |
| | What was counted about you | What we know about how you used Beetle |
| **Heading, what stays** | – | **What stays, and where** |
| | Messages you sent stay with the people who got them, in Silicon DM. Calls stay in Silicon Ring and files in Silicon Briefcase: you delete those there. | **With the people you wrote to:** your messages, as with any letter, and what their silicons remember of you. The messages are in Silicon DM. Files are in Silicon Briefcase, where you can delete them. Calls are in Silicon Ring, and go when you delete your Ring account there. |
| | Your Silicon Accounts sign-in stays. You delete it at {address}, and then it goes everywhere. | **Your sign-in:** it belongs to Silicon Accounts and opens other apps too. You can delete it there, [in its settings]. Then nobody can sign in with it any more. Silicon Accounts keeps your name, birth date and time zone. |
| | Copies of our server go after 7 days. Your id and the day you left stay for 180 days, and a report you made or that is about you for up to a year, because the law or the safety of others asks for it. | **With us, for a while:** safety copies of our server, for 7 days. What you agreed to, your id and the day you left, for 180 days, because the law asks for it. The logs of our server and our team, with names, ids and times but nothing you wrote, for a year. And if there was something to settle, such as a report, what was said and decided, for a year after that. Then all of that is gone too. |
| In an organization | Your account in {name} stays. You leave {name} in its settings. | the same |
| Its only owner | You’re the only owner of {name}. Somebody else has to take it on first. / Offer it to them in the settings of {name}. If there’s nobody, write to us. | {name} needs an owner, and you’re the only one. Hand it on first, in the settings of {name}. If there’s nobody, write to us. |
| We can’t tell | We can’t tell from here whether {name} has another owner. / Sign in with your account in {name}, then try again. | the same |
| The silicons’ ids | Your silicons’ own accounts / Keep them, so I can use them elsewhere / Delete them too | **And your silicons’ ids?** / Keep them, for other apps / Delete them too |
| Confirm | Type {id} to confirm. / Delete my account | Type {id} to confirm. / Keep my account · Delete my account |
| Afterwards, and at each visit | Your account is being deleted / Everything of yours here goes on {day}. Until then you can keep it. / Keep my account · Get a copy · Sign out | **Your account will be deleted on {day}** / Until then everything is still here, and your silicons rest. You can change your mind. / Keep my account · Get a copy · Sign out |
| Kept after all | – | Good to have you back. Your silicons are waking up. |

**A line to change whatever you do with the rest:** "Everything of yours here *goes on* {day}" can be read as "continues".
Say "will be deleted on".

**What somebody wrote to a silicon that isn’t theirs** stays in its memory and its work log, with whoever runs it. The
app says so in half a sentence, and the pages in full:

| Place | Words |
| --- | --- |
| `/delete-account`, "What stays" | What you wrote to silicons that aren’t yours / In their memory and work log, with whoever runs them / Until that person or organization deletes it |
| The same table, after "Messages you wrote to others" | What you started to write and didn’t send / Silicon DM / Beetle clears it on the day your account is deleted. If you sign out everywhere before that, it’s cleared then, and doesn’t come back if you keep your account. If that fails, you can delete it there, and it goes when you delete your sign-in |
| `/privacy`, under 18, after "they get two weeks to take a copy" | and then their account here is deleted. What they wrote to others, and to silicons that aren’t theirs, stays there, as with any letter. [What else can stay, and for how long](/delete-account#stays) |

Not "*only* what they wrote to others stays": files and calls stay in the other services, and the server’s copies and logs for
their time, whatever somebody’s age. And "can stay", because of somebody under 18 we keep less than that page lists.

"Doesn’t come back" has to be there: the page promises that "Keep my account" brings everything back, and this doesn’t come
back. "It goes when you delete your sign-in", because whoever did that first can’t get into Silicon DM any more: Silicon DM
then deletes it itself.

### News of the terms, and the reminder

| Place | Now | New |
| --- | --- | --- |
| Before a change | Our terms change on {day} / Read it · OK | **Our terms change on {day}** / Here’s what’s different: {changes} You don’t have to do anything today. / Read all of it · OK |
| Rules, privacy | Our rules change on {day} / Our privacy page changes on {day} | the same, in the same form. For privacy never only "we’ve updated it": say what we keep now that we didn’t before |
| The reminder | A short reminder / Beetle has [rules], and [terms]. Whoever breaks them can lose what they shared here, or their account. You can report anything that isn’t right. / OK | **Our rules, as a reminder** / These are our [rules] and our [terms]. When somebody breaks them, we can take down what they shared, or close their account. If you see something that isn’t right, please report it. / OK |

"When somebody breaks them" and not "whoever" or "you": everybody gets this, and almost everybody has done nothing.

### The four pages

`/terms`, `/privacy`, `/rules` and `/child-safety` are read by people who look for one thing, or who are upset. So:

- **Begin with the answer.** Five lines at the top that are complete in themselves, then the details. Never "We value your
  privacy".
- **Headings are the reader’s questions**: "What do you keep about my calls?", "Who can read my chats?", "What happens when I
  break a rule?"
- **"We" and "you"**, short sentences, one thing in each. A word of law only where it has to be that word, with plain words
  beside it.
- **Numbers in a table**: what, why, how long. People trust a table more than a paragraph, and it shows gaps.
- **Say the uncomfortable things near the top**, in the same calm voice: calls are recorded; what you share goes to an AI
  company; Beetle’s team can put a name to how somebody uses Beetle; a silicon can be wrong. Found further down, they look
  hidden.
- **Say what we can’t promise.** It makes the rest believable.

How each could begin. These are for the tone: what they promise has to match the page below them.

> **/terms** — What you can count on from us, and what we ask of you. The short version: what you make is yours. Silicons are
> AI and can be wrong, so check what matters. Be good to others. You can leave any time and take a copy with you. If we have
> to stop your account, we tell you why, and you can tell us that we’re wrong.

> **/privacy** — What we keep, why, and for how long. The short version: we keep what Beetle needs to work for you. What you
> share with a silicon goes to the AI company it thinks with. Calls are recorded and written down. You decide whether we see
> how you use Beetle, and we never see what’s in your chats, calls or files. We sell nothing. You can get a copy, and
> delete your account, yourself.

> **/rules** — What isn’t OK here, and what we do then. It comes down to this: don’t hurt anybody, don’t pretend to be
> somebody else, don’t let a silicon do what you mustn’t do yourself.

> **/child-safety** — Nothing in Beetle may harm a child. This page says what we don’t allow, how to report it, and what we
> do then. If a child is in danger right now, call the police first.

**One device, listed once.** Somebody who installs Beetle again would have the same computer in their list twice, so the app
sends a mark by which it is known again. **Wonder:** *Are they following my computer? Is that still there when I delete the
app?*

| Place | Words |
| --- | --- |
| `/privacy`, "Where you are signed in", what | … when it was last here, the address its notifications go to, and a mark, so that it isn’t listed twice. [More](#cookies) |
| The same row, how long | Until you sign out there, and for a phone at the latest 60 days after it was last here |
| `/privacy`, the end of "Do you use cookies?" | So that a computer, iPhone or iPad isn’t listed twice when you install Beetle again, the app sends us a mark. It’s made from your account and numbers that never leave the device, and we can’t work them out from it. On Windows they’re the system’s own. On Apple devices it’s a random one of ours, which stays there when you remove the app. With the mark we replace the old entry and end its sign-in, and we use it for nothing else. |
| The copy of one’s data, "Not in here" | What only works inside Beetle: the keys of your sign-ins, the addresses your devices get notifications at, and the mark that keeps a device from being listed twice. |

- "End its sign-in" has to be there: without it "for nothing else" isn’t true.
- "At the latest 60 days" counts on the entry being deleted then, and not only left out of the list.

**What stays on the device,** `/privacy`, in "Do you use cookies?", before the mark. **Wonder:** *Can somebody who takes my
computer read my chats? What do I do before I give it away?*

> Beside them, Beetle keeps things in your browser or app that never leave it by themselves: your list of chats with the newest
> messages, which accounts are signed in there, the files you had open, pictures already loaded, and small choices, such as your
> camera and that you agreed to calls being recorded. On a phone, iPad or Mac also your chats and calls, or the newest part of
> them, so that they open without a connection. Signing out removes the chats and calls. Clearing the browser’s data, or removing
> the app, removes the rest. But Apple devices keep your sign-in when you remove the app, and a Mac keeps all of it, so sign out
> there first.
>
> What you start to write does leave it: [Silicon DM](#services) keeps it with your messages until you send or delete it, so that
> you can go on on another device.

- "A phone", not "an iPhone": Android keeps the newest messages of each chat that was opened, and its calls.
- Whoever deletes Beetle from an iPhone or iPad and installs it again stays signed in. That is decided, so "Apple devices keep
  your sign-in" has to stay: many expect to be signed out.

On `/child-safety` no warmth, no wit and no promises about ourselves. Facts, numbers to call, and who answers.

## 11. What I’d change in the thing itself

Words can’t mend these. Most important first.

1. **Access: no colour that pulls.** Always allow is the one dark button today, and on the iPhone Deny is red. Saying no is
   not dangerous. Make the three look alike, and for a computer’s terminal, files, apps and scripts put Ask each time first.
2. **Calls: tell the other side too.** Somebody who is called on another app of Silicon Ring has to have said yes there. Make
   sure of that, and say on the call’s page that it’s recorded. In some places everybody on a call has to know.
3. **Work logs in an organization.** "They don’t see your messages" needs its exception only because messages are in the log.
   If a log showed "message from Bea, 240 characters" and the words only to who may read that chat, the exception could go.
4. **A closed account: an objection stops the clock.** Somebody who writes on day 29 shouldn’t lose everything on day 30
   while we read. Keep their things until they have an answer.
5. **Removing a silicon: a week to change one’s mind.** What is removed lies in the trash for 30 days anyway. A "Bring
   {silicon} back" for seven days would take the fear out of the question, and the typing of the id could go.
6. **Sign out: warn only when something would be lost.** Beetle knows whether messages wait. Today everybody is frightened
   for the few.
7. **Ask for notifications after the first answer of a silicon** that took longer than a minute, and not on the first visit.
   Then it is plain what for.
8. **After a report, offer to block.** Somebody who reports wants it to stop, now. And never let the daily limit stop a
   report about a child or about danger.
9. **One question at a time.** The age, the terms, a system permission, notifications and the card about improving Beetle
   must never meet on one day’s first screen. A small list on the server: what was asked last, and not before when the next
   one may come.
10. **An access request can expire kindly.** One that nobody answered for two weeks is over today without a word. Let the
    silicon hear it, and don’t count it as a no.
11. **Taking access back: offer to have it forgotten.** "Ask Pebble to forget what it saw" as a second button writes that
    message for them.
