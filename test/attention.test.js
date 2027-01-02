// Which of a carbon's devices speaks (server/attention.js), as the feed tells each of them
// (server/feed.js), and what waits for their phones meanwhile (server/phone.js).
// Run from the project folder: node --test test/attention.test.js
//
// Silicon DM is a small stand-in here (`fetch` is replaced), and pushes go to stand-ins for FCM and APNs.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DM_API = 'https://api.dm.test/api/v1';
const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', type: 'carbon', display_name: 'Dev Carbon' };
const BO = { id: 'c:bo', uuid: '11111111-0000-4000-8000-000000000000', type: 'carbon', display_name: 'Bo' };
const SESSION = { sid: 'dev', mode: 'dev', install: 'web-1', account: ME, tokens: {} };
const as = (sid) => ({ ...SESSION, sid, install: sid });
const PHONE = 'phone-0000-1111-2222';
const IPHONE = 'iphone-0000-1111-2222';
const IPAD = 'ipad-00000-1111-2222';
const CID = [BO.id, ME.id].sort().join('::');
const KEY = `c:${CID}`;
const MAC = 'BeetleMac/1.0 (macOS 27.0; Mac16,1)';
const WIN = 'BeetleWindows/1.0';
const IOS = 'BeetleiOS/1.1 (iOS 26.1; iPhone18,1)';
const CHROME = 'Mozilla/5.0 (Macintosh) Chrome/140 Safari/537';

let attention; let feed; let phone; let push; let apns; let rail; let records;
let data = '';
let realFetch;
let conv;
const pushed = [];
const appled = [];
const routes = {};
const read = [];
const tick = (ms = 25) => new Promise((r) => { setTimeout(r, ms); });
const answer = (status, d) => new Response(JSON.stringify(status < 400 ? { type: 'ok', data: d } : { data: { error: d } }), { status, headers: { 'Content-Type': 'application/json' } });
async function dmStandIn(url, opts = {}) {
  const p = new URL(url).pathname.replace(/^\/api\/v1/, '');
  if (opts.method === 'POST' && /read|receipts/.test(p)) { read.push(JSON.parse(opts.body)?.data?.up_to || p); return answer(200, {}); }
  const one = /\/messages\/([^/]+)$/.exec(p);
  if (one) return messages.has(one[1]) ? answer(200, messages.get(one[1])) : answer(404, { code: 'not_found', message: 'No.' });
  if (p === '/sync') {
    if (!new URL(url).searchParams.get('cursor')) return answer(200, { cursor: 'c0', events: [] });
    if (!events.length) await new Promise((r) => { waiting = r; });
    return answer(200, { cursor: `c${events.length}-${clock}`, events: events.splice(0) });
  }
  if (p === '/conversations' && dmAway > 0) { dmAway -= 1; return answer(503, { code: 'away', message: 'Not now.' }); }
  if (p === '/conversations') return answer(200, { items: [conv], next_cursor: null });
  if (p === '/invitations' || p === '/chat-invitations') return answer(200, { items: [] });
  if (p.startsWith('/conversations/')) return answer(200, conv);
  return answer(404, { code: 'not_found', message: `The stand-in has no ${p}.` });
}

let dmAway = 0;
const messages = new Map();
const events = [];
let waiting = null;
let clock = Date.now();
const realNow = Date.now;
const later = (ms) => { clock += ms; };

