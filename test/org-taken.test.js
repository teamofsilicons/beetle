// What ends when a silicon of an organization isn't for somebody any more, and when their sign-in ends (server/org-taken.js,
// docs/organizations.md, "How fast things take effect"): its place in the list, the chat that is open, a call with it, and what it
// does on their phone. Theo Park, a member, is the one it happens to; Silicon Ring is a stand-in with him as its person.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { uuidOf } from './standins/dm.js';
import { createWorld } from './standins/orgs-world.js';
import { createRing } from './standins/ring.js';

const THEO = 'c:theo.acme';
const ring = await createRing({ me: { id: THEO, uuid: uuidOf(THEO), display_name: 'Theo Park' } });
const w = await createWorld({
  env: { RING_URL: ring.url, RING_API_URL: ring.url },
  before(world, dir) {
    const file = path.join(dir, 'sessions.json');
    const all = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const s of Object.values(all)) if (s.account.id === THEO) s.tokens.apps.ring = { access_token: ring.issue() };
    fs.writeFileSync(file, JSON.stringify(all), { mode: 0o600 });
  },
});
test.after(async () => { await w.close(); await ring.close(); });
const { ok, page } = w;
const uuid = (id) => w.accounts.get(id).uuid;
const until = async (fn, what) => { for (const end = Date.now() + 30000; Date.now() < end;) { const v = await fn(); if (v) return v; await new Promise((r) => { setTimeout(r, 40); }); } throw new Error(`never: ${what}`); };
const only = (silicon, people) => ok('c:dev.acme', 'PUT', `/api/silicons/${silicon}/who`, { use: { who: 'chosen', teams: [], people: people.map(uuid) } });
const everyone = (silicon) => ok('c:dev.acme', 'PUT', `/api/silicons/${silicon}/who`, { use: { who: null } });

// A chat on screen: whether what it listens to is still open.
async function chat(who, silicon) {
  const stop = new AbortController();
  const r = await fetch(`${w.url}/api/silicons/${silicon}/events`, { headers: { cookie: w.jar(who), 'Beetle-Knows': 'orgs' }, signal: stop.signal });
  const c = { status: r.status, over: false, close: () => stop.abort() };
  (async () => { try { for await (const _ of r.body) { /* events */ } } catch { /* closed here */ } c.over = true; })();
  return c;
}

