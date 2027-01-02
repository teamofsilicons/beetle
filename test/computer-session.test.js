// A silicon does real development work on its carbon's computer, through the whole of it: the real
// beetle-interface command, a whole Beetle, and a stand-in Mac that runs real shells in a temporary folder
// (standins/computer.js). Clone, install, run a server, answer a question, read a failing test, fix
// it, stop. (Long output, files, a lost connection and a Beetle that is killed: computer-output.test.js.
// Twenty terminals at once: computer-many.test.js.)
// Run from the project folder: node --test test/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createComputer } from './standins/computer.js';
import { createHost } from './standins/host.js';

let host;
let mac;
let work;
const asked = [];
let tap = async () => true;
const cli = (...args) => host.cli('scout', ['computer', ...args]);
const ok = async (...args) => { const r = await cli(...args); assert.equal(r.code, 0, `${args.join(' ')}\n${r.stdout}\n${r.stderr}`); return r; };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'init.defaultBranch=main', ...args], { cwd, stdio: 'pipe' });

before(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-session-'));
  // The project they work on: a server, a question when it is set up, and a test that fails.
  const src = path.join(work, 'src');
  fs.mkdirSync(path.join(src, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'shop', version: '1.0.0', type: 'module', dependencies: { lib: 'file:./lib' }, scripts: { dev: 'node server.js', setup: 'node setup.js', test: 'node --test --test-reporter=tap sum.test.js' } }));
  fs.writeFileSync(path.join(src, 'lib', 'package.json'), JSON.stringify({ name: 'lib', version: '1.0.0', type: 'module', exports: './index.js' }));
  fs.writeFileSync(path.join(src, 'lib', 'index.js'), 'export const sum = (a, b) => a - b;\n');
  fs.writeFileSync(path.join(src, 'server.js'), "import http from 'node:http';\nconst s = http.createServer((q, r) => { console.log(`\\x1b[32m${q.method}\\x1b[0m ${q.url}`); r.end('shop'); });\ns.listen(0, '127.0.0.1', () => console.log(`ready on http://127.0.0.1:${s.address().port}/`));\n");
  fs.writeFileSync(path.join(src, 'setup.js'), "import readline from 'node:readline';\nconst r = readline.createInterface({ input: process.stdin, output: process.stdout });\nr.question('Name of the shop? ', (n) => { console.log(`Made ${n}.`); r.close(); });\n");
  fs.writeFileSync(path.join(src, 'sum.test.js'), "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { sum } from 'lib';\ntest('adds up', () => assert.equal(sum(2, 3), 5));\n");
  git(src, 'init', '-q'); git(src, 'add', '-A'); git(src, 'commit', '-qm', 'Start');
  host = await createHost({ silicons: ['scout'] });
  mac = await createComputer({ url: host.url, ask: (what) => { asked.push(what); return tap(what); } });
});
after(async () => {
  await mac?.close();
  await host?.close();
  fs.rmSync(work, { recursive: true, force: true });
  if (mac) fs.rmSync(mac.home, { recursive: true, force: true });
});

test('it asks first, in words, and is allowed there', async () => {
  const not = await cli('run', 'ls');
  assert.equal(not.code, 1);
  assert.match(not.stderr, /c:dev hasn’t allowed you Terminal on MacBook Pro yet\.\n {2}Ask them: beetle-interface computer request terminal/);
  assert.match((await ok('request', 'terminal', 'files', 'screen', '--why', 'to run your project')).stdout, /^They see your request in Beetle on MacBook Pro/);
  const state = await mac.api('GET', `/api/phone?device=${mac.device}`);
  assert.equal(state.requests[0].says, 'Scout would like to use the terminal, read and write files and take pictures of the screen on MacBook Pro. Scout says: “To run your project.”');
  await mac.api('POST', `/api/phone/requests/${state.requests[0].id}`, { answer: 'allow', device: mac.device, levels: { terminal: { level: 'folders', folders: ['~/shop'] }, files: { level: 'folders', folders: ['~/shop'] } } });
  const list = (await ok()).stdout;
  assert.match(list, /MacBook Pro \(macOS 27\.0\), awake/);
  assert.match(list, /Terminal +allowed; free in ~\/shop, waits for their tap elsewhere/);
  assert.match(list, /Control apps +not yet: beetle-interface computer request control --why/);
});

test('outside the folder they picked each command waits for their tap; no means no', async () => {
  tap = async () => false;
  const no = await cli('run', 'touch ~/pwned', '--cwd', '~');
  assert.deepEqual([no.code, /They said no\./.test(no.stderr), fs.existsSync(path.join(mac.home, 'pwned'))], [1, true, false]);
  assert.deepEqual([asked.at(-1).args, asked.at(-1).needs], [{ command: 'touch ~/pwned', cwd: '~' }, 'ask']);
  tap = async () => true;
  await ok('run', `git clone -q '${path.join(work, 'src')}' shop`, '--cwd', '~', '--why', 'To get your project');
  assert.equal(asked.at(-1).why, 'To get your project');
  const n = asked.length;
  assert.equal((await ok('run', 'git log --oneline | wc -l', '--cwd', '~/shop')).stdout.trim(), '1');
  assert.equal(asked.length, n);                                            // inside it nothing is asked
});

