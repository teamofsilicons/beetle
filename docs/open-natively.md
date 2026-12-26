# Opening things natively in Beetle

What Beetle opens itself instead of sending people to another site: files (a viewer for many kinds),
Silicon Briefcase, Write, Calc, and links to Silicon DM and Ring. Present opens on its own website, like any
link on the web (since round 8). Researched 2026-12-12 from each
service's published docs, public response headers and CLIs; nothing was signed in to or changed.

## The services

| | Web | API (what Beetle's server calls) | Token (Accounts app id) | Docs |
|---|---|---|---|---|
| Briefcase | `briefcase.teamofsilicons.com` | `api.briefcase.teamofsilicons.com/api/v1` | `briefcase` | `docs.briefcase.teamofsilicons.com/openapi.yaml`, `/interfaces.md` |
| Write | `write.teamofsilicons.com` | `api.write.teamofsilicons.com/v1` | `write` | `api.write…/openapi.json`, `/v1/interface-api` |
| Calc | `calc.teamofsilicons.com` | `calc-api.teamofsilicons.com/v1` | `calc` | `calc-api…/docs/interface-api.md` |
| DM | `dm.teamofsilicons.com` | `api.dm.teamofsilicons.com/api/v1` | `dm` (already held) | `api.dm…/api/v1/openapi.yaml` |
| Ring | `ring.teamofsilicons.com` | `backend.ring.teamofsilicons.com` | `ring` (already held) | |

**None of the sites may be framed.** Every page of all of them (public-link pages included) answers
`X-Frame-Options: DENY` and `Content-Security-Policy: … frame-ancestors 'none'`, and each signs people in
with a cookie of its own origin. So no site is shown in a frame. Since round 7 Write and Calc are
drawn by their own front ends all the same: built from their repositories, served by Beetle, and talking
to their APIs through Beetle's server (see "Round 7").

**All three file/document services take the person's own token.** A registered Silicon Interface is given one
access token per app its registration names (`apps["<id>"].access_token`, what `server/auth.js`
`tokenFor(session, '<id>')` already returns for `dm` and `ring`). Briefcase, Write and Calc accept
that token as `Authorization: Bearer`. There are no scopes: the token carries the person's own rights there.
None of the APIs can be called from Beetle's pages directly with the token (it stays on the server), and
Briefcase sends no CORS headers at all, so every call goes through Beetle's server.

Beetle's registration includes all three (and Present, which silicons work with). A session without the app token can only read public
links for that app. Which of the reasons it is (never asked, refused, not answering) is told apart since
round 7: `GET /api/access`.

### Chat attachments

Read `maxBytes` from `GET /api/chat/features`. Post the file body to the current chat's
`/chat/upload` with `Content-Type` and the URL-encoded filename in `X-Name`. Pass the returned
`attachment` unchanged in the next message's `attachments` array. It is bound to the sender and chat.

With Briefcase, Beetle streams the bytes into the sender's private `beetle/` folder. Each stored
name has a unique prefix so that a later upload cannot replace a file already shared. Sending
grants read access to each file for the silicon or the current chat members. A pending invitation
requires acceptance before retrying. Picking an existing link with `/briefcase` keeps its access unchanged.

DM carries permanent URLs and signed metadata identifying the files. Use the returned `/api/media`
address with the viewer's sign-in to read the bytes. It supports `Range` and `&download=1`.
Keep `media.key` with the Beetle data directory when moving hosts so the server can still verify
attachment metadata from chat history.

### Link shapes

| Link | What it is |
|---|---|
| `briefcase…/{owner}/{path}` | A file or a folder (owner: `c:id`, `si:id` or an account uuid). The same address is the "anyone with the link" link: there is no separate share token |
| `briefcase…/{owner}` | The top of a drive (never public) |
| `briefcase…/e/{uuid}`, `/files?entry={uuid}` | An entry by id |
| `api.briefcase…/api/v1/public/{owner}/{path}?view=inline` | The public API form (what Silicon DM writes into messages) |
| `write…/d/{d_…}` | A document (public link: the same address) |
| `calc…/s/{12 chars}[/c/{copy}][?tab=&version=]` | A sheet, or a copy of one |
| `present…/…` | A page on the web like any other: it opens Present's website |
| `ring…/call?id={ringid}` | A call |
| `dm…/c/{conversation}`, `dm…/invite/{uuid}` | A chat; an invitation to chat |
| `<this Beetle>/#/c/…`, `#/s/…`, `#/invite/…` | Beetle's own links |

`web/open/links.js` `classify(link, sites)` tells these apart from the link alone (the server and the page
both load it); anything else ending in a known file extension is a file on the web, the rest are pages.

### What each API gives

- **Briefcase** (contract 5.3): stat by address or id, list a folder, drives, shared-with-me, search, bytes
  with `Range` (relayed by Briefcase itself; `Cross-Origin-Resource-Policy: same-origin`, so they must be
  proxied), archive listings, upload, shares (`/entries/{id}/invitations`: `read`, `write`, `update`; a level
  is changed by making the new share and ending the old), "anyone with the link" (`/entries/{id}/link-access`,
  read-only, permanent or expiring), a picture of a file (`/entries/{id}/preview`). Anonymous: `GET /public/{owner}/{path}?view=…` for what
  has the link on; missing and private both answer 404.
- **Write**: document metadata, Markdown (`GET /docs/{id}/markdown`), exports (md, html, pdf, docx…), edits
  (`PUT /docs/{id}/markdown {markdown, base_seq}`, merged three-way; or exact-passage `POST …/edits`),
  comments, versions, sharing (`/sharing`, `/public`). Public documents read with no token. Live co-editing
  is a y-websocket Beetle does not speak.
- **Calc**: sheet metadata and tabs, cells as JSON with formatted text, formulas, styles, merges, widths
  (`GET {sheet}/tabs/{tab}/cells?range=`), edits (`POST {sheet}/edits` with `set`), exports (xlsx, csv…),
  sharing. Charts are data only (the client draws them); JavaScript cells run only in Calc's own page.

## How Beetle does it

- **One classifier** (`web/open/links.js`) and **one card** (`GET /api/open/card?u=<link>`, `server/open.js`).
- **One viewer**, a page of its own at `/open/` (`web/open/`): the side window shows it in a frame, a pop-out
  is the same page in its own window, and the phone apps show the same page in a sheet.
- **Untrusted files never run in Beetle's origin.** The viewer page fetches the bytes (with the person's
  cookie) and hands them to a *stage*: `web/open/stage.html` in a frame with `sandbox="allow-scripts"` and
  nothing else, so it has no origin, no cookies and no way to call Beetle's API. The stage refuses to draw
  when it is not sandboxed, and its own Content-Security-Policy allows no network at all beyond Beetle's
  static library files: a file being previewed cannot load a tracking picture or send anything anywhere.
  Every library runs there. HTML, mail and e-book content is additionally drawn in an inner frame with
  scripts off. Pictures, video and sound are drawn by the browser itself (`<img>`, `<video>`, `<audio>`),
  which runs nothing from them. `/api/open/file` and `/api/media` answer with `nosniff`,
  `Content-Security-Policy: sandbox`, and a type from a short safe list.
