// Builds web/vendor/suite: Write's, Calc's and Present's own front ends, for Beetle's viewer.
//
//   npm ci --ignore-scripts --prefix <somewhere outside this folder>   with this folder's package.json
//   node tools/suite/build.mjs --src <folder with silicon-write, silicon-calc, silicon-present> --modules <node_modules>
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
const APPS = (typeof args.only === "string" ? args.only.split(",") : ["calc", "present", "write"]);
const web = app => path.join(src, `silicon-${app}`, "web");
const shim = name => path.join(here, "shims", name);

// Modules that are Next.js, the app's own sign-in, or something the viewer does itself.
const SHIMS = {
  "next/link": shim("next.tsx"), "next/navigation": shim("next.tsx"), "next/image": shim("image.tsx"),
  "@/lib/client/session": shim("session.ts"), "../client/session": shim("session.ts"),
  "@/components/workspace/workspace-tabs": shim("tabs.tsx"),
};
const PER_FILE = [
  // [app or *, file, module as written, what it becomes]
  ["*", "lib/client/api.ts", "./session", shim("session.ts")],
  ["*", "lib/client/query.ts", "./session", shim("session.ts")],
  ["*", "lib/client/imports.ts", "./session", shim("session.ts")],
];
// What the browser's address, windows and downloads mean inside Beetle. Every pattern is applied to all of an
// app's own files; [pattern, replacement, least number of times it must be found over the whole app].
const SWAPS = {
  "*": [
    [/`\/api\$\{/g, "`__API__${", 1],
    [/(["'`])\/api\/v1\//g, "$1__API__/v1/", 0],
    [/\b(?:window\.)?location\.origin\b/g, "globalThis.__suite.site()", 1],
    [/\bwindow\.open\(/g, "globalThis.__suite.open(", 0],
    [/\bwindow\.location\.assign\(/g, "globalThis.__suite.save(", 0],
    [/\bdocument\.title = /g, "globalThis.__suite.title = ", 0],
  ],
  calc: [[/frame\.src = "\/code-sandbox"/g, 'frame.src = "/open/sandbox/calc-code.html"', 1]],
  present: [
    [/(`|")\/sandbox\/html-edit"/g, '$1/open/sandbox/present-edit.html"', 1],
    [/`\/sandbox\/html\?/g, "`/open/sandbox/present-html.html?", 1],
    [/"\/sandbox\/html"/g, '"/open/sandbox/present-html.html"', 1],
    [/"\/api\/viewer-email"/g, '"__API__/viewer-email"', 1],
    [/options\.base \?\? "\/api"/g, 'options.base ?? "__API__"', 1],
  ],
  write: [
    [/"\/pdf\.worker\.min\.mjs"/g, '"/vendor/pdfjs/pdf.worker.legacy.min.js"', 1],
    [/^import Image from "@tiptap\/extension-image";/gm, `import { pictures as __pictures } from "${shim("picture.ts")}";\nimport __Image from "@tiptap/extension-image";\nconst Image = __pictures(__Image);`, 2],
    // Its "Beautiful PDF" is made by a browser on Write's own web server, not by its API: here the browser at hand prints the same page.
    [/const response = await fetch\(path, \{ signal: controller\.signal \}\);/g, "if (await globalThis.__suite.prettyPdf(id, title, theme, controller.signal)) { onClose(); return; }\n      const response = await fetch(path, { signal: controller.signal });", 1],
  ],
};

function plugin(app) {
  const base = web(app);
  const counts = new Map();
  const swaps = [...SWAPS["*"], ...(SWAPS[app] ?? [])];
  const find = p => {
    for (const f of [p, `${p}.ts`, `${p}.tsx`, `${p}.css`, path.join(p, "index.ts"), path.join(p, "index.tsx")]) if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
    throw new Error(`Not found: ${p}`);
  };
  return { counts, swaps, plugin: {
    name: `silicon-${app}`,
    setup(b) {
      b.onResolve({ filter: /^@(calc|write|present)\// }, a => ({ path: SHIMS[a.path.replace(/^@\w+/, "@")] ?? find(path.join(base, a.path.replace(/^@\w+\//, ""))) }));
      b.onResolve({ filter: /^@\// }, a => ({ path: SHIMS[a.path] ?? find(path.join(base, a.path.slice(2))) }));
      b.onResolve({ filter: /^@silicon-present\// }, a => ({ path: find(path.join(src, "silicon-present/packages", a.path.split("/")[1], "src/index.ts")) }));
      b.onResolve({ filter: /^(next\/.*|\.\.\/client\/session)$/ }, a => { if (!SHIMS[a.path]) throw new Error(`No shim for ${a.path} in ${a.importer}`); return { path: SHIMS[a.path] }; });
      b.onResolve({ filter: /^\.\/session$/ }, a => { const hit = PER_FILE.find(([, file, mod]) => mod === a.path && a.importer === path.join(base, file)); return hit ? { path: hit[3] } : undefined; });
      b.onResolve({ filter: /^server-only$/ }, a => { throw new Error(`${a.importer} is for the server.`); });
      // pdf.js and KaTeX are already in Beetle.
      b.onResolve({ filter: /^pdfjs-dist/ }, () => ({ path: "/vendor/pdfjs/pdf.legacy.min.js", external: true }));
      // Beetle's own pages, asked for when they are needed.
      b.onResolve({ filter: /^\/open\// }, a => ({ path: a.path, external: true }));
      // Fonts and pictures by address: copied next to the bundle.
      b.onResolve({ filter: /^\/(fonts|brand)\// }, a => ({ path: `/vendor/suite${a.path}`, external: true }));
      b.onLoad({ filter: /\.(ts|tsx|css)$/ }, async a => {
        if (!a.path.startsWith(base + path.sep) || a.path.includes("node_modules")) return undefined;
        let text = await fs.promises.readFile(a.path, "utf8");
        if (!a.path.endsWith(".css")) {
          swaps.forEach(([re, to], i) => { text = text.replace(re, (...m) => { counts.set(i, (counts.get(i) ?? 0) + 1); return to.replace(/\$1/g, () => m[1] ?? ""); }); });
          text = text.replaceAll("__API__", `/api/open/suite/${app}`);
        }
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
const versions = Object.fromEntries((fs.existsSync(list) ? fs.readFileSync(list, "utf8") : "").split("\n").filter(l => l.startsWith("silicon-")).map(l => [l.slice(8).split(" ")[0], l]));
fs.mkdirSync(out, { recursive: true });
const kept = new Set(["fonts", "brand", "VERSION"]);
for (const f of fs.readdirSync(out)) if (!kept.has(f) && (!args.only || APPS.some(app => f.startsWith(`${app}-`)))) fs.rmSync(path.join(out, f), { recursive: true });
for (const app of APPS) {
  const p = plugin(app);
  const made = await build({
    entryPoints: { [app]: path.join(here, `${app}.tsx`) },
    outdir: out, bundle: true, splitting: true, format: "esm", platform: "browser", target: ["safari16.4", "chrome111", "firefox114"],
    minify: !args.debug, metafile: true, sourcemap: false, legalComments: "none", jsx: "automatic", charset: "utf8",
    entryNames: "[name]-[hash]", chunkNames: `${app}-[name]-[hash]`, assetNames: "files/[name]-[hash]",
    nodePaths: [modules], define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_ACCOUNTS_URL": '"https://accounts.teamofsilicons.com"' },
    loader: { ".woff2": "file", ".woff": "empty", ".ttf": "empty", ".svg": "file", ".png": "file" },
    plugins: [p.plugin], logLevel: "warning", tsconfigRaw: { compilerOptions: { jsx: "react-jsx", target: "ES2022", useDefineForClassFields: true } },
  });
  p.swaps.forEach(([re, , least], i) => { if ((p.counts.get(i) ?? 0) < least) throw new Error(`${app}: ${re} was found ${p.counts.get(i) ?? 0} times, expected ${least} or more. Its front end changed: look at what replaced it.`); });
  const main = Object.entries(made.metafile.outputs).find(([, o]) => o.entryPoint?.endsWith(`${app}.tsx`));
  files[app] = { js: `/vendor/suite/${path.basename(main[0])}`, css: `/vendor/suite/${path.basename(main[1].cssBundle)}` };
  const bytes = Object.entries(made.metafile.outputs).reduce((n, [, o]) => n + o.bytes, 0);
  licences(app, Object.keys(made.metafile.inputs));
  versions[app] = `silicon-${app} ${execFileSync("git", ["-C", web(app), "rev-parse", "HEAD"], { encoding: "utf8" }).trim()} (web)`;
  console.log(`${app}: ${files[app].js} ${Math.round(main[1].bytes / 1024)} KB, all ${Math.round(bytes / 1024)} KB in ${Object.keys(made.metafile.outputs).length} files`);
}

// The empty pages a sheet's JavaScript and a slide's HTML run in, as the apps' own sites answer them. Each is framed
// with sandbox="allow-scripts" and sent with that sandbox (server/index.js), so it has no origin.
const page = async (name, html, csp) => {
  const policy = csp && csp.split(";").map(s => s.trim()).filter(s => s && !s.startsWith("frame-ancestors")).join("; ");
  fs.mkdirSync(path.join(root, "web/open/sandbox"), { recursive: true });
  fs.writeFileSync(path.join(root, "web/open/sandbox", name), policy ? html.replace("<head>", () => `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`) : html);
};
if (APPS.includes("calc")) {
  const { CODE_SANDBOX_HTML, CODE_SANDBOX_CSP } = await import(path.join(web("calc"), "lib/sheet/code-sandbox.ts"));
  await page("calc-code.html", CODE_SANDBOX_HTML, CODE_SANDBOX_CSP);
}
if (APPS.includes("present")) {
  const answer = async route => { const { GET } = await import(path.join(web("present"), "app/sandbox", route, "route.ts")); const res = await GET(); return [await res.text(), res.headers.get("content-security-policy")]; };
  await page("present-html.html", ...(await answer("html")));
  await page("present-edit.html", ...(await answer("html-edit")));
}
// The fonts and pictures the apps' styles name by address, with their licences.
for (const app of APPS) for (const dir of ["fonts", "brand"]) {
  const from = path.join(web(app), "public", dir);
  if (fs.existsSync(from)) fs.cpSync(from, path.join(out, dir), { recursive: true, filter: f => !/\.(md)$/.test(f) });
}

// The names carry each file's hash, so /vendor may be cached for good; this one list is always checked.
const names = path.join(root, "web/open/suite-files.js");
const before = fs.existsSync(names) ? (await import(`${names}?${Date.now()}`)).FILES : {};
fs.writeFileSync(list, `${Object.values(versions).join("\n")}\nBuilt by tools/suite/build.mjs, which says how. Never edited by hand.\n`);
fs.writeFileSync(names, `// Made by tools/suite/build.mjs: where each front end's files are.\nexport const FILES = ${JSON.stringify({ ...before, ...files }, null, 2)};\n`);
