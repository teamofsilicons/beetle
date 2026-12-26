# Beetle's website

Last updated: 2026-12-26

## What this is

The words of the website people see before they sign in: the landing page, the page for power users, the guides and the field notes. Its styles, scripts and pictures
are in [../web/site](../web/site).

| Path | What is there |
| --- | --- |
| `pages/landing.html`, `pages/power.html` | The two designed pages |
| `words/guides/NAME.md` | One guide each. Its address is `/guides/NAME` |
| `words/blog/NAME.md` | One field note each. Its address is `/blog/NAME` |
| `plates/make.mjs` | Makes the pictures of the field notes |

## How it works

[../server/site.js](../server/site.js) puts each page together when someone opens it. It also makes `sitemap.xml`, `robots.txt` and `llms.txt`, and gives every guide and note
as plain text at its address with `.md` after it. Someone who is signed in gets the app at `/`, and finds the landing page at `/about`.

A guide or note starts with a few `key: value` lines, then `---`, then the words. A field note also needs a `date`, and a picture at `web/site/plates/NAME.jpg`.

## Run and test

```bash
npm run dev
```

Open http://127.0.0.1:4747/about, from the top folder of the repository. A change shows when you reload. To make the pictures again, with Beetle running and Google
Chrome installed:

```bash
node site/plates/make.mjs
```

The tests:

```bash
node --test test/site.test.js
```

## Settings, addresses and data

It keeps no data. The website's own address, for search engines, is `HOME` in `server/site.js`. `make.mjs` looks at the Beetle in `BEETLE_URL`, else at http://127.0.0.1:4747.

## Things that surprise people

- A file's name is its address. Renaming one breaks links to it.
- The list at `/all-features` is not here. It comes from [../server/features.js](../server/features.js).
