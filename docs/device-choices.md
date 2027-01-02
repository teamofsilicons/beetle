# What a silicon may do on a person's device

A person has one choice for each silicon, each part and each device. In every app the words are the same:

| Words | Value | What happens |
| --- | --- | --- |
| Always allow | `always` | It goes ahead. Nobody is asked. |
| Ask each time | `ask` | The device asks about each thing. |
| Deny | `deny` | It is refused at once. Only the person can change that. |
| Always in folders… | `folders` | Computers only, for `terminal` (and `files`, which only a PC has): free inside them, asks elsewhere. |
| | `null` | Nothing chosen yet. The first thing their own silicon wants brings up the choice. |

`notify` has only Always allow and Deny. `bluetooth`, `wifi`, `triggers` and `widgets` are `always` for the person's
own silicons until they choose. Turning a device off wins over every choice and leaves the choices as they were.

The server keeps it as marks and levels, in one place: `choiceOf` in `server/phone.js`.

## For an app

- Send `can.choices: true` with the registration. Without it the server treats the device as before there were choices.
- Read `silicons[].choices` (this device) and `devices[].choices` (each device) from `GET /api/phone?device=`.
- Choose with `PUT /api/phone/access/silicons/:handle` `{ from, target, choices: { calendar: "ask" } }`.
- Show a request with its `title` and `text`. `says` is both in one, for apps from before.
- Answer a request with `POST /api/phone/requests/:id` `{ answer: "always" | "each" | "deny" | "later", from }`.

What reaches into a computer (`terminal`, `files`, `control`, `screen`, `automation`, `clipboard`) is given on that computer
alone. From anywhere else `always` and `ask` are refused with `only_on_computer`. `deny` and `null` are taken from anywhere.

**A computer** is handed `job` and `terminal.open` with `choice`, and `needs: "ask"` where it must ask first.

For the parts that phones have too (notifications, Wi-Fi, installed apps, triggers), a computer is asked like a phone if it
also sends `can.permits: true`. Without it `ask` is refused for them (`old_app`), because nobody would be asked.

**A phone** finds `{ kind: "permit", id, part, choice, silicon, handle, title, text }` in its inbox before anything is done
with a part that is `ask` or `null`. It answers `POST /api/phone/permits/:id` `{ answer, from }`:

| Answer | This one | The choice from now on |
| --- | --- | --- |
| `always` | goes ahead | `always` |
| `each` | goes ahead | `ask` |
| `once` | goes ahead | unchanged |
| `no` | refused | unchanged |
| `deny` | refused | `deny` |

Only the phone that was asked can answer. A yes that comes after the silicon stopped waiting holds for that very thing,
once, within ten minutes. At most three things of one silicon wait on one device. A question nobody answers is over after
twelve hours.

Another person's silicon asks with `request` first. Nothing starts for it unasked.
