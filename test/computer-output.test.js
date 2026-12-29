// What a carbon's computer sends a silicon and gets from it, through the real beetle-interface command, a whole
// Beetle and a stand-in Mac (standins/computer.js): something long that is left and heard of later, files both ways,
// the screen, and output that goes on where it stopped over a lost connection and a Beetle that is killed.
// Run from the project folder: node --test test/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createComputer } from './standins/computer.js';
import { createHost } from './standins/host.js';

let host;
let mac;
let work;
const cli = (...args) => host.cli('scout', ['computer', ...args]);
const ok = async (...args) => { const r = await cli(...args); assert.equal(r.code, 0, `${args.join(' ')}\n${r.stdout}\n${r.stderr}`); return r; };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

before(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-output-'));
  host = await createHost({ silicons: ['scout'] });
  mac = await createComputer({ url: host.url });
  fs.mkdirSync(path.join(mac.home, 'shop'));
  await mac.allow('scout', { terminal: { level: 'folders', folders: ['~/shop'] }, files: { level: 'folders', folders: ['~/shop'] }, screen: 'always' });
});
after(async () => {
  await mac?.close();
  await host?.close();
  fs.rmSync(work, { recursive: true, force: true });
  if (mac) fs.rmSync(mac.home, { recursive: true, force: true });
});

test('something long: started, left, and heard of when it ends; read while it runs; stopped', async () => {
  const bg = JSON.parse((await ok('run', 'echo begun; sleep 1; echo finished', '--background', '--json')).stdout);
  assert.deepEqual([bg.state, bg.background], ['running', true]);
  const end = await ok('jobs', bg.id, '--wait', '20');
  assert.equal(end.stdout, 'begun\nfinished\n');
  const dev = JSON.parse((await ok('run', 'while :; do echo tick; sleep 0.2; done', '--background', '--json')).stdout);
  const stopped = await cli('stop', dev.id);
  assert.match(stopped.stdout, /tick/);
  assert.match(stopped.stderr, /was stopped\]/);
  assert.match((await ok('jobs')).stdout, new RegExp(`${dev.id} {2}stopped`));
});

test('files, both ways and big ones, and the screen', async () => {
  const big = path.join(work, 'big.bin');
  fs.writeFileSync(big, crypto.randomBytes(9 << 20));
  const sum = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  assert.match((await ok('put', big, '~/shop/big.bin')).stdout, /^Saved on MacBook Pro as .*\/shop\/big\.bin\.\n$/);
  assert.equal(sum(path.join(mac.home, 'shop', 'big.bin')), sum(big));
  const back = path.join(work, 'back.bin');
  await ok('get', '~/shop/big.bin', back);
  assert.equal(sum(back), sum(big));
  fs.writeFileSync(path.join(work, 'empty.txt'), '');
  await ok('put', path.join(work, 'empty.txt'), '~/shop/empty.txt');
  await ok('get', '~/shop/empty.txt', path.join(work, 'empty-back.txt'));
  assert.equal(fs.statSync(path.join(work, 'empty-back.txt')).size, 0);
  assert.match((await ok('ls', '~/shop')).stdout, /big\.bin {2}9\.0 MB/);
  const shot = path.join(work, 'shot.png');
  assert.equal((await ok('screenshot', shot)).stdout.trim(), shot);
  assert.equal(fs.readFileSync(shot).subarray(1, 4).toString(), 'PNG');
  // Links lead nowhere they did not pick.
  fs.symlinkSync('/etc', path.join(mac.home, 'shop', 'out'));
  assert.equal((await cli('cat', '~/shop/out/hosts')).code, 1);
});

// Every number once, in order: nothing lost, nothing twice.
const counted = (text, tag) => [...text.matchAll(new RegExp(`${tag}-(\\d+);`, 'g'))].map((m) => Number(m[1]));
const inOrder = (list, n) => { assert.equal(list.length, n); list.forEach((v, i) => assert.equal(v, i + 1)); };

test('waiting for a text waits for the program to print it, not for the command to be typed', async () => {
  const at = Date.now();
  const r = await ok('terminal', 'open', 'waits', '--cwd', '~/shop', '--run', 'sleep 2; echo ready on 3000; sleep 100', '--wait', '30', '--until', 'ready on');
  assert.match(r.stdout, /^ready on 3000$/m);
  assert.ok(Date.now() - at >= 2000);
  await ok('terminal', 'close', 'waits');
});

test('a computer with nothing new to say still says what comes next', async () => {
  await ok('terminal', 'open', 'quiet', '--cwd', '~/shop');
  // The first half of a character alone is nothing to send yet.
  const half = await ok('terminal', 'send', 'quiet', "printf '\\xe2\\x9c'; sleep 0.5; printf '\\x93 wh''ole\\n'", '--wait', '10', '--until', 'whole');
  assert.match(half.stdout, /✓ whole/);
  // Connected again, with everything it printed here already.
  await ok('terminal', 'read', 'quiet', '--wait', '5', '--until', 'done');
  mac.drop();
  await mac.connect();
  await wait(300);
  assert.match((await ok('terminal', 'send', 'quiet', 'echo "still-""here"', '--wait', '10', '--until', 'still-here')).stdout, /^still-here$/m);
  await ok('terminal', 'close', 'quiet');
});

test('output goes on where it stopped: over a lost connection, and a Beetle killed and started again', async () => {
  await ok('terminal', 'open', 'long', '--cwd', '~/shop');
  await ok('terminal', 'send', 'long', 'clear; for i in $(seq 1 400); do printf "li""ne-%d; ✓ é 漢\\n" $i; sleep 0.01; done; echo all-done', '--wait', '0');
  await wait(600);
  mac.drop();
  await wait(700);
  await mac.connect();
  await wait(300);
  await host.stop('SIGKILL');
  await wait(500);
  await host.start();
  // The silicon typed something while the computer was finding its way back: it arrives, once.
  await ok('terminal', 'send', 'long', 'echo "typed-""after"', '--wait', '0');
  const r = await ok('terminal', 'read', 'long', '--all', '--wait', '40', '--until', 'typed-after');
  let text = r.stdout;
  for (let i = 0; i < 20 && !/typed-after/.test(text); i++) text += (await ok('terminal', 'read', 'long', '--wait', '5')).stdout;
  inOrder(counted(text, 'line'), 400);
  assert.equal(text.match(/^typed-after$/gm).length, 1);
  assert.ok(!text.includes('\uFFFD'), 'a character was cut in two');
  await ok('terminal', 'close', 'long');
});
