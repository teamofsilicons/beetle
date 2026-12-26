// beetle-interface phone: what a silicon runs to reach its carbon's phone. The commands are always
// there; without the Beetle app on the phone they say so, and how the carbon gets it.
// Run from the project folder: node --test test/
//
// Beetle is a stand-in on this machine that answers as server/phone.js does.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'beetle-interface', 'src', 'beetle-interface.js');
const TOKEN = `bif_${'a'.repeat(48)}`;
let installed = false;
let watching = true;      // whether the phone can watch places (Google Location Accuracy on)
const asked = [];
const widgetsKept = new Map();
const livesKept = new Map();
let iphone = false;      // whether they have an iPhone too
const beetle = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const url = new URL(req.url, 'http://beetle.test');
  const body = raw ? JSON.parse(raw) : null;
  asked.push({ method: req.method, path: url.pathname + url.search, body });
  const send = (status, answer) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(answer)); };
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: { code: 'unauthenticated', message: 'No.' } });
  const p = url.pathname.replace('/api/interface/v1', '');
  if (p === '/phone' && req.method === 'GET') {
    return send(200, installed
      ? { carbon: 'c:ana', installed: true, allowed: true, push: true, install_url: 'http://beetle.test/android/Beetle.apk',
        devices: [{ id: 'abcd1234', name: 'Pixel 9', os: '16', notifications: 'on', location: 'always', places: watching, bluetooth: true, paired: ['Honda HR-V'], wifi: true, network: 'Home 5G', seen_at: new Date().toISOString() },
          ...(iphone ? [{ id: 'ef015678', name: 'Ana’s iPhone', kind: 'iPhone', platform: 'ios', os: '26.1', notifications: 'on', location: 'always', places: true, bluetooth: false, paired: [], wifi: true, network: null, live_activities: true, seen_at: new Date().toISOString() }] : [])],
        lives: [...livesKept.values()], install: { android: 'http://beetle.test/android/Beetle.apk', ios: iphone ? 'https://testflight.apple.com/join/beetle' : null },
        access: { notify: { state: 'allowed', on_phone: true }, location: { state: 'allowed', on_phone: true }, bluetooth: { state: 'allowed', on_phone: false }, wifi: { state: 'ask', on_phone: true }, triggers: { state: 'waiting', on_phone: null }, widgets: { state: 'blocked', on_phone: null } },
        places: [{ name: 'office' }], rules: [{ id: 'r_1', when: { kind: 'place', place: 'office', event: 'enter' }, notify: { title: 'Meeting at 12' }, ting: true, once: true, label: '' }],
        where: { inside: ['office'], last: { place: 'office', event: 'enter', at: new Date().toISOString() }, location: null } }
      : { carbon: 'c:ana', installed: false, allowed: true, push: false, devices: [], places: [], rules: [], where: null, install_url: 'http://beetle.test/android/Beetle.apk' });
  }
  if (!installed) return send(409, { error: { code: 'no_phone_app', message: 'c:ana doesn’t have Beetle on a phone yet, so you can’t reach their phone.', hint: 'Ask them to install the Android app (http://beetle.test/android/Beetle.apk) and sign in.' } });
  if (p === '/phone/requests') return send(200, { ok: true, request: 'x_1', asked: body.caps, allowed: [], blocked: [], on_phone: [], note: 'They see your request on their phone (now) and in Beetle on the web. Their answer comes to you as a [Beetle phone] message.' });
  if (p === '/phone/widgets/bus/offer') return send(200, { ok: true, placed: false, delivered: 'now', note: 'Their phone offers to put it on the home screen. You hear when they do, as a [Beetle phone] message.' });
  if (p === '/phone/notify') return send(200, { ok: true, id: 'n_1', delivered: 'now' });
  if (p === '/phone/ask') return send(200, { ok: true, id: 'q_1', delivered: 'now', note: 'Their answer comes to you as a [Beetle phone] message.' });
  if (p === '/phone/photo') return send(200, { ok: true, id: 'p_1', delivered: 'when their phone next checks in', note: 'When they take it, it comes into your chat.' });
  if (p === '/phone/alarm') return send(200, { ok: true, id: 'a_1', delivered: 'now', alarm: body.timer ? { timer: 5400 } : { time: '06:30', days: body.days }, note: 'You hear when they set it.' });
  if (p === '/phone/events') {
    return send(200, { events: [
      { id: 'e1', kind: 'rule', at: '2026-12-08T09:00:00.000Z', rule: 'r_9', device: 'Honda HR-V', event: 'connect' },
      { id: 'e2', kind: 'answer', at: '2026-12-08T09:01:00.000Z', answer: 'q_1', choice: 'Yes' },
      { id: 'e3', kind: 'answer', at: '2026-12-08T09:02:00.000Z', answer: 'p_1', dismissed: true },
      { id: 'e4', kind: 'widget', at: '2026-12-08T09:03:00.000Z', widget: 'bus', button: 'leaving-now' },
      { id: 'e5', kind: 'widget', at: '2026-12-08T09:04:00.000Z', widget: 'groceries', row: 'milk', checked: true },
    ] });
  }
  if (p === '/phone/live' && req.method === 'GET') return send(200, { lives: [...livesKept.values()], limit: 2, iphone });
  if (p.startsWith('/phone/live/')) {
    const lid = decodeURIComponent(p.slice('/phone/live/'.length));
    if (!iphone) return send(409, { error: { code: 'no_iphone', message: 'c:ana has Beetle on an Android phone, and a Live Activity is something only an iPhone or iPad has.', hint: 'A widget does much the same on its home screen.' } });
    const had = livesKept.get(lid);
    if (req.method === 'DELETE') return livesKept.delete(lid) ? send(200, { ok: true, note: body.keep === '0' ? 'Ended, and gone from their lock screen.' : 'Ended. Its last words stay on their lock screen for 5 min.' }) : send(404, { error: { code: 'not_found', message: `You have no Live Activity called “${lid}” on their lock screen.` } });
    const { alert, ...desc } = body;
    const live = { id: lid, tone: 'blue', ...desc, showing: had ? 1 : 0, ends_at: '2026-12-08T17:00:00.000Z', updated_at: '2026-12-08T09:00:00.000Z' };
    livesKept.set(lid, live);
    return send(200, { ok: true, live, new: !had, delivered: 'now', note: had ? 'It changes on their lock screen now.' : 'It comes up on their iPhone’s lock screen now.' });
  }
  if (p === '/phone/widgets' && req.method === 'GET') return send(200, { widgets: [...widgetsKept.values()], limit: 10 });
  if (p.startsWith('/phone/widgets/')) {
    const wid = decodeURIComponent(p.slice('/phone/widgets/'.length));
    const had = widgetsKept.get(wid);
    if (req.method === 'GET') return had ? send(200, { widget: had }) : send(404, { error: { code: 'not_found', message: `You have no widget called “${wid}”.` } });
    if (req.method === 'DELETE') return widgetsKept.delete(wid) ? send(200, { ok: true }) : send(404, { error: { code: 'not_found', message: `You have no widget called “${wid}”.` } });
    if (!body.title) return send(400, { error: { code: 'bad_request', message: 'A widget needs a title.' } });
    const { quiet, ...desc } = body;
    const widget = { id: wid, tone: 'blue', ...desc, rows: desc.rows || [], buttons: desc.buttons || [], placed: false, updated_at: '2026-12-08T09:00:00.000Z' };
    widgetsKept.set(wid, widget);
    return send(200, { ok: true, widget, new: !had, offered: !had && !quiet, delivered: 'now',
      note: had ? 'It isn’t on their home screen yet: they can add it from Beetle on their phone (Settings, Around the phone).' : 'Their phone offers to put it on the home screen now. You hear when they do.' });
  }
  if (p === '/phone/rules' && req.method === 'POST') return send(200, { ok: true, rule: { id: 'r_5f0c2a9e11', ...body, when: body.when.at ? { kind: 'time', at: '2026-12-08T12:00:00.000Z', tz: 'Asia/Kolkata' } : body.when }, warning: 'c:ana has Beetle’s notifications off, so the notification may not show.' });
  if (p === '/phone/where') return send(200, { inside: ['office'], last: null, location: { lat: 12.97161, lng: 77.59461, accuracy: 18, at: new Date().toISOString() }, fresh: true });
  if (p.startsWith('/phone/places/')) return send(200, { ok: true, place: { name: 'gym', radius: body?.radius || 150 } });
  return send(404, { error: { code: 'not_found', message: 'No such endpoint.' } });
});