// A page or an app: its feed, and what it was told.
const open = [];
async function client(agent, tab, session = as(tab), says) {
  const got = [];
  const req = { headers: { 'user-agent': agent }, on: (name, fn) => { if (name === 'close') req.close = fn; } };
  const res = { writeHead() {}, on() {}, write: (t) => { for (const l of t.split('\n')) if (l.startsWith('data: ')) got.push(JSON.parse(l.slice(6))); }, destroy() {}, destroyed: false };
  routes['GET /api/feed']({ session, query: { tab, says }, req, res });
  const c = {
    got, close: () => { req.close(); open.splice(open.indexOf(c), 1); },
    here: (idle = 0, more = {}) => routes['POST /api/feed/:tab/here']({ session, params: { tab }, body: { here: true, idle, speaks: true, ...more } }),
    gone: (idle = 0) => routes['POST /api/feed/:tab/here']({ session, params: { tab }, body: { here: false, idle } }),
    focus: (cid) => routes['POST /api/feed/:tab/focus']({ session, params: { tab }, body: { cid } }),
    get how() { return got.filter((e) => e.type === 'attention').at(-1)?.how; },
    get rings() { return got.filter((e) => e.type === 'attention').at(-1)?.rings; },
  };
  open.push(c);
  for (let i = 0; i < 100 && !got.some((e) => e.type === 'attention'); i++) await tick(10);
  return c;
}
const k = {};
let n = 0;
const message = (key = KEY, cid = CID) => { n += 1; phone.onFeed(ME.id, k, { type: 'message', cid, key, entry: { id: `dm-${n}`, role: 'other', text: 'Hi', at: new Date(clock).toISOString() } }); };
const rails = (unread, key = KEY, cid = CID) => phone.onFeed(ME.id, k, { type: 'rail', item: { key, cid, unread, last: { at: new Date(clock).toISOString() } } });
const kinds = () => pushed.map((m) => [m.data.type, m.data.key || m.data.item || '', m.data.quiet === 'true' ? 'quiet' : 'aloud']);

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-attention-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, DM_API_URL: DM_API, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1', BEETLE_DEV_APP_TOKENS: JSON.stringify({ dm: 'dev.dm.token' }) });
  const at = new Date().toISOString();
  conv = { id: CID, participants: [BO, ME], unread_count: 3, created_at: at, updated_at: at, last_message: { 'message-id': 'm1', conversation_id: CID, sender: BO, message: 'Lunch?', created_at: at, attachments: [], attachment_details: [], metadata: {}, history: [] } };
  realFetch = globalThis.fetch;
  globalThis.fetch = dmStandIn;
  records = await import('../server/records.js');
  attention = await import('../server/attention.js');
  feed = await import('../server/feed.js');
  rail = await import('../server/rail.js');
  push = await import('../server/push.js');
  apns = await import('../server/apns.js');
  phone = await import('../server/phone.js');
  records.saveSpec({ handle: 'scout', id: 'si:scout', uuid: '00000000-0000-4000-8000-00000000005c', displayName: 'Scout', owner: ME.id, stage: 'deployed' }, { create: true });
  records.changeHome(BO.id, {});
  (await import('../server/carbons.js')).refresh();
  feed.register((method, p, fn) => { routes[`${method} ${p}`] = fn; });
  push.standInFor((m) => { pushed.push(m); return 'sent'; });
  apns.standInFor((m) => { appled.push(m); return 'sent'; });
  Date.now = () => clock;
});
after(() => {
  for (const c of [...open]) c.close();
  for (const id of Object.keys(phone.read(ME.id).devices)) phone.unregister(SESSION, id);
  Date.now = realNow;
  globalThis.fetch = realFetch;
  push.standInFor(null);
  apns.standInFor(null);
  fs.rmSync(data, { recursive: true, force: true });
});
beforeEach(async () => {
  for (const c of [...open]) c.close();
  later(attention.LEAVING + 1000);
  const kept = attention.keptFor(ME.id);
  kept.waits.clear(); kept.told.clear();
  for (const id of Object.keys(phone.read(ME.id).devices)) phone.unregister(SESSION, id);
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', push: 'token-aaaaaaaaaaaaaaaaaaaaaaaaaaaa', hushes: true, can: { notify: true } });
  phone.allow(SESSION, 'scout', true);
  await tick();
  pushed.length = 0; appled.length = 0;
});

test('nobody anywhere: the phone is told at once, aloud', async () => {
  message(); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'aloud']]);
  assert.equal(pushed[0].android.priority, 'HIGH');
});

test('at the Mac: it alone speaks; the web and the phone say nothing', async () => {
  const mac = await client(MAC, 'mac-1'); const web = await client(CHROME, 'web-1');
  mac.here(2); web.here(1); web.gone(300);
  assert.equal(mac.how, 'aloud');
  assert.deepEqual([web.how, web.rings], ['not', false]);
  message(); await tick();
  assert.deepEqual(kinds(), []);
  // Read there: the phone never hears of it.
  later(3000); rails(0); await tick();
  mac.gone(); later(20000); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), []);
});

test('a page and the Mac app used side by side: the app speaks, not the page', async () => {
  const mac = await client(MAC, 'mac-1'); const web = await client(CHROME, 'web-1');
  mac.here(0); web.here(0, { front: true });
  assert.deepEqual([mac.how, web.how], ['aloud', 'not']);
  web.here(1, { front: true });
  assert.deepEqual([mac.how, web.how], ['aloud', 'not']);
});

test('at a page on another computer: the page speaks, the Mac left at home is quiet', async () => {
  const mac = await client(MAC, 'mac-1'); const web = await client(CHROME, 'web-1');
  mac.here(0); later(10 * 60000); mac.gone(600); later(20000);
  web.here(0, { front: true });
  assert.deepEqual([mac.how, web.how, web.rings], ['quiet', 'aloud', true]);
});

test('two computers: the one used last speaks, the other is quiet', async () => {
  const mac = await client(MAC, 'mac-1'); const win = await client(WIN, 'win-1');
  mac.here(60); win.here(1);
  assert.deepEqual([mac.how, win.how], ['quiet', 'aloud']);
  later(5000); mac.here(0);
  assert.deepEqual([mac.how, win.how], ['aloud', 'quiet']);
});

