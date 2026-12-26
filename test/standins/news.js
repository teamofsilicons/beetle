// A Beetle with a silicon, a person's phone and a stand-in computer that runs real commands, for the tests of
// what news of them the silicon hears (news*.test.js). Its runner is the real one; the stand-in for its model
// writes down each thing it is asked (runner/beetle_runner.py, install_fake), which is what a model would have
// heard, also while there is no Beetle to see it.
//
//   const t = await create();
//   const happens = await t.kinds.question('word');   what the silicon did before; and then, the moment it happens:
//   await happens();  await t.once('word');           it is heard, one time, and nothing of it is still kept
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createComputer } from './computer.js';
import { createHost } from './host.js';
import { until, wait } from './interfaces.js';

export { until, wait };
export const PHONE = 'phone-0000-1111-2222';
// What to look for of each: “not now” says no word of its own, and a terminal's last lines may show what was typed.
export const says = (kind, word) => (kind === 'access' ? 'said “not now” to Contacts' : kind === 'terminal' ? `${word}?\n` : word);

export async function create() {
  const host = await createHost({ silicons: ['scout'], env: { BEETLE_ISOLATE: '0' } });
  let mac;
  let place;                                // the rule for getting home
  const call = async (method, url, body, headers) => { const r = await fetch(host.url + url, { method, headers: { 'Content-Type': 'application/json', ...(headers || { Origin: host.page }) }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, `${a[0]} ${a[1]}: ${JSON.stringify(r.body)}`); return r.body; };
  const scout = (method, route, body) => ok(method, `/api/interface/v1${route}`, body, { Authorization: `Bearer ${host.token('scout')}` });
  const act = (action) => ok('POST', '/api/silicons/scout/action', { action });
  const state = async () => (await ok('GET', '/api/silicons/scout')).status?.state;
  const running = async () => assert.ok(await until(async () => (await state()) === 'running', 40000), 'it is running');
  const heardFile = () => path.join(host.data, 'silicons', 'scout', '.silicon', 'heard.jsonl');
  const heldFile = () => path.join(host.data, 'records', 'silicons', 'scout', 'held.json');
  const held = () => { try { return JSON.parse(fs.readFileSync(heldFile(), 'utf8')).waiting; } catch { return []; } };
  // The messages from their devices that went into a conversation, oldest first.
  const heard = () => fs.readFileSync(heardFile(), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)[1]).filter((t) => t.startsWith('[Beetle phone]'));
  const all = () => heard().join('\n====\n');
  const times = (word) => all().split(word).length - 1;
  // Each is heard, in this order, and nothing more of it comes.
  async function once(...words) {
    assert.ok(await until(() => words.every((w) => times(w)), 30000), `wanted ${words.filter((w) => !times(w))} in:\n${all()}`);
    assert.ok(await until(() => !held().length, 20000), `still kept: ${JSON.stringify(held())}`);
    await wait(400);
    for (const w of words) assert.equal(times(w), 1, `${w} in:\n${all()}`);
    const at = words.map((w) => all().indexOf(w));
    assert.deepEqual(at, [...at].sort((a, b) => a - b), `in order:\n${all()}`);
  }

  // One of each kind of news: what the silicon did before, and, as what it gives back, the moment it happens.
  let n = 0;
  const kinds = {
    async question(word) {
      const { id } = await scout('POST', '/phone/ask', { question: 'Tea?', options: [word, 'No'] });
      return () => ok('POST', '/api/phone/events', { device: PHONE, events: [{ id: `a-${word}`, kind: 'answer', answer: id, choice: word, at: new Date().toISOString() }] });
    },
    async rule(word) {
      return () => ok('POST', '/api/phone/events', { device: PHONE, events: [{ id: `r-${word}`, kind: 'rule', rule: place, place: word, event: 'enter', at: new Date().toISOString() }] });
    },
    async access(word) {
      const { request } = await scout('POST', '/phone/requests', { caps: ['contacts'], why: word });
      return () => ok('POST', `/api/phone/requests/${request}`, { answer: 'later', device: PHONE });
    },
    async action(word) {
      const a = await scout('POST', '/phone/actions', { part: 'calendar', action: 'list', wait: 0 });
      return () => ok('POST', `/api/phone/devices/${PHONE}/actions/${a.id}`, { state: 'done', result: { events: [{ title: word }] } });
    },
    // A real command, and a real terminal whose program asks: each when the file it waits for is there.
    async command(word) {
      const file = path.join(mac.home, `go${n += 1}`);
      await scout('POST', '/computer/jobs', { kind: 'run', args: { command: `while [ ! -e "${file}" ]; do sleep 0.05; done; printf %s ${word.slice(0, 2)}; echo ${word.slice(2)}`, cwd: '~' }, wait: 0 });
      return async () => { fs.writeFileSync(file, ''); };
    },
    async terminal(word) {
      const file = path.join(mac.home, `go${n += 1}`);
      const t = await scout('POST', '/computer/terminals', { name: `asks${n}`, cwd: '~', wait: 5 });
      await scout('POST', `/computer/terminals/${t.id}/input`, { text: `bash -c 'while [ ! -e "${file}" ]; do sleep 0.05; done; read -p ${word}? x'`, keys: ['enter'], tell: true, wait: 0 });
      return async () => { fs.writeFileSync(file, ''); };
    },
  };

  await ok('PUT', `/api/phone/devices/${PHONE}`, { name: 'iPhone 17', model: 'iPhone 17', platform: 'ios', os: '27', app: '1.0', tz: 'Asia/Kolkata', can: { notify: true, location: 'always', places: true, calendar: true, contacts: true, clipboard: true } });
  await ok('PUT', '/api/phone/places/home', { lat: 1, lng: 2 });
  await ok('PUT', '/api/phone/access/silicons/scout', { notify: 'yes', location: 'yes', triggers: 'yes', calendar: 'yes' });
  mac = await createComputer({ url: host.url });
  await mac.allow('scout', { terminal: 'always' });
  place = (await scout('POST', '/phone/rules', { when: { kind: 'place', place: 'home' }, notify: { title: 'Home' } })).rule.id;
  fs.mkdirSync(path.dirname(heardFile()), { recursive: true });
  fs.writeFileSync(heardFile(), '');
  return {
    host, mac, ok, scout, act, state, running, held, heldFile, heard, all, times, once, kinds,
    async close() {
      await mac.close();
      await host.close();
      fs.rmSync(mac.home, { recursive: true, force: true });
    },
  };
}
