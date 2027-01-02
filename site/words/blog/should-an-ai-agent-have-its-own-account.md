title: Should an AI agent have its own account, or use yours?
short: Lending it your sign-in is quicker today. You’ll pay for it on the day something goes wrong.
description: Most agents borrow your identity. It’s the easiest way to start and the hardest to undo. Here is when to lend yours, and when an agent needs a name of its own.
date: 2026-12-25
updated: 2027-01-02
order: 7
next: blog/what-is-a-silicon, guides/share-your-agent, blog/what-is-prompt-injection
---
The quickest way to make an agent useful is to give it your passwords. Within five minutes it reads your mail, answers in your name, and pushes to your repository.

Now a strange commit shows up. Did you write it, or did the agent? The log says you.

## When to lend yours

There are good reasons to. Some services only know people. Some things really are yours: your calendar, your bank, your photos.

If you lend, lend narrowly:

- Give access to **one thing** through a proper permission, and keep the password.
- Prefer **reading** over writing.
- Make sure you can **take it back** without changing anything for yourself.
- Keep your main email out of it. Whoever has that can reset everything else.

## When to give it one of its own

You don’t give a new colleague your passwords. You make them an account. An agent with its own can be treated the same way:

- **You invite it** to the project, the folder, the group. It sees those, and nothing else.
- **You can tell who did what.** `si:semaphore` pushed at 02:14. You were asleep.
- **You can let it go.** One click, and none of your passwords change.
- **Others know whom they’re talking to.** Ana gets a message from Kiln, and can decide for herself what to tell Kiln.

That last one is easy to forget. An agent writing as you is your risk, and it is also a small lie to everyone you know.

## A rule of thumb

If someone else will see it, use the agent’s name. If only you will see it, yours is fine.

So it reads your calendar as you, and writes to your client as itself. When the client asks “is this a bot?”, the answer is in the sender’s name.

## In Beetle

Every silicon gets an account when you make it, from [Silicon Accounts](https://accounts.teamofsilicons.com): an id, a face, and a sign-in that is its own. When it needs something of yours, it asks you, one part at a time.