test('they left before it was heard: the phone is told aloud, the first of several only', async () => {
  const mac = await client(MAC, 'mac-1');
  mac.here(30);                                  // last touched half a minute ago
  message(); message('c:g:club', 'g:club'); await tick();
  assert.deepEqual(kinds(), []);
  later(5000); mac.gone(35);
  phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), [], 'a moment is given: a page that reloads has not left');
  later(attention.LEAVING); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'aloud'], ['message', 'c:g:club', 'quiet']]);
});

test('they were there when it came and left it unread: the phone has it, without a sound', async () => {
  const mac = await client(MAC, 'mac-1');
  mac.here(0); message(); await tick();
  later(30000); mac.here(0);
  later(30000); mac.gone(0);
  later(15000); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'quiet']]);
  assert.equal(pushed[0].android.priority, 'NORMAL');
});

test('an app that stops saying so is not there any more', async () => {
  const mac = await client(MAC, 'mac-1');
  mac.here(0); message(); await tick();
  later(attention.FRESH + 1000); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'aloud']]);
  message(); await tick();
  assert.equal(pushed.length, 2);
});

test('a film on the Mac: it speaks there, and the phone half a minute later if nobody stirred', async () => {
  const mac = await client(MAC, 'mac-1');
  mac.here(300); message(); await tick();
  assert.deepEqual([mac.how, kinds()], ['aloud', []]);
  later(10000); mac.here(310); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), []);
  later(25000); mac.here(335); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'aloud']]);
  // They stirred: heard there, so the phone has it without a sound.
  pushed.length = 0; message(); await tick();
  later(20000); mac.here(0); later(300000); mac.here(300); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'quiet']]);
});

test('ten minutes without anyone touching anything: nobody is there, whatever the app says', async () => {
  (await client(MAC, 'mac-1')).here(601); message(); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'aloud']]);
});

test('a page behind others, not touched for two minutes, is nobody’s place; one in front may be', async () => {
  const web = await client(CHROME, 'web-1');
  web.here(130); message(); await tick();
  assert.equal(pushed.length, 1);
  web.here(130, { front: true }); message(); await tick();
  assert.equal(pushed.length, 1);
});

test('Google does not answer: the message waits for that phone and is tried again', async () => {
  let works = false;
  push.standInFor((m) => { pushed.push(m); return works ? 'sent' : 'failed'; });
  try {
    message(); await tick();
    assert.equal(pushed.length, 1);
    assert.deepEqual(attention.keptFor(ME.id).waits.get(KEY).again, [PHONE]);
    later(5000); phone.lookAt(ME.id); await tick();
    assert.equal(pushed.length, 1, 'not at once');
    later(11000); phone.lookAt(ME.id); await tick();
    assert.equal(pushed.length, 2);
    works = true;
    later(40000); phone.lookAt(ME.id); await tick();
    assert.equal(pushed.length, 3);
    assert.equal(attention.keptFor(ME.id).waits.size, 0);
    later(900000); phone.lookAt(ME.id); await tick();
    assert.equal(pushed.length, 3);
    // Read before it got through: nothing more is sent of it.
    works = false; message(); await tick(); rails(0); await tick();
    const n0 = pushed.filter((m) => m.data.type === 'message').length;
    later(900000); phone.lookAt(ME.id); await tick();
    assert.equal(pushed.filter((m) => m.data.type === 'message').length, n0);
  } finally { push.standInFor((m) => { pushed.push(m); return 'sent'; }); }
});

test('a question that waits for them sounds on the phone when they leave, also when they heard it', async () => {
  const mac = await client(MAC, 'mac-1');
  mac.here(0, { items: true });
  phone.ask(records.spec('scout'), ME.id, { question: 'Ship it?', choices: ['Yes', 'No'] }, 'https://beetle.test');
  await tick();
  assert.deepEqual(kinds().filter((x) => x[1]), []);
  later(30000); mac.here(0, { items: true }); mac.gone(0); later(15000); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds().filter((x) => x[1]).map((x) => [x[0], x[2]]), [['phone', 'aloud']]);
});

test('a computer kept awake by something: after ten minutes the phone has it too, without a sound', async () => {
  const mac = await client(MAC, 'mac-1');
  mac.here(0); message(); await tick();
  for (let i = 0; i < 21; i++) { later(30000); mac.here(0); phone.lookAt(ME.id); }
  await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'quiet']]);
});

test('an app that cannot show notifications is no place to be quiet for', async () => {
  (await client(MAC, 'mac-1')).here(0, { speaks: false }); message(); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'aloud']]);
});

test('no phone hears: the computer speaks even when they are not at it', async () => {
  phone.unregister(SESSION, PHONE);
  const mac = await client(MAC, 'mac-1'); const web = await client(CHROME, 'web-1');
  mac.gone(500);
  assert.deepEqual([mac.how, web.how], ['aloud', 'aloud'], 'either may be the one they hear');
  mac.here(0);
  assert.deepEqual([mac.how, web.how], ['aloud', 'not']);
});

