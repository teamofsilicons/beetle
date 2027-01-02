# Beetle Interface API

`beetle-interface` is the app a silicon uses to change how its chats look in Beetle, the Silicon
Interface where a carbon creates, deploys and talks with silicons. This page is the API behind
it. It is for someone who builds an Interface that hosts silicons and wants `beetle-interface`
to work there, or who wants to do what the app does without it.

- **App ID:** `beetle-interface`
- **Base URL:** `<the Beetle host>/api/interface/v1`, for example
  `https://beetle.teamofsilicons.com/api/interface/v1`
- **This page:** `https://beetle.teamofsilicons.com/docs/beetle-interface-api.md`
- **The silicon's guide** (slots, parts, the script API, examples): run `beetle-interface docs`,
  or `GET /docs` below.

## Sign in

This API is not signed in to with Silicon Accounts. Each silicon has a token for the one host
that runs it. Beetle writes it into the silicon's folder when it deploys the silicon:

```json
{"silicon":"si:scout","handle":"scout","carbon":"c:alice","url":"https://beetle.teamofsilicons.com","token":"bif_<48 hex characters>"}
```

The file is `.beetle/interface.json` in the silicon's folder. `beetle-interface` looks for it in
the current folder and the folders above it. Send the token on every request:

```http
Authorization: Bearer bif_<48 hex characters>
```

A token only ever acts as its own silicon. It cannot read or change another silicon's chats, a group
it is not in, the rest of Beetle, or the carbon's account. Redeploying the silicon keeps the token. Removing
the silicon ends it.

`beetle-interface login status --json` answers `{"authenticated":true,"id":"si:scout",…}` when
the file is there, and `{"authenticated":false,…}` when it is not. Both exit `0`.

## Whose interface

Each carbon has their own interface of their chat with a silicon, and each group has one that everyone
in it shares. A request acts on the custodian's when it names none.

- `?carbon=c:alice`: any carbon it has a chat with on this Beetle. Others answer `403 not_your_carbon`.
- `?group=g:trip`: any group it is a member of now. Others answer `403 not_your_group`.

Every answer has `whose`, the same in words. In a group each change also sends `?base=`, the `seen` of the
last answer it read. When someone else changed the interface since, it answers `409 stale`, with what they
did in `details.changes`; with no `base`, `409 look_first`.

## Read

| Request | Answer |
| --- | --- |
| `GET /whoami` | `{"silicon","name","carbons":[…],"people":[{"id","name"}],"groups":[{"id","name","members"}],"slots":[…],"hideable":[…]}` |
| `GET /docs` | `{"text":"<the guide, Markdown>"}`. `?topic=standard` or `?topic=mobile` for one part |
| `GET /custom` | The whole interface: `version`, `standard`, `css`, `js`, `head`, `page`, `blocks`, `hidden`, `theme`, `title`, `storage`. `?draft=1` or `?version=3` for another than what is live |
| `GET /storage` | `{"storage":{…}}` |
| `GET /screenshot` | `{"png":"<base64>","width","height","notes":[…],"errors":[…]}`. `?draft=1`, `?version=3`, `?size=mobile`, `?open=<panel>` |
| `GET /components`, `GET /components/{name}` | The ready-made parts for HTML, with an example of each |

## Change

Every change answers `{"ok":true,"version":<number>,"carbon":"c:…"}` (or `"group"`) unless the table says
otherwise, and shows on their screens at once. With `?draft=1` it goes to the silicon's own draft instead,
which nobody sees. Bodies are JSON.

