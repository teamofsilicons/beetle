// Makes web/vendor/silicon-ui/styles.js from the npm package @teamofsilicons/silicon-ui: the look of
// each part web/tab/sx.js draws, as it is in the package, and the sizes and times they are drawn with.
// For a newer Silicon UI, change the version in package.json next to this file and run it again. Then look at the
// parts (beetle-interface components all, in a page, then beetle-interface screenshot).
//
//   node tools/silicon-ui/build.mjs
//
// The package goes to a temporary folder and none of its code runs. Beetle's server has no part in this.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'web', 'vendor', 'silicon-ui');
const NAME = '@teamofsilicons/silicon-ui';
const version = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')).dependencies[NAME];
const PARTS = ['button', 'card', 'input', 'textarea', 'select', 'switch', 'checkbox', 'segmented-control', 'tabs', 'dialog', 'badge', 'alert', 'progress', 'metric-card', 'avatar', 'empty-state', 'slider'];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-silicon-ui-'));
try {
  execFileSync('npm', ['pack', `${NAME}@${version}`, '--ignore-scripts', '--silent', '--registry=https://registry.npmjs.org/'], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
  execFileSync('tar', ['-xzf', fs.readdirSync(dir).find((f) => f.endsWith('.tgz'))], { cwd: dir });
  const from = path.join(dir, 'package');

  const tidy = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/:global\(((?:[^()]|\([^()]*\))*)\)/g, '$1').replace(/\s*\n\s*/g, '\n').replace(/\n{2,}/g, '\n').trim();
  const css = Object.fromEntries(PARTS.map((p) => [p, tidy(fs.readFileSync(path.join(from, 'components', p, `${p}.module.css`), 'utf8'))]));
  // Of the tokens, only what a chat doesn't set itself (web/tab/tab.css has the colours and corners, sx.js the rest).
  const root = /:root\s*{([\s\S]*?)\n}/.exec(fs.readFileSync(path.join(from, 'styles.css'), 'utf8'))[1].replace(/\/\*[\s\S]*?\*\//g, '');
  const want = /^--(space|text-(xs|sm|base|lg|[2-5]?xl)|tracking|leading|weight|layer|focus-ring|control-(height|track|thumb)|ease|duration)/;
  css.tokens = root.split(';').map((l) => l.trim()).filter((l) => want.test(l)).map((l) => `${l.replace(/\s+/g, ' ')};`).join('\n');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'styles.js'), `/* Silicon UI ${version}, https://github.com/teamofsilicons/silicon-ui (MIT). Made by tools/silicon-ui/build.mjs: change it there. */\nwindow.SX_STYLES = ${JSON.stringify(css, null, 1)};\n`);
  fs.copyFileSync(path.join(from, 'LICENSE'), path.join(out, 'LICENSE'));
  console.log(`Silicon UI ${version}: ${PARTS.length} parts, ${fs.statSync(path.join(out, 'styles.js')).size} bytes`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