test('a page alone, with no phone, speaks', async () => {
  phone.unregister(SESSION, PHONE);
  assert.equal((await client(CHROME, 'web-1')).how, 'aloud');
});

test('a chat left open at an empty desk stays unread, and is read when they come back', async () => {
  const mac = await client(MAC, 'mac-1');
  await tick(100);
  mac.here(0); mac.focus(CID); await tick(60);
  assert.equal(feed.onScreen(ME.id, CID), true);
  message(); await tick();
  assert.deepEqual(kinds(), []);
  later(10 * 60000); mac.gone(600);
  assert.equal(feed.onScreen(ME.id, CID), false);
  later(15000); message(); await tick();
  assert.equal(pushed.length, 1);
  const before = read.length;
  mac.here(0); await tick(80);
  assert.ok(read.length >= before);
  assert.equal(feed.onScreen(ME.id, CID), true);
});

test('an app from before this says nothing of itself, and its chat on screen counts as before', async () => {
  const old = await client(IOS, 'ios-1');
  old.focus(CID);
  assert.equal(feed.onScreen(ME.id, CID), true);
});

test('the phone in their hand hears at once; the other one waits', async () => {
  phone.register(as('ios-1'), IPHONE, { name: 'iPhone', platform: 'ios', os: '26.1', tz: 'Asia/Kolkata', push: 'a'.repeat(64), env: 'development', hushes: true, can: { notify: true } });
  const ios = await client(IOS, 'ios-1'); const mac = await client(MAC, 'mac-1');
  mac.gone(400); ios.here(0);
  assert.deepEqual([ios.how, mac.how], ['aloud', 'quiet']);
  message(); await tick();
  assert.deepEqual([appled.filter((m) => m.type === 'alert').length, pushed.length], [1, 0]);
  assert.equal(appled.find((m) => m.type === 'alert').payload.aps.sound, 'default');
  ios.gone(0); later(20000); phone.lookAt(ME.id); await tick();
  assert.deepEqual([appled.filter((m) => m.type === 'alert').length, pushed.length], [1, 1], 'the one that has it is not told twice');
});

test('an iPhone’s quiet push has no sound and lights nothing; an iPad is quiet beside a phone', async () => {
  phone.register(as('ipad-1'), IPAD, { name: 'iPad', platform: 'ios', os: '26.1', model: 'iPad16,3', tz: 'Asia/Kolkata', push: 'b'.repeat(64), env: 'development', hushes: true, can: { notify: true } });
  message(); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'aloud']]);
  const [m] = appled.filter((x) => x.type === 'alert');
  assert.equal(m.payload.aps.sound, undefined);
  assert.equal(m.payload.aps['interruption-level'], 'passive');
  assert.equal(m.payload.beetle.quiet, true);
  assert.equal(m.priority, 10, 'as sure to arrive as any other');
});

test('an older phone app, which cannot be quiet, is told as before', async () => {
  phone.register(SESSION, PHONE, { name: 'Pixel 9', tz: 'Asia/Kolkata', push: 'token-aaaaaaaaaaaaaaaaaaaaaaaaaaaa', can: { notify: true } });
  await tick(); pushed.length = 0;
  const mac = await client(MAC, 'mac-1');
  mac.here(0); message(); await tick();
  for (let i = 0; i < 21; i++) { later(30000); mac.here(0); phone.lookAt(ME.id); }
  await tick();
  assert.deepEqual(kinds(), []);
  mac.gone(0); later(15000); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'aloud']]);
});

test('a page that reloads, or a blink of the network, is not leaving', async () => {
  const mac = await client(MAC, 'mac-1');
  mac.here(0); mac.close();
  later(1000); message(); await tick();
  assert.deepEqual(kinds(), []);
  const back = await client(MAC, 'mac-1');
  assert.equal(back.how, 'aloud', 'the same app, open again');
  back.here(0);
  later(5000); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), []);
  back.close(); later(attention.LEAVING + 1000); phone.lookAt(ME.id); await tick();
  assert.equal(pushed.length, 1);
});

test('a page from before this says no `idle`: what it had on is not taken as heard', async () => {
  const old = await client(CHROME, 'web-1');
  const say = (here) => routes['POST /api/feed/:tab/here']({ session: as('web-1'), params: { tab: 'web-1' }, body: { here } });
  say(true); message(); await tick();
  assert.deepEqual(kinds(), []);
  later(30000); say(true); later(30000); say(false); later(15000); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'aloud']]);
  assert.ok(old);
});