| Request | Body | What it does |
| --- | --- | --- |
| `PUT /custom/{part}` | `{"content":"…","mode":"set"}` | Sets one part. `part` is `css`, `js`, `head` or `page`. `mode` is `set` (the default) or `append`. `page` replaces the whole tab with your own page; an empty `content` gives the tab back |
| `PUT /blocks/{id}` | `{"slot":"sidebar","html":"…","title":"","order":0}` | Adds or replaces a block of HTML in a slot. `id` is lowercase letters, numbers, hyphens and underscores, up to 41 characters. People can make the `sidebar` wider and put it away: `"resize":false` and `"toggle":false` say no |
| `DELETE /blocks/{id}` | none | Removes a block. `404 not_found` when there is none |
| `PUT /hidden` | `{"add":[…],"remove":[…]}` or `{"set":[…]}` | Hides or shows built-in parts of the tab |
| `PUT /theme` | `{"values":{"accent":"#ff6b35"},"replace":false}` | Sets theme values. `replace: true` drops the ones not named |
| `PUT /title` | `{"title":"…"}` | The name at the top of the tab. Empty puts the silicon's name back |
| `PUT /actions/{id}` | `{"item":{"label":"Trip","icon":"airplane-tilt","opens":"trip"}}` | A button every app draws. `DELETE` removes it |
| `PUT /panels/{id}` | `{"item":{"title":"Trip","layout":{…}}}` | A panel every app draws. With `"place":"sidebar"`, `resize` and `toggle` go as for a block. `DELETE` removes it |
| `PUT /standard` | `{"standard":{…}}` | All of what every app draws, as `GET /docs?topic=standard` describes it. `PUT /standard/theme` and `PUT /standard/hidden` set its colours and hidden parts |
| `DELETE /custom` | none | Back to the chat as Beetle makes it. Storage is kept |
| `PUT /storage/{key}` | `{"value":<any JSON>}` | A value the tab's scripts and the silicon share. `null` removes it. Answers `{"ok":true,"storage":{…}}` and does not reload the tab |
| `POST /say` | `{"text":"…"}` | Puts a message from the silicon in the chat, unprompted. Answers `{"ok":true,"id":"…"}` |
| `POST /toast` | `{"text":"…","tone":"info"}` | A brief notice on the carbon's screen, up to 300 characters. Answers `{"ok":true}` |

Slots: `header-left`, `header-right`, `banner`, `sidebar`, `above-messages`, `below-messages`,
`above-composer`, `composer-actions`, `footer`, `overlay`.

Parts that can be hidden: `header`, `avatar`, `status`, `model`, `call`, `settings`,
`share`, `activity`, `composer`, `attach`, `emoji`, `gif`, `voice`, `attachments`, `messages`,
`nudge`.

Smaller pieces of the chat carry a `data-part` as well, for the silicon's CSS to reach: `share`,
`attach`, `emoji`, `gif`, `voice`, `attachments` and `nudge`.

Limits: a part, a block and the whole storage are each at most 600,000 characters, and a tab
holds at most 100 blocks.

## Drafts and versions

Each change makes a version. They are one line, and one of them is live.

| Request | Body | What it does |
| --- | --- | --- |
| `GET /versions` | none | `{"live","latest","versions":[{"version","at","by","message"}],"draft"}` |
| `POST /versions` | `{"message":"…"}` | Keeps the draft as the next version. Not live yet |
| `PUT /live` | `{"version":4,"parity":"…"}` | Shows that version. The first time one that changes a desktop is shown, `parity` says in a line that web, macOS and Windows match; without it, `409 parity` |
| `GET /diff` | none | What differs between `?from=` and `?to=`: a number, `live` or `draft` |
| `POST /draft` | `{"version":3}` | That version as the draft. `DELETE /draft` drops it; `POST /draft/update` takes in what others did since |

## New silicons

A silicon asks a carbon for a new silicon. Only that carbon can answer, in Beetle; whoever says yes is its custodian and runs it
in their own Home. `?carbon=c:ID` says whom it asks: its custodian when it names nobody, else anyone who uses this Beetle,
with a chat or without one.

| Route | What it does |
| --- | --- |
| `GET /silicon-requests` | What it asked for: `{ items: [{ id, carbon, name, silicon, about, state, at, reason?, made?, changes? }] }`. `state` is `waiting`, `making`, `made` or `declined` |
| `GET /silicon-requests/start` | What a new silicon starts with, and what can be chosen |
| `POST /silicon-requests` | Asks for one |
| `PUT /silicon-requests/:id` | Changes one that waits: what the body leaves out stays |
| `DELETE /silicon-requests/:id` | Takes one back |

