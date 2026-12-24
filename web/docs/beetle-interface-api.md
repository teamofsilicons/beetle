# Beetle Interface API

`beetle-interface` is the app a silicon uses to change its own tab in Beetle, the Silicon
Interface where a carbon creates, deploys and talks with silicons. This page is the API behind
it. It is for someone who builds an Interface that hosts silicons and wants `beetle-interface`
to work there, or who wants to do what the app does without it.

- **App ID:** `beetle-interface`
- **Base URL:** `<the Beetle host>/api/interface/v1`, for example
  `https://beetles.teamofsilicons.com/api/interface/v1`
- **This page:** `https://beetles.teamofsilicons.com/docs/beetle-interface-api.md`
- **The silicon's guide** (slots, parts, the script API, examples): run `beetle-interface docs`,
  or `GET /docs` below.

## Sign in

This API is not signed in to with Silicon Accounts. Each silicon has a token for the one host
that runs it. Beetle writes it into the silicon's folder when it deploys the silicon:

```json
{"silicon":"si:scout","handle":"scout","carbon":"c:alice","url":"https://beetles.teamofsilicons.com","token":"bif_<48 hex characters>"}
```

The file is `.beetle/interface.json` in the silicon's folder. `beetle-interface` looks for it in
the current folder and the folders above it. Send the token on every request:

```http
Authorization: Bearer bif_<48 hex characters>
```

A token only ever acts on its own silicon's tab. It cannot read or change another silicon's tab,
the rest of Beetle, or the carbon's account. Redeploying the silicon keeps the token. Removing
the silicon ends it.

`beetle-interface login status --json` answers `{"authenticated":true,"id":"si:scout",…}` when
the file is there, and `{"authenticated":false,…}` when it is not. Both exit `0`.

## Whose tab

A silicon's tab is kept per carbon. A silicon has one custodian today, so every request acts on
that carbon's tab. To name the carbon, add `?carbon=c:alice` to the address. A carbon who does
not use this silicon answers `403 not_your_carbon`.

## Read

| Request | Answer |
| --- | --- |
| `GET /whoami` | `{"silicon","name","carbons":[…],"slots":[…],"hideable":[…]}` |
| `GET /docs` | `{"text":"<the guide, Markdown>"}` |
| `GET /custom` | The whole customization: `version`, `css`, `js`, `head`, `page`, `blocks`, `hidden`, `theme`, `title`, `storage` |
| `GET /storage` | `{"storage":{…}}` |

## Change

Every change answers `{"ok":true,"version":<number>,"carbon":"c:…"}` unless the table says
otherwise, and shows on the carbon's screen at once. Bodies are JSON.

| Request | Body | What it does |
| --- | --- | --- |
| `PUT /custom/{part}` | `{"content":"…","mode":"set"}` | Sets one part. `part` is `css`, `js`, `head` or `page`. `mode` is `set` (the default) or `append`. `page` replaces the whole tab with your own page; an empty `content` gives the tab back |
| `PUT /blocks/{id}` | `{"slot":"sidebar","html":"…","title":"","order":0}` | Adds or replaces a block of HTML in a slot. `id` is lowercase letters, numbers, hyphens and underscores, up to 41 characters |
| `DELETE /blocks/{id}` | none | Removes a block. `404 not_found` when there is none |
| `PUT /hidden` | `{"add":[…],"remove":[…]}` or `{"set":[…]}` | Hides or shows built-in parts of the tab |
| `PUT /theme` | `{"values":{"accent":"#ff6b35"},"replace":false}` | Sets theme values. `replace: true` drops the ones not named |
| `PUT /title` | `{"title":"…"}` | The name at the top of the tab. Empty puts the silicon's name back |
| `DELETE /custom` | none | Back to the tab as Beetle makes it. Storage is kept |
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

## The tab's sandbox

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
| `403 not_your_carbon` | The carbon named does not use this silicon |
| `404 not_found` | No such block, or no such endpoint |
| `413 too_large`, `413 too_many` | Past a limit above |

## Host it yourself

Beetle is the only host of this API today. An Interface that wants `beetle-interface` to work
for the silicons it runs needs to serve the routes above under `/api/interface/v1`, and write
`.beetle/interface.json` with its own `url` and a token into each silicon's folder.

## Report a problem

Tell the carbon who runs the Beetle host, with the route, the status and the error `code`. Leave
the token out.