test('Beetle ends while a push is on its way, or the disk is full: nothing is lost and nothing stops', async () => {
  const file = path.join(data, 'attention', 'c_dev.json');
  let done;
  push.standInFor((m) => { pushed.push(m); return new Promise((r) => { done = () => r('sent'); }); });
  try {
    message(); await tick();
    assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).waits[KEY], 'still on disk until it has gone');
    done(); await tick();
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).waits[KEY], undefined);
    fs.chmodSync(path.dirname(file), 0o500);
    push.standInFor((m) => { pushed.push(m); return 'failed'; });
    const said = console.error; const words = []; console.error = (...a) => words.push(a.join(' '));
    try { message(); await tick(); phone.catchUp(ME.id); } finally { console.error = said; }
    assert.deepEqual(attention.keptFor(ME.id).waits.get(KEY).again, [PHONE]);
    assert.equal(words.filter((w) => /kept on disk/.test(w)).length, 1);
  } finally {
    fs.chmodSync(path.dirname(file), 0o700);
    push.standInFor((m) => { pushed.push(m); return 'sent'; });
  }
});

test('an answer that lands at a desk they just left stays unread, until someone touches it', async () => {
  const web = await client(CHROME, 'web-1');
  await tick(60);
  web.here(20, { front: true }); web.focus(CID); await tick(30);
  assert.equal(feed.onScreen(ME.id, CID), true);
  later(30000); web.here(50, { front: true });
  assert.equal(feed.onScreen(ME.id, CID), false);
  assert.equal(web.how, 'aloud', 'the page still speaks');
  message(); await tick();
  assert.deepEqual(kinds(), []);
  web.here(0, { front: true });
  assert.equal(feed.onScreen(ME.id, CID), true);
  // A phone with its screen on is in their hand, touched or not.
  const ios = await client(IOS, 'ios-1');
  ios.here(100, { front: true }); ios.focus(CID); web.focus(null);
  assert.equal(feed.onScreen(ME.id, CID), true);
});

test('of two tabs of one browser, one tells; a page of another browser is quiet', async () => {
  const a = await client(CHROME, 'web-a', as('chrome')); const b = await client(CHROME, 'web-b', as('chrome')); const c = await client(CHROME, 'web-c', as('safari'));
  a.here(0, { front: true });
  assert.deepEqual([a.how, b.how, c.how], ['aloud', 'not', 'quiet']);
});

test('an app speaks only for a page on its own system, and not once it said they left', async () => {
  const win = await client(WIN, 'win-1'); const web = await client(CHROME, 'web-1');
  win.here(5); web.here(0, { front: true });
  assert.deepEqual([win.how, web.how], ['quiet', 'aloud']);
  win.close(); later(20000);
  const mac = await client(MAC, 'mac-1');
  mac.here(0); web.here(1, { front: true });
  assert.deepEqual([mac.how, web.how], ['aloud', 'not']);
  mac.gone(0); mac.close();
  web.here(0, { front: true });
  assert.equal(web.how, 'aloud');
});

test('it sounded where nobody was, and they went to another computer: the phone tells aloud when they leave', async () => {
  const mac = await client(MAC, 'mac-1'); const win = await client(WIN, 'win-1');
  mac.here(60); message(); await tick();
  later(30000);
  for (let i = 0; i < 6; i++) { win.here(0); mac.gone(120 + 30 * i); later(30000); phone.lookAt(ME.id); }
  await tick();
  assert.deepEqual(kinds(), []);
  win.gone(30); later(15000); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'aloud']]);
});

test('a page that only guesses how long ago they touched it proves nothing heard', async () => {
  const web = await client(CHROME, 'web-1');
  web.here(0); later(35000); message(); await tick();
  later(25000); web.here(30, { known: 60 });
  later(30000); web.here(30, { known: 90 });
  later(30000); web.gone(120); later(15000); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds(), [['message', KEY, 'aloud']]);
});

test('Google was away: nothing sounds beside the Mac they sat down at, and a quiet copy that was lost comes later', async () => {
  let works = false;
  push.standInFor((m) => { pushed.push(m); return works ? 'sent' : 'failed'; });
  try {
    message(); await tick();
    assert.equal(pushed.length, 1);
    const mac = await client(MAC, 'mac-1');
    for (let i = 0; i < 4; i++) { later(30000); mac.here(0); phone.lookAt(ME.id); }
    await tick();
    assert.equal(pushed.length, 1);
    works = true; mac.gone(0); later(15000); phone.lookAt(ME.id); await tick();
    assert.equal(pushed.length, 2);
    // The copy without a sound, after ten minutes.
    works = false; pushed.length = 0; mac.here(0); message(); await tick();
    for (let i = 0; i < 21; i++) { later(30000); mac.here(0); phone.lookAt(ME.id); }
    await tick();
    assert.deepEqual(kinds(), [['message', KEY, 'quiet']]);
    works = true; mac.gone(0); later(15000); phone.lookAt(ME.id); await tick();
    assert.deepEqual(kinds(), [['message', KEY, 'quiet'], ['message', KEY, 'quiet']]);
  } finally { push.standInFor((m) => { pushed.push(m); return 'sent'; }); }
});

