// Settings on the web, as far as it goes without a browser: a setting is found by its words, what a browser keeps
// of them is read safely, quiet hours go over midnight, and a chat becomes a file with everything said in it.
//   node --test test/settings-find.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { find, score } from '../web/hub-find.js';
import { USUAL, minutes, read, stillNow, within } from '../web/prefs.js';
import { asJson, asText, fileName, readAll } from '../web/chat-save.js';
import { nearest, trouble } from '../web/foot-say.js';

const THINGS = [
  { title: 'Notifications', about: 'When someone writes.', words: 'alerts banners', where: 'Notifications' },
  { title: 'Quiet hours', about: 'Messages come without a sound.', words: 'night do not disturb dnd', where: 'Notifications' },
  { title: 'Sound', about: 'When a message comes in.', words: 'noise mute', where: 'Notifications' },
  { title: 'Text size', about: 'Of the words in your chats.', words: 'font bigger larger zoom', where: 'General' },
  { title: 'Zoë', about: 'Running', words: 'si:zoe', where: 'Your silicons' },
];
const names = (q) => find(q, THINGS).map((x) => x.title);

test('a setting is found by its name, by other words for it, and by where it stands', () => {
  assert.deepEqual(names('quiet'), ['Quiet hours']);
  assert.equal(names('sound')[0], 'Sound');                     // its name before another's line
  assert.deepEqual(names('font'), ['Text size']);
  assert.deepEqual(names('notif'), ['Notifications', 'Quiet hours', 'Sound']);
  assert.deepEqual(names('zoe'), ['Zoë']);                      // however it is accented
  assert.deepEqual(names('  TEXT   siz '), ['Text size']);
});

test('every word has to fit, and nothing typed finds nothing', () => {
  assert.deepEqual(names('quiet font'), []);
  assert.deepEqual([names(''), names('   '), names('?!')], [[], [], []]);
  assert.equal(score('xylophone', THINGS[0]), 0);
  assert.equal(find('s', Array.from({ length: 60 }, () => THINGS[2]), 5).length, 5);
});

test('what a browser keeps is read safely: another version’s value, or none, is the usual one', () => {
  assert.deepEqual(read(null), USUAL);
  assert.deepEqual(read('not json'), USUAL);
  assert.deepEqual(read('{"text":400,"enter":"no","stillFrom":"25:00","later":1}'), USUAL);
  assert.deepEqual(read('{"text":17,"enter":false,"stillTo":"6:30"}'), { ...USUAL, text: 17, enter: false, stillTo: '6:30' });
});

test('quiet hours go over midnight, start with their first minute and end before their last', () => {
  assert.deepEqual([minutes('07:05'), minutes('7:5'), minutes('24:00'), minutes('')], [425, null, null, null]);
  const night = (hhmm) => within('22:00', '07:00', minutes(hhmm));
  assert.deepEqual(['21:59', '22:00', '00:00', '06:59', '07:00'].map(night), [false, true, true, true, false]);
  assert.deepEqual(['08:59', '09:00', '16:59', '17:00'].map((t) => within('09:00', '17:00', minutes(t))), [false, true, true, false]);
  assert.equal(within('09:00', '09:00', 3), true);              // the same twice is the whole day
  const at = (h) => new Date(2026, 5, 1, h);
  assert.deepEqual([stillNow({ ...USUAL, still: true }, at(23)), stillNow({ ...USUAL, still: true }, at(12)), stillNow(USUAL, at(23))], [true, false, false]);
});

const SAID = [
  { at: '2026-05-01T09:00:00Z', role: 'silicon', from: { id: 'si:nova', name: 'Nova' }, text: 'Morning.' },
  { at: '2026-05-01T09:01:00Z', role: 'user', text: 'A photo', attachments: [{ kind: 'image', name: 'garden.png' }], reply: { name: 'Nova', text: 'Morning.' } },
  { at: '2026-05-02T09:00:00Z', role: 'silicon', from: { id: 'si:nova', name: 'Nova' }, attachments: [{ kind: 'audio', voice: true, name: '', transcript: 'Water it.' }], edited: true },
];

test('a chat is read whole, a page at a time, without marking any of it read', async () => {
  const asked = [];
  const so = [];
  const get = async (url) => { asked.push(url); return url.includes('before=') ? { entries: SAID.slice(0, 1) } : { entries: SAID.slice(1), older: 'm2' }; };
  assert.deepEqual(await readAll({ handle: 'nova' }, { get, so: (n) => so.push(n) }), SAID);
  assert.deepEqual(asked, ['/api/silicons/nova/chat?peek=1', '/api/silicons/nova/chat?peek=1&before=m2']);
  assert.deepEqual(so, [2, 3]);
  assert.equal(await readAll({ cid: 'x y' }, { get: async () => ({ entries: SAID }), still: () => false }), null);   // nobody waits for it now
  await assert.rejects(readAll({ cid: 'x' }, { get: async () => ({ problem: 'Silicon DM is away.' }) }), /away/);
});

test('the file says who wrote what and when, and names what was attached', () => {
  const now = new Date(2026, 4, 3, 12);
  const text = asText(SAID, { title: 'Nova', me: 'Ana', now, locale: 'en-GB' });
  for (const said of ['Nova\nSaved from Beetle on Sunday', '3 messages.', 'Ana ·', '> Nova: Morning.', '[Photo: garden.png]', '[Voice note] Water it.']) assert.ok(text.includes(said), `${said} is missing in\n${text}`);
  assert.equal(text.match(/^--- /gm).length, 2);                // one line for each day
  const { messages } = JSON.parse(asJson(SAID, { title: 'Nova', me: 'Ana', now }));
  assert.deepEqual(messages[1], { at: SAID[1].at, from: { id: '', name: 'Ana' }, text: 'A photo', attachments: [{ what: 'Photo', name: 'garden.png' }], reply_to: { from: 'Nova', text: 'Morning.' } });
  assert.equal(messages[2].edited, true);
  assert.equal(fileName('Trip: coast/2026?', 'txt', now), 'Trip coast 2026 2026-05-03.txt');
  assert.equal(fileName('', 'json', now), 'Chat 2026-05-03.json');
});

test('the panel at the foot says what is wrong with Home, and shows the accounts nearest a limit', () => {
  const home = (x) => trouble({ member: true, home: x });
  assert.deepEqual([trouble({ member: false, homeFailed: true }), trouble({ member: true, homeFailed: true }), home(null), home({ ready: true })], ['', 'Check Home', '', '']);
  assert.deepEqual([home({ ready: true, live: false }), home({ ready: false, providers: [] }), home({ ready: false, providers: [{ accounts: [{}] }] })], ['Home is offline', 'Set up your Home', 'Sign in to your AI account']);
  const at = (id, left) => ({ id, left });
  const four = [at('a', 90), at('b', 10), at('c', 50), at('d', 30)];
  assert.deepEqual(nearest(four, (x) => x.left).map((x) => x.id), ['b', 'c', 'd']);
  assert.equal(nearest(four.slice(0, 2), (x) => x.left).length, 2);
});