test('one-off commands: output, exit codes, input, folders, a time limit', async () => {
  const bad = await cli('run', '--cwd', '~/shop', '--', 'sh', '-c', 'echo out; echo "it broke" >&2; exit 7');
  assert.deepEqual([bad.code, bad.stdout], [7, 'out\nit broke\n']);
  assert.equal((await host.cli('scout', ['computer', 'run', 'tr a-z A-Z', '--stdin', '-'], { input: 'quiet' })).stdout.trim(), 'QUIET');
  assert.equal((await ok('run', 'basename "$PWD"')).stdout.trim(), 'shop');       // nowhere named: in the folder they picked
  const slow = await cli('run', 'sleep 30', '--timeout', '1');
  assert.deepEqual([slow.code, /ran longer than the 1 seconds/.test(slow.stderr)], [1, true]);
  // Its secrets are not in what a command can see.
  assert.doesNotMatch((await ok('run', 'env')).stdout, /BEETLE|TOKEN|SECRET|bif_/);
});

test('a whole session in terminals: install, a question, a server, a failing test, the fix', async () => {
  const open = await ok('terminal', 'open', 'work', '--cwd', '~/shop');
  assert.match(open.stdout, /^t_[0-9a-f]{24} {2}work, on MacBook Pro in ~\/shop: /);
  const installed = await ok('terminal', 'send', 'work', 'npm install --offline --no-audit --no-fund --no-update-notifier', '--wait', '60');
  assert.match(installed.stdout, /added 1 package|up to date/);
  assert.match(installed.stderr, /: ready for a command\]/);
  assert.ok(fs.existsSync(path.join(mac.home, 'shop', 'node_modules', 'lib')));

  const asks = await ok('terminal', 'send', 'work', 'npm run --silent setup', '--wait', '30');
  assert.match(asks.stdout, /Name of the shop\?/);
  assert.match(asks.stderr, /waits for input\]/);
  assert.match((await ok('terminal', 'send', 'work', 'Petal & Thorn', '--wait', '30')).stdout, /Made Petal & Thorn\./);

  // A server in a terminal of its own, and the wait for the one line that matters.
  const served = await ok('terminal', 'open', 'server', '--cwd', '~/shop', '--run', 'npm run --silent dev', '--wait', '30', '--until', 'ready on');
  const url = /http:\/\/127\.0\.0\.1:\d+\//.exec(served.stdout)[0];
  assert.equal((await ok('run', `curl -s ${url}cart`)).stdout.trim(), 'shop');
  const line = await ok('terminal', 'read', 'server', '--wait', '10');
  assert.equal(line.stdout.trim(), 'GET /cart');                             // only what is new, and no colours
  assert.match(line.stderr, /(is running|going on)\]/);                     // going on: the line came before the computer said how it settled

  const failed = await ok('terminal', 'send', 'work', 'npm test --silent', '--wait', '60');
  assert.match(failed.stdout, /not ok 1 - adds up/);
  assert.match(failed.stdout, /expected: 5/);
  assert.match((await ok('cat', '~/shop/lib/index.js')).stdout, /a - b/);
  await ok('write', '~/shop/lib/index.js', '--text', 'export const sum = (a, b) => a + b;\n');
  assert.match((await ok('terminal', 'send', 'work', 'npm test --silent', '--wait', '60')).stdout, /ok 1 - adds up/);

  // Ctrl-C ends the server; closing a terminal ends whatever it left behind.
  assert.match((await ok('terminal', 'send', 'server', '--keys', 'ctrl-c', '--wait', '20')).stderr, /ready for a command\]/);
  await assert.rejects(fetch(url));
  await ok('terminal', 'send', 'server', 'sleep 1000 & echo child $!', '--wait', '20');
  const child = Number(/child (\d+)/.exec((await ok('terminal', 'read', 'server', '--all')).stdout.split('echo').at(-1))[1]);
  process.kill(child, 0);
  assert.match((await ok('terminal', 'close', 'server')).stdout, /^server ended/);
  await wait(300);
  assert.throws(() => process.kill(child, 0));
  assert.match((await ok('terminal', 'ls')).stdout, /work, on MacBook Pro in ~\/shop: ready for a command/);
});

test('a password prompt is never a silicon’s to answer', async () => {
  const asks = await ok('terminal', 'send', 'work', 'read -s -p "Password: " P; echo "got:$P."', '--wait', '20');
  assert.match(asks.stderr, /asks for a password, which only they can type, there\]/);
  const no = await cli('terminal', 'send', 'work', 'hunter2');
  assert.deepEqual([no.code, /only c:dev may type, on MacBook Pro itself/.test(no.stderr)], [1, true]);
  await ok('terminal', 'send', 'work', '--keys', 'ctrl-c');
  assert.doesNotMatch((await ok('terminal', 'read', 'work', '--all')).stdout, /hunter2/);
});
