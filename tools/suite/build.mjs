// Builds web/vendor/suite: Write's and Calc's own front ends, for Beetle's viewer.
//
//   npm ci --ignore-scripts --prefix <somewhere outside this folder>   with this folder's package.json
//   node tools/suite/build.mjs --src <folder with silicon-write and silicon-calc> --modules <node_modules>
//
// Nothing of theirs is changed on disk: what a page inside Beetle needs to be different is swapped
// while it is read (SWAPS and SHIMS), and a swap that no longer finds its text stops the build.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const args = Object.fromEntries(process.argv.slice(2).join(" ").split("--").filter(Boolean).map(a => { const [k, ...v] = a.trim().split(" "); return [k, v.join(" ") || true]; }));
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const src = path.resolve(String(args.src));
const modules = path.resolve(String(args.modules));
const out = path.join(root, "web/vendor/suite");
const { build } = createRequire(path.join(modules, "x.js"))("esbuild");
const APPS = (typeof args.only === "string" ? args.only.split(",") : ["calc", "write"]);
const web = app => path.join(src, `silicon-${app}`, "web");
const shim = name => path.join(here, "shims", name);

// Modules that are Next.js, the app's own sign-in, or something the viewer does itself.
const SHIMS = {
  "next/link": shim("next.tsx"), "next/navigation": shim("next.tsx"), "next/image": shim("image.tsx"),
  "@/lib/client/session": shim("session.ts"), "../client/session": shim("session.ts"),
  "@/components/workspace/workspace-tabs": shim("tabs.tsx"),
};
const own = name => path.join(here, name);
const PER_FILE = [
  // [app or *, file, module as written, what it becomes]
  ["write", "components/doc/doc-page.tsx", "./top-bar", own("write-bar.tsx")],
  ["write", "components/doc/doc-page.tsx", "./toolbar", own("write-bar.tsx")],
  ["write", "components/doc/doc-page.tsx", "./doc-heading", own("write-title.tsx")],
  ["calc", "components/sheet/sheet-page.tsx", "./toolbar", own("calc-bar.tsx")],
  ["*", "lib/client/api.ts", "./session", shim("session.ts")],
  ["*", "lib/client/query.ts", "./session", shim("session.ts")],
  ["*", "lib/client/imports.ts", "./session", shim("session.ts")],
];
const CANVAS = { headerActive: "#E3EAFD", headerActiveText: "#2449C9", headerSelected: "#3460F0", selectionFill: "rgba(52, 96, 240, 0.09)", selection: "#3460F0", spill: "#3460F0", copy: "#3460F0" };
const SERIES = JSON.stringify([1, 2, 3, 4, 5, 6].map(n => `var(--series-${n})`));
// What the browser's address, windows and downloads mean inside Beetle. Every pattern is applied to all of an
// app's own files; [pattern, replacement, least number of times it must be found over the whole app].
const SWAPS = {
  "*": [
    // Its API, through Beetle's server, which is on another address than this page: told when it starts (web/open/suite/suite.js).
    [/`\/api\$\{/g, "`${globalThis.__suite.api}${", 1],
    [/`\/api\/v1\//g, "`${globalThis.__suite.api}/v1/", 0],
    [/(["'])\/api\/v1\//g, () => { throw new Error("An address of the API that is no template: it can't be told where the server is."); }, 0],
    [/credentials: "same-origin"/g, 'credentials: "include"', 1],
    [/\b(?:window\.)?location\.origin\b/g, "globalThis.__suite.site()", 1],
    [/\bwindow\.open\(/g, "globalThis.__suite.open(", 0],
    [/\bwindow\.location\.assign\(/g, "globalThis.__suite.save(", 0],
    [/\bdocument\.title = /g, "globalThis.__suite.title = ", 0],
  ],
  calc: [
    [/xhr\.open\(options\.method, url\);/g, "xhr.open(options.method, url);\n    xhr.withCredentials = true;", 1],
    [/frame\.src = "\/code-sandbox"/g, 'frame.src = "/open/sandbox/calc-code.html"', 1],
    // One bar (calc-bar.tsx) in place of its header and its toolbar; what the header did is handed to it.
    [/ *<header className=\{styles\.header\}>[\s\S]*?<\/header>\n/g, "", 1],
    [/<Toolbar onChart=\{\(\) => setChart\(true\)\} \/>/g, "<Toolbar onChart={() => setChart(true)} onImport={() => fileInput.current?.click()} onDownload={format => void download(format)} onMore={() => setShare(true)} onTitle={async title => { try { const next = await calc.updateSheet(sheetId, { title }); setSheet(next); session.setSheet(next); } catch (error) { notifyError(error, \"The name wasn't changed\"); } }} />", 1],
    // "View only" is in the bar: no line of its own for it.
    [/\{atVersion !== null \|\| loaded\.copy \|\| !canEdit \? <div/g, "{atVersion !== null || loaded.copy ? <div", 1],
    // A press on a tab opens it, and the cells have the keyboard; what can be done with it takes a second press.
    [/onClick=\{\(\) => openMenu\(tab\.id\)\}/g, "onClick={() => { if (selected) openMenu(tab.id); else { selectTab(tab.id); controller.focusGrid?.(); } }}", 1],
    // What is typed with no connection waits for one (host.sent).
    [/await calc\.postEdits\((this\.line, \{[^}]*\})\)/g, "await globalThis.__suite.sent(edits, () => calc.postEdits($1))", 1],
    // Enter after Tab, Tab… goes on in the column the row was begun in, as in any spreadsheet (host.entry).
    [/const next = step\(grid, this\.selection\.active, dir\);/g, "const next = globalThis.__suite.entry(this.selection.active, step(grid, this.selection.active, dir), dir);", 1],
    [/if \(!values\) return null;/g, "if (values < 2) return null;", 1],
    // Who else is in it, by name. The same person in another window, or a moment ago in this one, is nobody else.
    [/if \(r\) highlights\.push\(\{ rect: r, color: viewerColor/g, "if (r && viewer.account.uuid !== globalThis.__suite.me()?.uuid) highlights.push({ rect: r, color: viewerColor", 1],
    [/label: viewer\.account\.id \}/g, "label: viewer.account.display_name || viewer.account.id }", 1],
    // On the canvas: Beetle's blue for what is selected, and its face for what isn't a cell.
    [/^  (headerActive|headerActiveText|headerSelected|selectionFill|selection|spill|copy): "[^"]+",$/gm, (_, name) => `  ${name}: "${CANVAS[name]}",`, 7],
    [/(\$\{inSelection \? 500 : 400\}|400|500) (1[12])px \$\{FONT_FAMILY\}/g, "$1 $2px Allo, system-ui, sans-serif", 4],
    // Charts in Beetle's colours.
    [/^const COLORS = \["var\(--accent\)"[^\]]*\];/gm, `const COLORS = ${SERIES};`, 1],
    [/^const PALETTE = \["var\(--accent\)"[^\]]*\];/gm, `const PALETTE = ${SERIES};`, 1],
  ],
  write: [
    [/"\/pdf\.worker\.min\.mjs"/g, '"/vendor/pdfjs/pdf.worker.legacy.min.js"', 1],
    [/^import Image from "@tiptap\/extension-image";/gm, `import { pictures as __pictures } from "${shim("picture.ts")}";\nimport __Image from "@tiptap/extension-image";\nconst Image = __pictures(__Image);`, 2],
    // A pasted or dropped picture is put where it was: Write's own page uploads it and then has no editor to put it in.
    [/if \(!url \|\| !editor\) return;\s*editor\.chain\(\)/g, "const here = document.querySelector('#main .ProseMirror')?.editor;\n    if (!url || !here) return;\n    here.chain()", 1],
    // A picture that is chosen has its own two buttons for a comment.
    [/const range = selectedRange\(editor\);\s*if \(!range\) \{\s*setPill/g, 'const range = editor.isActive("image") ? null : selectedRange(editor);\n        if (!range) {\n          setPill', 1],
    // Find takes the corner a panel at the side would lie under.
    [/setFindOpen\(true\)/g, "(setPanel(null), setFindOpen(true))", 2],
    // Shared with them no longer, while it was open: the viewer says so.
    [/^  if \(lostAccess\) \{$/gm, "  if (lostAccess) {\n    globalThis.__suite.failed({ status: 403 });", 1],
    // Its "Beautiful PDF" is made by a browser on Write's own web server, not by its API: here the browser at hand prints the same page.
    [/const response = await fetch\(path, \{ signal: controller\.signal \}\);/g, "if (await globalThis.__suite.prettyPdf(id, title, theme, controller.signal)) { onClose(); return; }\n      const response = await fetch(path, { signal: controller.signal, credentials: \"include\" });", 1],
  ],
};

// Beetle's rules added to the end of the app's own style modules, by the names they use there: css/<app>/<name>.css.
const MORE_CSS = {
  write: { "components/doc/doc.module.css": "doc", "components/doc/comments.module.css": "comments", "components/editor/editor.module.css": "editor", "components/silicon-ui/avatar/avatar.module.css": "avatar" },
  calc: { "components/sheet/editor.module.css": "editor", "components/sheet/grid/grid.module.css": "grid", "components/silicon-ui/avatar/avatar.module.css": "avatar" },
};

function plugin(app) {
  const base = web(app);
  const counts = new Map();
  const used = new Set();
  const more = (file, text) => {
    const name = MORE_CSS[app][path.relative(base, file).split(path.sep).join("/")];
    if (!name) return text;
    used.add(name);
    const extra = fs.readFileSync(path.join(here, "css", app, `${name}.css`), "utf8");
    // A class it no longer has would do nothing, unseen. (`new:` in the file names the ones that are Beetle's own.)
    const fresh = /new: ([\w ]+)/.exec(extra)?.[1].split(" ") ?? [];
    for (const [, cls] of extra.replace(/\/\*[\s\S]*?\*\/|:global\((?:[^()]|\([^()]*\))*\)/g, "").matchAll(/\.([a-zA-Z][\w-]*)(?=[^{}]*\{)/g)) if (!fresh.includes(cls) && !new RegExp(`\\.${cls}\\b`).test(text)) throw new Error(`css/${app}/${name}.css: ${file} has no .${cls} any more.`);
    return text + extra;
  };
  const swaps = [...SWAPS["*"], ...(SWAPS[app] ?? [])];
  const find = p => {
    for (const f of [p, `${p}.ts`, `${p}.tsx`, `${p}.css`, path.join(p, "index.ts"), path.join(p, "index.tsx")]) if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
    throw new Error(`Not found: ${p}`);
  };
  return { counts, swaps, used, plugin: {
    name: `silicon-${app}`,
    setup(b) {
      b.onResolve({ filter: /^@(calc|write)\// }, a => ({ path: SHIMS[a.path.replace(/^@\w+/, "@")] ?? find(path.join(base, a.path.replace(/^@\w+\//, ""))) }));
      b.onResolve({ filter: /^@\// }, a => ({ path: SHIMS[a.path] ?? find(path.join(base, a.path.slice(2))) }));
      b.onResolve({ filter: /^(next\/.*|\.\.\/client\/session)$/ }, a => { if (!SHIMS[a.path]) throw new Error(`No shim for ${a.path} in ${a.importer}`); return { path: SHIMS[a.path] }; });
      b.onResolve({ filter: /^\.\// }, a => { const hit = PER_FILE.find(([of, file, mod]) => (of === "*" || of === app) && mod === a.path && a.importer === path.join(base, file)); if (!hit) return undefined; used.add(`${hit[1]} ${hit[2]}`); return { path: hit[3] }; });
      // Beetle draws Phosphor's icons.
      b.onResolve({ filter: /^lucide-react$/ }, () => ({ path: shim("icons.tsx") }));
      // Beetle's own face: served by Beetle.
      b.onResolve({ filter: /^\/fonts\/allo\// }, a => ({ path: a.path, external: true }));
      b.onResolve({ filter: /^server-only$/ }, a => { throw new Error(`${a.importer} is for the server.`); });
      // pdf.js and KaTeX are already in Beetle.
      b.onResolve({ filter: /^pdfjs-dist/ }, () => ({ path: "/vendor/pdfjs/pdf.legacy.min.js", external: true }));
      // Beetle's own pages, asked for when they are needed.
      b.onResolve({ filter: /^\/open\// }, a => ({ path: a.path, external: true }));
      // Fonts and pictures by address: copied next to the bundle.
      b.onResolve({ filter: /^\/(fonts|brand)\// }, a => ({ path: `/vendor/suite${a.path}`, external: true }));
      // An icon comes in six weights; Beetle draws two.
      b.onLoad({ filter: /@phosphor-icons\/react\/dist\/defs\/\w+\.es\.js$/ }, async a => ({ contents: (await fs.promises.readFile(a.path, "utf8")).replace(/ {2}\[\n {4}"(?:duotone|fill|light|thin)",\n[\s\S]*?\n {2}\],?\n/g, ""), loader: "js" }));
      b.onLoad({ filter: /\.(ts|tsx|css)$/ }, async a => {
        if (!a.path.startsWith(base + path.sep) || a.path.includes("node_modules")) return undefined;
        let text = await fs.promises.readFile(a.path, "utf8");
        if (!a.path.endsWith(".css")) {
          swaps.forEach(([re, to], i) => { text = text.replace(re, (...m) => { counts.set(i, (counts.get(i) ?? 0) + 1); return typeof to === "function" ? to(...m) : to.replace(/\$([12])/g, (_, n) => m[n] ?? ""); }); });
        }
        if (a.path.endsWith(".module.css")) text = more(a.path, text);
        return { contents: text, loader: a.path.endsWith(".module.css") ? "local-css" : a.path.split(".").pop(), resolveDir: path.dirname(a.path) };
      });
    },
  } };
}

// The libraries an app brought into its bundle, with the licence each came with.
function licences(app, inputs) {
  const found = new Map();
  for (const file of inputs) {
    const at = /^(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//.exec(path.resolve(file));
    if (!at || found.has(at[2])) continue;
    const about = JSON.parse(fs.readFileSync(path.join(at[1], "package.json"), "utf8"));
    const text = fs.readdirSync(at[1]).find(f => /^(licen[cs]e|copying)/i.test(f));
    found.set(at[2], `${about.name}@${about.version} ${typeof about.license === "string" ? about.license : ""}\n\n${text ? fs.readFileSync(path.join(at[1], text), "utf8").trim() : `See ${about.homepage || about.repository?.url || about.repository || about.name}`}`);
  }
  const line = `\n\n${"-".repeat(80)}\n\n`;
  fs.writeFileSync(path.join(out, `${app}-licences.txt`), `Silicon ${app[0].toUpperCase()}${app.slice(1)}'s front end is Team of Silicons' own. It brings these libraries:${line}${[...found].sort(([a], [b]) => a.localeCompare(b)).map(([, text]) => text).join(line)}\n`);
}

const files = {};
const list = path.join(out, "VERSION");
const versions = Object.fromEntries((args.only && fs.existsSync(list) ? fs.readFileSync(list, "utf8") : "").split("\n").filter(l => l.startsWith("silicon-")).map(l => [l.slice(8).split(" ")[0], l]));
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (!args.only || APPS.some(app => f.startsWith(`${app}-`))) fs.rmSync(path.join(out, f), { recursive: true });
for (const app of APPS) {
  const p = plugin(app);
  const made = await build({
    entryPoints: { [app]: path.join(here, `${app}.tsx`) },
    outdir: out, bundle: true, splitting: true, format: "esm", platform: "browser", target: ["safari16.4", "chrome111", "firefox114"],
    minify: !args.debug, metafile: true, sourcemap: false, legalComments: "none", jsx: "automatic", charset: "utf8",
    entryNames: "[name]-[hash]", chunkNames: `${app}-[name]-[hash]`, assetNames: "files/[name]-[hash]",
    nodePaths: [modules], define: { "process.env.NODE_ENV": '"production"' },
    loader: { ".woff2": "file", ".woff": "empty", ".ttf": "empty", ".svg": "file", ".png": "file" },
    plugins: [p.plugin], logLevel: "warning", tsconfigRaw: { compilerOptions: { jsx: "react-jsx", target: "ES2022", useDefineForClassFields: true } },
  });
  p.swaps.forEach(([re, , least], i) => { if ((p.counts.get(i) ?? 0) < least) throw new Error(`${app}: ${re} was found ${p.counts.get(i) ?? 0} times, expected ${least} or more. Its front end changed: look at what replaced it.`); });
  for (const [of, file, mod] of PER_FILE) if (of === app && !p.used.has(`${file} ${mod}`)) throw new Error(`${app}: ${file} no longer asks for ${mod}. Look at what replaced it.`);
  for (const name of Object.values(MORE_CSS[app])) if (!p.used.has(name)) throw new Error(`${app}: the styles css/${app}/${name}.css adds to are not used any more.`);
  const main = Object.entries(made.metafile.outputs).find(([, o]) => o.entryPoint?.endsWith(`${app}.tsx`));
  files[app] = { js: `/vendor/suite/${path.basename(main[0])}`, css: `/vendor/suite/${path.basename(main[1].cssBundle)}` };
  const bytes = Object.entries(made.metafile.outputs).reduce((n, [, o]) => n + o.bytes, 0);
  licences(app, Object.keys(made.metafile.inputs));
  versions[app] = `silicon-${app} ${execFileSync("git", ["-C", web(app), "rev-parse", "HEAD"], { encoding: "utf8" }).trim()} (web)`;
  console.log(`${app}: ${files[app].js} ${Math.round(main[1].bytes / 1024)} KB, all ${Math.round(bytes / 1024)} KB in ${Object.keys(made.metafile.outputs).length} files`);
}

// The empty page a sheet's JavaScript runs in, as Calc's own site answers it. It is framed with sandbox="allow-scripts"
// and sent with that sandbox (server/index.js), so it has no origin.
const page = async (name, html, csp) => {
  const policy = csp && csp.split(";").map(s => s.trim()).filter(s => s && !s.startsWith("frame-ancestors")).join("; ");
  fs.mkdirSync(path.join(root, "web/open/sandbox"), { recursive: true });
  fs.writeFileSync(path.join(root, "web/open/sandbox", name), policy ? html.replace("<head>", () => `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`) : html);
};
if (APPS.includes("calc")) {
  const { CODE_SANDBOX_HTML, CODE_SANDBOX_CSP } = await import(path.join(web("calc"), "lib/sheet/code-sandbox.ts"));
  await page("calc-code.html", CODE_SANDBOX_HTML, CODE_SANDBOX_CSP);
}
// The fonts and pictures what was built names by address, with their licences.
for (const app of APPS) for (const f of fs.readdirSync(out).filter(f => f.startsWith(`${app}-`) && /\.(css|js)$/.test(f)))
  for (const [, name] of fs.readFileSync(path.join(out, f), "utf8").matchAll(/\/vendor\/suite\/((?:fonts|brand)\/[\w./-]+)/g)) {
    const from = path.join(web(app), "public", name);
    fs.mkdirSync(path.dirname(path.join(out, name)), { recursive: true });
    for (const f of [path.basename(name), ...fs.readdirSync(path.dirname(from)).filter(f => /^(ofl|licen[cs]e)/i.test(f))]) fs.copyFileSync(path.join(path.dirname(from), f), path.join(out, path.dirname(name), f));
  }

// The names carry each file's hash, so /vendor may be cached for good; this one list is always checked.
const names = path.join(root, "web/open/suite-files.js");
const before = args.only && fs.existsSync(names) ? (await import(`${names}?${Date.now()}`)).FILES : {};
fs.writeFileSync(list, `${Object.values(versions).join("\n")}\nBuilt by tools/suite/build.mjs, which says how. Never edited by hand.\n`);
fs.writeFileSync(names, `// Made by tools/suite/build.mjs: where each front end's files are.\nexport const FILES = ${JSON.stringify({ ...before, ...files }, null, 2)};\n`);
