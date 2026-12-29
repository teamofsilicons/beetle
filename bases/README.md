# What new silicons start with

Last updated: 2026-12-26

## What this is

The starting point for a silicon: its minds, its prompts and its first memories. The genes, short texts every mind can be given, are in [../genes](../genes).

| Path | What is there |
| --- | --- |
| `classic/` | The base every new silicon is made from. Three minds: `intuit` talks, `advisor` thinks a problem through, `worker` does the work |
| `classic/classic.silicon` | The silicon file it starts from |
| `classic/prompts/` | What the minds are told. `silicon.md` and `tools.md` go to all three, and `intuit.md`, `advisor.md` and `worker.md` to one each. `how-to-use-beetle.md`, what Beetle is for and how to show it to people, goes to `intuit` |
| `classic/memories/` | The files they remember with |
| `../genes/*.md` | One gene each. `default: true` at the top gives it to every new silicon |

## How it works

[../server/catalog.js](../server/catalog.js) reads these folders. [../server/compose.js](../server/compose.js) writes a new silicon's own file and prompts from them. The owners of a Beetle can change
the defaults on its "Default DNA" page. Their changes are saved apart, in `defaults.json` in Beetle's data folder, and these files stay as they are.

## Try and test

[dna-editor](../tools/dev/README.md) shows all of it in a browser. The tests, from the top folder:

```bash
node --test test/default-dna.test.js test/minds.test.js
```

## Things that surprise people

- After a new release, silicons that already exist get the new text too, wherever theirs was never changed ([../server/updates.js](../server/updates.js)).
- Beetle reads every `.md` file in `genes/` as a gene. Do not put a README there.
