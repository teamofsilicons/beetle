# The admin panel's pages

Last updated: 2027-01-02

## What this is

What Beetle's own team sees at the admin panel's address. [docs/admin.md](../docs/admin.md) says who gets in, what may be looked at and changed, and how to
set it up on a server. The server side is `../server/admin.js` and the files beside it that begin with `admin-`.

Plain JavaScript, like [../web](../web): no build step and no library. Only the files directly in this folder are served, on the panel's own hostname.

## How it works

`index.html` loads `app.js`, which asks the server who is signed in (`/api/admin/me`) and draws either the door or the frame with one page in it. Where one is
stands after the `#` in the address (`#/people/c:ana`), so a page can be kept as a bookmark or sent to somebody on the team.

| File | What it does |
| --- | --- |
| `app.js` | The door, the frame, the way between pages, `/` to find somebody |
| `ask.js` | Asking the server. An answer that says "not signed in" leads to the door from any page |
| `ui.js` | Making elements, lists that keep themselves new, search, badges, times and sizes in words |
| `now.js` | What matters now, and who needs help |
| `people.js`, `rows.js` | Everyone, to be searched; how a person, a silicon's state and a finding look in a list |
| `person.js` | One person or organization: what is wrong, what to do, their silicons, AI accounts, devices, Home |
| `account.js` | On a person's page: the reports about them, and how their account stands with us |
| `reports.js`, `report.js` | What was reported, decided, and who leaves (only numbers for who may not read them); one report with the steps to take |
| `trust.js` | A report and a decision as they look in a list, the clocks, and what keeps a page from being copied |
| `machine.js` | The whole machine on one page |
| `numbers.js`, `draw.js` | The analytics, and the chart |
| `celebrations.js` | What is on today and what comes, and its switches |
| `log.js` | What was done, opened and who signed in |
| `change.js` | The question before every change: whom it is about, what it does, what it interrupts, and why |
| `fields.js` | What a decision asks for before that: the rule, how long, the words, and how the person will see them |
| `admin.css` | The panel's own look, on top of Beetle's (`/shared/styles.css` is `../web/styles.css`) |

## Try it

```bash
npm run dev:admin
```

It prints the address, and everybody in it is made up. [tools/dev](../tools/dev/README.md) says what it can pretend.

The tests are `test/admin-*.test.js`, run from the top folder:

```bash
node --test test/admin-*.test.js
```

## Adding a page

Write a file with `export function open(root, { at, me, called, go })` that draws into `root` and answers `{ stop }`, and add a line to `PAGES` in `app.js`.
`live()` in `ui.js` gives it its loading, error and keeps-itself-new states. What it asks for by itself is drawn only while nobody is about to press something in
it, and keeps what is looked at where it is; `waits` is told when an answer has to wait for that.

## Things that surprise people

- Text goes in as text. The browser is told to refuse HTML from a script (`require-trusted-types-for`), so `innerHTML` throws, and so does a `style="…"`
  attribute. `el()` takes a size as `{ size: { width: '40%' } }`.
- Nothing comes from another address: no picture of a person, no font, no script.
- Beetle's own stylesheet is here too. Give a new class a name that `../web/styles.css` doesn't have.
- What a page hides is not protected by that. What may not be seen is never in an answer: the server builds each one from a list of what may be shown.