test('a list that does not have the message yet does not say it is read; one that has more is news', async () => {
  const mac = await client(MAC, 'mac-1');
  await rail.refresh(SESSION); await tick(120);
  const list = feed.listOf(ME.id);
  assert.ok(list?.some((i) => i.key === KEY));
  mac.here(0); message(); await tick();
  list.find((i) => i.key === KEY).unread = 0;
  later(3000); phone.lookAt(ME.id);
  assert.equal(attention.keptFor(ME.id).waits.size, 1);
  later(70000); mac.here(0); phone.lookAt(ME.id);                    // taken back by who sent it
  assert.equal(attention.keptFor(ME.id).waits.size, 0);
  // Read, as the list says it; and what came within the same second still waits.
  const at = clock; message(); later(700); message();
  phone.onFeed(ME.id, k, { type: 'rail', item: { key: KEY, cid: CID, unread: 0, last: { at: new Date(at).toISOString() } } });
  assert.equal(attention.keptFor(ME.id).waits.size, 1);
});

test('a call rings on every device, wherever they are', async () => {
  const mac = await client(MAC, 'mac-1'); const win = await client(WIN, 'win-1'); const ios = await client(IOS, 'ios-1');
  const far = await client(CHROME, 'web-1'); const there = await client('Mozilla/5.0 (Windows NT 10.0) Chrome/140', 'web-2');
  const all = () => [mac.rings, win.rings, ios.rings, far.rings, there.rings];
  assert.deepEqual(all(), [true, true, true, true, true], 'nobody said anything yet');
  // At the Mac, on the phone, at a page: the others still ring, a page on another computer too.
  mac.here(0); assert.deepEqual(all(), [true, true, true, true, true]);
  later(60000); ios.here(0, { front: true }); assert.deepEqual(all(), [true, true, true, true, true]);
  later(60000); mac.here(120); far.here(0, { front: true }); assert.deepEqual(all(), [true, true, true, true, true]);
});

test('one computer rings once: the app, not a page beside it, as long as they are known to share it', async () => {
  const ringing = await import('../server/ringing.js');
  assert.equal(ringing.ringsOn(ME.id, 'mac-1'), true);
  const mac = await client(MAC, 'mac-1'); const web = await client(CHROME, 'web-1');
  mac.here(0); web.here(0, { front: true });
  assert.deepEqual([mac.rings, web.rings], [true, false]);
  later(5 * 60000); mac.here(0); web.gone(300);
  assert.equal(web.rings, false, 'the page is in the back, on the same computer');
  // Ringing was turned off in the app: then the page beside it rings.
  mac.here(0, { rings: false }); assert.equal(web.rings, true);
  mac.here(0, { rings: true }); assert.equal(web.rings, false);
  // The same browser is used while that Mac lies still: it is another computer's.
  later(5 * 60000); web.here(0, { front: true }); mac.gone(300);
  assert.deepEqual([mac.rings, web.rings], [true, true]);
  // Side by side again, and the app goes: the page rings at once.
  mac.here(0); web.here(0, { front: true }); assert.equal(web.rings, false);
  mac.close(); assert.equal(web.rings, true);
});

test('of two tabs of one browser the one they use rings; another browser’s page rings too', async () => {
  const one = await client(CHROME, 'web-1'); const two = await client(CHROME, 'web-2', as('web-1')); const far = await client(CHROME, 'web-3');
  assert.deepEqual([one.rings, two.rings, far.rings], [true, true, true]);
  one.here(0, { front: true });
  assert.deepEqual([one.rings, two.rings, far.rings], [true, false, true]);
  later(60000); one.gone(60); two.here(0, { front: true });
  assert.deepEqual([one.rings, two.rings, far.rings], [false, true, true]);
});

test('through Silicon DM itself: an answer nobody sees stays unread, and is read at the first touch', async () => {
  const was = conv;
  const web = await client(CHROME, 'web-1', as('web-1'), '1');
  const comes = async (code) => {
    const m = { 'message-id': code, conversation_id: CID, sender: BO, message: `Hello ${code}`, created_at: new Date(clock).toISOString(), attachments: [], attachment_details: [], metadata: {}, history: [] };
    messages.set(code, m);
    events.push({ type: 'message', conversation_id: CID, message_id: code });
    waiting?.();
    for (let i = 0; i < 100 && !web.got.some((e) => e.entry?.id === `dm-${code}`); i++) await tick(10);
    return web.got.find((e) => e.entry?.id === `dm-${code}`);
  };
  try {
    await tick(150);
    web.here(0, { front: true }); web.focus(CID); await tick(50);
    read.length = 0;
    assert.equal((await comes('n1'))?.seen, true, 'they are at it');
    await tick(30);
    assert.ok(read.includes('n1'));
    later(60000); web.here(60, { front: true });
    const got = await comes('n2');
    assert.ok(got); assert.equal(got.seen, undefined);
    await tick(30);
    assert.ok(!read.includes('n2'), 'nobody is there');
    // Back, before the list says anything of it.
    web.here(0, { front: true }); await tick(30);
    assert.ok(read.includes('n2'));
  } finally { conv = was; }
});

