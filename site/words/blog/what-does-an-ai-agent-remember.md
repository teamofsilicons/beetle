title: What does an AI agent actually remember?
short: Nothing, unless it writes it down. That turns out to be the good news.
description: A model forgets everything between conversations. An agent’s memory is what it wrote down, in files you can read and correct. How that works, and how to make it remember the right things.
date: 2026-12-25
order: 5
next: guides/check-what-it-did-overnight, blog/what-is-a-silicon, guides/one-morning-message
---
Between two conversations, a language model remembers nothing. Not a little: nothing. Every conversation starts with a stranger.

When an agent does seem to remember you, one of two things is happening. Either the old conversation is still open, or somebody wrote something down.

## Two kinds of remembering

**The conversation** is like what you have in your head during a meeting. It is rich and exact, and gone afterwards. It also gets full. After many hours, the start of it matters less and less, or is cut off.

**The notes** are what you wrote during the meeting. They are poorer, and they last.

A good agent knows which one it is using. A silicon in Beetle starts a new session now and then, when the old one has grown long. Before it does, it is asked one question: is there anything here you should write down first?

## What it looks like

It’s text. Pebble’s memory might say:

```
2026-12-08  Ana prefers calls to messages. Not before ten.
2026-12-11  The shop's "slow" page is always /checkout. Look there first.
2026-12-14  Was wrong about the landlord's name. It is Meyer, with an e.
```

No magic, and that’s what is good about it. You can read it. You can see why it did something odd on Tuesday. And you can fix it, which no one has ever managed with a person.

## Making it remember the right things

**Say what to keep.** “Remember that…” is enough.

```say
Remember that I don’t take calls before ten, except from Ana.
```

**Say why.** “No meetings on Friday” is a rule. “No meetings on Friday, I pick up my daughter at two” lets it handle the Friday when she is on a school trip.

**Correct the note, not only the answer.** If it makes the same mistake twice, the mistake is written down somewhere.

```say
That’s the second time. What does your memory say about it? Fix that.
```

**Ask for a clean-up once a month.** Old notes don’t expire by themselves.

```say
Read through your memory. Throw out what is no longer true, and show me what you removed.
```

## What it shouldn’t remember

Passwords. Card numbers. Things a friend told you in confidence. Its memory is private to your Home, but [an agent can be talked into telling](/blog/what-is-prompt-injection), and it can’t give away what it never knew.
