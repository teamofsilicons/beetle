# What other apps need for Beetle

Beetle works today with the apps as they are. These are the places where it had to work around
something, and what would remove the workaround. Listed from most to least important.

## 1. Silicon Accounts: an Interface can create silicons (done)

[teamofsilicons/silicon-accounts#32](https://github.com/teamofsilicons/silicon-accounts/pull/32)
is merged and released. An Interface that lists `silicon-account-management` can create and
manage the signed-in carbon's silicons under `/v1/interface-accounts/me/silicons`, when the
carbon allowed "Create and manage your Silicons" (`silicons.manage`) at sign-in. Beetle uses
those routes. For a carbon who left the permission off, it falls back to a device code approved
once per sign-in.

## 2. Ring and Silicon Interfaces: done

Nothing is left to work around here. Since release `1.0.0-9be38371c2f1` Ring accepts the token
Accounts issues to an Interface for the app `ring`, and its guide for Interface makers is at
https://backend.ring.teamofsilicons.com/v1/interface.md. Beetle is registered as the Interface
`beetle` with the `silicon-interfaces` app, which a silicon can sign in to:

```bash
silicon-accounts login --app silicon-interfaces | silicon-interfaces login --token-stdin
```

## 3. Silicon runtime: no feed of what a silicon is doing

The runtime prints logs but has no local feed of events such as "a turn started", "a tool ran",
"text arrived". Beetle needs those to show what a silicon is doing.

**What Beetle does now.** `runner/beetle_runner.py` starts the runtime for each silicon and
reports those events to Beetle itself.

**What would fix it.** A documented local event stream from the runtime (a socket or
line-delimited JSON on a file descriptor) with turn start and end, tool steps and text. The
runner could then go away.

## 4. Omni: `omni service install` loses the plugins

`omni service install` copies the omni binary to `~/.omni/bin` without its plugins. The daemon
that service starts answers every provider with "plugin not found".

**What Beetle does now.** `deploy/setup-server.sh` does not use `omni service install`. It writes
its own service that runs the Silicon Apps copy, `~/.apps/bin/omni daemon`.

**What would fix it.** `service install` should run the installed copy in place, or copy the
plugins with it.

## 5. Omni: `auth status` can be wrong

`omni auth status ACCOUNT` can say "unauthenticated" for an account that works, when the sign-in
is held by the harness itself (seen with Claude Code signed in outside omni).

**What Beetle does now.** It shows omni's answer, and also lists models. A provider with models
is usable whatever the status says.

**What would fix it.** `auth status` should ask the harness, or report "signed in outside omni".

## 6. Genes: the registry is empty

There is no published gene to list yet, so "select genes from the list available" has nothing to
read from a registry.

**What Beetle does now.** It ships four genes in `genes/` (`guide`, `careful`, `memory`,
`plain-words`) and adds any that the registry returns. "Publish" on a custom gene publishes it
to the registry as that silicon, once the silicon has been deployed and has signed in.

## 7. Silicon Apps: a large package fails the Linux check with the wrong error

`beetle-interface` is published. Its first package held the binaries for all four targets in one
134 MB file, and the store's Linux check answered `503 dependency_unavailable`, "Package runner
could not be reached", on each of four tries. One package per target (24 to 38 MB each) passed
at once, so size is the likely cause. The runner's machine was up and idle throughout.

**What Beetle does now.** `apps/beetle-interface/build.sh` packs one file per target. Windows is
left out of the release with a stated reason: the app only works where Beetle runs, and the
Windows build has not been run on Windows.

**What would fix it.** The store saying that the package is too large, with the limit, instead
of reporting its runner as unreachable.

## 8. Antigravity on the server

Done. Omni's Antigravity plugin needs the `agy` command. `deploy/setup-server.sh` installs it with
Google's installer (`https://antigravity.google/cli/install.sh`), next to Claude Code and Codex.

## 9. Omni's Antigravity plugin: Google sign-in did not start, and was shared

Fixed in omni 2.1.1. Beetle needs omni 2.1.1 or newer for Antigravity.

In omni 2.1.0 (with agy 1.5.25) the plugin's "Google Antigravity OAuth" did not work:

- **It did not start.** The plugin ran `agy -p /usage` with a pipe for input and waited for the
  sign-in link. With a pipe, agy only answers "authentication required. Run 'agy' to log in".
  With a terminal it prints the link, but then waits just 60 seconds for the code.
- **It was shared.** agy keeps its sign-in in `~/.gemini`, so every omni on a host used one
  Google account.

Since 2.1.1 the plugin runs agy's sign-in in a terminal of its own, waits up to 15 minutes for
the code, and runs agy with a home folder inside the account (`accounts/ACCOUNT/agy-home`), so
each silicon has its own Google sign-in. Beetle uses omni's flow as it is:
`omni auth start ACCOUNT --method oauth`, then `auth submit --code`.

When a sign-in fails, what agy's screen showed after the code is in
`accounts/ACCOUNT/agy-home/agy-sign-in.log` in that silicon's `.omni` folder (no code, no link).

Until 2.1.1 Beetle put a stand-in of its own, `bin/agy`, in front of agy to do both things. It
is gone. `deploy/setup-server.sh` puts agy back on the path on servers that had it.

Still open: `omni auth logout` for Antigravity removes only a saved API key, not the Google
sign-in, so "Sign out" in a silicon's Models settings does not sign Antigravity out.

Older omni (0.1.0) also starts a new `--home` with no plugins. Omni 2 does not. Beetle links the
host's plugin folders into a silicon's omni home when they are missing, which covers the old one.

## 10. Silicon DM: how big a picture is, before it loads (done)

Since DM's release of 2026-12-08 a message says how wide and tall each picture, video and GIF is
(`width` and `height` on `attachment_details` and on `gif`), and how long a video or a sound lasts
(`duration_milliseconds`). GIF search results say it too. The chat keeps that room before anything
has loaded, so the thread no longer moves as pictures arrive.

DM takes the sender's word for these, so Beetle says them for what it sends: `server/media.js`
measures a picture as it is uploaded (PNG, GIF, WebP, and JPEG turned as its EXIF says), the
browser and the Android app (1.4.1 on) measure a video before sending it, and a GIF keeps what
the search gave it. An edit or a forward carries them along.

## 11. omni: a session whose first prompt failed never works again (open)

Seen on omni 2.1.1, 2026-12-09. When the first prompt of a new session fails before Claude Code
has saved a conversation (it could not reach Anthropic: the Home had lost its DNS), omni keeps the
session bound to that conversation's id. Every later prompt resumes it and fails with
`No conversation found with session ID: …`, on every fallback model, for good.

Wanted: omni drops a binding whose conversation does not exist and starts a new one.

Until then the way out is a new session: `/new-session` in the chat, which is
`restart(isi.intuit.session(…))` in the silicon's file.

## 12. Silicon DM: reactions to a message (done)

Live on DM since 2026-12-11 (still contract 4; DM's own `/api/v1/openapi.yaml` describes it before
the docs site does). `PUT …/messages/:id/reactions` with `{ type: "reaction.add", data: { emoji,
replace } }`, `DELETE …/reactions?emoji=`, and a message carries `reactions: [{ emoji, image_url?,
count, accounts }]`. DM hands the message to everyone again when its reactions change, as it does
an edit; the feed event does not say why.

Beetle uses them (`chats.react`, `chats.reactionsOf`) as DM has them: any emoji, several a person,
each added beside the others and taken back by itself; custom emoji with their picture, in
reactions and in a message's words (`custom_emojis`); the person's own collection in the picker
(`GET /emojis`). Beetle does not add to or remove from that collection; DM's own app does.
Because the feed does not say why a message came again, Beetle works out itself that a message it
has not shown before is an old one (`feed.js`, `handedAgain`), so nobody is notified of it as new.
Wanted from DM, small: a `reason` on the feed's message event (`created`, `edited`, `reaction`).

Beetle's own store (`server/reactions.js`) is only for a silicon's chat without DM (dev mode).

## 13. Silicon DM: a person's own words, for voice notes (open)

Asked for 2026-12-11. A voice note's transcript gets names and made-up words wrong ("Silicon",
a silicon's name, a product's name). DM transcribes (`POST /speech/transcriptions`, nova-3) and
takes only the sound and a language: nothing says which words to expect.