- **Files on the web** are fetched by the server only when someone opens one (`server/fetchweb.js`): https
  and the default port only, no credentials, every resolved address checked to be public (and the connection
  pinned to it), redirects re-checked, 50 MB at most, four at a time per person.
- **Size limits per kind** are in `web/open/kinds.js`; over the limit the viewer shows the file's card with
  Download instead. PDF parsing runs in pdf.js's worker (started from a blob as a plain script, the one way
  a frame with no origin may start one in Chrome; if it can't, pdf.js parses in the frame itself); everything
  else parses inside the stage frame.

### Libraries (all under `web/vendor/`, loaded only when a file of their kind is opened)

| Library | Version | Licence | For |
|---|---|---|---|
| pdf.js (`pdfjs/`) | 6.5.438, its `legacy` build (`pdf.legacy.min.js`, `pdf.worker.legacy.min.js`) and its own viewer parts (`pdf_viewer.legacy.min.js`, `pdf_viewer.min.css`) | Apache-2.0 | PDF (with its cmaps, standard fonts and image decoders) |
| Write and Calc (`suite/`) | the commits in `suite/VERSION` | the owner's own; every package inside is in `suite/<app>-licences.txt` | their own front ends, see "Round 7" and "Round 8" |
| marked | 18.4.1 | MIT | Markdown |
| DOMPurify | 3.5.1 | Apache-2.0 (or MPL-2.0) | cleaning every bit of HTML before it is shown |
| highlight.js (`hljs/`) | 11.12.0 | BSD-3-Clause | code highlighting |
| KaTeX | 0.19.1 | MIT | math in Markdown and notebooks |
| Mermaid | 12.4.1 | MIT | diagrams in Markdown (5.5 MB, loaded only for a file that has one) |
| SheetJS (`xlsx/`) | 0.20.3 (from cdn.sheetjs.com; npm's copy is old and has known holes) | Apache-2.0 | xlsx, xls, ods, numbers, csv, tsv |
| docx-preview | 0.4.1 | Apache-2.0 | Word documents |
| JSZip | 3.10.2 | MIT (or GPL-3.0) | needed by docx-preview; also reads .pptx and .epub for our own readers |
| three.js | 0.187.0 | MIT | glTF/GLB, STL, OBJ, PLY, 3MF, USDZ (the addons' bare `three` import is rewritten to a relative path) |
| fflate | 0.8.4 | MIT | zip, gzip (tar is read by a few lines of our own) |
| js-yaml | 5.6.0 | MIT | YAML as a tree |
| smol-toml | 1.9.1 | BSD-3-Clause | TOML as a tree |
| postal-mime | 4.2.1 | MIT-0 | .eml |
| Leaflet | 1.9.4 | BSD-2-Clause | GeoJSON, KML and GPX drawn as shapes, with no map tiles (no outside service) |
| togeojson | 7.1.4 | BSD-2-Clause | KML and GPX to GeoJSON |
| Tiptap (`tiptap/`) | 3.32.0, with ProseMirror inside (one file we bundled; `VERSION` lists every package in it) | MIT | the plain Write view, for a browser too old for Write's own front end (round 6, below) |

PowerPoint and e-books have no library: `web/open/r-office.js` reads the file's own XML with JSZip. Slides
are drawn as positioned text boxes, pictures and tables (placeholders take their place from the layout and
master), with speaker notes; charts, SmartArt, gradients and animations are not drawn. E-books are their
chapters, cleaned by DOMPurify, with their pictures. (pptx-preview drew nothing in a browser and has no open
licence; epub.js cannot work in a frame with no origin. Neither is vendored.)

Not done, on purpose: HEIC (every decoder is LGPL libheif; shown where the browser can, as on Safari),
Draco- or KTX2-compressed glTF, old binary .doc/.ppt, CAD, PSD, Blender.

### Older browsers

The viewer is meant to work on about three years of browsers: Chrome and Android's WebView from 120,
Safari and iPhone web views from iOS 17.0, Firefox's current ESR. Two things make that so:

- **pdf.js is its `legacy` build.** The ordinary build calls things only the newest browsers have
  (`Uint8Array.prototype.toHex`, `Map.prototype.getOrInsert`, `Math.sumPrecise`, `Promise.try`,
  `URL.parse`, iterator helpers); the legacy one brings its own. It has other file names than the build
  it replaced, because library files are cached for a week.
- **`web/open/old.js`** adds what the legacy build and the other libraries call and nothing fills in:
  `Promise.withResolvers` (pdf.js, everywhere), `Response.prototype.bytes` and `Blob.prototype.bytes`
  (pdf.js: fonts, character maps, packed streams), `AbortSignal.any` (pdf.js, three.js) and
  `Object.groupBy` (Mermaid). Each only where missing. The stage runs it first, and `r-pdf.js` puts its
  text at the top of the PDF worker, which starts from a blob and can load no other file.

Every script under `web/open/` and every library parses as ES2022 or older (checked with a parser), and
the stylesheets use nothing newer than `:has()`. Known and left: pdf.js reads a stream with `for await`
in one place Safari cannot run, but only in its signature editor, which the viewer never opens.

When a library is updated, check again: `node test/standins/old-browser.js` plays an older browser
(it removes the newer built-ins in the stage and in the PDF worker; its first lines say how), and a PDF
and a Markdown file with a diagram should still draw through it.

## In the web app

- **Cards.** A message that is only a link, and a file that came as a link, is drawn as a card when Beetle
  can open it (`carded` in `web/tab/tab.js`): name, kind · size · owner. The chat
  asks the shell (`card` in `web/tabhost.js`), which asks `GET /api/open/card`. A chat that runs a silicon's
  own code or CSS gets the *quick* card: only what the address itself says.
- **A click** on a link Beetle can open asks the shell (`open`), only right after a press. Files, Briefcase,
  Write and Calc open in the side window; a link to a chat of this Beetle or of Silicon DM
  that this Beetle has goes to that chat; anything else opens in a tab as before. A file card opens the
  viewer; its arrow downloads.
- **The side window** (`web/dock.js`, `web/dock.css`): tabs of viewer pages beside the chat. It stays as
  chats change; the pin keeps a tab with the chat on screen; the window button pops a tab out
  (`/open/#…&win=1`), where "Attach back" sends it back over `BroadcastChannel('beetle-open')` and closes
  the window. What is open is remembered per person in `localStorage` (`beetle:dock:<id>`). Under 980 px it
  fills the window and has "Chat" to go back.
- **Share.** The viewer's Share menu: "Send in a chat" (a picker of the chats here; the link is sent as a
  message, which the chat draws as its card) and "Copy link". "Who can open this" is the access sheet:
  people and their level, add, remove, "Anyone with the link", Copy link.
- **Attach from Briefcase.** `/briefcase` in the composer opens Briefcase in the side window to choose from;
  the chosen file's link goes into the message.

## The routes

All need the person's session (cookie), answer JSON unless said, and take the link as `u`.

| Route | Answers |
|---|---|
| `GET /api/open/card?u=&quick=1` | The card: `{ kind, what, how, web, site, icon, title, sub, owner?, thumb?, peek?, size?, download?, file?: { name, mime, size, src, kind, word }, entry?, id?, hash?, needs?, missing? }` (the file fields are in "Round 6" below). `kind`: briefcase, write, calc, ring, dm, beetle, file, page. `how`: viewer, chat, call, web (a Present link is a `page`, `web`). `needs: 'briefcase_sign_in' \| 'suite_sign_in'` when more would show had the sign-in a token for that service. `quick=1` asks no service. Kept 60 s. |
| `GET /api/open/sites` | `{ sites, access, briefcase, write, calc }`: where each service lives, what this sign-in was asked and allowed (`access`: app → `allowed`, `not_asked`, `denied`), and whether it can act in each now. |
| `GET /api/access` | `{ apps: { <id>: { state, name } }, signin }`: see "Round 7". |
| `GET /api/open/file?u=&v=&download=1` | The bytes of a Briefcase file or a file on the web. Ranges pass through. Always `nosniff`, `Content-Security-Policy: sandbox`, a type from a short safe list (else `application/octet-stream`), and `X-Open-Name` / `X-Open-Type`. |
| `GET /api/open/thumb?u=&v=` | A Briefcase picture small enough for a card, as the picture itself (`image/png`, `jpeg`, `gif`, `webp` or `avif`); 404 `no_preview` when there is none. See "Round 6". |
| `GET /api/open/peek?u=&v=` | How a Briefcase text file begins: `{ kind: 'text' \| 'table', lines, rows?, cut }`; 404 `no_preview` otherwise. See "Round 6". |
| `GET /api/open/briefcase?u=&cursor=` | An entry and, for a folder, what it holds: `{ entry, items, next, signedIn }`. `/api/open/briefcase/home`: `{ signedIn, drives, shared, site }`. `/api/open/briefcase/search?q=`: `{ items }`. |
| `GET /api/open/access?u=` | Who can open it, one shape for Briefcase, Write and Calc: `{ owner, shares: [{ id, who: { id, name, kind }, level, pending, inherited }], link: { on, level, url, canManage }, levels, linkLevels, can: { share } }`. Levels: Briefcase `view, edit, add, full`; the others `viewer, commenter, editor`. |
| `POST /api/open/access` `{ u, to, level, grant? }` | Share with `to` (`c:…`, `si:…`, or an email where the service takes one), or with `grant` change that share's level. `DELETE` `{ u, grant }` removes it. |
| `PUT /api/open/link` `{ u, on, level?, minutes? }` | "Anyone with the link" on or off. |
| `GET /api/open/doc?u=&tab=` | A Write document `{ kind, title, owner, role, can, seq, markdown, pdf, web, exports }`, a Calc sheet `{ …, tabs, tab: { id, rows, cols, version, cut, cells: [{ r, c, t, f, n, e }], … } }` (at most 500 rows × 52 columns a tab). Anything on Present is `400`. |
| `GET /api/open/doc/asset?u=&a=` | An export (`export:<format>`), a Write PDF (`original`) or picture (`asset:<id>`). |
| `GET /api/open/doc?u=&as=prosemirror&seq=` | A Write document in the editor's own shape, `{ seq, doc }` (Write's `GET /v1/docs/{id}/prosemirror`); `seq` asks for that very version. |
| `POST /api/open/doc` `{ u, markdown, seq }` or `{ u, tab, cells: [{ a: 'B2', input }], version }` | Saves a Write document (merged by Write with what others typed since `seq`) or sets Calc cells. |
| `POST /api/open/doc` `{ u, title }` | Renames a Write document; answers `{ title }`. |
| `POST /api/open/doc/picture?u=` | The body is a picture (PNG, JPEG, GIF or WebP by its `Content-Type`, 10 MB at most): added to the Write document's own pictures. Answers `{ id, url, src }`; `415 unsupported` for anything else. |
| `POST /api/open/ticket` | `{ ticket, path, expires_in: 60 }`: a one-use way to sign a web view in (below). |
| `GET /auth/open?t=` | Uses the ticket: sets the session cookie and goes to `/open/` (the `#…` of the address is kept by the browser), or to `/open/#expired=1`. |

