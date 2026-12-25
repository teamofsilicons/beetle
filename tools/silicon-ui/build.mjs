// Makes web/vendor/silicon-ui/styles.js from Silicon UI's registry: the look of each part web/tab/sx.js
// draws, as it is in the registry, and the sizes and times they are drawn with. Run it again when
// Silicon UI changes, and look at the parts after (beetle-interface components all, in a page, then beetle-interface screenshot).
//
//   node tools/silicon-ui/build.mjs ../silicon-ui
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const from = path.resolve(process.argv[2] || '.');
const registry = path.join(from, 'registry');
if (!fs.existsSync(path.join(registry, 'foundation.css'))) { console.error('Give the folder of the silicon-ui repo.'); process.exit(1); }
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'vendor', 'silicon-ui');
const PARTS = ['button', 'card', 'input', 'textarea', 'select', 'switch', 'checkbox', 'segmented-control', 'tabs', 'dialog', 'badge', 'alert', 'progress', 'metric-card', 'avatar', 'empty-state', 'slider'];

const tidy = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/:global\(((?:[^()]|\([^()]*\))*)\)/g, '$1').replace(/\s*\n\s*/g, '\n').replace(/\n{2,}/g, '\n').trim();
const css = Object.fromEntries(PARTS.map((p) => [p, tidy(fs.readFileSync(path.join(registry, 'components', p, `${p}.module.css`), 'utf8'))]));
// Of the tokens, only what a chat doesn't set itself (web/tab/tab.css has the colours and corners).
const root = /:root\s*{([\s\S]*?)\n}/.exec(fs.readFileSync(path.join(registry, 'foundation.css'), 'utf8'))[1].replace(/\/\*[\s\S]*?\*\//g, '');
const want = /^--(space|text-(xs|sm|base|lg|[2-5]?xl)|tracking|leading|control-(height|track|thumb)|ease|duration)/;
css.tokens = root.split(';').map((l) => l.trim()).filter((l) => want.test(l)).map((l) => `${l.replace(/\s+/g, ' ')};`).join('\n');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'styles.js'), `/* Silicon UI, https://github.com/teamofsilicons/silicon-ui (MIT). Made by tools/silicon-ui/build.mjs: change it there. */\nwindow.SX_STYLES = ${JSON.stringify(css, null, 1)};\n`);
fs.copyFileSync(path.join(from, 'LICENSE'), path.join(out, 'LICENSE'));
console.log(`${PARTS.length} parts, ${fs.statSync(path.join(out, 'styles.js')).size} bytes`);