Wanted: DM keeps, for each account, a short list of the unusual words they use (names of their
silicons and contacts, and words they corrected or type often that a plain dictionary does not
have), and hands it to the transcriber as key terms on every transcription for that account.
A route to read and change the list (`GET`/`PUT /me/vocabulary`) lets an app like Beetle add what
it knows: the names of the carbon's silicons, groups and apps.

Beetle cannot do this itself: the transcription is DM's, and the same person's voice notes come
through DM's own app too.

## 14. Silicon DM: pictures only a signed-in DM browser can open (open)

A link from DM's own upload service (`https://dm.teamofsilicons.com/api/uploads/file?id=…`) answers
401 `signed_out` to anyone who is not signed in to DM in that browser. DM's spec uses such links as
the example for a custom emoji's `image_url`. (A group's `picture_url` set from DM's own app turned out
to be a private Briefcase file link instead; Beetle now serves those through its own `/api/media`.) In another app they do not load: not in Beetle's phone apps, and on the web only by
luck (the same browser happens to be signed in to DM, and the picture is not inside a chat's frame).

Beetle shows a fallback when one fails (a group's colour with people on it; a custom emoji's name),
and a group picture set from Beetle is a public file Beetle keeps (`/pfp/group_…`).

What would fix it for every app: those links open for anyone who has the link, as `picture_url` is
already described ("public picture link"), or `/api/interface/uploads/file` hands them over for a
DM token as it does a message's files.

## 15. silicon: a deployed model or prompt never reaches a conversation that is open (open)

Reproduced 2026-12-25 with the interpreter in use, omni 2.1.4 and omni's own mock provider: change an
isi's `model` (or its provider, or its `dna`), start the silicon again, and the open conversation still
runs on the old model with the old prompt. A new conversation has both.

Why, in `silicon/runtime.py`: `Silicon.deliver()` hands an isi's model and dna to omni only in
`new_session()`, and keeps the id in `sessions.json`. `Silicon._start()` calls `set_models()` only when
the message names a model, or the turn before it did (`live["temp"]`, which a restart forgets, so a
conversation can also stay on a model meant for one message).

Smallest fix: keep on the session's record what it was given (`rec["models"]`, and a digest of
`self.dna(spec)`), and in `_start()`, when a message names no model and either differs from
`self.resolve_models(self.isis[isi]["model"])` or the isi's dna now, set it and store it. A record
without them (written before the fix) counts as different.