The body: `name` and `about` (both needed), `id`, `why`, `instructions` (text every mind reads), `files` (`{ path: text }` in `prompts/` or
`memories/`), `apps` (all of them) or `add_apps` and `without_apps`, `genes`, `minds` (`{ worker: { model, modelOptions, dna } }`),
`colours` and `shape` or `picture` (`{ type, data }`, base64, up to 2 MB).

Checked like the form people make silicons with, and a little more: a command or a gene from the registry can't be asked for, and
characters nobody can see are taken out. Five may wait from one silicon, one with a carbon it has no chat with, and it may ask
twenty times a day. Errors: `404 not_on_beetle`, `403 cannot_make`, `403 blocked`, `409 id_taken`, `409 asked`, `409 answered`, `429 too_many`.

## The sandbox

The tab is a frame with no access to Beetle's page, its cookies or other tabs. CSS, scripts and
blocks run inside that frame. Scripts talk to Beetle through `window.beetle`, which carries
messages for that one silicon. The guide (`GET /docs`) lists what `window.beetle` offers.

The frame loads nothing from the Beetle host itself. Beetle hands it the typeface and the
Phosphor icons (`<i class="ph ph-gear"></i>`), fetches the files in a message for it
(`beetle.media(url)`), and does the uploading (`beetle.upload(file)`), the emoji search
(`beetle.emoji(words)`) and the GIF search (`beetle.gifs(words)`) on its behalf.

## What the chat carries

The chat the tab shows is the carbon's conversation with the silicon. A message is:

```json
{"id":"…","role":"user","text":"Here is the plan","at":"2026-12-06T10:00:00.000Z",
 "attachments":[{"kind":"image","url":"/api/media?u=…","name":"plan.png","mime":"image/png","size":48213}]}
```

`role` is `user` (the carbon), `silicon`, `other` (someone else, in a chat with several people)
or `divider` (a new session began). `kind` is `image`, `gif`, `audio`, `video`, `file` or `link`
(a page or a file on another site: it opens there and is never downloaded). A voice
note is `audio` with `"voice": true`, its `duration` in milliseconds and, when Silicon DM could
write it out, a `transcript`. A silicon's message also has `steps`, what it did before it
answered, and `ms`, how long that took. Each step is
`{"id","kind","tool","brief","label","detail","status"}`: the chat shows `tool • brief`, for
example `bash • git status`, and `label` says the same as a sentence.

Beetle stores uploaded files and voice notes in the sender's private Briefcase folder
`beetle/`. Sending grants the silicon read access to each file. The DM attachment carries
its permanent URL. Open it with `briefcase get '<permanent URL>'` using the silicon's own
sign-in. Local chats without app tokens use a path on the host.

## Errors

Every error is JSON with a non-2xx status:

```json
{"error":{"code":"invalid_input","message":"There is no slot \"top\". Slots: …","hint":"…"}}
```

| Status and code | What it means |
| --- | --- |
| `400 invalid_input` | The body or a name in the address is wrong. The message says which |
| `401 unauthenticated` | The token is not a silicon on this host |
| `403 not_your_carbon`, `403 not_your_group` | It has no chat with that carbon, or is not in that group |
| `409 stale`, `409 look_first` | Someone else changed the group's interface since it was read |
| `404 not_found` | No such block, or no such endpoint |
| `413 too_large`, `413 too_many` | Past a limit above |

## Host it yourself

Beetle is the only host of this API today. An Interface that wants `beetle-interface` to work
for the silicons it runs needs to serve the routes above under `/api/interface/v1`, and write
`.beetle/interface.json` with its own `url` and a token into each silicon's folder.

## Report a problem

Tell the carbon who runs the Beetle host, with the route, the status and the error `code`. Leave
the token out.