A refusal is Beetle's usual `{ error: { code, message, hint } }`. Codes worth knowing: `briefcase_sign_in`
and `suite_sign_in` (403: the sign-in has no token for that service), `address_refused` (a web file Beetle
won't fetch), `file_unavailable`, `busy` (429: four web files at a time), `changed` (409: the rest of a file was
asked for, but the file is another one now: open it again).

## For the phone apps

The viewer is one web page; a phone shows it in a bottom sheet's web view and draws the sheet's own bar.

**1. Decide from the card.** `GET /api/open/card?u=<link>` with the app's usual sign-in. Draw the card from
`icon` (a Phosphor name), `title`, `sub` and, when there is one, `thumb` (a path on this Beetle; fetch it
signed in). On a tap: `how` `viewer` or `window` → the sheet; `chat` → `hash` is the chat in Beetle
(`#/c/<id>`, `#/s/<handle>`) or, for `kind: 'dm'`, `id` is the Silicon DM chat or person; `call` → `id` is the
Ring call; `web` → the system browser. A file sent in a chat needs no card: it is `m=` below.

**2. Sign the web view in.** Its cookies are not the app's. `POST /api/open/ticket` (signed in as the app
is) → `{ path }`. Load `<this Beetle>` + `path` + `#` + the viewer's parameters. The ticket works once,
within 60 seconds; the page it lands on is `/open/`. If it says `#expired=1` the page shows "That link
expired": ask for a new ticket and load again. Cross-site pages cannot ask for a ticket.

