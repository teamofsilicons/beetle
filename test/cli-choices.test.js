// What a silicon types where the carbon chose Always allow, Ask each time or Deny, or nothing yet: through the
// real command and a whole Beetle, with a phone played by this file and the computer of standins/computer.js.
// Run from the project folder: node --test test/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHost } from './standins/host.js';
import { createComputer } from './standins/computer.js';

const PHONE = 'phone-0000-1111-2222';
let host;
let mac;
let target;
let stop = false;
let answer = 'once';                       // what is tapped on the phone; null: nothing
const asked = [];
const tapped = [];
const api = async (method, route, body) => {
  const res = await fetch(`${host.url}${route}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  return data;
};
const cli = (...args) => host.cli('scout', args);
const ok = async (...args) => { const r = await cli(...args); assert.equal(r.code, 0, `${args.join(' ')}\n${r.stdout}\n${r.stderr}`); return r.stdout.trimEnd(); };
const choose = (choices) => api('PUT', '/api/phone/access/silicons/scout', { from: PHONE, target, choices });

before(async () => {
  host = await createHost({ silicons: ['scout'] });
  const got = await api('PUT', `/api/phone/devices/${PHONE}`, { name: 'iPhone 17', platform: 'ios', os: '27', app: '2.0', tz: 'Asia/Kolkata', can: { choices: true, notify: true, location: 'always', calendar: true, contacts: true } });
  target = got.devices.find((d) => d.this).id;
  mac = await createComputer({ url: host.url, parts: { terminal: true, files: true, screen: true, choices: true }, ask: async (x) => { tapped.push(x); return true; } });
  (async () => {
    const seen = new Set();
    while (!stop) {
      const { items } = await api('GET', `/api/phone/inbox?device=${PHONE}&after=0`).catch(() => ({ items: [] }));
      for (const i of items) {
        if (seen.has(i.id) || (i.kind === 'permit' && !answer)) continue;
        seen.add(i.id);
        if (i.kind === 'permit') { asked.push(i); await api('POST', `/api/phone/permits/${i.id}`, { answer, from: PHONE }); }
        if (i.kind === 'action') await api('POST', `/api/phone/devices/${PHONE}/actions/${i.id}`, { state: 'done', result: { events: [] } });
      }
      await new Promise((r) => { setTimeout(r, 60); });
    }
  })().catch(() => {});
});
after(async () => { stop = true; await mac?.close(); await host?.close(); if (mac) fs.rmSync(mac.home, { recursive: true, force: true }); });

test('nothing chosen: it just uses it, and the phone asks', async () => {
  assert.match(await ok('phone', 'access'), /Calendar +not chosen yet: just use it, and they are asked/);
  assert.equal(await ok('phone', 'calendar', '--days', '2', '--why', 'to plan your day'), 'Nothing in their calendar then.');
  assert.deepEqual([asked.length, asked[0].title, asked[0].text], [1, 'Scout would like to use your calendar', 'Look at your calendar.\ndays: 2\nWhy: to plan your day']);
  await ok('phone', 'where', '--why', 'to find a café');
  assert.match(asked.at(-1).text, /^Where you were last\.\nWhy: to find a café$/);
  await ok('phone', 'notify', 'Tea', '--text', 'Ready', '--why', 'you asked');
  assert.match(asked.at(-1).text, /^Show you this:\nTea\nReady\nWhy: you asked$/);
});

test('each choice in words, and what to do about it', async () => {
  await choose({ calendar: 'always', location: 'ask', contacts: 'deny' });
  const list = await ok('phone', 'access', '--device', target);
  assert.match(list, /Calendar +Always allow\n/);
  assert.match(list, /Location +Ask each time: they are asked as you use it/);
  assert.match(list, /Contacts +Deny \(only they can change that\)/);
  assert.doesNotMatch(await ok('phone', '--device', target), /Where:|Places:/);
  assert.match((await cli('phone', 'contacts', '--device', target)).stderr, /turned off Contacts[^]*Only they can turn it on again/);
  answer = 'no';
  assert.match((await cli('phone', 'where', '--device', target)).stderr, /c:dev said no to this\.\n/);
  answer = null;
  const late = await cli('phone', 'where', '--wait', '1', '--device', target);
  assert.match(late.stderr, /They have not answered yet\.\n {2}Their answer comes to you as a \[Beetle phone\] message\. After a yes, do the very same again within ten minutes\./);
  assert.equal(late.code, 1);
  answer = 'once';
  assert.match(await ok('phone', 'where', '--device', target), /At none|doesn’t know/);
});

test('a computer: the first use is asked there, and it is the choice from then on', async () => {
  assert.match(await ok('computer'), /Terminal +not chosen yet: just use it, and they are asked/);
  assert.equal(await ok('computer', 'run', 'echo hello', '--why', 'to say hello'), 'hello');
  assert.deepEqual([tapped.length, tapped[0].choice, tapped[0].needs, tapped[0].why], [1, null, 'ask', 'to say hello']);
  await api('PUT', '/api/phone/access/silicons/scout', { from: mac.device, target: mac.ref, choices: { terminal: 'always', files: 'ask', screen: 'deny' } });
  assert.equal(await ok('computer', 'run', 'echo again'), 'again');
  assert.equal(tapped.length, 1);
  const list = await ok('computer');
  assert.match(list, /Terminal +Always allow\n/);
  assert.match(list, /Files +Ask each time: they are asked as you use it\n/);
  assert.match(list, /Screen +Deny \(only they can change that\)/);
});

test('the help says that the first use needs no request', async () => {
  assert.match(await ok('--help'), /just use what\n +you need, with --why; the first time, and each time where they chose that, the phone asks them/);
});
