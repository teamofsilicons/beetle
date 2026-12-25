// The newer half of beetle-interface phone, through the real command and a whole Beetle, with a phone played by
// this file: what a silicon types for the calendar, photos, the clipboard, signals, and rules that wait for
// several things at once.
// Run from the project folder: node --test test/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHost } from './standins/host.js';

const PHONE = 'phone-0000-1111-2222';
const PIXEL = `data:image/jpeg;base64,${Buffer.from('not really a picture').toString('base64')}`;
let host;
let stop = false;
const did = [];                          // what the phone was asked to do
const ANSWERS = {
  'calendar list': { result: { events: [{ id: 'E1', title: 'Dentist', start: '2026-12-26T04:30:00Z', end: '2026-12-26T05:00:00Z', location: 'MG Road' }] } },
  'calendar add': { result: { added: { id: 'E2', title: 'Lunch', start: '2026-12-27T07:30:00Z' } } },
  'health read': { result: { days: [{ day: '2026-12-25', steps: 8123 }] } },
  'photos get': { result: { id: 'P1', image: PIXEL } },
  'clipboard write': { state: 'waiting' },
  'device torch': { state: 'refused', error: 'This iPhone has no torch.' },
};
const api = async (method, route, body) => {
  const res = await fetch(`${host.url}${route}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  return data;
};
const cli = (...args) => host.cli('scout', ['phone', ...args]);
const ok = async (...args) => { const r = await cli(...args); assert.equal(r.code, 0, `${args.join(' ')}\n${r.stdout}\n${r.stderr}`); return r.stdout.trimEnd(); };

before(async () => {
  host = await createHost({ silicons: ['scout'] });
  await api('PUT', `/api/phone/devices/${PHONE}`, { name: 'iPhone 17', model: 'iPhone', platform: 'ios', os: '27', app: '1.1', tz: 'Asia/Kolkata', spots: [], apps_known: ['WhatsApp', 'Spotify'],
    can: { notify: true, location: 'always', apps: true, sensors: true, calendar: true, health: true, photos: true, clipboard: true, device: true }, signals: { battery: 0.63, charging: false, network: 'cellular', motion: 'walking', apps: ['Spotify'] } });
  (async () => {
    const seen = new Set();
    while (!stop) {
      const { items } = await api('GET', `/api/phone/inbox?device=${PHONE}&after=0`).catch(() => ({ items: [] }));
      for (const i of items) {
        if (i.kind !== 'action' || seen.has(i.id)) continue;
        seen.add(i.id);
        did.push([i.part, i.action, i.args, i.why]);
        await api('POST', `/api/phone/devices/${PHONE}/actions/${i.id}`, { state: 'done', ...ANSWERS[`${i.part} ${i.action}`] });
      }
      await new Promise((r) => { setTimeout(r, 60); });
    }
  })().catch(() => {});
});
after(async () => { stop = true; await host?.close(); });

test('it says which parts there are, and asks for them', async () => {
  const list = await ok('access');
  assert.match(list, /Calendar +not yet: beetle-interface phone request calendar --why "…"/);
  assert.doesNotMatch(list, /Terminal|Media/, 'only what this phone has');
  const no = await cli('calendar');
  assert.deepEqual([no.code, /hasn’t allowed you Calendar/.test(no.stderr)], [1, true]);
  await ok('request', 'calendar', 'health', 'photos', 'clipboard', 'device', 'apps', 'sensors', 'location', 'triggers', '--why', 'to plan your day');
  const { requests } = await api('GET', `/api/phone?device=${PHONE}`);
  await api('POST', `/api/phone/requests/${requests[0].id}`, { answer: 'allow', device: PHONE });
});

test('what they have, read and changed', async () => {
  assert.equal(await ok('calendar', '--days', '3', '--why', 'To plan tomorrow'), 'E1  Sat 26 Dec, 10:00 to 10:30  Dentist  (MG Road)');
  assert.deepEqual(did.at(-1), ['calendar', 'list', { days: 3 }, 'To plan tomorrow']);
  assert.match(await ok('calendar', 'add', 'Lunch', 'with', 'Bo', '--start', '2026-12-27 13:00', '--minutes', '45', '--location', 'Home'), /^Added: E2 {2}Sun 27 Dec, 13:00 {2}Lunch$/);
  assert.deepEqual(did.at(-1)[2], { title: 'Lunch with Bo', start: '2026-12-27 13:00', minutes: 45, location: 'Home' });
  assert.equal(await ok('health', 'steps', '--days', '1'), '2026-12-25  8123');
  assert.deepEqual(did.at(-1)[2], { what: 'steps', days: 1 });
  const file = path.join(host.data, 'one.jpg');
  assert.equal(await ok('photos', 'get', 'P1', file), file);
  assert.equal(fs.readFileSync(file, 'utf8'), 'not really a picture');
  const no = await cli('device', 'torch', 'on');
  assert.deepEqual([no.code, no.stderr], [1, 'beetle-interface: This iPhone has no torch.\n']);
  assert.match((await cli('calendar', 'add', 'Lunch')).stderr, /When does it start\?/);
});

test('what waits for their tap is said, and looked at later', async () => {
  const said = await ok('clipboard', 'write', 'WIFI-1234', '--wait', '1');
  assert.match(said, /waits for c:dev to open it on their iPhone\. You hear when it is done.*\(p_/);
  const id = /\((p_[0-9a-f]+)\)/.exec(said)[1];
  await api('POST', `/api/phone/devices/${PHONE}/actions/${id}`, { state: 'done', result: { copied: true } });
  assert.equal(await ok('action', id), 'copied: true');
  assert.match(await ok('events'), /clipboard write: done/);
});

test('what the device tells of itself', async () => {
  const said = await ok('signals');
  assert.match(said, /iPhone 17 \(iPhone\)\n {2}battery 63% · not charging · network cellular · motion walking\n {2}apps: Spotify/);
});

test('the owner’s two examples are one line each', async () => {
  assert.match(await ok('rules', 'add', '--near', 'flower shop', '--beside', 'river', '--between', '15:00-16:00', '--title', 'Buy flowers'),
    /^Rule r_\w+ set: near a flower shop that is next to a river, and between 15:00 and 16:00, at most every 180 min; shows "Buy flowers", tells you$/);
  assert.match(await ok('rules', 'add', '--near', 'flower shop', '--no-app', 'WhatsApp', '--text', 'Flowers near you'), /: near a flower shop, and WhatsApp not installed,/);
  const no = await cli('rules', 'add', '--near', 'flower shop', '--no-app', 'Blinkit', '--text', 'x');
  assert.equal(no.code, 1);
  assert.match(no.stderr, /iPhone 17 can’t keep that rule\. The condition “Blinkit not installed”: its system lets Beetle ask only about some apps/);
  assert.match(await ok('rules', 'add', '--any', '--battery-below', '20', '--signal', 'motion=driving', '--not-charging'), /: the battery below 20%, driving or not charging;/);
  assert.match(await ok('rules', 'add', '--when', '{"all":[{"kind":"charging"},{"not":{"kind":"between","from":"22:00","to":"07:00"}}]}'), /: charging, and not between 22:00 and 07:00;/);
  assert.match(await ok('rules', 'add', '--daily', '09:00', '--days', 'mon,tue'), /: at 09:00 on mon, tue \(Asia\/Kolkata\);/);     // as it always was
  const list = await ok('rules');
  assert.equal(list.split('\n').length, 5);
  assert.match((await cli('rules', 'add', '--beside', 'river', '--at', '+30m')).stderr, /--beside goes with --near/);
  assert.match((await cli('rules', 'add', '--between', 'tea')).stderr, /not a part of the day/);
});