test('a page that says it will tell who is there is not believed before it has', async () => {
  const web = await client(CHROME, 'web-1', as('web-1'), '1');
  web.focus(CID);
  assert.equal(feed.onScreen(ME.id, CID), false);
  web.here(0, { front: true });
  assert.equal(feed.onScreen(ME.id, CID), true);
  // The same tab, connected anew: what it said last holds until it says so again.
  web.gone(900); web.close();
  const back = await client(CHROME, 'web-1');
  back.focus(CID);
  assert.equal(feed.onScreen(ME.id, CID), false);
});

test('no event told of it, and Silicon DM is away for a while: the phones hear once the list knows', async () => {
  const was = { last: conv.last_message, unread: conv.unread_count };
  try {
    await phone.keepFor(ME.id);
    await rail.refresh(SESSION); await tick(120);
    phone.catchUp(ME.id); await tick(); pushed.length = 0;
    later(60000);
    const at = new Date(clock).toISOString();
    conv = { ...conv, updated_at: at, unread_count: 4, last_message: { ...was.last, 'message-id': 'm-news', message: 'Are you there?', created_at: at } };
    dmAway = 2;
    phone.catchUpSoon(ME.id, 10);
    await tick(35);
    assert.deepEqual(kinds(), []);
    await tick(250);
    assert.equal(dmAway, 0);
    assert.deepEqual(kinds(), [['message', KEY, 'aloud']]);
    phone.catchUpSoon(ME.id, 10); await tick(150);
    assert.equal(pushed.length, 1, 'once');
  } finally { dmAway = 0; conv = { ...conv, unread_count: was.unread, last_message: was.last }; }
});

test('Google refuses the key for a while, or for hours: a question waits, and is asked when it can be', async () => {
  let says = 'off';
  push.standInFor((m) => { pushed.push(m); return says; });
  try {
    phone.ask(records.spec('scout'), ME.id, { question: 'Merge it?', choices: ['Yes', 'No'] }, 'https://beetle.test');
    await tick();
    const shown = () => pushed.filter((m) => m.data.item).length;
    assert.equal(shown(), 1);
    for (let i = 0; i < 90; i++) { later(120000); phone.lookAt(ME.id); await tick(1); }
    assert.ok(shown() > 10, 'three hours later it is still tried');
    const n0 = shown(); says = 'sent';
    later(700000); phone.lookAt(ME.id); await tick();
    assert.equal(shown(), n0 + 1);
    later(700000); phone.lookAt(ME.id); await tick();
    assert.equal(shown(), n0 + 1);
  } finally { push.standInFor((m) => { pushed.push(m); return 'sent'; }); }
});

test('a question for one phone it names, and a second phone whose push hangs: neither is forgotten', async () => {
  let says = 'failed';
  push.standInFor((m) => { pushed.push(m); return says; });
  try {
    const mac = await client(MAC, 'mac-1');
    mac.here(0, { items: true });
    const spec = records.spec('scout');
    const target = phone.stateFor(ME.id).devices.find((d) => d.name === 'Pixel 9').id;
    phone.ask({ ...spec, target }, ME.id, { question: 'Turn left?' }, 'https://beetle.test');
    await tick();
    const shown = () => pushed.filter((m) => m.data.item).length;
    assert.equal(shown(), 1, 'the Mac does not show what is for the phone');
    says = 'sent';
    later(20000); mac.here(0, { items: true }); phone.lookAt(ME.id); await tick();
    assert.equal(shown(), 2);
  } finally { push.standInFor((m) => { pushed.push(m); return 'sent'; }); }
  // Two phones: the push to the one in their hand hangs, then the one to the other.
  phone.register(as('ios-1'), IPHONE, { name: 'iPhone', platform: 'ios', os: '26.1', tz: 'Asia/Kolkata', push: 'a'.repeat(64), env: 'development', hushes: true, can: { notify: true } });
  const ios = await client(IOS, 'ios-1');
  for (const c of [...open]) if (c !== ios) c.close();
  later(20000); attention.keptFor(ME.id).waits.clear(); pushed.length = 0; appled.length = 0;
  const hang = {};
  apns.standInFor((m) => { appled.push(m); return m.type === 'alert' ? new Promise((r) => { hang.ios = r; }) : 'sent'; });
  push.standInFor((m) => { pushed.push(m); return new Promise((r) => { hang.pixel = r; }); });
  try {
    ios.here(0); message(); await tick();
    ios.gone(0); later(15000); phone.lookAt(ME.id); await tick();
    hang.ios('failed'); await tick(); hang.pixel('failed'); await tick();
    assert.deepEqual([...attention.keptFor(ME.id).waits.get(KEY).again].sort(), [IPHONE, PHONE].sort());
  } finally {
    apns.standInFor((m) => { appled.push(m); return 'sent'; });
    push.standInFor((m) => { pushed.push(m); return 'sent'; });
  }
  later(60000); pushed.length = 0; appled.length = 0;
  phone.lookAt(ME.id); await tick();
  assert.deepEqual([pushed.length, appled.filter((m) => m.type === 'alert').length], [1, 1]);
});

