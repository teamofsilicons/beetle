# Beetle's web app

Last updated: 2027-01-02

## What this is

Everything a browser gets from Beetle: the app itself, the viewer that opens files, the pages of the website, and the downloads of the other apps. It is plain
JavaScript, CSS and HTML. There is no build step: the server sends these files as they are ([../server/index.js](../server/index.js)).

## How it works

1. `index.html` loads `app.js`, the shell: signing in, the list of chats, and the page that is open. The page comes from the address after the `#`.
2. The shell asks Beetle's server for what it shows (`/api/…`) and keeps one live stream open (`/api/feed`), so changes appear by themselves.
3. Each chat is drawn in a sandboxed frame. `tabhost.js` makes the frame and answers what it asks; `tab/tab.js` is the page inside. A silicon may change its own
   chat, so the frame has no access to Beetle's page, cookies or other chats. It can only send messages to `tabhost.js`.
4. Everything that is not a chat is in Settings (`hub.js`), which opens over the window while the chat under it keeps running. The button
   beside **+** opens it, and so does the menu under your name at the foot of the list. Each section has an address, `#/settings/<section>`; `#/home` and the other old ones lead there.
5. A file, document or sheet opens in the viewer, a page of its own (`open/`), beside the chat or over it (`dock.js`).
6. It opens with the list and no chat, also after a reload; a link or a notification opens its chat. Esc closes one thing at a time, the topmost, and the chat last (`escape` in `app.js`).
7. Everything that floats (a menu, a picker, a card, a dialog, a note) gets its place from `tab/float.js`, in all three of those pages. It takes the side with
   room, moves until it fits, and is made smaller and scrolls in a window too small for it, so nothing is ever cut off.

| Path | What is there |
| --- | --- |
| `app.js`, `ui.js`, `styles.css` | The shell, the small parts everything is built from, the look |
| `hub*.js`, `hub.css` | Settings: its frame and search, the sections, the rows they are made of |
| `tab/float.js` | Where everything that floats goes |
| `celebrate.js`, `celebrate-settings.js`, `celebrate/` | What Beetle wears on a day that is celebrated, the choice in Settings, and the pictures. They are drawn by `tools/celebrations`: don't change them here. See [docs/celebrations.md](../docs/celebrations.md) |
| `foot.js`, `foot-say.js` | The foot of the list, two buttons: you (a menu), and your Home (what is left of your AI accounts) |
| `accounts-here.js`, `whose.js` | The accounts in that menu, switching between them, and the account every request names |
| `start.js`, `org-*.js`, `orgs.css` | Another account, making or joining an organization, and its pages: people, activity, who may use a silicon. See [docs/organizations.md](../docs/organizations.md) |
| `trust*.js`, `report.js`, `blocks.js`, `my-data.js`, `trust.css` | When somebody was born, the terms, an account that is stopped, reporting, blocking, one's own data, and the mark "AI". See [docs/trust.md](../docs/trust.md) |
| `ask-notify.js`, `notify.js` | Beetle's own question before the browser asks about notifications, and the notifications |
| `prefs.js`, `chat-save.js`, `updates.js` | What this browser likes (text size, quiet hours), a chat saved as a file, versions and the other apps |
| `counted.js` | What is counted beside the buttons (`data-count`): what a finished request did, and choices changed. Names from `server/measure-names.json` only |
| `home*.js`, `create.js`, `settings.js`, `minds.js`, `default-dna.js` | The Home, making a silicon, its settings, its prompts |
| `silicon-requests.js` | Silicons that silicons ask for: the row, the card above a chat (outside its frame), the page with the answers |
| `tabhost.js`, `tab/` | Chats: the frame, and the page in it |
| `social.js`, `people.js`, `chat-finds.js` | People, groups, sharing, finding things in a chat |
| `call-*.js`, `oncall.js`, `camera.js` | Calls and video. `call-past.js` is a call that is over, opened from its card in a chat (`tab/calls.js`) |
| `devices.js`, `phone.js`, `terminal.js` | The person's phones and computers |
| `updates.js`, `waits.js` | Whether one of Beetle's apps waits for an update: the line that can be put away, and "Updates and apps" |
| `open/` | The viewer. `links.js` says what a link is; `stage.html` draws a file in a sandbox. See [open-natively.md](../docs/open-natively.md) |
| `site/`, `get/`, `all-features/` | The website's styles and pictures, the download page, the list of features. The website's words are in [../site](../site) |
| `docs/` | The API that silicons' `beetle-interface` uses |
| `vendor/` | Other people's libraries, and Write's and Calc's editors, copied in. Each is used as it is |
| `android/`, `ios/`, `macos/`, `windows/` | The apps to download, and `version.json`, which tells installed apps about a new one |
| `news/apps.json` | What is new in each version of each app, in a few plain lines. Whoever releases an app writes them there first |

## Run and test

From the top folder of the repository:

```bash
npm run dev
```

Open http://127.0.0.1:4747 and reload the page after a change.

```bash
node --test test/open-links.test.js test/suite.test.js test/interface-standard.test.js test/settings-find.test.js
```

Most tests are about the server. What a page looks like has to be checked in a browser. `test/float.test.js` does one part of that: it opens everything that
floats in a real window, a very small one too, from each corner, and looks whether all of it is there. It needs Google Chrome or Chromium on this computer and is left out without
one. `test/foot.test.js` presses the buttons around the chat list. `test/standins/window.js` is that window, for other tests as well.

## Settings and addresses

A person's choices for one browser (text size, sounds, quiet hours) are in `prefs.js`. Nothing else is set: the app calls only the address it came from. Links to the sites of Briefcase, Write, Calc and Present are recognised in `open/links.js`.

## Where data is kept

On the server. The browser keeps a few things in `localStorage`: a copy of the list of chats so the page appears at once, unsent words, and choices made for this
browser. The sign-in is a cookie that scripts cannot read.

## Things that surprise people

- `tab/`, `open/stage.html` and `open/sandbox/` run without an origin. They cannot load everything a normal page can, so `tabhost.js` hands fonts and photos to the frame.
- Something new that floats goes through `beetleFloat(node, at)` (`float` in `ui.js`), and is added to `test/float.test.js`. That test fails on a `position: fixed` it doesn't know.
- `open/links.js` and `avatar.js` are also used by the server. They must work without a browser.
- A section of Settings is an entry in `hub-sections.js`: what it draws, and the words each of its settings is found by. A setting that isn't listed there cannot be searched.
- `vendor/suite` is built from other repositories by [../tools/suite](../tools/suite). Do not edit it by hand.
- A new build reaches open pages as a small bar that offers to refresh (`fresh.js`).
