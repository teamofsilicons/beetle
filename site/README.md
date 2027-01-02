# Beetle's website

Last updated: 2027-01-02

## What this is

The words of the website people see before they sign in: the landing page, the pages for power users and for companies, the guides, the field notes, and the terms, privacy and rules. Its styles, scripts and pictures
are in [../web/site](../web/site).

| Path | What is there |
| --- | --- |
| `pages/landing.html`, `pages/power.html`, `pages/enterprise.html` | The three designed pages |
| `pages/apps.html` | The apps on the landing page, one card each. The page puts them in |
| `words/guides/NAME.md` | One guide each. Its address is `/guides/NAME` |
| `words/blog/NAME.md` | One field note each. Its address is `/blog/NAME` |
| `pages/trust/NAME/DAY.md` | Terms, privacy, rules, child safety, and deleting an account: one file for each version, named by the day it was put up |
| `company.json` | Who is behind Beetle: name, address, and whom to write to. The pages above take it from here |
| `omni.json` | Omni's kinds of work and the models for each, best first, as omni publishes them. A running Beetle asks omni and shows a newer list when there is one (`board` in [../server/site.js](../server/site.js)); this copy is for before it has answered |
| `plates/make.mjs` | Makes the pictures of the field notes, the one shared links show, and the small portraits |

## What it says

One promise runs through all of it: agents that scale the best in you. A person brings the idea, the taste and the foresight; silicons bring the reading, the drafts and the
hours. People do this with friends and a team too. Nothing here promises to replace people. The landing page is for people who
know what an agent is and already pay for Claude or ChatGPT. The menu at the top has Power users, Enterprise and Guides; everything else is in the foot.

A person is printed in dots, and a silicon is a creature of squares. The people are drawn by [../web/site/people.js](../web/site/people.js): they blink, look about and talk, and
in the group call they have moods. Fernando, who is a goat, is the one guest. Please keep it that way: no stock portraits, and no pictures of the app. What the app does is drawn here, so that people can press it, and it does not have to match the app to the pixel.

Beetle's green (`--go`) is for the one thing to do next, and for what "you" say. Light green with black words (`--hi`) marks what matters. Colours are flat; where two
meet, they meet as cells.

The silicons are named after words from a trade, and the name hints at the job. Use these before you make up another:

| Name | What it does |
| --- | --- |
| Kiln | Ana's own. You shape it, Kiln finishes it overnight |
| Footnote | Looks things up |
| Vermilion | Pictures |
| Serif | Words and titles |
| Detour | Places and trips |
| Tuesday | Your week |
| Tuppence | Money and stock |
| Bellhop | Calls and bookings |
| Postscript | Replies and follow-ups |
| Errata | Checks, and finds what is wrong |
| Semaphore | Code |

What moves, and where it lives in [../web/site](../web/site):

| File | What it moves |
| --- | --- |
| `together.js` | The first screen of the landing page: Ana has an idea, six silicons bring what it takes |
| `landing.js` | One day and who gives it what, the apps going round, the night, the first name, the plans, the switches |
| `desk.js` | One Saturday on a table (message, call, lock screen, map, sales), the group call and its little play (Leo wants to rent a goat), and the trip's board |
| `scenes.js` | The night: a beetle carries the sun while the page scrolls. Nowhere else, so that it stays special |
| `power.js` | The power users' page. Its model board is omni's own: see `omni.json` below |
| `enterprise.js` | The enterprise page |
| `homes.js`, `tools.js` | What they share |

Someone who asked for less motion sees everything finished and still. Without scripts the pages still read from top to bottom.

## How it works

[../server/site.js](../server/site.js) puts each page together when someone opens it. It also makes `sitemap.xml`, `robots.txt` and `llms.txt`, and gives every guide and note
as plain text at its address with `.md` after it. Someone who is signed in gets the app at `/`, and finds the landing page at `/about`.

A guide or note starts with a few `key: value` lines, then `---`, then the words. A field note also needs a `date`, and a picture at `web/site/plates/NAME.jpg`.
A guide has `you` and `it`: who does what, shown at its top.

The photographs in `web/site/photos` are of things and places, never of people's faces. They come from Unsplash, whose licence allows this use. Their ids there: cups
1610701596007-11502861dcfa, bowls 1578749556568-bc2c40e68b61, wheel 1493106641515-6b5631de4bb9, vases 1565193566173-7a0ee3dbe261, porto 1555881400-74d7acaacd8b, porto-night
1513735492246-483525079686, tram 1585208798174-6cedd86e019a, tulips 1561181286-d3fee7d55364, table 1414235077428-338989a2e8c0. The icons in `web/site/apps` are the apps' own, from
https://apps.teamofsilicons.com/apps.

**Terms, privacy and the rest of `pages/trust`:** a version is never changed once it is out, but for spelling. To change something, add a file with the day it
is put up, say in its head from when it is in force (`from`, 30 days later for a change that matters) and what is different (`changes`). `/terms` shows the
one in force, `/terms/2027-01-02` a certain one, and each page lists them all. What people are asked and told then:
[../docs/trust.md](../docs/trust.md). `{{legal_name}}` and the like come from `company.json`, and `## Title {#name}` gives a heading an address that stays.

## Run and test

```bash
npm run dev
```

Open http://127.0.0.1:4747/about, from the top folder of the repository. A change shows when you reload. To make the pictures again, with Beetle running and Google
Chrome installed:

```bash
node site/plates/make.mjs            # all of them
node site/plates/make.mjs people og  # only the portraits and the shared picture
```

The tests:

```bash
node --test test/site.test.js test/trust-pages.test.js
```

## Settings, addresses and data

It keeps no data. The website's own address, for search engines, is `HOME` in `server/site.js`. `make.mjs` looks at the Beetle in `BEETLE_URL`, else at http://127.0.0.1:4747.

## Things that surprise people

- On a developer's Beetle the site is always shown as a visitor sees it, though someone is signed in there.
- Who answers "Talk to us" is `TALK` in `server/site.js`. What the enterprise page says about organizations follows `docs/organizations.md`: change them together.
- The night is 4.6 screens tall, and its stage stays while the page scrolls under it. Nothing above it may have `overflow: hidden`, or it stops sticking.
- The pages in `pages/trust` say how long things are kept and which cookies there are. `test/trust-pages.test.js` compares that with the code, so a number
  changes in both places.
- A file's name is its address. Renaming one breaks links to it.
- The list at `/all-features` is not here. It comes from [../server/features.js](../server/features.js).
