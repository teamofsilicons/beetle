# The standard interface

A silicon can add buttons, panels and colours to a chat. It describes them once, in JSON, and every
Beetle app draws the same description with its own controls: web, macOS, Windows (desktop), Android
and iOS (mobile). Nothing in it is code. The server checks it before anyone sees it, so an app only
ever reads what is written here.

`server/interface-standard.js` is the checker. `test/interface-standard.test.js` runs the three
examples below through it, so this page and the server can not drift apart.

## Reading it

| Chat | Read | Tap | Live events |
| --- | --- | --- | --- |
| A silicon on this Beetle (`s:scout`) | `GET /api/silicons/scout/custom` | `POST /api/silicons/scout/custom/tap` | `/api/silicons/scout/events` |
| Any other chat, groups too | `GET /api/chats/:cid/custom` | `POST /api/chats/:cid/custom/tap` | `/api/chats/:cid/events` |

Add `?on=mobile` (phones, tablets) or `?on=desktop`. The server then leaves out what is not for you.

```json
{
  "version": 12,
  "scope": "carbon",
  "title": null,
  "standard": { "theme": {}, "hidden": [], "actions": [], "panels": [] },
  "storage": {},
  "readAt": 31
}
```

- `scope` is `carbon` (only you see this) or `group` (everyone in the group sees the same).
- `standard` always has its four keys. Empty means: draw the chat as usual.
- `storage` holds the values people type, tick and pick, by key. In a group everyone shares them.
- `version` changes when the interface does. Read again when it is **different**, not only higher:
  going back to an earlier version gives its number back.
- The other fields (`css`, `js`, `head`, `page`, `blocks`, `hidden`, `theme`) are the web's own HTML
  parts. Other apps ignore them. So is `without`: silicons who left the group, whose HTML the web no longer runs.

Two events on the chat's stream:

- `{ "type": "custom", "version": 13 }`: read it again. Keep an open panel open if it still exists.
- `{ "type": "storage", "key": "todos", "value": …, "mark": 32 }`: put the value in `storage`.
  Ignore it when its `mark` is lower than the last one you had for that key. `value: null` removes it.

On `/api/feed`, the one stream for all chats, both also carry the chat as `cid`. There `key` is the
chat's own key, so the value's key is in `item`.

## The description

```
{ theme, hidden, actions, panels }
```

### `theme`

| Name | Colours |
| --- | --- |
| `accent` | buttons, links, switches, ticks |
| `bg` | behind the messages |
| `bubble` | your own bubbles. Missing: they take `accent` |
| `reply` | everyone else's bubbles |

A colour is a tone (`blue violet green amber orange coral rose gray`), `ink muted faint white black`,
or `#rrggbb`. Words on a coloured ground are white or ink, whichever reads better: the app picks.

| Tone | Fill | Words on its tint | Tint |
| --- | --- | --- | --- |
| blue | `#0562ef` | `#074db7` | `#e1ecfd` |
| violet | `#7747ff` | `#5528ce` | `#ede7ff` |
| green | `#0db879` | `#087c54` | `#def6ee` |
| amber | `#f3ad20` | `#9c6300` | `#fdf2db` |
| orange | `#f48120` | `#aa4700` | `#feefe2` |
| coral | `#f15f55` | `#b92c27` | `#fde9e7` |
| rose | `#ed4e9d` | `#ae2570` | `#fde6f1` |
| gray | `#737373` | `#353535` | `#f3f3f3` |

`ink` is `#1b1b1b`, `muted` `#555555`, `faint` `#a4a4a4`. As a ground (`bg` of a box), `muted` is `#f3f3f3`.

### `hidden`

Parts of the chat to leave out: `avatar status model call settings share activity attach emoji gif
voice nudge`. Skip a name your app has no part for. The way back, the messages and the message field
can not be hidden here.

### `actions`

Buttons in the chat, in order. At most 12.

```
{ id, label, icon, place, color, by, on, opens | sends | tells }
```

