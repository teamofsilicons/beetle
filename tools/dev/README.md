# Stand-ins for trying Beetle

Last updated: 2026-12-26

Nothing here ships. The people, chats and tokens in these files are made up.

## A Silicon DM to try the chat against

`fakedm.mjs` stands in for Silicon DM on 8798, with a few people, groups and files, and for Briefcase on 4794.
Its first lines say how to make things happen, such as a message coming in or a call to DM failing.

```bash
node tools/dev/fakedm.mjs
```

Then, in another terminal, a Beetle that talks to it:

```bash
BEETLE_PORT=4749 BEETLE_DATA=.claude/dev-data/dm DM_API_URL=http://127.0.0.1:8798/api/v1 DM_URL=http://127.0.0.1:8798 BEETLE_DEV_APP_TOKENS='{"dm":"fake-dm-token"}' npm run dev
```

What both keep lies in `.claude/dev-data`, which git leaves out.

## A Silicon Ring to try calls against

`fakering.mjs` stands in for Silicon Ring on 4796. It prints the line that starts a Beetle against it. It has a few calls that are over, with recordings
and what was said; its first lines say how to add one.

```bash
node tools/dev/fakering.mjs
```

## The default DNA, in a browser

`dna-editor` shows the prompts, genes and first memories new silicons get. Edits stay in that browser until you
download them as a zip. Build it again after the DNA changes.

```bash
node tools/dev/dna-editor/build.mjs
```

```bash
python3 -m http.server 4799 --bind 127.0.0.1 --directory tools/dev/dna-editor
```
