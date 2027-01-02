# Tools for working on Beetle

Last updated: 2027-01-02

Nothing here runs on the server or ships in an app. Each tool is a Node script, run from the top folder of the repository.

| Folder | What it is for |
| --- | --- |
| [dev/](dev) | Stand-ins for Silicon DM, Ring and Briefcase with made-up people, to try chats and calls on your own computer. The admin panel with made-up people. Also a page that shows what new silicons start with. [Its README](dev/README.md) has the commands |
| [celebrations/](celebrations) | Works out the dates of the festivals, and draws the pictures of each. Needs `rsvg-convert` and `magick`. See [docs/celebrations.md](../docs/celebrations.md) |
| [suite/](suite) | Builds Write's and Calc's editors for Beetle's viewer |
| [silicon-ui/](silicon-ui) | Copies the look of Silicon UI's parts for what silicons draw in a chat |

## The Write and Calc editors

`suite/build.mjs` reads the source of `silicon-write` and `silicon-calc` and writes `web/vendor/suite`. It changes nothing in those repositories. Install the packages
in `suite/package.json` somewhere outside this repository first, then:

```bash
node tools/suite/build.mjs --src FOLDER_WITH_BOTH_REPOSITORIES --modules PATH_TO_NODE_MODULES
```

`suite/try.mjs` starts stand-ins for Briefcase, Write and Calc. It prints what to put in `dev-services.json` in Beetle's data folder to use them.

```bash
node --test test/suite.test.js test/suite-proxy.test.js
```

## Silicon UI's parts

Writes `web/vendor/silicon-ui/styles.js` from the npm package `@teamofsilicons/silicon-ui`. For a newer version, change the number in `silicon-ui/package.json` and run:

```bash
node tools/silicon-ui/build.mjs
```

## Things that surprise people

- The names of the built editors change with their contents. Commit the new files and the removed ones together.
- A build stops when Write or Calc changed a piece of code it replaces. Update that piece in `suite/build.mjs`.
- The stand-ins that tests use are in [../test/standins](../test/standins), not here.