let home = '';
before(async () => {
  await new Promise((done) => { beetle.listen(0, '127.0.0.1', done); });
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-cli-phone-test-'));
  fs.mkdirSync(path.join(home, '.beetle'));
  fs.writeFileSync(path.join(home, '.beetle', 'interface.json'), JSON.stringify({ token: TOKEN, url: `http://127.0.0.1:${beetle.address().port}`, silicon: 'si:scout', carbon: 'c:ana' }));
});
after(() => {
  beetle.close();
  fs.rmSync(home, { recursive: true, force: true });
});

const run = (...args) => runWith({}, ...args);
const runWith = (more, ...args) => new Promise((resolve) => {
  execFile(process.execPath, [CLI, ...args], { cwd: home, env: { ...process.env, SILICON_HOME: '', BEETLE_INTERFACE_LOGIN: '', ...more } }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
});

test('another address for Beetle: the flag, then the environment, then the login', async () => {
  const here = `http://127.0.0.1:${beetle.address().port}`;
  const nobody = 'http://127.0.0.1:9';
  assert.match((await runWith({ SILICON_BEETLE_BACKEND_URL: nobody }, 'phone')).stderr, /Can't reach Beetle at http:\/\/127\.0\.0\.1:9\./);
  assert.equal((await runWith({ SILICON_BEETLE_BACKEND_URL: nobody }, 'phone', '--beetle-backend-url', `${here}/`)).code, 0);
  assert.match((await run('login', 'status', `--beetle-backend-url=https://backend.beetle.example.com`)).stdout, /on https:\/\/backend\.beetle\.example\.com/);
  for (const bad of ['http://beetle.example.com', 'beetle', 'https://beetle.example.com/x']) assert.match((await run('phone', '--beetle-backend-url', bad)).stderr, /is not an address of a Beetle/);
});

test('without the app: it says so, with the link to give the carbon', async () => {
  installed = false;
  const s = await run('phone');
  assert.equal(s.code, 0);
  assert.match(s.stdout, /c:ana doesn’t have Beetle on a phone yet/);
  assert.match(s.stdout, /http:\/\/beetle\.test\/android\/Beetle\.apk/);
  const n = await run('phone', 'notify', 'Hello');
  assert.equal(n.code, 1);
  assert.match(n.stderr, /doesn’t have Beetle on a phone yet/);
  assert.match(n.stderr, /install the Android app/);
});

test('with the app: status, notify, where, places and rules', async () => {
  installed = true;
  const s = await run('phone');
  assert.equal(s.code, 0);
  assert.match(s.stdout, /c:ana has Beetle on a phone:/);
  assert.match(s.stdout, /Pixel 9 \(Android 16\), seen just now\. Notifications on; location all the time; Bluetooth on \(paired: Honda HR-V\); Wi-Fi on \(on “Home 5G”\)\./);
  assert.match(s.stdout, /Where: At office\./);
  // What it may use, part by part, with what to do about the rest.
  assert.match(s.stdout, /Notifications +allowed\n/);
  assert.match(s.stdout, /Bluetooth +allowed, but off in the phone’s own settings \(beetle-interface phone request bluetooth/);
  assert.match(s.stdout, /Wi-Fi +not yet: beetle-interface phone request wifi --why/);
  assert.match(s.stdout, /Triggers +asked; they have not answered yet/);
  assert.match(s.stdout, /Widgets +they said no/);
  const a = await run('phone', 'access');
  assert.match(a.stdout, /^What you may use of c:ana’s phone:\n +Notifications +allowed\n/);
  assert.deepEqual(Object.keys(JSON.parse((await run('phone', 'access', '--json')).stdout).access), ['notify', 'location', 'bluetooth', 'wifi', 'triggers', 'widgets']);
  const q = await run('phone', 'request', 'wifi', 'triggers', '--why', 'To know when you are home');
  assert.deepEqual(asked.at(-1), { method: 'POST', path: '/api/interface/v1/phone/requests', body: { caps: ['wifi', 'triggers'], why: 'To know when you are home' } });
  assert.match(q.stdout, /Their answer comes to you as a \[Beetle phone\] message/);
  assert.match((await run('phone', 'request')).stderr, /Ask for what\?/);
  await run('phone', 'rules', 'add', '--wifi', 'Home', '--disconnect', '--label', 'left home');
  assert.deepEqual(asked.at(-1).body.when, { kind: 'wifi', network: 'Home', event: 'disconnect' });
  assert.match(s.stdout, /r_1 +when they reach office; shows "Meeting at 12", tells you, once/);
  watching = false;
  assert.match((await run('phone')).stdout, /location all the time, but it can’t watch places \(Google Location Accuracy is off\); Bluetooth/);
  watching = true;

  asked.length = 0;
  const n = await run('phone', 'notify', 'Meeting', 'moved', '--text', 'To 12:30', '--link', 'https://example.com');
  assert.equal(n.code, 0);
  assert.equal(n.stdout.trim(), 'Sent to their phone.');
  assert.deepEqual(asked[0].body, { title: 'Meeting moved', text: 'To 12:30', link: 'https://example.com' });

  const w = await run('phone', 'where', '--fresh');
  assert.equal(asked.at(-1).path, '/api/interface/v1/phone/where?fresh=1');
  assert.match(w.stdout, /At office\. Last fix 12\.97161, 77\.59461 \(within 18 m\)/);

  await run('phone', 'places', 'set', 'gym', '--lat', '12.98', '--lng', '77.6', '--radius', '120');
  assert.deepEqual(asked.at(-1), { method: 'PUT', path: '/api/interface/v1/phone/places/gym', body: { lat: 12.98, lng: 77.6, radius: 120 } });
  const missing = await run('phone', 'places', 'set', 'gym');
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /Give --lat and --lng, or --here/);

  const r = await run('phone', 'rules', 'add', '--place', 'office', '--leave', '--title', 'Lock up', '--once');
  assert.equal(r.code, 0);
  assert.deepEqual(asked.at(-1).body, { when: { kind: 'place', place: 'office', event: 'exit' }, label: '', notify: { title: 'Lock up', text: '' }, ting: true, once: true });
  assert.match(r.stdout, /^Rule r_5f0c2a9e11 set: when they leave office; shows "Lock up", tells you, once/);
  assert.match(r.stderr, /^Note: c:ana has Beetle’s notifications off/);

  await run('phone', 'rules', 'add', '--daily', '08:30', '--days', 'mon,fri', '--text', 'Standup', '--silent');
  assert.deepEqual(asked.at(-1).body, { when: { kind: 'time', time: '08:30', days: ['mon', 'fri'] }, label: '', notify: { title: '', text: 'Standup' }, ting: false, once: false });
  const later = await run('phone', 'rules', 'add', '--at', '+30m', '--title', 'Stretch');
  assert.deepEqual(asked.at(-1).body.when, { kind: 'time', at: '+30m' });
  assert.match(later.stdout, /^Rule r_5f0c2a9e11 set: at Tue 8 Dec, 17:30 \(Asia\/Kolkata\); shows "Stretch", tells you/);   // as their clock says it
  const none = await run('phone', 'rules', 'add', '--title', 'x');
  assert.equal(none.code, 1);
  assert.match(none.stderr, /When should it fire\?/);
  const bt = await run('phone', 'rules', 'add', '--bluetooth', 'Honda', '--disconnect', '--title', 'Lock the car?');
  assert.deepEqual(asked.at(-1).body.when, { kind: 'bluetooth', device: 'Honda', event: 'disconnect' });
  assert.match(bt.stdout, /^Rule r_5f0c2a9e11 set: when their phone disconnects from Honda; shows "Lock the car\?", tells you/);
  const wrong = await run('phone', 'dance');
  assert.equal(wrong.code, 1);
  assert.match(wrong.stderr, /no "phone dance" command/);
});

test('questions, photos, alarms and timers: put on their phone for a tap', async () => {
  installed = true;
  const q = await run('phone', 'ask', 'Book', 'the', '7pm', 'table?', '--text', 'At Toit');
  assert.equal(q.code, 0);
  assert.deepEqual(asked.at(-1), { method: 'POST', path: '/api/interface/v1/phone/ask', body: { question: 'Book the 7pm table?', options: [], text: 'At Toit' } });
  assert.equal(q.stdout.trim(), 'Asked on their phone. Their answer comes to you as a [Beetle phone] message.');
  await run('phone', 'ask', 'Which flight?', '--options', '6:10 IndiGo, 9:40 Vistara ,Neither');
  assert.deepEqual(asked.at(-1).body.options, ['6:10 IndiGo', '9:40 Vistara', 'Neither']);
  await run('phone', 'ask', 'Table?', '--options', 'Yes, book it|No');                   // | when an answer has a comma
  assert.deepEqual(asked.at(-1).body.options, ['Yes, book it', 'No']);
  assert.match((await run('phone', 'ask')).stderr, /What is the question\?/);

  const p = await run('phone', 'photo', 'the', 'router’s', 'label');
  assert.deepEqual(asked.at(-1).body, { prompt: 'the router’s label' });
  assert.equal(p.stdout.trim(), 'Asked for it; it shows when their phone next checks in. When they take it, it comes into your chat.');
  assert.equal((await run('phone', 'photo')).code, 1);

  const a = await run('phone', 'alarm', '06:30', '--days', 'mon,fri', '--label', 'Flight');
  assert.deepEqual(asked.at(-1).body, { time: '06:30', days: ['mon', 'fri'], label: 'Flight' });
  assert.equal(a.stdout.trim(), 'Offered an alarm at 06:30 on mon, fri on their phone. You hear when they set it.');
  const t = await run('phone', 'timer', '1h30m', '--label', 'Bread');
  assert.deepEqual(asked.at(-1).body, { timer: '1h30m', label: 'Bread' });
  assert.match(t.stdout, /^Offered a 1 h 30 min timer on their phone\./);
  assert.match((await run('phone', 'timer')).stderr, /How long\?/);
  assert.match((await run('phone', 'alarm')).stderr, /At what time\?/);

  const ev = await run('phone', 'events');
  assert.deepEqual(ev.stdout.trim().split('\n'), [
    '2026-12-08T09:00:00.000Z  rule r_9 fired (connected to Honda HR-V)',
    '2026-12-08T09:01:00.000Z  q_1 answered: Yes',
    '2026-12-08T09:02:00.000Z  p_1 swiped away',
    '2026-12-08T09:03:00.000Z  widget bus: tapped leaving-now',
    '2026-12-08T09:04:00.000Z  widget groceries: ticked milk',
  ]);
});

test('widgets: made from flags or a JSON file, listed, shown and removed', async () => {
  installed = true;
  widgetsKept.clear();
  assert.match((await run('phone', 'widgets')).stdout, /^You have no widgets on their phone\. Make one:/);

  const g = await run('phone', 'widget', 'set', 'groceries', '--title', 'Groceries', '--icon', 'shopping-cart', '--tone', 'green',
    '--check', 'Milk', '--done', 'Eggs', '--row', 'Bread | brown', '--button', 'All done', '--button', 'Add more');
  assert.equal(g.code, 0);
  assert.deepEqual(asked.at(-1), { method: 'PUT', path: '/api/interface/v1/phone/widgets/groceries', body: {
    title: 'Groceries', icon: 'shopping-cart', tone: 'green',
    rows: [{ text: 'Milk', check: false }, { text: 'Eggs', check: true }, 'Bread | brown'], buttons: ['All done', 'Add more'] } });
  assert.equal(g.stdout.trim(), 'Made your widget “Groceries”. Their phone offers to put it on the home screen now. You hear when they do.');

  await run('phone', 'widget', 'set', 'bus', '--title', 'Bus 42', '--value', '7 min', '--label', 'next bus', '--progress', '60%', '--quiet');
  assert.deepEqual(asked.at(-1).body, { title: 'Bus 42', value: '7 min', label: 'next bus', progress: '60%', rows: [], buttons: [], quiet: true });
  const again = await run('phone', 'widget', 'set', 'bus', '--title', 'Bus 42', '--value', '4 min', '--label', 'next bus');
  assert.match(again.stdout, /^Changed your widget “Bus 42”\. It isn’t on their home screen yet/);

  fs.writeFileSync(path.join(home, 'trip.json'), JSON.stringify({ title: 'Trip to Goa', countdown: '2026-12-24 18:00', rows: [{ text: 'Pack', check: false }] }));
  const t = await run('phone', 'widget', 'set', 'trip', 'trip.json');
  assert.deepEqual(asked.at(-1).body, { title: 'Trip to Goa', countdown: '2026-12-24 18:00', rows: [{ text: 'Pack', check: false }] });
  assert.match(t.stdout, /^Made your widget “Trip to Goa”\./);
  fs.writeFileSync(path.join(home, 'bad.json'), '{ title: ');
  const badJson = await run('phone', 'widget', 'set', 'oops', 'bad.json');
  assert.equal(badJson.code, 1);
  assert.match(badJson.stderr, /That isn't JSON/);

  const list = (await run('phone', 'widgets')).stdout.trim().split('\n');
  assert.equal(list.length, 4);
  assert.match(list[3], /^Spots: none\./);
  assert.match(list[0], /^groceries +“Groceries”: 3 rows; not on their home screen; changed 2026-12-08T09:00:00\.000Z$/);
  assert.match(list[1], /^bus +“Bus 42”: shows 4 min next bus; not on their home screen;/);
  assert.match(list[2], /^trip +“Trip to Goa”: counts down to 2026-12-24 18:00;/);
  assert.equal(JSON.parse((await run('phone', 'widget', 'show', 'bus')).stdout).value, '4 min');

  const rm = await run('phone', 'widget', 'rm', 'bus');
  assert.equal(rm.stdout.trim(), 'Widget bus removed from their phone.');
  assert.deepEqual(asked.at(-1), { method: 'DELETE', path: '/api/interface/v1/phone/widgets/bus', body: null });
  const gone = await run('phone', 'widget', 'show', 'bus');
  assert.equal(gone.code, 1);
  assert.match(gone.stderr, /You have no widget called “bus”/);

  assert.match((await run('phone', 'widget', 'offer', 'bus')).stdout, /offers to put it on the home screen/);
  assert.match((await run('phone', 'widget')).stderr, /Say set, show, spots, place, offer or rm/);
  assert.match((await run('phone', 'widget', 'set')).stderr, /Which widget\?/);
  assert.match((await run('phone', 'widget', 'set', 'x', '--value', '3')).stderr, /A widget needs a title/);
  assert.match((await run('phone', 'widget', 'paint', 'x')).stderr, /Say set, show, spots, place, offer or rm/);
});

test('a Live Activity: only where there is an iPhone; started, changed, listed and ended', async () => {
  installed = true;
  iphone = false;
  const none = await run('phone', 'live');
  assert.match(none.stdout, /Their phone is an Android phone: a Live Activity is something only an iPhone or iPad has\. A widget does much the same/);
  const no = await run('phone', 'live', 'set', 'cab', '--title', 'Cab');
  assert.equal(no.code, 1);
  assert.match(no.stderr, /only an iPhone or iPad has/);

  iphone = true;
  const s = await run('phone');
  assert.match(s.stdout, /c:ana has Beetle on 2 phones:/);
  assert.match(s.stdout, /Ana’s iPhone \(iPhone, iOS 26\.1\), seen just now\. Notifications on; location all the time; Bluetooth only audio devices, and only while Beetle is awake \(iOS shows an app no more\); Wi-Fi on, looked at when Beetle wakes; Live Activities on\./);
  assert.match(s.stdout, /Pixel 9 \(Android 16\)/);

  assert.match((await run('phone', 'live', 'set', 'cab')).stderr, /needs a title/);
  asked.length = 0;
  const made = await run('phone', 'live', 'set', 'cab', '--title', 'Cab to the airport', '--icon', 'taxi', '--tone', 'amber', '--value', '4 min', '--label', 'away', '--progress', '0.6');
  assert.equal(made.code, 0, made.stderr);
  assert.match(made.stdout, /^Started your Live Activity “Cab to the airport”\. It comes up on their iPhone’s lock screen now\./);
  assert.deepEqual(asked.at(-1), { method: 'PUT', path: '/api/interface/v1/phone/live/cab', body: { title: 'Cab to the airport', icon: 'taxi', tone: 'amber', value: '4 min', label: 'away', progress: '0.6' } });
  const changed = await run('phone', 'live', 'set', 'cab', '--title', 'Cab to the airport', '--value', 'Here', '--alert', 'Your cab is outside');
  assert.match(changed.stdout, /^Changed your Live Activity/);
  assert.equal(asked.at(-1).body.alert, 'Your cab is outside');
  const list = await run('phone', 'live');
  assert.match(list.stdout, /^cab +“Cab to the airport”: shows Here; up on their lock screen; ends by itself 2026-12-08T17:00:00\.000Z/);
  assert.match((await run('phone')).stdout, /Your Live Activities on their lock screen:\n  cab /);
  const ended = await run('phone', 'live', 'end', 'cab', '--value', 'Picked up', '--keep', '0');
  assert.equal(ended.code, 0, ended.stderr);
  assert.match(ended.stdout, /Ended, and gone from their lock screen\./);
  assert.deepEqual(asked.at(-1), { method: 'DELETE', path: '/api/interface/v1/phone/live/cab', body: { value: 'Picked up', keep: '0' } });
  assert.equal((await run('phone', 'live', 'end', 'cab')).code, 1);
  // Without the app, the links for both kinds of phone once the iPhone app has one.
  installed = false;
  assert.match((await run('phone', 'access')).stdout, /\(Android\)$/m);
  iphone = false;
});

test('phone discovery and actions keep the chosen account and device', async () => {
  installed = true;
  const devices = await run('phone', 'devices', '--carbon', 'c:ana');
  assert.match(devices.stdout, /abcd1234  Pixel 9/);
  assert.equal(asked.at(-1).path, '/api/interface/v1/phone?carbon=c%3Aana');
  const flags = ['--carbon', 'c:ana', '--device', 'abcd1234'];
  await run('phone', 'request', 'wifi', 'triggers', ...flags);
  assert.equal(asked.at(-1).path, '/api/interface/v1/phone/requests?carbon=c%3Aana&device=abcd1234');
  await run('phone', 'where', '--fresh', ...flags);
  assert.equal(asked.at(-1).path, '/api/interface/v1/phone/where?fresh=1&carbon=c%3Aana&device=abcd1234');
  assert.equal((await run('phone', 'request', 'wifi', '--device')).code, 1);
});