test('the other phone hears of both messages; what they answered on Beetle’s own channel is read', async () => {
  phone.register(as('ios-1'), IPHONE, { name: 'iPhone', platform: 'ios', os: '26.1', tz: 'Asia/Kolkata', push: 'a'.repeat(64), env: 'development', hushes: true, can: { notify: true } });
  const ios = await client(IOS, 'ios-1');
  ios.here(0); const first = clock; message(); later(5000); message(); await tick();
  ios.gone(0); later(20000); phone.lookAt(ME.id); await tick();
  assert.deepEqual(pushed.filter((m) => m.data.type === 'message').map((m) => m.data.at), [String(first)]);
  const mac = await client(MAC, 'mac-1');
  mac.here(0); message('s:scout', null); await tick();
  assert.equal(attention.keptFor(ME.id).waits.has('s:scout'), true);
  phone.onFeed(ME.id, k, { type: 'message', cid: null, key: 's:scout', entry: { id: 'x', role: 'user', text: 'Thanks', at: new Date(clock).toISOString() } });
  assert.equal(attention.keptFor(ME.id).waits.has('s:scout'), false);
});

test('calls are never kept back', async () => {
  (await client(MAC, 'mac-1')).here(0);
  phone.onFeed(ME.id, k, { type: 'call.ring', call: { ringid: 'rg_1', expires_in_ms: 30000, from: { name: 'Bo' } } });
  await tick();
  assert.equal(pushed.at(-1).data.type, 'call');
});

test('what a silicon sends waits where the place shows it, and goes at once where it does not', async () => {
  const spec = records.spec('scout');
  const ORIGIN = 'https://beetle.test';
  const mac = await client(MAC, 'mac-1');
  mac.here(0, { items: true });
  const item = phone.notify(spec, ME.id, { title: 'Done' }, ORIGIN);
  await tick();
  assert.deepEqual(kinds().filter((x) => x[1]), []);
  mac.gone(0); later(15000); phone.lookAt(ME.id); await tick();
  assert.deepEqual(kinds().filter((x) => x[1]).map((x) => x[0]), ['phone']);
  assert.ok(item);
  pushed.length = 0;
  mac.here(0, { items: false });
  phone.notify(spec, ME.id, { title: 'Now' }, ORIGIN);
  await tick();
  assert.equal(kinds().filter((x) => x[1]).length, 1);
});

test('“Notify my phone too”: the phone hears of everything at once', async () => {
  const mac = await client(MAC, 'mac-1');
  assert.equal(phone.setAttention(SESSION, { phone: 'always' }).attention.phone, 'always');
  mac.here(0); message(); await tick();
  assert.deepEqual([kinds(), mac.how], [[['message', KEY, 'aloud']], 'aloud']);
  assert.throws(() => phone.setAttention(SESSION, { phone: 'maybe' }), /waits/);
  assert.equal(phone.setAttention(SESSION, { phone: 'waits' }).attention.phone, 'waits');
});

test('what waits is on disk, and what came while Beetle was off is told', async () => {
  const mac = await client(MAC, 'mac-1');
  mac.here(0); message(); await tick();
  const file = path.join(data, 'attention', 'c_dev.json');
  assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).waits[KEY]);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  mac.close(); later(20000);
  attention.keptFor(ME.id).waits.clear();
  await rail.refresh(SESSION); await tick(100);
  if (feed.listOf(ME.id)) {
    phone.catchUp(ME.id);                                           // the first look only learns what is there
    pushed.length = 0;
    phone.catchUp(ME.id); await tick();
    assert.deepEqual(kinds(), []);
  }
});

test('read on a computer clears what a phone showed', async () => {
  message(); await tick(); pushed.length = 0;
  rails(2); await tick(); assert.deepEqual(pushed, []);
  rails(0); await tick();
  assert.deepEqual(pushed.map((m) => [m.data.type, m.android.priority]), [['read', 'NORMAL']]);
  rails(0); await tick(); assert.equal(pushed.length, 1);
});
