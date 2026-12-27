// Twenty terminals printing at once on a stand-in Mac (standins/computer.js): all of it arrives, whole and in
// order, nothing is refused, and Beetle's memory stays where it was. And a computer, or a Beetle, that is
// cut off in the middle leaves no process behind.
// Run from the project folder: node --test test/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createComputer } from './standins/computer.js';
import { createHost } from './standins/host.js';

const standins = path.join(path.dirname(fileURLToPath(import.meta.url)), 'standins');
let host;
let mac;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const api = async (method, route, body) => { const res = await fetch(`${host.url}/api/interface/v1/computer${route}`, { method, headers: { Authorization: `Bearer ${host.token('scout')}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); assert.equal(res.status, 200, await res.clone().text()); return res.json(); };

before(async () => {
  host = await createHost({ silicons: ['scout'] });
  mac = await createComputer({ url: host.url });
  await mac.allow('scout', { terminal: 'always' });
});
after(async () => {
  await mac?.close();
  await host?.close();
  if (mac) fs.rmSync(mac.home, { recursive: true, force: true });
});

// Every number once, in order: nothing lost, nothing twice.
const counted = (text, tag) => [...text.matchAll(new RegExp(`${tag}-(\\d+);`, 'g'))].map((m) => Number(m[1]));

const LINES = 30000;
test('twenty terminals printing at once: all of it arrives, and Beetle’s memory stays where it was', async () => {
  const rss = () => Number(execFileSync('ps', ['-o', 'rss=', '-p', String(host.pid)]).toString()) / 1024;
  const n = 20;
  const terminals = await Promise.all(Array.from({ length: n }, (_, i) => api('POST', '/terminals', { name: `t${i}`, cwd: '~' })));
  assert.ok(terminals.every((t) => t.state === 'open'));
  // Someone watches one of them, on a phone that takes nothing in.
  const slow = await fetch(`${host.url}/api/computers/terminals/${terminals[0].id}/stream`);
  const first = rss();
  const started = Date.now();
  // Each prints about 3 MB, half as much again as is kept.
  await Promise.all(terminals.map((t, i) => api('POST', `/terminals/${t.id}/input`, { text: `awk 'BEGIN { for (i = 1; i <= ${LINES}; i++) printf "n${i}-%d; %s\\n", i, "${'x'.repeat(90)}" }'; echo "over""${i}"`, keys: 'enter' })));
  let peak = first;
  const look = setInterval(() => { peak = Math.max(peak, rss()); }, 500);
  const ends = await Promise.all(terminals.map(async (t, i) => { for (;;) { const r = await api('GET', `/terminals/${t.id}?wait=60&until=over${i}&since=0&max=1`); if (r.found || r.state === 'closed') return r; } }));
  clearInterval(look);
  const took = Date.now() - started;
  assert.ok(ends.every((r) => r.found));
  // What is kept is the last 2 MB, whole and in order, of every one of them.
  for (const [i, t] of terminals.entries()) {
    let from = 0;
    let text = '';
    let missed = 0;
    for (;;) { const r = await api('GET', `/terminals/${t.id}?since=${from}&max=1000000`); if (!from) missed = r.missed; text += r.output; from = r.seq; if (!r.more) break; }
    const list = counted(text, `n${i}`);
    assert.equal(list.at(-1), LINES);
    list.forEach((v, k) => { if (k) assert.equal(v, list[k - 1] + 1); });
    assert.ok(text.length >= 2 << 20 && text.length < 2.6 * (1 << 20) + 65536, `${text.length}`);
    assert.ok(missed > 1 << 19);
  }
  console.log(`      20 terminals, ${(n * LINES * 100 / 1e6).toFixed(0)} MB in ${(took / 1000).toFixed(1)} s; Beetle used ${first.toFixed(0)} MB before and ${peak.toFixed(0)} MB at most`);
  assert.ok(peak - first < 160, `it grew by ${(peak - first).toFixed(0)} MB`);
  await slow.body.cancel();
  assert.equal((await mac.api('POST', '/api/computers/stop', {})).stopped, n);
  // The computer says when each has ended; what it does not say in ten seconds is taken as ended.
  const left = async () => (await mac.api('GET', '/api/computers')).terminals.filter((t) => t.state === 'open');
  assert.ok((await left()).every((t) => t.stopping));
  for (let i = 0; i < 24 && (await left()).length; i++) await wait(500);
  assert.equal((await left()).length, 0);
});

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const gone = async (pids) => { for (let i = 0; i < 60 && pids.some(alive); i++) await wait(250); return pids.filter(alive); };
// The process that `command` started, by what it printed.
const pidIn = async (route) => { for (let i = 0; i < 60; i++) { const got = await api('GET', `${route}?since=0&wait=1`); const m = /pid (\d+)/.exec(got.output ?? got.result?.output); if (m) return Number(m[1]); } return assert.fail('it never began'); };

test('a computer that is killed leaves nothing of what it ran behind', async (t0) => {
  const child = spawn(process.execPath, [path.join(standins, 'computer.js'), '--url', host.url, '--name', 'Studio', '--allow', 'scout:always'], { stdio: ['ignore', 'pipe', 'inherit'] });
  t0.after(() => child.kill('SIGKILL'));
  const home = await new Promise((r) => { let s = ''; child.stdout.on('data', (d) => { s += d; const m = /A computer: (\S+), its home (.*)/.exec(s); if (m) r({ ref: m[1], dir: m[2] }); }); });
  const device = home.ref;
  const t = await api('POST', '/terminals', { device, name: 'left', cwd: '~' });
  // One in front of a terminal, one put aside by a shell that ended, one a command runs, one a command left.
  await api('POST', `/terminals/${t.id}/input`, { text: '(sleep 1000 & echo pi""d $! )', keys: 'enter' });
  const aside = await pidIn(`/terminals/${t.id}`);
  const job = await api('POST', '/jobs', { device, kind: 'run', args: { command: 'echo "pid $$"; sleep 1000', cwd: '~' }, background: true });
  const running = await pidIn(`/jobs/${job.id}`);
  const done = await api('POST', '/jobs', { device, kind: 'run', args: { command: 'sleep 1000 & echo "pid $!"', cwd: '~' }, wait: 20 });
  assert.equal(done.state, 'done', 'a command is over when it ends, whatever it left');
  assert.deepEqual(await gone([Number(/pid (\d+)/.exec(done.result.output)[1])]), []);
  assert.ok(alive(aside) && alive(running));
  child.kill('SIGKILL');
  assert.deepEqual(await gone([aside, running]), []);
  fs.rmSync(home.dir, { recursive: true, force: true });
});

test('a terminal that is gone the moment it is told to end takes nothing with it', async () => {
  const t = await api('POST', '/terminals', { device: mac.ref, name: 'gone', cwd: '~' });
  const { child, kill } = mac.running.get(t.id);
  const over = new Promise((r) => { child.on('close', r); });
  process.kill(child.pid, 'SIGKILL');
  // Waited for without a pause, so that nothing here has heard of it yet.
  for (;;) {
    try { if (execFileSync('ps', ['-o', 'stat=', '-p', String(child.pid)]).toString().trim().startsWith('Z')) break; }
    catch { break; }
  }
  kill();
  await over;
  for (let i = 0; i < 40 && (await api('GET', `/terminals/${t.id}`)).state === 'open'; i++) await wait(100);
  assert.equal((await api('GET', `/terminals/${t.id}`)).state, 'closed');
});

test('a test that is cut off leaves no Beetle behind', async (t0) => {
  const script = `import { createHost } from ${JSON.stringify(path.join(standins, 'host.js'))}; const h = await createHost(); console.log(JSON.stringify([h.pid, h.data])); setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  t0.after(() => child.kill('SIGKILL'));
  const [pid, dir] = await new Promise((r) => { child.stdout.on('data', (d) => r(JSON.parse(d))); });
  assert.ok(alive(pid));
  child.kill('SIGKILL');
  assert.deepEqual(await gone([pid]), []);
  fs.rmSync(dir, { recursive: true, force: true });
});
