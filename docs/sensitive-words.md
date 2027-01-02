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
5. **Say what comes next**, and whether it can be undone. The button says what it does: "Delete it", never "OK" or "Yes".
6. **When we failed, say so**, and what is safe. When they have to do something, say what. Never whose fault it is.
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
| Afterwards, no | OK, it stays off. You can change that at the foot of any page. | It’s off. We’re deleting what we had. |
| Afterwards, yes | Thank you. You can turn it off at the foot of any page. | the same |

- **Foot of every page:** Privacy choices. It opens the card again, whatever was answered. Screen reader: the same words.
- **The card, opened from there**, begins with how it stands now, above the buttons: "It’s on in this browser." or "It’s
  off in this browser."
- **A browser that asks not to be tracked** gets no card. Opened from the foot: "Your browser asks sites not to do this,
  so it’s off here." One button: Close.
- The site doesn’t say "We won’t ask again": that answer is kept in this browser only, and only for a year.

### Settings → Privacy

| Place | Now | New |
| --- | --- | --- |
| The switch | Count how I use Beetle / Screens, features, speed and errors, so we can make it better. Never what you write, your names or your files. / What is counted | **Share how I use Beetle** / Which parts, on what device, and what breaks, so we know what to fix. Never what’s in your chats, calls or files. / What we see |
| Turned on, said once | – | Thank you. |
| Turned off, said once | Beetle no longer counts how you use it. What was there is being deleted. | It’s off. We’re deleting what we had. |
| Turned off by an organization | Your organization turned this off for everyone in it. | Your organization turned this off for everyone. |
| A copy | Get a copy / Everything that was counted about you, as a file. | **Get a copy** / Everything we have about how you use Beetle, as a file. |
| A copy, asked again too soon | – | You had a copy less than an hour ago. Please try again a little later. |
| A copy, when it fails | – | We can’t make your copy right now. Please try again later. |
| Deleting | Delete what was counted / Counting goes on, unless you turn it off. | **Delete what we have** / It starts over after that. To stop it, turn it off above. |
| Deleting, when the switch is off | – | the row isn’t shown: turning it off has already deleted everything |
| Deleting, the question | Delete what was counted about you? / Delete | Delete what we have about how you use Beetle? / Keep it · Delete it |
| Deleting, afterwards | It is being deleted. That can take a few days. | We’re deleting it. That can take a few days. |
| Screen reader: the switch | its title | Share how I use Beetle, on / off |

### The top of `/privacy#counting`

The link in the cards leads here, so its first half has to be as light as the card, and complete.

> **What we see when you use Beetle**
>
> We see how Beetle gets used, so we can fix what breaks and build what helps. Here is all of it:
>
> - Which screens and features you use, on which days, how fast they are, and what breaks.
> - How your silicons’ answers and your calls went, as numbers: how long, which AI model, whether it worked.
> - What kind of device you have, its system, language and time zone, and the country you’re in. We look the country up from
>   your internet address and don’t keep the address.
> - How you first found us.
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
> and your answer for a year. If you sign in to Beetle later, your visits are joined to your account.

Adverts and selling belong here, where somebody is looking for exactly that, and not on a card.

### What I’d change in the flow

Decided already, and the words above count on it: only the country is looked up; a yes on the site isn’t carried over to the
account, a no is; a browser that asks not to be tracked is a no on the site, without a card; where a yes comes first, the
card comes after a silicon’s first answer.

- Show the card once a day at most, and never while somebody writes, calls or has a question of a silicon open.
- Let the card go without an answer: no answer means no, and it may come back another day, three times at most.

## 3. Age, terms and privacy

Words in the code: `server/trust-words.js`, on `work/26-trust`.

### When were you born?

**Wonder:** *Why does a chat app want my birthday? Who sees it? Can they work out who I am?* And on the way back: *Did I get
it wrong?* The screen must not hint at an answer, so nothing on it names an age, and everybody sees the same next screen.

| | Now | Version A (take this one) | Version B |
| --- | --- | --- | --- |
| Title | When were you born? | **When were you born?** | **Your birthday, please** |
| Text | We ask everybody this once, and we don’t keep the date. | We ask everyone once. We only check your age, and don’t keep the date. | We use it once to work out your age, then forget it. So no card from us, sorry. |
| Fields | Day, Month, Year | Day · Month · Year (the month by its name) | the same |
| Link under the fields | – | Why do you ask? | Why do you ask? |
| What it opens, on the same screen | – | The law has different rules for different ages, so we ask before anyone begins. We work out your age from the date, then forget the date. Nobody else sees it. | the same |
| Button | Next | Continue | Continue |
| Something is missing | Please check the date. | Please fill in the day, the month and the year. | the same |
| No such date | Please check the date. | That date doesn’t fit. Please check the day, the month and the year. | the same |
| Too many tries | – | That’s a lot of tries. Please try again at {time}. | the same |
| Screen reader: the fields | – | Day you were born / Month you were born / Year you were born | the same |
| Look back, title | Is this right? | **Born on 4 March 1990?** | the same |
| Look back, text | – | Please check it. You can’t change it here afterwards. | the same |
| Look back, buttons | Change it · Yes | Change it · Yes, that’s right | the same |
| Afterwards | – | nothing: the next step comes up | the same |

**Why A:** the joke in B is friendly to most people and hurts the one who is turned away on the next screen. What is said is
what the code does: the result and the time are kept, the date isn’t. So never "we keep nothing".

The date in the look back is written the way the person’s own language writes dates, with the month as a word: 03/04 is two
different days.

### Turned away

**Wonder:** *What did I do wrong? Is what I made gone? I only slipped on the year.* No joke, no "unfortunately", no lecture.

| | Now | New |
| --- | --- | --- |
| Title | Beetle isn’t for you yet | **See you when you’re 18** |
| Text | It is made for people of 18 and over, and we’d be glad to see you then. We didn’t keep your date. | Beetle is for people who are 18 or older, so we can’t let you in yet. We haven’t kept your birth date. |
| With things here | What you have here is deleted on {day}. Until then you can get a copy. | What you made here will be deleted on {day}. Until then you can get a copy. |
| A wrong date | Was it a slip? Write to [privacy], and give us your id: {id}. | Typed the wrong date? Write to [privacy] with your id, {id}, and we’ll look at it. |
| Button, with nothing here | OK | OK |
| Buttons, with things here | Get a copy · Sign out | Get a copy · Sign out |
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
| Small, under tick 2 | – | That’s how a silicon thinks: with your messages and files, and with what you let it see, through the AI account connected in its Home. |
| Small, under both | What we keep about you, why and for how long is in our [privacy] page. | What we keep, why and for how long is on the [privacy] page. |
| Button | Go on | Continue |
| A tick is missing | – | Please tick what’s still open. If you’d rather not, there are other ways below. |
| Ways out, below | Get a copy or delete my account · Sign out | I’d rather not: get a copy or delete my account · Sign out |
| Screen reader: a missing tick | – | the line is read out, and the focus goes to the tick |

**Why:** "share" and not "send": what a silicon reads on somebody’s Mac or hears in a call goes the same way as a message, and
somebody who ticks this should know. The tick for the AI company stays on its own, names who gets what, and is never
joined with agreeing to the terms or with helping to improve Beetle. Both ticks start empty.