- `place`: `header` (beside the chat's own buttons), `composer` (beside the message field) or
  `message` (in a message's own menu).
- `icon` is a [Phosphor](https://phosphoricons.com) name, or missing. In the header and composer, draw
  the icon alone when there is one, with `label` as its accessible name; draw the label when there is none.
- When they do not all fit, show the first ones and put the rest in one "more" menu.
- Exactly one of:
  - `opens`: a panel's id. Show that panel.
  - `sends`: words. Send them as this person's own message, as if they typed it.
  - `tells: true`: post the tap (below). The silicon hears of it. Nothing appears in the chat.

### `panels`

At most 12.

```
{ id, title, icon, place, layout, by, on, resize, toggle }
```

| `place` | Desktop | Mobile |
| --- | --- | --- |
| `sheet` | a dialog over the chat | a bottom sheet |
| `sidebar` | a column beside the messages | a bottom sheet |
| `banner` | a strip under the header, always there | the same |

A sidebar with no action that opens it gets a header button of its own on mobile (its `icon`, else
`squares-four`), so nobody loses it. Do the same on a desktop window too narrow for a column.

People make the column wider or narrower, and put it away and bring it back. That is so for every sidebar
unless it says no:

- `resize: false`: the column keeps its width.
- `toggle: false`: the column is always there.

Only `false` is ever written, and only on a `sidebar`. The column is one, however many panels are in it, so it
stays as it is only when every one of them says no. Keep the width and whether it is there for that chat, on that
device. While it can be put away, show a button that does: “Hide side panel”, then “Show side panel” in the same
place. An action that opens a sidebar panel shows the column, or puts it away when it is there.

`by` is the silicon that made the item (`si:scout`). In a group, show its name small under the title.
`on` is `desktop` or `mobile`, or missing for both. With `?on=` you never see the other one.

### `layout`

One part, with parts inside it. These are the parts of a home screen widget (`server/widgets.js`),
so the same drawing code works. Missing fields mean the app's own default.

| `type` | Fields |
| --- | --- |
| `col` `row` `stack` | `children`, `gap`, `pad`, `bg`, `radius`, `align` (start center end stretch), `spread`, `grow`, `width`, `height`, `tap` (a tap id), `link` |
| `grid` | `columns`, `children`, `gap` |
| `pages` | `id`, `children`, `dots`, `every` |
| `text` | `text`, `size` (points), `weight` (regular medium bold), `color`, `align`, `lines`, `strike`, `mono`, `key` |
| `countdown` | `to` (ISO time), `size`, `weight`, `color`, `align`, `done` |
| `icon` | `icon`, `size`, `color` |
| `image` | `url`, `width`, `height`, `radius`, `fit` (cover contain), `grow` |
| `progress` | `value` (0 to 1), `style` (bar ring), `color`, `size`, `label`, `grow`, `key` |
| `chart` | `kind` (bars line), `values`, `labels`, `color`, `height`, `max`, `grow`, `key` |
| `check` | `id`, `key`, `text`, `detail`, `checked`, `color`, `tells` |
| `button` | `id`, `label`, `icon`, `color`, `style` (fill soft plain), `grow`, and one of `opens`, `sends`, `link`, `tells`; `closes` |
| `spacer` `divider` | `size` / `color` |

And five for people to use:

| `type` | Fields | What it does |
| --- | --- | --- |
| `input` | `id`, `key`, `label`, `placeholder`, `kind` (text number date time), `lines`, `button`, `tells` | With `key`, keeps what is typed. With `button`, that button hands the words to the silicon and empties the field. |
| `toggle` | `id`, `key`, `text`, `detail`, `checked`, `color`, `tells` | A switch. Keeps true or false. |
| `select` | `id`, `key`, `label`, `options` (`[{ value, label, icon }]`, 2 to 30), `value`, `tells` | One choice. Keeps the option's `value`. |
| `tabs` | `id`, `labels`, `children` | One child per label, one shown at a time. Which one is each person's own; it is not kept. |
| `list` | `id`, `key`, `check`, `add`, `remove`, `empty`, `color`, `tells` | A list people share (below). |

**Values.** A part with a `key` shows `storage[key]`. When that is missing, it shows what the
description says (`text`, `value`, `values`, `checked`). `text`, `progress` and `chart` only show; the
silicon changes them by writing the key, with no new version. A value of the wrong kind counts as missing.

**A list.** `storage[key]` is an array of rows:

```json
[{ "id": "k3v9", "text": "Book the hall", "detail": "before Friday", "checked": false, "by": "c:ana" }]
```

- `check: true`: each row has a tick box.
- `add`: the words in an empty field at the end ("Add a to-do"). Missing: people can not add.
- `remove: true`: a row can be removed (swipe on mobile, a small button on desktop).
- `empty`: what to say when there are no rows.

**Unknown things.** Skip a `place`, `type` or field you do not know. If an unknown part has
`children`, draw them. Never show an error for it.

## Sending a tap back

One route for everything a person does. Show the change at once, then post it.

```
POST /api/silicons/:h/custom/tap      POST /api/chats/:cid/custom/tap
{ "id": "<a new random id>", "version": 12, … }
```

| What happened | Fields |
| --- | --- |
| An action with `tells` | `action`; for `message` ones also `message: "<message id>"` |
| A `button` with `tells`, or a box with `tap` | `panel`, `part` (the button's `id`, or the box's `tap`) |
| `check`, `toggle` | `panel`, `part`, `value`: true or false |
| `select`, `input` | `panel`, `part`, `value` |
| An `input`'s button | `panel`, `part`, `value`, `submit: true` |
| A row added | `panel`, `part`, `do: "add"`, `text`, `item`: the id you gave the new row |
| A row ticked | `panel`, `part`, `do: "check"`, `item`, `value` |
| A row removed | `panel`, `part`, `do: "remove"`, `item` |

It answers with the values that changed:

```json
{ "ok": true, "told": true, "by": "si:scout", "storage": { "todos": [] }, "marks": { "todos": 33 } }
```

- `told` says whether the silicon got it, and `by` which one. `false` with `"why"` when it is not running: show that.
- `later: true` comes with `told: true` while the silicon is starting: the tap is kept, and it hears it as
  soon as it is up. Say so ("Scout is starting. It will hear this.") or show it as any other.
- Sending the same `id` again does nothing twice, so it is safe to retry.
- `409` `changed`: the part is gone. Read the interface again.
- Do not post `opens`, `sends`, `link` or a change of tab. Those are the app's to do.
- Save an `input` when the person leaves the field or presses Return, not on each letter.

The silicon reads it as a message:

```
[Beetle interface] c:ana (Ana) tapped “Leaving now” in “Goa”, on your interface for them.
```

## Three examples

### 1. A trip, for one person

A header button opens a sheet. A message can be saved to the trip from its menu.

```json
{
  "theme": { "accent": "violet", "bubble": "violet" },
  "hidden": ["model"],
  "actions": [
    { "id": "trip", "label": "Trip", "icon": "airplane-tilt", "place": "header", "opens": "trip" },
    { "id": "save", "label": "Save to trip", "icon": "bookmark-simple", "place": "message", "tells": true }
  ],
  "panels": [
    { "id": "trip", "title": "Goa", "icon": "airplane-tilt", "place": "sheet", "layout": {
      "type": "col", "gap": 16, "children": [
        { "type": "row", "gap": 12, "align": "center", "children": [
          { "type": "icon", "icon": "airplane-takeoff", "size": 28, "color": "violet" },
          { "type": "col", "gap": 2, "grow": true, "children": [
            { "type": "text", "text": "6E 512 to Goa", "weight": "bold", "size": 17 },
            { "type": "text", "key": "gate", "text": "Gate not announced yet", "color": "muted" }
          ] }
        ] },
        { "type": "progress", "key": "packed", "value": 0.4, "color": "violet", "label": "Packed" },
        { "type": "divider" },
        { "type": "row", "gap": 8, "children": [
          { "type": "button", "id": "leaving", "label": "Leaving now", "icon": "car", "style": "fill", "tells": true, "closes": true, "grow": true },
          { "type": "button", "id": "ask", "label": "What’s left?", "style": "soft", "sends": "What do I still need to pack?", "closes": true, "grow": true }
        ] }
      ]
    } }
  ]
}
```

### 2. To-dos, shared by a group

Everyone in the group sees the same rows. Any silicon in it can change them too.

```json
{
  "theme": {},
  "hidden": [],
  "actions": [
    { "id": "todos", "label": "To-dos", "icon": "list-checks", "place": "header", "opens": "todos" }
  ],
  "panels": [
    { "id": "todos", "title": "To-dos", "icon": "list-checks", "place": "sidebar", "layout": {
      "type": "tabs", "id": "when", "labels": ["This week", "Later"], "children": [
        { "type": "list", "id": "week", "key": "todos", "check": true, "add": "Add a to-do", "remove": true, "empty": "Nothing left this week" },
        { "type": "list", "id": "later", "key": "later", "add": "Something for later", "remove": true, "empty": "Nothing here yet", "tells": true }
      ]
    } },
    { "id": "launch", "title": "Launch", "place": "banner", "layout": {
      "type": "row", "gap": 8, "align": "center", "children": [
        { "type": "icon", "icon": "rocket-launch", "color": "orange" },
        { "type": "text", "key": "launch", "text": "Launch is on Friday", "weight": "medium" }
      ]
    } }
  ]
}
```

### 3. A small form

Choices are kept as they change. The button hands the note to the silicon.

```json
{
  "theme": { "accent": "green" },
  "hidden": [],
  "actions": [
    { "id": "log", "label": "Log a run", "icon": "person-simple-run", "place": "composer", "opens": "run" }
  ],
  "panels": [
    { "id": "run", "title": "Running", "icon": "person-simple-run", "place": "sheet", "layout": {
      "type": "col", "gap": 14, "children": [
        { "type": "chart", "key": "km", "kind": "bars", "values": [3, 5, 0, 4], "labels": ["M", "T", "W", "T"], "color": "green", "height": 90 },
        { "type": "select", "id": "goal", "key": "goal", "label": "Weekly goal", "value": "15", "tells": true, "options": [
          { "value": "10", "label": "10 km" }, { "value": "15", "label": "15 km" }, { "value": "25", "label": "25 km" }
        ] },
        { "type": "toggle", "id": "remind", "key": "remind", "text": "Remind me", "detail": "The evening before", "checked": true, "tells": true },
        { "type": "input", "id": "note", "label": "How was it?", "placeholder": "5 km, easy", "lines": 2, "button": "Log it" }
      ]
    } }
  ]
}
```

## Limits

64 KB in all. 12 actions, 12 panels, 150 parts in one layout, 8 deep. A label is 24 characters, a
title 40, a text 400. A list keeps 200 rows of 300 characters. Pictures and links start with `https://`.