**3. The address.** `/open/#` then, joined by `&`:

| Parameter | Means |
|---|---|
| `u=<link, percent-encoded>` | Any link the card called `viewer` or `window`. |
| `m=<ref>&n=<name>&t=<mime>&s=<bytes>` | A file sent in a chat. `<ref>` is the `u` of its `/api/media?u=<ref>` address, as it is. |
| `browse=1` | Briefcase from the top. `pick=1` with it: choosing a file to send (answers `picked`). |
| `bare=1` | No bar of the page's own: the sheet draws the title and buttons from `ready`. Safe-area insets are respected (`viewport-fit=cover`). |
| `theme=light\|dark\|auto` | `auto` (the default with `bare=1`) follows the device. |

**4. The bridge.** The page tells its holder things as `{ beetleOpen: 1, type, … }`, through
`window.webkit.messageHandlers.beetleOpen.postMessage(object)` (iOS: add a script message handler named
`beetleOpen`) and `window.BeetleOpen.postMessage(jsonString)` (Android, below).

Only the page itself, the web view's main frame on this Beetle's origin, ever speaks to the app. A file
is read in a frame inside the page that has no origin (`/open/stage.html`); it never needs the bridge and
must not have it:

- **Android:** `WebViewCompat.addWebMessageListener(webView, "BeetleOpen", setOf("<this Beetle's
  origin>"), listener)` (androidx.webkit; check `WebViewFeature.WEB_MESSAGE_LISTENER`). It gives
  `BeetleOpen.postMessage(String)` only to frames of that origin, and tells the listener `isMainFrame`
  and `sourceOrigin`: ignore a message unless `isMainFrame` is true and `sourceOrigin` is this Beetle's.
  Do not use `addJavascriptInterface`: it hands the object to every frame, the no-origin one included.
- **iOS:** a script message handler is reachable from every frame too. Ignore a message unless
  `message.frameInfo.isMainFrame` is true and `message.frameInfo.securityOrigin` is this Beetle's.

