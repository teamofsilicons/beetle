title: How to hand work to an AI agent before you go to sleep
short: Four sentences that decide whether the morning is good.
description: An agent with eight hours and a vague brief will do eight hours of something. Here is what to write at 22:47, so that at seven there is one thing to decide and nothing to repair.
date: 2026-12-25
updated: 2027-01-02
order: 8
next: guides/check-what-it-did-overnight, guides/ask-before-it-sends, guides/agent-on-your-computer
---
During the day, an agent can ask you things. At night nobody answers. So your half of the work has to happen before you go to bed.

It takes four sentences.

**1. What’s true when it’s finished.** Describe the end, and leave the steps to your agent. “Checkout loads in under a second and the tests pass” beats “look into checkout performance”.

**2. What it mustn’t touch.** Two or three things. You know which ones: they’re what you’d worry about in bed.

**3. What to do when it’s stuck.** Without this, an agent keeps trying. For hours, sometimes, and very creatively.

**4. What you want to find in the morning.** One thing to decide is ideal.

Together:

```say
By morning, checkout should load in under a second with all tests passing. Work on a branch in ~/shop. Don’t touch prices or anything live. If you’re stuck for an hour, stop and write down what you tried. At seven, send me the one decision you need from me.
```

That is under sixty words.

## What makes good night work

**Good night work** can be checked quickly and undone easily. Finding why something is slow. A first draft. Sorting two years of receipts. Reading forty pages and saying which three matter. Trying five versions.

**Bad night work** is anything another person sees at 4 am, anything that costs money, and anything where you couldn’t tell in two minutes if it’s right. Keep those for when you’re both awake.

## Before you put the phone down

- Is the computer plugged in and set to stay awake, if the work is there?
- Has your silicon got [a second plan](/guides/when-a-limit-runs-out) for when the first runs out?
- Does it know [when it may wake you](/guides/ask-before-it-sends)? “Only if something is on fire” is a perfectly good rule. It’s ours too.

## In the morning

Look at [what it decided on its own](/guides/check-what-it-did-overnight) before you look at what it made. If your brief was good, that list is short. If it’s long, you’ve found the sentence to add tonight.