test('a silicon taken back leaves the list on every device, its open chat closes, and others keep theirs', async () => {
  const [theo, phone, mila] = await Promise.all([page(THEO), page(THEO, { agent: 'BeetleAndroid/1.5.0 (Android 16)' }), page('c:mila.acme')]);
  const [his, hers] = await Promise.all([chat(THEO, 'pebble.acme'), chat('c:mila.acme', 'pebble.acme')]);
  assert.deepEqual([his.status, hers.status], [200, 200]);
  const began = Date.now();
  await only('pebble.acme', ['c:mila.acme']);
  for (const p of [theo, phone]) await p.heard('rail.gone', (e) => e.key === 's:pebble.acme');
  await until(() => his.over, 'the chat closes');
  assert.ok(Date.now() - began < 10000, 'at once: within a second, on a computer that isn’t busy');
  assert.equal(hers.over, false);
  assert.ok(!mila.events.some((e) => e.type === 'rail.gone'));
  const list = await ok(THEO, 'GET', '/api/rail');
  assert.ok(![...list.items, ...list.hidden].some((i) => i.key === 's:pebble.acme' || i.id === 'si:pebble.acme'), 'nor as a chat of Silicon DM');
  // An answer on its way is finished, and not shown.
  theo.events.length = 0;
  const theirs = w.dms.of(THEO);
  theirs.say(theirs.direct('si:pebble.acme'), 'si:pebble.acme', 'Here is the list you asked for.');
  await new Promise((r) => { setTimeout(r, 400); });
  assert.ok(!theo.events.some((e) => /the list you asked for/.test(JSON.stringify(e))), JSON.stringify(theo.events));
  assert.ok(!(await ok(THEO, 'GET', '/api/rail')).items.some((i) => i.id === 'si:pebble.acme'));
  await everyone('pebble.acme');
  await theo.heard('rail', (e) => e.item.key === 's:pebble.acme');
  for (const p of [theo, phone, mila, hers]) p.close();
});
test('who is let in to a silicon as a guest sees it come into their list on the page they have open, and go when they are taken out', async () => {
  for (const [silicon, whose, guest] of [['quill.acme', 'c:mila.acme', 'c:rosa'], ['scout', 'c:dev', 'c:lee']]) {
    const key = `s:${silicon}`;
    const at = `/api/silicons/${silicon}/share`;
    // Whoever may let guests in hears each time that it is different, on a page that knows of it, and nobody else does.
    const [p, lets, older, other] = await Promise.all([page(guest), page(whose), page(whose, { old: true }), page('c:bochen.acme')]);
    const isNew = (e) => e.type === 'org' && e.change === 'silicons';
    const news = async (doing) => { lets.events.length = 0; const r = await doing(); await lets.heard('org', isNew); return r; };
    const next = async (type, more, doing) => { p.events.length = 0; await news(doing); return p.heard(type, more); };
    const comes = (doing) => next('rail', (e) => e.item.key === key, doing);
    const goes = (doing) => next('rail.gone', (e) => e.key === key, doing);
    const out = () => ok(whose, 'DELETE', `${at}/guests/${encodeURIComponent(guest)}`);
    if ((await ok(guest, 'GET', '/api/rail')).items.some((i) => i.key === key)) await goes(out);
    const share = await ok(whose, 'POST', at, { action: 'link', ask: true });
    const accept = () => ok(guest, 'POST', `/api/invites/${share.link.split('/').pop()}/accept`, {});
    await news(accept);
    const [waits] = (await ok(whose, 'GET', at)).asked.filter((a) => a.who.id === guest);
    const { item } = await comes(() => ok(whose, 'POST', `${at}/asked/${waits.id}`, { answer: 'yes' }));
    assert.deepEqual([item.role, item.handle], ['guest', silicon], 'by a yes');
    await goes(out);
    await comes(() => ok(whose, 'POST', at, { action: 'invite', carbon: guest }));
    await goes(out);
    await ok(whose, 'POST', at, { action: 'link', ask: false });
    await comes(accept);
    assert.ok(![...older.events, ...other.events, ...p.events].some(isNew));
    for (const x of [p, lets, older, other]) x.close();
  }
});
test('who asked and isn’t let in hears on the page they have open that there is an answer, and not which or whose', async () => {
  const p = await page('c:lee');
  const only = async (doing) => { p.events.length = 0; await doing(); assert.deepEqual(await p.heard('accounts'), { type: 'accounts' }); };
  const share = await ok('c:dev', 'POST', '/api/silicons/scout/share', { action: 'link', ask: true });
  const one = `/api/invites/${share.link.split('/').pop()}`;
  if ((await ok('c:lee', 'GET', one)).me.role) await ok('c:dev', 'DELETE', '/api/silicons/scout/share/guests/c%3Alee');
  await ok('c:lee', 'POST', `${one}/accept`, {});
  const [a] = (await ok('c:dev', 'GET', '/api/silicons/scout/share')).asked.filter((x) => x.who.id === 'c:lee');
  await only(() => ok('c:dev', 'POST', `/api/silicons/scout/share/asked/${a.id}`, { answer: 'no' }));
  assert.equal((await ok('c:lee', 'GET', one)).me.state, 'no');
  const link = await ok('c:dev.acme', 'POST', '/api/org/links', { ask: true });
  const all = `/api/org-links/${link.url.split('/').pop()}`;
  await ok('c:lee', 'POST', `${all}/join`, { handle: 'lee' });
  const b = (await ok('c:dev.acme', 'GET', '/api/org/invites')).asked.find((x) => x.who.id === 'c:lee');
  await only(() => ok('c:dev.acme', 'POST', `/api/org/asked/${b.id}`, { answer: 'no' }));
  assert.equal((await ok('c:lee', 'GET', all)).me.state, 'no');
  p.close();
});
test('a call with it ends for them, and one with somebody else goes on', async () => {
  const theo = await page(THEO);
  const device = await until(() => ring.devices().find((d) => d.live ?? d.online ?? true)?.device_id, 'a device at Ring');
  const [with_it, with_mila] = [ring.calls('si:pebble.acme'), ring.calls('c:mila.acme')];
  ring.on(with_it, device); ring.on(with_mila, device);
  await theo.heard('call.on', (e) => e.on.length === 2);
  ring.asked.length = 0;
  await only('pebble.acme', []);
  await until(() => ring.asked.some((a) => a.method === 'POST' && a.path === `/v1/calls/${with_it}/leave`), 'Ring is told');
  await theo.until((all) => all.filter((e) => e.type === 'call.on').at(-1)?.on.length === 1);
  assert.ok(!ring.asked.some((a) => a.path === `/v1/calls/${with_mila}/leave`));
  await everyone('pebble.acme');
  // And when an admin signs them out, the call this sign-in has ends too.
  ring.asked.length = 0;
  await ok('c:dev.acme', 'DELETE', `/api/org/members/${uuid(THEO)}/sign-ins`);
  await theo.heard('account.gone', (e) => e.why === 'by_admin');
  await until(() => ring.asked.some((a) => a.method === 'POST' && a.path === `/v1/calls/${with_mila}/leave`), 'Ring is told');
  await until(() => theo.over(), 'its stream ends');
});
test('what it may do on somebody’s phone ends at the same moment', async () => {
  const BO = 'c:bochen.acme';
  await ok(BO, 'PUT', '/api/phone/devices/phone-bo', { name: 'Pixel', platform: 'android', push: 'token-of-bo-aaaaaaaaaaaaaaaaaaaaaaaaaaaa', can: { notify: true, orgs: true, reminders: true, actions: true, choices: true } });
  const as = (method, route, body) => w.silicon('pebble.acme', method, `${route}${route.includes('?') ? '&' : '?'}carbon=${BO}`, body);
  const device = (await as('GET', '/phone')).body.devices[0].id;
  await as('POST', `/phone/requests?device=${device}`, { caps: ['notify', 'reminders'], why: 'To help' });
  await ok(BO, 'PUT', '/api/phone/access/silicons/pebble.acme', { target: device, notify: 'yes', reminders: 'yes' });
  const told = await as('POST', `/phone/notify?device=${device}`, { title: 'Hello', text: 'The printer came.' });
  assert.equal(told.status, 200, JSON.stringify(told.body));
  const mine = async () => (await ok(BO, 'GET', '/api/phone')).silicons.map((s) => s.handle);
  assert.ok((await mine()).includes('pebble.acme'));
  await only('pebble.acme', []);
  const no = await as('POST', `/phone/notify?device=${device}`, { title: 'Hello', text: 'Again.' });
  assert.deepEqual([no.status, no.body.error.code], [403, 'phone_not_allowed']);
  assert.ok(!(await mine()).includes('pebble.acme'));
  // One that was never for them can't ask either.
  const other = await w.silicon('ledger.acme', 'POST', `/phone/requests?carbon=${BO}&device=${device}`, { caps: ['notify'], why: 'Hi' });
  assert.deepEqual([other.status, other.body.error.code], [403, 'phone_not_allowed']);
  await everyone('pebble.acme');
  assert.equal((await as('POST', `/phone/notify?device=${device}`, { title: 'Hello', text: 'Back.' })).status, 200, 'what they once chose holds');
});
test('a guest who is taken out loses it the same way', async () => {
  const sam = await page('c:sam');
  const his = await chat('c:sam', 'quill.acme');
  await ok('c:mila.acme', 'DELETE', '/api/silicons/quill.acme/share/guests/c%3Asam');
  await sam.heard('rail.gone', (e) => e.key === 's:quill.acme');
  await until(() => his.over, 'the chat closes');
  sam.close();
});
