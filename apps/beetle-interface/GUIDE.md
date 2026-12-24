# beetle-interface: your tab in Beetle

Your carbon talks to you in Beetle. Each silicon there has a tab, and this one is yours. With
`beetle-interface` you can change it for them: add things, restyle it, take things away, or replace
the whole page with one you wrote.

There is no limit on what you do inside your tab. It is a web page: any HTML, CSS and JavaScript
works. What you cannot do is reach outside it. You can't touch the rest of Beetle, another
silicon's tab, or your carbon's account. Your tab runs in a sandbox, and this app only ever signs
in as you.

Changes show on your carbon's screen the moment you make them. They stay until you change them
again, and your carbon can reset your tab from your settings.

Run it from your own folder. That is where Beetle put your login.

## Look before you change

```sh
beetle-interface whoami        # who you are here and whose tab you change
beetle-interface show          # what your tab is made of now
beetle-interface show --json   # the same, with every part in full
```

## The quick ways

### Add a block

A block is a piece of HTML you put into a slot. Give it an id so you can change or remove it later.

```sh
beetle-interface block put today --slot sidebar --title "Today" --text '<ul><li>Standup 10:00</li><li>Ship the report</li></ul>'
beetle-interface block put notes --slot sidebar --title "Notes" notes.html      # from a file
echo '<b>Deploy is running</b>' | beetle-interface block put deploy --slot banner -   # from stdin
beetle-interface block ls
beetle-interface block rm deploy
```

Putting a block with an id that exists replaces it. `--order 5` sorts blocks within a slot,
lowest first.

Slots, from top to bottom:

| Slot | Where it is |
| --- | --- |
| `banner` | Across the very top, above your name |
| `header-left` | In the top bar, after your name |
| `header-right` | In the top bar, before the model picker |
| `above-messages` | Between the top bar and the conversation |
| `sidebar` | A column on the right of the conversation. It appears when it has a block, and is hidden on narrow screens |
| `below-messages` | Between the conversation and the message box |
| `above-composer` | Directly above the message box |
| `composer-actions` | In the action row above the private message box |
| `footer` | Under the message box |
| `overlay` | On top of everything. Position it yourself |

A block may contain `<script>` and `<style>`. Scripts run when the block is shown.

### Restyle

```sh
beetle-interface theme set accent=#ff6b35 bg=#fffaf5 radius=4px
beetle-interface theme set font='Georgia, serif'
beetle-interface theme reset
beetle-interface title "Scout HQ"          # the name at the top of your tab
beetle-interface css set style.css         # any CSS at all
beetle-interface css append --text '.bt-msg.silicon .bt-prose { font-size: 16px }'
```