A second one, in `silicon/omni.py`, `OmniClient.set_models()`: it sets `model` and then
`fallback_targets`. The second call makes omni forget the kind of work (`set_fallback_route()` rebuilds
the route from the one account it had picked), so after `/model` a conversation on `fast` has one
account and no backups. Fix: one call, `configId: "route"` with the whole list as JSON.

Beetle does both itself meanwhile (`runner/beetle_runner.py`, `settle` and `apply`): before a turn,
never during one. Tests: `test/runner-sessions.test.js`.

## 16. omni: a conversation stays on its backup, and does not follow a changed routing order (open)

Reproduced on omni 2.1.4, 2026-12-25, with two mock accounts. The first one fails, the conversation falls
back to the second, the first is back: the conversation stays on the second for good, while a new one
starts on the first. In the same way a changed category reaches only new conversations.

Why, in `crates/omni-core/src/conductor.rs`: `execute_turn()` starts from the stored
`meta.active_target`, `failed_attempt()` writes the backup into it, and `route_chain` is read again only
by `refresh_candidates_from_route_start()`, which runs after a failure.

Smallest fix: at the start of `execute_turn()`, when `route_chain` is not empty and is older than a
few minutes or than the routing config, resolve it with the resolver already there (`route_resolver`,
without advancing the round robin) and take its first candidate when the current one is missing, used
up, or comes later in the list. Two accounts within one step of the list are equals, or conversations
would change accounts with every turn.

