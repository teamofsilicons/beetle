// Puts Beetle's pages together for Vercel (vercel.json runs it), in Vercel's own form: the Build Output API,
// https://vercel.com/docs/build-output-api. Plain files of web/ go to its network as they are; pages, which are told
// their addresses as they are sent, are answered by one function (vercel.js). No packages are needed.
//
//   node pages/build.mjs [folder]          the folder is .vercel/output unless said
import fs from 'node:fs';
import path from 'node:path';
import { CHECKED, DOWNLOADS, LASTING, LENT, WEB, buildOf, headersOf } from './serve.js';

const root = path.resolve(WEB, '..');
const out = path.resolve(process.argv[2] || path.join(root, '.vercel/output'));
if (fs.existsSync(out) && !fs.existsSync(path.join(out, 'config.json'))) throw new Error(`${out} holds something else.`);
fs.rmSync(out, { recursive: true, force: true });
const func = path.join(out, 'functions/pages.func');
const put = (to, file) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(file, to); };
const under = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile() && d.name !== '.DS_Store').map((d) => path.join(d.parentPath, d.name));

// The files. A page (.html) is only ever answered by the function.
const kinds = new Set();
for (const file of under(WEB)) {
  const rel = path.relative(WEB, file);
  if (DOWNLOADS.has(rel.split(path.sep)[0])) continue;
  if (file.endsWith('.html')) { put(path.join(func, 'web', rel), file); continue; }
  kinds.add(path.extname(file).slice(1));
  put(path.join(out, 'static', rel), file);
}

// The function: vercel.js with every file it imports, the site's words, and the names of the pictures there are.
const taken = new Set();
(function take(file) {
  if (taken.has(file)) return;
  taken.add(file);
  put(path.join(func, path.relative(root, file)), file);
  if (!file.endsWith('.umd.js')) for (const [, to] of fs.readFileSync(file, 'utf8').matchAll(/^(?:import|export) (?:[^;]*? from )?'(\.[^']+)'/gm)) take(path.resolve(path.dirname(file), to));
})(path.join(root, 'pages/vercel.js'));
for (const dir of ['site', 'web/site/plates']) for (const file of under(path.join(root, dir))) put(path.join(func, path.relative(root, file)), file);
fs.writeFileSync(path.join(func, 'pages/build.json'), JSON.stringify({ build: buildOf() }));
fs.writeFileSync(path.join(func, 'package.json'), '{ "type": "module" }\n');
fs.writeFileSync(path.join(func, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs22.x', handler: 'pages/vercel.js', launcherType: 'Nodejs', shouldAddHelpers: false }, null, 2));

// The same headers as serve.js sends, and what is not a file goes to the function. An address with nothing of the
// kind it names (a script, a picture) is not the app either: the function says 404.
const file = `.*\\.(?:${[...kinds].filter(Boolean).sort().join('|')})`;
const routes = [
  { src: `/${file}`, headers: headersOf('/x.js'), continue: true },
  { src: `/(?:vendor/${file}|.*\\.woff2)`, headers: { ...LASTING, ...LENT }, continue: true },
  { src: `/open/${file}`, headers: { ...CHECKED, ...LENT }, continue: true },
  { handle: 'filesystem' },
  { src: '/.*', dest: '/pages' },
];
fs.writeFileSync(path.join(out, 'config.json'), JSON.stringify({ version: 3, routes }, null, 2));
const size = (dir) => `${(under(dir).reduce((n, f) => n + fs.statSync(f).size, 0) / 1e6).toFixed(1)} MB`;
console.log(`Beetle's pages: ${path.relative(root, out)}, ${size(path.join(out, 'static'))} of files and a function of ${size(func)}.`);