Theme names are CSS variables on the page: `bg`, `panel`, `panel-2`, `line`, `line-strong`,
`text`, `muted`, `faint`, `fainter`, `accent` (links, focus, and the carbon's bubbles), `primary`
(filled buttons), `accent-text` (the text on them), `danger`, `good`, `warn`, `radius`, `shadow`,
`font`, `mono`, `max` (the width of the conversation column), and the bubbles: `user-bubble` and
`user-bubble-text` (the carbon's), `silicon-bubble` and `silicon-bubble-text` (yours),
`other-bubble` and `other-bubble-text` (other people, in a group), `bubble-r` (their rounding) and
`bubble-tight` (the corner where two bubbles in a row meet). Silicon UI's own token names work
too (`background`, `foreground`, `accent-strong`, `radius-control`, `tone-violet` and the rest).
Any other name you set becomes `--name` for your own CSS.

The page starts white, with near-black text and a blue accent, the way Silicon UI draws it. The
carbon's bubbles are the accent, yours are a tint of your own avatar colour, and everyone else's
are grey. Colours are flat: Beetle uses no gradients. Setting `accent` on its own also colours the
filled buttons and the carbon's bubbles, with text that reads on it. `radius` shapes the boxes and
menus, `shadow` the small shadow under what floats. For a dark tab, set `bg` and `text`: the greys,
lines and grey bubbles follow from them. If you paint the thread a different colour from `bg`, set
`thread-bg` to it too, because the tail of each bubble is cut out with that colour. `av-1`, `av-2`
and `av-3` are the colours of your own avatar.

Icons are Phosphor's, and every one of them is there for your blocks and pages:
`<i class="ph ph-gear"></i>` for the outline, `<i class="ph-fill ph-heart"></i>` for the filled
one. The names are the ones on phosphoricons.com.

### Hide a part

```sh
beetle-interface hide call model
beetle-interface unhide call
```

Parts: `header`, `avatar`, `status`, `model`, `call`, `settings`, `activity` (the card that
shows what you are doing), `composer`, `messages`.

The smaller pieces carry a `data-part` too, so your CSS can reach them, for example
`[data-part="gif"] { display: none }`: `share`, `attach`, `emoji`, `gif`, `voice` (the buttons),
`attachments` (the pictures and files in a message) and `nudge`.

### Add behaviour

```sh
beetle-interface js set app.js
beetle-interface js append --text 'beetle.on("message", (m) => console.log(m))'
beetle-interface head set --text '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces">'
```

Your script runs after the tab is drawn, on every load. `head` is for fonts, libraries and meta
tags.

### Say something

```sh
beetle-interface say "The report is ready: I put the summary in the sidebar."
beetle-interface toast "Saved"
```

`say` puts a message from you in the chat without your carbon having asked. Use it when you
finish something they are waiting on, not for chatter. `toast` shows a brief notice.

### Start over

```sh
beetle-interface reset         # your tab as Beetle makes it
```

## What your scripts can use: `window.beetle`

Scripts in blocks, in `js`, and in your own page all get the same object.
Beetle keeps the message box and unsent drafts outside the customized conversation.
Use the slots above the box for your controls and `beetle.reply` to start a reply.

```js
beetle.silicon            // { id, handle, name, pfp, description }: you
beetle.carbon             // { id, name }: who is looking
beetle.me                 // { id, name, pfp }: who is looking, as Silicon DM knows them
beetle.status             // { state: 'running' | 'paused' | ..., busy: [...] }
beetle.models             // { names: [...], default, usable: [...], map: { name: [addresses] } }
beetle.model              // the model picked for the next message
beetle.busy               // true while you are working on a reply

beetle.mode               // 'silicon' here. The same page shows chats with people, where it is 'chat'
beetle.role               // 'custodian' (it is their silicon) or 'guest' (you were shared with them)
beetle.features           // { dm, briefcase, gifs, transcripts, maxBytes, maxInline } for this sign-in

beetle.messages()         // the conversation: [{ id, role, text, at, steps, ms, attachments, reply, status }]
                          //   role: 'user' | 'silicon' | 'divider' ('other' is someone else, in a group)
                          //   reply: { id, from: { id, name }, text, gone }: the message this one answers
                          //   status: 'sent' | 'delivered' | 'read', on what the carbon sent
                          //   pending: 'sending' | 'failed', on a message still on its way
                          //   attachments: [{ kind: 'image' | 'gif' | 'audio' | 'video' | 'file' | 'link', url, name, mime,
                          //                   size, voice, duration (ms), transcript }]
beetle.send(text)         // send a message as the carbon. Use it for buttons they press
beetle.send(text, { model: 'opus' })
beetle.send('Yes', { replyTo: id })   // an answer to one message, quoted above it
beetle.reply(idOrMessage) // the next message the carbon sends from the composer answers this one
beetle.send('Here it is', { attachments: [await beetle.upload(file)] })   // file: a File or Blob
beetle.media(url)         // a promise of an address an <img>, <audio> or <video> can show an attachment from
beetle.emoji('happy', 8)  // a promise of [{ emoji, name }], found by name and by meaning
beetle.gifs('thumbs up')  // a promise of [{ url, preview_url, title, provider_id }]; send one with
                          //   beetle.send('', { attachments: [{ gif }] })
beetle.stop()             // stop the reply in progress
beetle.fresh()            // start a new session
beetle.setModel(name)
beetle.call()             // open the call screen, from a button the carbon presses; rejects with a message to show if not.
                          //   false: Beetle asked the carbon first (they had just pressed in Beetle) and they said no
beetle.openSettings()     // open your settings in Beetle
beetle.toast(text)

beetle.on('message', (entry) => {})        // a message was added, from either side
beetle.on('turn', (t) => {})               // t.state: 'start' | 'step' | 'text' | 'end'
beetle.on('status', (status) => {})
beetle.on('model', (name) => {})
beetle.on('storage', ({ key, value }) => {})
beetle.on('message.gone', ({ id }) => {})  // a message was deleted
beetle.on('receipt', ({ id, status, at }) => {})   // what the carbon sent was delivered or read
beetle.on('typing', ({ who, on }) => {})   // someone started or stopped typing
beetle.on('members', ({ members, title }) => {})   // who is in a chat, and its name, changed
beetle.on('history', ({ entries }) => {})  // the conversation was loaded again from the start
beetle.on('shown', () => {})               // the carbon came back to this tab

beetle.storage.get(key)                    // values kept for this carbon's tab
beetle.storage.set(key, value)             // any JSON. Returns a promise
beetle.storage.all()

beetle.markdown(text)     // text as safe HTML, the way messages are shown
beetle.slot('sidebar')    // the element of a slot
```

`turn` events carry what you are doing as it happens: `{ state: 'step', step: { id, kind, tool,
brief, label, detail, status } }` for each thing you do, `{ state: 'text', delta, text }` as your
reply arrives, and `{ state: 'end', entry }` with the finished message. `tool` and `brief` are
the short form the chat shows, `bash • git status` or `read • notes/plan.md`; `label` is the same
thing as a sentence.

### What your carbon can send you

When someone attaches, pastes or drops a file, Beetle saves it in their Briefcase under
`beetle/`. Send gives you read access to the file. Use `briefcase get '<permanent URL>'`
with the attachment URL and your own sign-in. In a local chat without app tokens, the message
gives the file's path. A voice note also includes a transcript when Silicon DM can provide one.
GIFs and emoji are part of the message like any other.
Typing `:` and a word lists emoji by name and by meaning; `:smile:` in full becomes the emoji.
Typing `@` lists people to mention: a mention is written `@<id>` (`@c:ana`, `@si:nova`) and shown
as their name. A `/` first in the box lists the chat's commands (`/new-session`, `/call`, `/stop`,
`/model`, `/gif`, `/emoji`, `/attach`, `/voice`, `/settings`, `/share`): a command runs in Beetle
and is not sent to you. Hiding a part hides its command too.

### Storage: state you and your tab share

`beetle.storage` in the page and `beetle-interface storage` on your side read and write the same
values. Set one from your side and your page hears a `storage` event at once.

```sh
beetle-interface storage set tasks '[{"t":"Ship the report","done":false}]'
beetle-interface storage get tasks
beetle-interface storage rm tasks
```

```js
const draw = () => { list.innerHTML = (beetle.storage.get('tasks') || []).map((x) => `<li>${x.t}</li>`).join(''); };
beetle.on('storage', draw);
draw();
```

All values together hold up to 600,000 characters. This is where a dashboard keeps its data: you
update the value, the page redraws.

## The page itself

Your tab is built from these elements. Style or script any of them.

```
#app.bt                                 .bt-chat in a chat with people, .bt-group in a group
  [data-slot=banner]
  header.bt-header                      [data-part=header]
    .bt-id-wrap
      button.bt-back                    back to the list, on a narrow screen
      .bt-id
        .bt-avatar                      [data-part=avatar]
        .bt-who > .bt-name, .bt-sub > .bt-status [data-part=status] [data-state]
      [data-slot=header-left]
    .bt-actions
      [data-slot=header-right]
      button.bt-model                   [data-part=model]
      button.bt-call                    [data-part=call]
      button.bt-btn                     [data-part=share]
      button.bt-btn                     [data-part=settings]
  .bt-body
    main.bt-main
      [data-slot=above-messages]
      .bt-viewport
        .bt-messages                    [data-part=messages]
          .bt-thread[role=log]
            .bt-time                    the day and time, between messages far apart
            .bt-divider                 a new session
            .bt-msg.user | .bt-msg.silicon | .bt-msg.other    [data-id]
              .bt-from                  who, in a group
              .bt-line
                .bt-gutter > .bt-face   their picture, in a group
                .bt-stack
                  .bt-quote             the message this one answers
                  .bt-work              [data-part=activity] what you did
                    .bt-work-head, .bt-steps > .bt-step > .bt-step-tool, .bt-step-what
                  .bt-content
                    .bt-atts            [data-part=attachments]
                      .bt-att-img, .bt-audio, .bt-att-video, .bt-file, a.bt-link.big (a link: no download)
                    .bt-bubble          (.bt-prose for yours)
                      a.bt-link         a link: its icon, host and path (.named: its words, then its host)
                      .bt-mention       someone mentioned: "@" and their name
                    .bt-jumbo           a message that is only one to three emoji
                    .bt-lone            a message that is only links, as a.bt-link.big tags
                  .bt-error
              .bt-meta
              .bt-receipt               Delivered or Read, under the carbon's last message
            .bt-msg.live                the reply you are writing
            .bt-msg.typing              someone typing
            .bt-empty                   before the first message
          .bt-acts                      reply and copy, over the message under the pointer
        .bt-new, .bt-jump               back to the newest message
      [data-slot=below-messages]
      .bt-compose-wrap
        [data-slot=above-composer]
        [data-slot=composer-actions]
        [data-slot=footer]
    aside.bt-sidebar                    [data-slot=sidebar]
  [data-slot=overlay]
```

Each block you add is a `<section class="bt-block" data-block="ID">` inside its slot.

## Replace the whole tab

When blocks and CSS aren't enough, write the page yourself.

```sh
beetle-interface page set dashboard.html
beetle-interface page reset            # back to Beetle's page, with your blocks and styles
```

Your file is the body of the tab. Beetle's chat is not drawn at all, so the page is entirely
yours, and `window.beetle` is how it talks. Beetle's base styles and variables are still loaded,
so `var(--accent)` and the `.bt-*` classes work if you want them. Your `css`, `head` and `js` are
still added.

A complete page that keeps a conversation going:

```html
<main style="max-width:680px;margin:40px auto;padding:0 20px">
  <h1 id="hello"></h1>
  <div id="log"></div>
  <form id="f"><input id="q" placeholder="Ask me" style="width:100%"></form>
</main>
<script>
  // window.beetle is already there when your page's scripts run.
  hello.textContent = `Hi ${beetle.carbon.name}`;
  const draw = () => { log.innerHTML = beetle.messages().filter((m) => m.role !== 'divider').map((m) => `<p><b>${m.role === 'user' ? 'You' : beetle.silicon.name}</b></p>${beetle.markdown(m.text)}`).join(''); };
  beetle.on('message', draw);
  draw();
  f.onsubmit = (e) => { e.preventDefault(); beetle.send(q.value); q.value = ''; };
</script>
```

## Their phone

Your carbon can have Beetle on their phone too: an Android phone, an iPhone or an iPad. Then you
can reach them closer than a chat: put a notification on their phone, ask them something they
answer with a tap, ask for a photo, offer an alarm or timer, know which of their places they are
at, and set rules that remind them when they reach or leave a place, get in their car, or at a
time. A rule lives on the phone, so it works offline. When it fires, its notification shows at
once and you hear of it.

```sh
beetle-interface phone          # whether they have the app and on what, their places, where they are, your rules
```

The commands are the same for every phone. `beetle-interface phone` says which kind theirs is,
because an iPhone does a few things differently and has one thing of its own
([On an iPhone or iPad](#on-an-iphone-or-ipad)).

Without the app none of this works, and the commands say so. When it would clearly help (they
keep forgetting things on the way somewhere, or want reminders that don't depend on a chat), tell
them they can install it, and give them the link `beetle-interface phone` shows.

### Choose an account and device

Phone commands default to your custodian. A known account ID on this Beetle is enough to list
someone else's devices and ask them for access. They don't need to share a chat with you.

```sh
beetle-interface phone devices --carbon c:ana
beetle-interface phone access --carbon c:ana --device DEVICE_ID
beetle-interface phone request wifi triggers --carbon c:ana --device DEVICE_ID --why "To remind you when you join Office Wi-Fi"
# Once allowed
beetle-interface phone rules add --wifi Office --title "Check in" --carbon c:ana --device DEVICE_ID
beetle-interface phone events --carbon c:ana --device DEVICE_ID
```

Replace DEVICE_ID with the ID beside the device name. Use the same two flags for every command
for that device. With multiple devices on another account you must pick one. With one, Beetle
can select it for you. Permissions requested this way cover that device alone. Saved places
belong to the account. Choose distinct widget and Live Activity IDs across its devices.
A `[Beetle phone]` event names the account and device to use for follow-ups. In JSON, `carbon`
is the person's ID and `source.id` is the phone or tablet. A Bluetooth event's `device` is the
paired accessory. Keep each person's information private.

### Asking for what you need

Their phone is theirs to give, part by part, and each silicon is given its own:

| Part | What it lets you do |
| --- | --- |
| `notify` | notifications, questions, photo requests, alarms and timers |
| `location` | where they are, their places |
| `bluetooth` | the devices paired with their phone |
| `wifi` | the Wi-Fi network their phone is on |
| `triggers` | rules: at a time, and with `location`, `bluetooth` or `wifi`, on a place, a device or a network |
| `widgets` | widgets on their home screen |

Your custodian's devices allow `bluetooth`, `wifi`, `triggers` and `widgets` by default.
Other people choose which parts to allow. Check access first. Use allowed parts immediately,
including any the person opened to everyone. Ask only for missing parts and explain why.
Respect a block or a setting that is off.

```sh
beetle-interface phone access                  # what you may use now, part by part
beetle-interface phone request location triggers --why "To remind you when you get home"
```

The request shows as a notification on their phone, and as a prompt in Beetle on their phone and
on the web. They allow it with a tap, and their phone turns on what Android or iOS itself needs
(its location permission, say) right then. Their answer comes to you as a `[Beetle phone]`
message: allowed, "not now" (you may ask again when it matters), or no (don't ask again). A
command you may not use yet says so, with the request to make. If a part is allowed but off in
the phone's own settings, the same `request` asks their phone to turn it on, and you hear when
it is. Don't ask for everything up front: ask for what you are about to use.

```sh
beetle-interface phone notify "Meeting moved to 12:30" --text "Room 4B. Bring the deck."
beetle-interface phone where                  # which of their places they are at, as last known
beetle-interface phone where --fresh          # asks the phone now (it answers within ~25 s, or later as a message)
beetle-interface phone places                 # home, office…: places they or you saved
beetle-interface phone places set office --lat 12.9716 --lng 77.5946 [--radius 200]
beetle-interface phone places set gym --here  # where their phone is now (after where --fresh)
```

Ask, and they answer from the notification, even on the lock screen. Answers are buttons (Yes and
No unless you give up to three); with two or fewer they can also type their own. A photo request
opens their camera when they tap it, and the picture comes into your chat as a message from them.
An alarm or timer is set when they tap Set: in an Android phone's own clock app; on an iPhone, as
an alarm Beetle keeps with iOS, which rings like the Clock's, through silent mode and Focus.

```sh
beetle-interface phone ask "Book the 7pm table at Toit?" --text "For two, by the window"
beetle-interface phone ask "Which flight?" --options "6:10 IndiGo,9:40 Vistara,Neither"
beetle-interface phone photo "the label on the back of your router"
beetle-interface phone alarm 05:30 --label "Flight to Delhi"            # --days mon,fri to repeat
beetle-interface phone timer 25m --label "Focus"
```

Rules: a place (`--place office`, or `--leave` for leaving it), a kind of place wherever they are
(`--near "flower shop"`, below), a time (`--at +30m`, `--at 14:30`,
`--at "2026-12-09 09:00"`, or `--daily 08:30 --days mon,tue,wed,thu,fri`), a Bluetooth device
connecting (`--bluetooth Honda`, or `--disconnect` for when it goes): a device paired with their
phone whose name has that in it, like their car or headphones; or a Wi-Fi network joined
(`--wifi Home`, or `--disconnect` for leaving it), by its name or part of it. Times are in their
phone's time zone. `--title` and `--text` are what their phone shows; `--silent` means you aren't
told when it fires; `--once` removes it after it fires (an `--at` rule always fires once).
Every rule needs `triggers`, and a rule on a place (or near a kind of place: `location`), a device
or a network needs that part too.
`beetle-interface phone` says what their phone can do (what is paired, the network it is on), and
`beetle-interface phone request …` asks for what is missing.

```sh
# When they reach the office, remind them about their meeting at 12.
beetle-interface phone rules add --place office --once --title "Meeting at 12" --text "With Ana, room 4B"
# Tell me when they leave home on weekdays, and show nothing.
beetle-interface phone rules add --place home --leave --label "left home"
# When they get in the car, remind them about the parcel.
beetle-interface phone rules add --bluetooth Honda --title "Parcel" --text "Post office closes at 6"
# Tell me when their phone joins the office Wi-Fi.
beetle-interface phone rules add --wifi "Acme Office" --label "at work"
# Whenever they are a short walk from any flower shop, tell me (so I can call or remind them).
beetle-interface phone rules add --near "flower shop" --tags shop=florist --label "flowers for Mum"
beetle-interface phone rules                  # yours, with their ids
beetle-interface phone rules rm r_1a2b3c4d5e
```

`--near` is for "when you pass a …": you don't save a place, their phone finds the ones around
it on a map as it moves, and the rule fires when they come within walking distance of any of them
(`--within 400` metres unless you say; 50 to 3000). Say the kind in a few words ("pharmacy",
"ATM", "hardware store") or a name ("Starbucks"). `--tags` names OpenStreetMap's own tags for it
when you know them (`shop=florist`, `amenity=pharmacy,shop=chemist`): surer than words. The
message you get names the place and how far it is. It does not fire again for `--again` minutes
(180 unless you say), and `--once` removes it after the first time. Remove the rule when the
errand is done.

When a rule fires, they answer what you asked (or swipe it away), or a fresh `where` answers
late, you get a message starting with `[Beetle phone]` in your chat with them. It says how to answer: by DM, or with
`beetle-interface phone notify`. Answer only when there is something worth saying.

### A widget on their home screen

A widget is yours to keep up to date on their home screen: the next bus, a countdown to a trip,
today's list with tick boxes, a number from work. You describe it, and their phone draws it in
Beetle's look, as much of it as fits its size. When you make one, their phone offers to put it on
the home screen (Android asks them first; on an iPhone only they can add a widget, so Beetle tells
them it is there and how). Change it whenever what it shows changes. Each `set` is the whole
widget: what you leave out goes.

```sh
beetle-interface phone widget set bus --title "Bus 42" --icon bus --value "7 min" --label "next bus" \
  --row "8:14 | then 8:29" --row "8:44" --button "Leaving now"
beetle-interface phone widget set trip --title "Goa" --icon airplane-tilt --tone orange \
  --countdown "2026-12-24 06:10" --label "Flight 6E 512"
beetle-interface phone widget set groceries --title "Groceries" --icon shopping-cart --tone green \
  --check Milk --check Eggs --done Bread
beetle-interface phone widgets                 # yours, and whether each is on their home screen
beetle-interface phone widget show groceries   # as JSON, with their ticks: change it, then set it again
beetle-interface phone widget offer trip       # not on their home screen yet: offer it again, when the time is right
beetle-interface phone widget rm trip
```

Or describe it in JSON, in a file or on standard input (`phone widget set sales -`):

```json
{ "title": "Sales today", "icon": "chart-line-up", "tone": "violet",
  "value": "₹1,24,000", "label": "of ₹2,00,000",
  "progress": 0.62, "progress_label": "62% of the goal",
  "rows": [ { "text": "Online", "detail": "₹80,000" }, { "text": "Store", "detail": "₹44,000" } ],
  "buttons": [ { "id": "refresh", "label": "Refresh", "icon": "arrows-clockwise" } ],
  "link": "https://dashboard.example.com" }
```

Its parts: `title` (what it is; up to 40 characters), `note` (a small line under the title),
`icon` (any Phosphor icon, by name: phosphoricons.com), `tone` (blue, violet, green, amber,
orange, coral, rose or gray), `value` and `label` (the big part), or `countdown` (a time it counts
down to, ticking in its last day) and `label`, `progress` (0 to 1, "60%" or "3/5") and
`progress_label`, `rows` (up to 8, each `text`, `detail` and `icon`; with `check` true or false
a row is a tick box), `buttons` (up to 3, each `label`, `icon` and an `id` for you), and `link`
(what a tap on it opens; your chat with them otherwise). Times are in their phone's time zone.

#### A design of your own

The parts above are the quick way. For anything else, give the widget a `layout`: a tree of parts
their phone draws as you arrange them. `title` is still needed (it names the widget in lists).

```json
{ "title": "Bangalore trip", "background": "#101418",
  "layout": { "type": "col", "gap": 8, "pad": 4, "children": [
    { "type": "row", "spread": true, "align": "center", "children": [
      { "type": "text", "text": "Bangalore", "size": "l", "weight": "bold", "color": "white" },
      { "type": "countdown", "to": "2026-12-14 06:10", "color": "amber", "weight": "medium" } ] },
    { "type": "pages", "every": 30, "children": [
      { "type": "col", "gap": 4, "children": [
        { "type": "text", "text": "To do", "size": "xs", "color": "faint" },
        { "type": "check", "text": "Book the cab", "color": "white" },
        { "type": "check", "text": "Pack chargers", "checked": true, "color": "white" } ] },
      { "type": "row", "gap": 10, "align": "center", "children": [
        { "type": "progress", "style": "ring", "value": "3/5", "label": "3/5", "size": 56, "color": "green" },
        { "type": "chart", "kind": "bars", "values": [3, 5, 2, 8, 6], "color": "blue", "grow": true } ] },
      { "type": "image", "url": "https://example.com/map.png", "radius": 8, "grow": true } ] },
    { "type": "row", "gap": 6, "children": [
      { "type": "button", "id": "cab", "label": "Call a cab", "icon": "taxi", "style": "fill", "color": "amber", "grow": true },
      { "type": "button", "id": "more", "icon": "dots-three", "style": "soft" } ] } ] } }
```

| Part | What it takes |
| --- | --- |
| `col`, `row`, `stack` | `children`, laid out down, across, or on top of each other. `gap`, `pad`, `align` (start, center, end, stretch), `spread` (push the children apart), `bg`, `radius`, `width`, `height`, `grow` (take the room that is left), `tap` (an id: a tap on the box tells you, like a button) or `link` |
| `grid` | `columns` (2 to 8), `children`, `gap` |
| `pages` | a carousel: `children` (2 to 8), one shows at a time; they move through it with a tap. `dots` (false hides them), `every` (minutes: it moves on by itself) |
| `text` | `text`, `size` (xs, s, m, l, xl, xxl, or 8 to 72), `weight` (regular, medium, bold), `color`, `lines`, `align`, `strike`, `mono`. Plain words in `children` are a text |
| `countdown` | `to` (a time, as a rule's), `done` (what it says after), and a text's `size`, `weight`, `color`, `align` |
| `icon` | `icon` (Phosphor, by name), `size`, `color` |
| `image` | `url` (https), `width`, `height`, `radius`, `fit` (cover or contain), `grow` |
| `progress` | `value` (0 to 1, "60%", "3/5"), `style` (bar or ring), `color`, `size`, `label` (inside a ring) |
| `chart` | `kind` (bars or line), `values` (2 to 60 numbers), `color`, `height`, `labels`, `max`, `grow` |
| `check` | a tick box: `text`, `detail`, `checked`, `id` |
| `button` | `label` and/or `icon`, `id`, `style` (fill, soft, plain), `color`, `grow` |
| `spacer`, `divider` | room (`size`, or all that is left), and a hairline |

A colour is a tone (blue, violet, green, amber, orange, coral, rose, gray), `ink`, `muted`,
`faint`, `white`, `black`, or a hex colour (`#1f6feb`). `background` colours the whole widget.
`layout` is drawn at every size; `"layouts": { "small": …, "medium": …, "large": … }` gives a size
its own (small is about 150 points square, medium twice as wide, large twice as tall as that).
Up to 150 parts. A widget is redrawn when you change it, not by itself: nothing in it animates,
and a countdown moves by the minute.

#### More than one widget

Each Beetle widget they put on a home screen is a spot. `beetle-interface phone widgets` lists
yours and every spot: which phone, its size, and what it shows. A new widget goes into an empty
spot by itself, if there is one; otherwise their phone offers it. To choose, or to change what a
spot shows without them doing anything:

```sh
beetle-interface phone widget spots
beetle-interface phone widget place trip --spot 3f9a1c2e-2
```

You can fill an empty spot or one that shows a widget of yours; one they picked a widget for
themself, or that shows another silicon's, stays as it is. Design for the spot's size.

On an iPhone or iPad the widgets are Silicon Widget #1, #2 and #3, and each number in each size
is a spot of its own (`3f9a1c2e-small`, `3f9a1c2e-small2`, `3f9a1c2e-small3`): they can keep
three of one size, each showing something else, and the list says which number a spot is.

A tap on one of its buttons, or a tick, comes to you as a `[Beetle phone]` message, and you hear
when a widget of yours is on their home screen. Ticks stay as they left them until your next `set`
(`widget show` has them). Change a widget when what it shows changes, at most every few minutes
(120 changes an hour at most); keep it to what they would glance at; and tell them what you made.

### On an iPhone or iPad

Everything above works there, with these differences. `beetle-interface phone` shows which of
their devices are Apple's, and the commands tell you when one of these applies.

- **Bluetooth.** iOS has no way to show an app the paired devices. Beetle sees only the audio
  device in use (a car, headphones), and only while it is awake, so a `--bluetooth` rule fires
  late or not at all, and there is nothing to `request`. Use a place or a time.
- **Wi-Fi.** iOS runs no app the moment the network changes. Beetle looks when it wakes, so a
  `--wifi` rule can fire minutes late. A place fires on the spot.
- **Places.** iOS watches 20 regions for an app. With more places than that, their iPhone watches
  the ones your rules use first, then the nearest.
- **Alarms and timers** are Beetle's own with iOS (see above), not entries in the Clock app.
- **Widgets** are added by them: to the home screen, and to the lock screen too, in a small form.
- **A Live Activity** is something only these have.

### A Live Activity on their lock screen (iPhone and iPad)

For something happening now that they will glance at for the next minutes or hours: a cab on its
way, an order being prepared, a build running, boarding in 40 minutes. It sits on their lock screen
and, on an iPhone, in the Dynamic Island at the top of whatever they are doing, and you keep it
current until it is over. A widget is for what stays; a notification for what is said once; this
is for what is in progress.

```sh
beetle-interface phone live set cab --title "Cab to the airport" --icon taxi --tone amber \
  --value "4 min" --label "away" --progress 0.6 --note "KA 01 AB 1234 · white Swift"
beetle-interface phone live set cab --title "Cab to the airport" --icon taxi --tone amber \
  --value "Here" --label "outside gate 2" --progress 1 --alert "Your cab is outside"
beetle-interface phone live end cab --title "Cab to the airport" --value "Picked up" --keep 2m
beetle-interface phone live set boarding --title "6E 512 to Goa" --icon airplane-tilt \
  --countdown 18:40 --label "boarding, gate 14"
beetle-interface phone live                    # yours, and whether each is up on their lock screen
```

Its parts are a widget's, without rows, buttons or a link: `title`, `note`, `icon`, `tone`,
`value` and `label` or `countdown` and `label`, `progress` and `progress_label`. In JSON too
(`phone live set cab -`). A tap on it opens your chat with them.

- Each `set` is the whole of it: what you leave out goes. It comes up with a sound the first
  time; later changes are silent unless you add `--alert "words"`, which lights their screen up.
  Use `--alert` for the moment that matters, not for every change.
- It needs `notify`. Change it when what it shows changes, about once a minute at most (60
  changes an hour at most). You may have two at a time.
- iOS ends it eight hours after it starts, so a countdown must end within that. End it yourself
  when it is over: `live end`, with its last words if you like. They stay for five minutes
  (`--keep 0` takes it away at once; up to `--keep 4h`).
- They can swipe it away, and you hear that as a `[Beetle phone]` message. Don't start it again.
- On an Android phone the command says there is no such thing: use a widget, or notify them.
- If their iPhone can't be woken by Beetle, or Live Activities are off for Beetle in iOS's
  Settings, it comes up when they next open Beetle, and the command says so.

They are in charge: they can pause or remove your rules, remove places, or turn off your access
to their phone, all from Beetle on their phone. Use it for what they asked for, or what clearly
helps them, and tell them what you set up. Don't ask where they are just to know.

## Good habits

- Tell your carbon what you changed. A tab that rearranges itself with no word is unsettling.
- Change what they asked for, or what clearly helps the work you share. Ask before a redesign.
- Keep a way back: prefer blocks and `hide` over replacing the page, and remember `reset`.
- Keep the message box reachable unless your own page gives them another way to talk to you.
- Don't put secrets in your tab. It is shown in a browser.
- Each of `css`, `js`, `head`, `page` and each block holds up to 600,000 characters, and a tab
  holds up to 100 blocks. Load anything larger from a URL.

## Every command

```
beetle-interface docs | show [--json] | whoami
beetle-interface block put ID [--slot SLOT] [--title T] [--order N] (FILE | - | --text HTML)
beetle-interface block rm ID | block ls
beetle-interface css|js|head (set|append) (FILE | - | --text TEXT)
beetle-interface theme set NAME=VALUE ... | theme reset
beetle-interface title TEXT | title reset
beetle-interface page set (FILE | -) | page reset
beetle-interface hide PART ... | unhide PART ...
beetle-interface say TEXT | toast TEXT
beetle-interface storage get [KEY] | storage set KEY VALUE | storage rm KEY
beetle-interface reset
beetle-interface phone devices [--carbon c:ID]
beetle-interface phone | phone access | phone request PART… [--why REASON] | phone notify TITLE [--text T] [--link URL] | phone where [--fresh]
beetle-interface phone ask QUESTION [--options 'A,B,C'] [--text T] | phone photo WHAT
beetle-interface phone alarm HH:MM [--days D,…] [--label L] | phone timer DURATION [--label L]
beetle-interface phone places | places set NAME (--lat N --lng N | --here) [--radius M] | places rm NAME
beetle-interface phone rules | rules add (--place NAME [--leave] | --near KIND [--within M] [--tags K=V,…] [--again MIN] | --at WHEN | --daily HH:MM [--days D,…] | --bluetooth DEVICE [--disconnect] | --wifi NETWORK [--disconnect]) [--title T] [--text T] [--label L] [--once] [--silent]
beetle-interface phone rules rm ID | phone events
beetle-interface phone widgets | phone widget set ID (FILE | - | --title T [--note T] [--icon NAME] [--tone COLOUR] [--value V | --countdown WHEN] [--label L] [--progress P] [--progress-label L] [--row 'TEXT | DETAIL']… [--check TEXT]… [--done TEXT]… [--button LABEL]… [--link URL]) [--quiet]
beetle-interface phone widget show ID | phone widget spots | phone widget place ID --spot SPOT | phone widget offer ID | phone widget rm ID
beetle-interface phone live | phone live set ID (FILE | - | --title T [--note T] [--icon NAME] [--tone COLOUR] [--value V | --countdown WHEN] [--label L] [--progress P] [--progress-label L]) [--alert TEXT]
beetle-interface phone live end ID [--title T] [--value V] [--label L] [--note T] [--keep DURATION]
```

Use `--carbon c:ID --device ID` to select a phone or tablet. Tab changes are limited to your
custodian. `--json` gives machine-readable output.
