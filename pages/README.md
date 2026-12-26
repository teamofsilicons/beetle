# What sends Beetle's pages

Last updated: 2026-12-26

## What this is

The small program that sends Beetle's web app and website at `beetle.teamofsilicons.com`. It runs on Vercel, apart from the backend ([../server](../server)). The pages themselves are in
[../web](../web), and the website's words in [../site](../site).

| File | What it does |
| --- | --- |
| `serve.js` | Answers one request: a page, a file, or "not found". It says which headers each gets |
| `site.js` | Puts the website's pages together: the landing page, the guides, the field notes, the list of features |
| `build.mjs` | Puts everything together for Vercel, in `.vercel/output` |
| `vercel.js` | The one function that runs on Vercel, for pages that need the addresses filled in |
| `index.js` | The same on a computer or a server of your own |

## How it works

1. Files that never differ (scripts, styles, pictures) come from Vercel's own network.
2. A page is sent by the function, which writes the backend's address into it.
3. From there the browser asks the backend directly. Nothing here asks the backend for anything, and the backend asks nothing of these pages.

## Run and test

From the top folder of the repository. This starts the backend and the pages together, with no sign-in; open http://127.0.0.1:4748:

```bash
npm run dev
```

The pages alone:

```bash
npm run pages
```

```bash
node --test test/pages.test.js test/site.test.js test/endpoints.test.js
```

`npm run build` makes what Vercel gets. There is nothing to install.

## Settings and addresses

All addresses are in [../web/endpoints.js](../web/endpoints.js). On Vercel, `SILICON_BEETLE_URL` and `SILICON_BEETLE_BACKEND_URL` say otherwise; a change needs a new deploy. On a computer,
`BEETLE_PAGES_PORT` and `BEETLE_PAGES_BIND` say where it listens.

## Where data is kept

Nowhere. The sign-in is a cookie of the backend's, which never comes here. All that this address has is a note the app leaves in the browser, that someone is
signed in, so `/` opens the app and not the landing page.

## Things that surprise people

- `/api/`, `/auth/` and `/pfp/` are not here. They answer "not found" on this address.
- The page's address and the backend's need the same domain above them, or browsers keep the sign-in from the backend.
- The apps to download are the backend's to give, so they are not part of what goes to Vercel.