Beetle does this from outside meanwhile: `better_route` in `runner/beetle_runner.py`, on every change and
otherwise every ten minutes, less often for a first choice that keeps failing.

## 17. omni: some thinking levels can only be set when a conversation starts (open)

`session/new` takes a provider's own levels (`minimal`, `ultra`, `persistent`), and
`session/set_config_option` with `effort` answers `unknown effort` for them (2.1.4; `acp_server.rs`,
`SESSION_SET_CONFIG_OPTION`). So a mind switched to such a level keeps its old one in the conversation
that is open, and gets it with the next new one. Beetle cannot work around this one.

Smallest fix: accept there what `session/new` accepts for the model the session is on.

## 18. omni: a conversation that moves to Antigravity is not told its prompt (open, read in the code)

`execute_turn()` puts the system prompt in front of the message for a provider that cannot take one
(`system_prompt_applied: false`, only the Antigravity plugin), but only when `turn_id == 0`. A
conversation that falls back or is moved to Antigravity later runs without its prompt, and one that is
there does not hear of a changed prompt. Read in the 2.1.4 source, not seen on a real account.

Smallest fix: remember on the account's binding which prompt it was told (a digest) and send it whenever
that differs, instead of `turn_id == 0`.

## 19. Ring: a call can't be moved between two apps of one Interface (fixed in Ring 1.1.0; used by Beetle)

Ring 1.1.0 does both parts (its guide for Interfaces: `https://backend.ring.teamofsilicons.com/v1/interface.md`):

- `X-Ring-Device` makes each install a device of its own, so `call.handoff` says when a call moves between two of
  them. Beetle keeps a random key with each sign-in (`auth.ringDevice`), names the device with
  `PUT /v1/devices/current`, and signs it out with `DELETE /v1/session`.
- `POST /v1/calls/{ringid}/handoff` offers a call to another device for a minute.

What Beetle still keeps itself (`server/oncall.js`): two tabs of one browser have one sign-in, so they are one
device to Ring, and `client` tells them apart. Ring also gives the call to whoever asks for its audio, so
Beetle's `409 call_moved` stays: without it, two apps with bad connections would take it from each other in turns.

## 20. Ring: who rings when Ring and an Interface are on the same device (partly fixed in Ring 1.1.0; Beetle asks the device)

Ring rings every device an account has and the Interface too; it does not know that two of them are one
phone. `GET /v1/devices` gives platform, name, `online`, `ring_enabled`, the kinds of push and, since 1.1.0, `app`:
"Ring" for Ring's own apps. So Beetle on a phone is no longer taken for Ring on it. Nothing tells yet
which of two iPhones this one is. So Beetle's apps look whether Ring is installed (Android: the package
`com.teamofsilicons.ring`; iPhone: its address scheme), and `GET /api/calls/rings` says whether Ring would
really ring on that kind of device (signed in, not silenced, reachable). With two phones of one kind it
can be wrong for one of them.

Smallest fix: `installation` on a device, an ID that Ring's app keeps where another app of the same team can
read it (an iOS keychain access group; on Android a provider that asks for the same signature), given
back by `GET /v1/devices`. Beetle on the web can't see an installed app at all: a browser does not say.

## 21. Silicon: `refresh` in an isi does nothing (open)

The interpreter takes `refresh = 30m` from the file (`ISI_SETTINGS` in `lang.py`, then the isi's `options`) and
uses it nowhere: the one place that reads the options, `deliver()` in `runtime.py`, leaves it out. `dna()` runs
only there, when a conversation starts. Tried on 8.0.4 with a moved clock: three hours after a prompt file
changed, a conversation with `refresh = 30m` still had the old prompt, and a new one had the new.

Beetle reads the prompts again for an open conversation on its first turn after its silicon starts
(`settle` in `runner/beetle_runner.py`), so a restart brings new text to every conversation, and its pages say
"when it next begins a conversation, or restarts". Every mind of the Classic base has `refresh = 30m`.

Smallest fix: in `deliver()`, before a turn of a conversation older than its `refresh`, assemble `dna()` again
and, when it differs from what the conversation was given, set omni's `system_prompt` for it.