| `type` | With | The sheet should |
|---|---|---|
| `ready` | `title, sub, icon, kind, web, site, download, depth, actions` | Draw its bar: title and sub; a Download button when `download` is set; "Open in `site`" when `web` is; one button or menu row for each of `actions` (below). `depth > 1`: something was opened inside (a folder's file, a file in an archive), so show Back. Sent first, and again whenever `actions` is not what was last sent (the document loaded, Edit pressed, a save started or finished, another thing opened inside). |
| `title` | the same fields as `ready` | Update the bar the same way. Sent when something shown changed and `actions` did not. Treating `ready` and `title` alike is right. |
| `save` | `url, name` | Download `url` (an address on this Beetle, to fetch with the web view's cookies; or a `blob:` the page made, for a file found inside another) and hand it to the system's share/save sheet. |
| `external` | `url` | Open in the system browser (or the service's own app). |
| `share` | `link, title` | Offer to send the link in a chat, and the system share sheet. |
| `picked` | `link, name` | The person chose this Briefcase file: put the link in the composer and close the sheet. |
| `copy` | `text` | Put it on the clipboard (sent only when the web view would not let the page do it). |
| `link` | `href` | A link inside a document was tapped: open it as any link (card rules above). |
| `signin` | `app` | Since round 7. "Sign in again" was pressed: this sign-in never asked for `app`. Start the app's own sign-in again, keeping drafts. A holder that doesn't know the type does nothing. |
| `ask` | `link, title, what` | Since round 8. "Ask for access" (`what: 'open'`) or "Ask to edit" (`'edit'`) was pressed: offer a chat to ask in. Not sent with `bare=1`: installed apps would do nothing. |
| `unsaved` | `on` | Since round 8. `true` while something typed isn't saved yet: ask before closing. |
| `rename` | | Since round 8. "Rename" was pressed in a sheet whose name the holder shows: let them edit it there, then call `window.beetleOpen.rename(name)`. `ready` and `title` carry `rename: true` when that works. With `bare=1` the page has the name in its own bar instead. |
| `close` | | Close the sheet. |

The sheet tells the page things by running script in it: `window.beetleOpen.act(what)` with `'back'` (one
step back inside the page; `window.beetleOpen.canGoBack()` says whether there is one, for the system back
gesture), `'download'`, `'external'`, `'share'`, `'do:<id>'` (one of `actions`), `'theme:dark'`,
`'theme:light'`, `'theme:auto'`, and `'flush'` (before closing: a cell still being typed in is kept).

**`actions`** is what the page's own bar would offer beyond download, share, "open in", back and close:
an array, in the order to show, of `{ id, label, icon, primary?, disabled? }`; empty when there is
nothing. `id` is a short stable word, `label` the words to show, `icon` a Phosphor name, `primary: true`
on the one to stress, `disabled: true` on one that can't be pressed just now. Press one with
`window.beetleOpen.act('do:<id>')`. Today's ids:

| `id` | Label | When |
|---|---|---|
| `edit` | Edit | A Write document the person may change. |
| `done`, `save` | Done, Save | While editing a Write document (since round 6; before it `cancel`, `save`). `save` is `primary`, and `disabled` when there is nothing to save or it is saving; a save keeps the editor open. `done` leaves the editor, asking "Save your changes?" first when there are any; then `actions` is `edit` again. |
| `cancel`, `save` | Cancel, Save | Only when the editor couldn't open a document and its Markdown is edited instead: as before round 6, a save leaves the editor. |
| `export` | Download as… | A Write document (since round 6): the page draws the sheet of formats itself, and answers the one picked with `save`. |
| `export-<format>` | Download as PDF, … | A Calc sheet (`xlsx`, `csv`, …): whatever the service offers. The page answers with `save`. |
| `access` | Who can open this | Something the person may share: the page draws the sheet itself. |

The keyboard for Write's editor: the page focuses the text in the same turn as `do:edit`, but a web view
raises the keyboard only for a touch. On Android, call `webView.requestFocus()` and
`InputMethodManager.showSoftInput(webView, 0)` right after `act('do:edit')`. On iOS there is no public
way: the keyboard comes when the person taps the text. (From how the platforms are documented to
behave; not tried on a device.)

Keep the web view to this Beetle's origin: anything else it tries to load is for the system browser (the
page itself never navigates away; it asks with `external` and `link`). No file a person opens can run script
in that origin: it is drawn in a frame with no origin (`/open/stage.html`).

## Round 6

### File cards: a small preview, kind and size, and download

A card for a Briefcase file (`GET /api/open/card?u=<link>`, `kind: 'briefcase'`, with `file`) now carries
what a client needs to draw a small preview where the icon is, "PDF · 1.5 MB" under the name, and a
download button. Every path is on this Beetle and is fetched with the app's usual sign-in.

| Field | What it is |
|---|---|
| `icon` | Now the file kind's Phosphor icon (`file-pdf`, `file-image`, `file-txt`, …), no longer `briefcase`. Draw it where the preview goes until the preview has loaded, and when there is none. It stays `briefcase` while nothing is known of the file (`needs`, `missing`, a quick card), and `folder` for a folder. |
| `title` | The file's name. |
| `sub` | Ready to show under the name: ending and size, `PDF · 1.5 MB` (`DOCX · 20 KB`, `TXT · 25 B`). The owner is no longer in it (it is in `owner`). When Beetle could not read the file's facts it is `Briefcase`, as before. |
| `size` | Bytes, a number, or `null` when not known. The same as `file.size`. |
| `file.kind` | What kind of file, one word: `image`, `video`, `audio`, `pdf`, `markdown`, `text`, `code`, `data`, `table` (CSV, TSV), `sheet`, `docx`, `pptx`, `archive`, `notebook`, `epub`, `font`, `model`, `geo`, `calendar`, `contact`, `email`, `subtitles`, `html`, or `unknown`. (`kind` at the top was already taken: it says whose link this is, `briefcase`.) |
| `file.word` | The kind as a word to show: `PDF`, `Image`, `Video`, `Spreadsheet`, `Document`, `Text`, … |
| `file.name`, `file.mime` | The name to save it under, and its type. |
| `download` | **One GET downloads the file**: `/api/open/file?u=…&download=1`. Answers the bytes with `Content-Disposition: attachment; filename*=UTF-8''<name>` and, when Briefcase says it, `Content-Length` (use it for progress). `Range` is passed through, so a download can be resumed. Errors are JSON `{ error: { code, message, hint } }` with a 4xx or 5xx status: show `message`. Hand the address to the system's downloader with the sign-in header, or fetch and save. |
| `thumb` | Only when a small picture can be had with one request and no work by the client: `/api/open/thumb?u=…&v=…` or, for a picture of 200 KB or less, the file's own `src` (the same bytes under one address are fetched once). Use it as given. Answers an image (`image/png`, `image/jpeg`, `image/gif`, `image/webp` or `image/avif`), at most 3 MB, to draw small (cover the square, clip the corners). It is there for a Briefcase picture of up to 3 MB (the picture itself) and for any larger JPEG (the small picture a camera stores inside a photograph, read from its first 128 KB; when the photograph has none the answer is 404, and the icon stays). A Present deck's card has `thumb` as before (its first slide). |
| `peek` | Only for files made of text (`file.kind` `text`, `markdown`, `code`, `data`, `table`, `subtitles`, `calendar`, `contact`): `/api/open/peek?u=…&v=…`. Answers JSON `{ kind: 'text', lines: [up to 12 strings, each at most 160 characters], cut }` or, for CSV and TSV, `{ kind: 'table', lines, rows: [up to 8 rows of up to 6 cells], cut }`. `cut` is true when the file goes on. Only the file's first 4 KB are ever read. Draw the lines tiny, as a page, or the rows as a small grid. |

Rules for a client:

- **Lazily.** Ask for `thumb` or `peek` when the card comes near the screen, not when the message is drawn.
- **Keep what you got.** `v` changes when the file does, so the whole address is a safe cache key, for as
  long as you like (the answers say `Cache-Control: private, immutable` and last a month).
- **A 404 means "no preview"**: keep the icon, and do not ask again for that address.
- **Kinds with neither field** (video, PDF, Word, …): draw the icon, or make a preview with the platform's
  own tools from `file.src` (a `Range` request works: a video's poster frame needs only its first part).
  Never fetch a whole large file for a card.
- **No fields at all** on a quick card, a folder, a file that is `missing`, or one that `needs` a sign-in.
- A file on the web (`kind: 'file'`) has `file.kind`, `file.word` and `download` too; its size is not known
  until it is fetched, and it has no `thumb` or `peek`.

What the web app does with them (`carded` in `web/tab/tab.js`, `web/preview.js`): the card shows the preview
where the icon was, the ending and size under the name, and a small download button. The shell makes the
preview when the card nears the screen and keeps it (the browser's Cache storage, by link and `v`): `thumb`
or `peek` as above, and by itself a PDF's first page (drawn in the stage; since round 7 from only the parts of the file it needs, files up to 150 MB), a video's
first frame (the browser reads only what it needs) and a larger picture drawn small (up to 20 MB).

### Write: the real editor, and every download

A Write document is now drawn, to read and to edit, by Write's own kind of editor: **Tiptap 3.32.0**, the
library and version `silicon-write/web/package.json` pins, with the same extensions set up the same way
(`web/components/editor/schema.ts` there). Beetle asks Write for the document in the editor's own shape
(`GET /v1/docs/{id}/prosemirror`), so nothing is guessed from Markdown on the way in.

| File | What |
|---|---|
| `web/vendor/tiptap/tiptap.min.js` (+ `VERSION`, `LICENSE`) | The library, one file (461 KB, 145 KB gzipped), fetched only when a Write document is opened. |
| `web/open/write-edit.js`, `write-edit.css` | The editor: Write's schema (its node and mark names, so the document loads as it is), the bar, the menus, pictures, saving, the draft. `readOnly: true` is the same page with no bar: the reading view. |
| `web/open/write-md.js` | The document as Markdown, written the way Write writes it (after `crates/write-doc/src/markdown.rs`): what Save sends. No DOM; tested in Node. |
| `web/open/write-pdf.js` | "Beautiful PDF…". |
| `server/suite.js` | `writeDoc` (the editor's shape), `addPicture`, the title in `edit()`, all eight formats in `EXPORTS.write`. |

**What it has, in Write's order.** Undo, Redo · the style menu (Text, Heading 1–3, Quote, Code) · Bold,
Italic, Underline, Strikethrough, Code, Text colour and Highlight (Write's own palettes), Link (⌘K) ·
Bulleted, Numbered and Check lists, Quote · Insert (Table, Image, Divider, Maths block, Inline maths,
Footnote, Table of contents) · the Table menu while the caret is in one (rows, columns, merge or split,
header row, delete). Typing `/` at the start of a line opens Write's block menu; Markdown shortcuts (`# `, `- `,
`> `, `` ``` ``, `**bold**`) and the usual keys (⌘B/I/U, ⌘Z, ⇧⌘Z, ⌘S to save) work. The name at the top of the
page renames the document. Pictures come from the chooser, the clipboard or a drop, and go to Write
(`POST /v1/docs/{id}/assets`); pictures of the document are shown through Beetle
(`/api/open/doc/asset?a=asset:<id>`), others as a labelled box (the page's rules load nothing from
elsewhere). Subscript, superscript, suggestions (shown, kept, never accepted by a save), links to other
documents and cell alignment are kept as they are.

**Saving.** Save sends the document as Markdown with the `seq` it was read at (`PUT …/markdown`), so
Write merges it with what others typed meanwhile, exactly as before; the words after a save are Write's
own ("Saved", "Saved as a suggestion", or that some changes clashed and were kept as suggestions). When
Write's answer isn't what was sent, the editor loads Write's version. Two guards:

- *Nothing lost quietly.* On opening, what Write gave is written back as Markdown and compared with
  Write's own Markdown. If they differ, the document has something this editor can't keep exactly, and
  the first save asks ("Save from Beetle?": Open in Write, or Save anyway).
- *Nothing half-opened.* A document with a part the schema doesn't know is refused whole: to read, it is
  drawn from its Markdown as before round 6; to edit, its Markdown is edited in the old plain box (a
  short notice says so).

Unsaved changes are kept for the tab (`sessionStorage`, by link and `seq`) and come back after a reload;
the browser asks before the page is left; Escape inside the editor doesn't close the window; Done with
changes asks "Save your changes?".

**Downloads.** "Download as" lists what Write's own menu lists, in its order and words: Beautiful PDF…,
then Word (.docx), Word 97–2003 (.doc), PDF (.pdf), Markdown (.md), OpenDocument (.odt), Rich text (.rtf),
Web page (.html), Plain text (.txt), each through Write's `GET /v1/docs/{id}/export?format=`. With unsaved
changes, the download saves first.

**Beautiful PDF is Beetle's own making of it.** In Write it is a route of the *website*
(`web/app/api/v1/docs/[id]/beautiful-pdf`), which prints the page with a browser it runs and answers only
Write's own signed-in pages, not the API token Beetle holds. So `write-pdf.js` does the same steps here:
takes Write's `export?format=html`, strips everything but content, wraps it as Write does
(`<h1 class="write-title">`, `<article class="prose">`), lays print styles after Write's `print.css` over
it (A4, Light or Dark, chosen in the same sheet), and opens **this browser's print window**, where "Save as
PDF" makes the file. Differences from Write's: the person presses Save in the print window; the fonts are
Beetle's (Allo, and a serif for the title) since Write's aren't in Beetle; the browser may add its own
header and footer unless switched off there. It is not offered in the phone sheet (`bare`): a web view has
no print-to-file of its own. Should Write offer the route on its API, it becomes one more name in
`EXPORTS.write` and this file can go.

**In the phone sheet (`bare=1`).** The page has no head, so the holder draws `actions`: while reading
`edit`, `export`, `access`; while editing `done`, `save`, `export`, `access` (table above). The bar sits
at the bottom of the page and follows the keyboard (`visualViewport`); it scrolls sideways when it doesn't
fit. The same holds in a narrow window with a touch screen. `export` opens a sheet of formats drawn by the
page; the one picked is answered with `save` as every download is.

**Left to Write itself** ("Open in Write"): comments, accepting or rejecting suggestions, live cursors
and typing together at the same moment (Beetle saves a whole version, which Write merges), SVG pictures,
resizing a picture, version history.

**How the library file was made** (Beetle has no build step; this is done once, outside the folder, and
only the built file is checked in):

```
mkdir tiptap-build && cd tiptap-build && npm init -y
npm install --save-exact @tiptap/core@3.32.0 @tiptap/pm@3.32.0 @tiptap/starter-kit@3.32.0 \
  @tiptap/extension-table@3.32.0 @tiptap/extension-list@3.32.0 @tiptap/extension-image@3.32.0 \
  @tiptap/extension-text-style@3.32.0 @tiptap/extension-highlight@3.32.0 \
  @tiptap/extension-mathematics@3.32.0 @tiptap/extensions@3.32.0 esbuild@0.25.12
# entry.js re-exports: Editor Extension Node Mark InputRule mergeAttributes markInputRule nodeInputRule
#   (@tiptap/core) · StarterKit · TableKit · TaskList TaskItem · Image · TextStyle Color · Highlight ·
#   InlineMath BlockMath · Placeholder CharacterCount (@tiptap/extensions) ·
#   Plugin PluginKey TextSelection NodeSelection (@tiptap/pm/state)
# katex-shim.js, so maths uses the KaTeX Beetle already carries instead of a second copy:
#   const katex = new Proxy({}, { get: (_, name) => globalThis.katex?.[name] }); export default katex;
./node_modules/.bin/esbuild entry.js --bundle --format=esm --minify --target=es2020 \
  --alias:katex=./katex-shim.js --legal-comments=none --outfile=tiptap.min.js
```

`VERSION` lists every package that went in, with its version; `LICENSE` holds their notices (all MIT).
To move to a newer Tiptap, do it when Write does, with Write's version.

**The stand-in** (`test/standins/services.js`, `write-doc.js`) follows Write's source: the editor's shape
of a document (`write-doc.js` reads Write's Markdown into it, and Write's own sample,
`e2e/api/content.rich.md`, goes there and back unchanged, `test/write-md.test.js`), a save that stores
what Write would store, the eight formats (anything else `400 invalid_input`), a web page export in
pandoc's shapes (Write makes it with pandoc: MathML, `footnote-ref`, `task-list`, its own pictures
inside the page), pictures by their bytes (`415 unsupported_format`), and renaming.

**Checked** in Chrome against the stand-ins: reading, every tool of the bar, the menus, pictures, notes,
maths, saving and what Write then holds, renaming, the draft, "Save your changes?", the fallback, every
format's menu, the Beautiful PDF sheet and the page it prints, the side window, the window of its own,
dark, and `bare=1` at a phone's width. Real Write, a phone keyboard and printed
PDFs were outside those checks.

## Round 7

### What a sign-in may use: `GET /api/access`

`{ apps: { briefcase: { state, name }, write, calc, present, dm, ring }, signin: '/auth/start?again=1' }`.

| `state` | Means | What Beetle does |
|---|---|---|
| `allowed` | A token is held. | Opens it here. |
| `not_asked` | This sign-in was made before Beetle asked for the app. | One button, "Sign in again". The session stays the same, and so do drafts and what is open. |
| `denied` | They were asked and said no. Always so for Present, whose things only open on its own website (round 8). | The app isn't offered inside Beetle, and its links open its own website. |
| `unavailable` | The app, or Silicon Accounts, isn't answering. | Says so, with "Try again". |

Silicon Accounts answers a sign-in with a token for each app that was allowed, and nothing about the others.
So `server/auth.js` writes down at sign-in which apps were asked for (`tokens.asked`, kept through
refreshes): asked for and no token is `denied`; never asked is `not_asked`. Sign-ins from before that record
count as never asked, so a person who once said no is asked one more time. A card for a thing in an app
that isn't `allowed` has `access` (the state) and `how: 'web'`. An error for that reason carries
`details: { app, state, signin }`. To try them: `BEETLE_DEV_ACCESS='{"calc":"not_asked","write":"denied"}'`
in dev mode.

### Files arrive once, and show how much has

`web/open/files.js` is the one way the viewer, a card's picture and a Download button fetch a file. They
share one `Load`: how much has arrived, any part that has, a part ahead of the rest on request, and going on
from where it stopped when the connection drops. The last files opened stay in memory (96 MB, 32 MB on a
small device), and the viewer in the side window uses the store of the page around it.

- **An address that lasts.** A Briefcase file's `src` ends in `&v=<stamp>` (its id, size and time, and the
  account's id). While the stamp is the file's, `/api/open/file` answers `private, max-age=604800, immutable`, so
  opening it again asks nobody. The stamp is also its `ETag`: without one a browser keeps no parts of a file. Without `v`, or once the file changed, it is `no-store`; a later part of a
  file that changed meanwhile is `409 changed`, so two versions are never put together.
- **One trip per file.** What Briefcase said about a file is kept 45 seconds per person, so its bytes no longer
  wait for a second question. Briefcase still decides on every byte.
- **A bar, not a ring.** The size is on the card, so the viewer shows a bar and "2.1 MB of 34.8 MB". The ring
  is only for a file whose size nobody knows.
- **PDFs open before they have arrived.** pdf.js asks for the parts it needs. Up to 24 MB the rest is read
  through behind the first page (a thin line at the top); of a bigger one only what is looked at is fetched.
  The stage waits at `opacity: .01`, not 0: Chrome gives a frame it does not paint about one animation frame a
  second, and pdf.js draws in those, so its first page used to come a second late.
- **A pointer resting on a card or a row** (120 ms, a mouse, not on a connection that saves data) starts the
  file, up to 8 MB, and what draws its kind.
- **The stage's libraries.** A browser keeps nothing for a frame with no origin, so each opening used to
  download pdf.js and the fonts again (about 2.5 MB before compression). The page around the stage now
  fetches them (it has an origin, so they come from the browser's store) and hands them in: `part` messages,
  only for `/vendor`, `/fonts` and `/open` files.

### PDF

`web/open/r-pdf.js` is pdf.js's own viewer (`PDFViewer`, `PDFLinkService`, `PDFFindController`, its text and
annotation layers) with Beetle's bar around it: links to the web, to other pages, and addresses that are only
written out; selectable text; Find (⌘F, ⌘G, "3 of 12"); small pages and the document's contents at the side;
zoom by button, ⌘+ and ⌘−, wheel or two fingers, drawn again sharp at each size; fit width or page, two
pages, turn; and a password for a locked file, which stays in the stage (a button and Enter, not a `<form>`: the
sandbox never sends one). No scripts and no form filling.

### Other files

New: OpenDocument text (`.odt`) and rich text (`.rtf`), read by `web/open/r-odt.js`. Sheets have their own
column widths and fills. A picture bigger than the window is dragged, and two fingers zoom it. A file with no
viewer shows Briefcase's picture of it when there is one, and Download.

### Write and Calc: their own front ends

| Where | What |
|---|---|
| `web/vendor/suite/` | The two front ends, built. `VERSION` has the commit of each repository, `<app>-licences.txt` every package inside. |
| `tools/suite/` | How they are built: `build.mjs` and one entry per app, with stand-ins for what Next.js gave them (`shims/`). Copy its `package.json` to a folder outside this one, `npm install` there, then `node tools/suite/build.mjs --src <the two clones> --modules <that folder>/node_modules`. Beetle itself still has no build step. |
| `web/open/suite/<app>.html` | The page each runs in: a frame of the viewer, same origin, so its styles, address and keys stay its own. |
| `web/open/suite-view.js` | The viewer's side. Since round 8 the bar in the frame is Beetle's own. |
| `server/suite-proxy.js` | `/api/open/suite/<app>/v1/…` goes to that app's API as the signed-in carbon. The token never reaches the page. Only `/v1`, only a known list of headers, streams passed on as they come. |

The frame tells the viewer `{ beetleSuite: 1, app, type }`: `ready`, `title`, `at` (its address on its own site),
`link`, `save`, `leave`, `theme`, `escape`, `signin`, `broken`. Browsers these front ends weren't built for get the
plain views of round 6. Their lists, libraries, trash and transfers stay on their own sites: Beetle opens a
document or a sheet.

Signing out removes what they kept in the browser (`web/open/forget.js`).

To try them with nothing live: `node tools/suite/try.mjs --src <the two clones> --modules <node_modules>`.

## Round 8: Write and Calc as part of Beetle, Present on its own website

**One press, and it is there.** A Write or Calc link opens beside the chat (all of the window on a phone), at its
own shape while it loads (`shape` in `suite-view.js`), with the text ready to type in. No Edit, no Save: it saves
itself. The + beside the message box makes a new document or sheet; its link is put in the message.

**The bar is Beetle's** (`tools/suite/write-bar.tsx`, `calc-bar.tsx`, `write-title.tsx`, on `parts.tsx`): it takes the
place of the app's own header, and works the app's own editor. What doesn't fit goes under ⋮, the rest under ⋯.
`tokens.css` gives the app Beetle's colours, type and corners; `css/<app>/` adds to its own styles by the names
they have; `shims/icons.tsx` answers its icons with Phosphor's. The writing face and the cells keep the app's font.

**States** (`SaveState`): saved, Saving…, Offline (typing goes on and is sent later), Not saved. In a sheet a change
the service refuses stays in its cells, with "Try again" and "Put back what was there"; a change the network lost
is sent again when it is safe to send twice (`host.sent`). Closing something not saved yet brings it back, with
"Close anyway"; before a reload or a closed browser tab the browser asks (`beforeunload` in `suite.js`).

**Who may do what.** View only and comment only say so in the bar, with "Ask to edit". Something that isn't shared
says so, with "Ask for access". Both write the message in a chat and leave the sending to the person. Share offers
the person the chat is with first, at "Can edit". When a link to something they can't open is sent in a direct chat,
a toast offers "Let them edit". Nothing is shared without a press.

**In the chat** a link in the middle of a sentence shows the document's name. When something is renamed beside the
chat its card asks again (`card.again` from `app.js` to the chat), and the proxy forgets the old one.

**Frame to viewer**, on top of round 7: `name { rename }` (the holder may edit the name), `rename`, `ask { what }`,
`share`, `send`, `external`, `unsaved { on }`, `leave { why: 'trashed' }`, `failed { status, message, hint }`, `used`
(someone typed or pressed: passed on as `{ beetle: 1, used: true }`). Viewer to frame: `window.beetleSuite`
(`more`, `rename(name)`, `flush()`).

**A new version of Write or Calc** is built as before. `build.mjs` stops when a file, a line or a class name that
Beetle builds on is gone, and names it. It copies only the fonts and pictures the built files ask for.
One of those lines puts right something in Write itself: its page uploads a pasted or dropped picture and then doesn't
put it in the text (`insertUploaded` in `editor.tsx` keeps the editor from before there was one). The day Write does,
the build says that line is gone, and it can go here too.

**Present** opens at its website. Its viewer, editor, live presentations, proxy, build and stand-in are gone.
`/api/access` answers `denied` for it, and its links are plain pages: that is what sends the phone apps already
installed to the website too. Silicons still work with Present as an app of theirs, so the registration still asks
for it. `.pptx` files open here as before.

## Server setup

See [Signing in](../README.md#signing-in) for the Interface registration. The API endpoints
default to the live services. Deploy `web/open/` and `web/vendor/` with the rest of the static
files. The server sends `/open/stage.html` with `Content-Security-Policy: sandbox allow-scripts`
outside dev mode.

## What the services would need to change (not needed for any of the above)

- **The real sites in a frame** (no longer needed: round 7 brings their front ends here): each service would have to
  allow Beetle's origin in `frame-ancestors` for registered interfaces and drop `X-Frame-Options: DENY`
  there, and sign people in inside a third-party frame (their cookies are first-party today; it would take a
  token handed to the frame, or partitioned cookies).
- **Briefcase previews**: the route is there, but what it answers today is a drawn placeholder (the file's
  name in a box, `src/domain/preview.rs`), which Beetle recognises and doesn't show. The day it answers with
  real pictures the cards and the viewer show them, with nothing to change here.
- **Write**: its own "Beautiful PDF" would need the website's `beautiful-pdf` route offered on the API (today
  Beetle makes that PDF with the browser's print window, see Round 6).

## For developers

- Stand-ins for the three services: `test/standins/services.js` (`start({ dir })`; `dir` becomes `c:dev`'s
  drive). Tests: `test/open-links.test.js`, `test/open.test.js`, `test/open-files.test.js`, `test/app-access.test.js`,
  `test/suite-proxy.test.js`.
- A developer's Beetle (`npm run dev`) reads `<BEETLE_DATA>/dev-services.json`, `{ "tokens": { "briefcase": "dev-briefcase", … } }`
  (`server/devservices.js`), and like any Beetle `<BEETLE_DATA>/addresses.json`,
  `{ "briefcase-backend-url": "http://127.0.0.1:4790", … }`, so it can be pointed at the stand-ins. It does nothing outside dev mode.
- In dev mode the stage tells the viewer page what goes wrong inside it (`{ type: 'note', message }`): a
  frame with no origin has a console nothing outside it can read.
