// A copy of everything Beetle has about somebody, and of what the other apps of Silicon let Beetle read for them: one zip
// file, made in the background, there for seven days.
//
//   data/trust/copies/<uuid>.json   { uuid, id, state: 'making' | 'ready' | 'failed', at, done, until, size, parts: [{ file, what, note? }] }
//   data/trust/copies/<uuid>.zip
//
// JSON, so that another app can read it, and a README that says what is what. No passwords, keys or push tokens are in it:
// they open doors and say nothing about anybody. What another module keeps it adds itself, with `part`.
import fs from 'node:fs';
import path from 'node:path';
import * as auth from './auth.js';
import * as chats from './chats.js';
import * as computer from './computer.js';
import { config } from './config.js';
import * as contacts from './contacts.js';
import * as custom from './custom.js';
import * as dm from './dm.js';
import * as feed from './feed.js';
import * as home from './home.js';
import * as logbook from './logbook.js';
import * as may from './may.js';
import * as mutes from './mutes.js';
import * as notify from './notify.js';
import * as phone from './phone.js';
import * as rail from './rail.js';
import * as records from './records.js';
import * as reports from './reports.js';
import * as ring from './ring.js';
import * as silicons from './silicons.js';
import * as social from './social.js';
import * as sup from './supervisor.js';
import * as acts from './trust-acts.js';
import * as blocks from './trust-blocks.js';
import * as leave from './trust-leave.js';
import * as limits from './trust-limits.js';
import { DATA } from './trust-words.js';
import * as trust from './trust.js';
import * as zip from './trust-zip.js';
import { HttpError, notFound, now, readJson, writeJson } from './util.js';

const DAY = 86400e3;
const KEPT = 7 * DAY;
const MESSAGES = 200000;                   // the most of one copy, and of one chat PAGES pages of a hundred
const PAGES = 500;
const CALLS = 5000;
const SPOKEN = 1000;                       // calls whose words are read, the newest first
const dir = path.join(config.dataDir, 'trust', 'copies');
const fileOf = (uuid, kind) => path.join(dir, `${uuid}.${kind}`);
const making = new Map();                  // uuid -> the promise of the one being made
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const stateOf = (uuid) => {
  const c = readJson(fileOf(uuid, 'json'), null);
  if (!c) return null;
  if (c.state === 'ready' && Date.parse(c.until) < Date.now()) return null;
  return c.state === 'making' && !making.has(uuid) ? { ...c, state: 'failed' } : c;      // Beetle was restarted meanwhile
};
const shown = (c) => (c ? { state: c.state, at: c.at, done: c.done || null, until: c.until || null, size: c.size || null, file: c.state === 'ready' ? '/api/my-data/copy/file' : null, parts: c.parts || [] } : null);

export async function look(session) {
  const { title, copy, birthday } = DATA;
  const day = trust.birthdayOf(session.account);
  return { title, birthday: day ? { day, ...birthday } : null, copy: { ...(shown(stateOf(session.account.uuid)) || { state: 'none' }), words: copy }, ...(await leave.look(session)) };
}

// ---------- what goes in ----------

const extra = [];
// Another module's part: fn(session) -> what to write, or null. `what`: a line for the README.
export const part = (file, what, fn) => { extra.push({ file, what, fn }); };
const pretty = (x) => `${JSON.stringify(x, null, 2)}\n`;
const nameOf = (text) => String(text || 'chat').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'chat';
const write = (out, text) => (out.write(text) ? null : new Promise((done) => { out.once('drain', done); out.once('close', done); }));
const message = (e) => ({
  at: e.at, from: e.from?.id || null, name: e.from?.name || null, text: e.text || '', ...(e.edited_at ? { edited_at: e.edited_at } : {}), ...(e.reply ? { answers: e.reply.id } : {}), id: e.id,
  ...(e.attachments?.length ? { files: e.attachments.map((a) => ({ name: a.name || null, kind: a.voice ? 'voice note' : a.kind, size: a.size || null, link: a.link || (/^https:/.test(a.url || '') ? a.url : null), ...(a.transcript ? { said: a.transcript } : {}) })) } : {}),
  ...(e.reactions?.length ? { reactions: e.reactions.map((r) => ({ emoji: r.emoji, count: r.count, mine: r.mine })) } : {}),
});

// Every chat of theirs on Silicon DM, newest message first, a page at a time.
async function chatsInto(z, session, say) {
  const list = [];
  for (let cursor = '', i = 0; i < 50; i += 1) {
    const page = await dm.request(session, 'GET', `/conversations?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    list.push(...(page.items || []));
    cursor = page.next_cursor || '';
    if (!cursor) break;
  }
  let left = MESSAGES;
  const index = [];
  for (const [n, c] of list.entries()) {
    const chat = social.chatOf(c, session);
    const file = `chats/${String(n + 1).padStart(3, '0')}-${nameOf(chat.title)}.json`;
    const d = c.draft_version ? await dm.draft(session, chat.id).catch(() => null) : null;
    const begun = d?.message_content || d?.attachments?.length ? d : null;       // written, and not sent yet. One that was sent is there and empty
    let count = 0;
    let cut = false;
    await z.add(file, async (out) => {
      await write(out, `{\n"chat": ${JSON.stringify({ id: chat.id, title: chat.title, kind: chat.kind, people: (chat.members || []).map((m) => ({ id: m.id, name: m.name })) })},\n${begun ? `"not_sent_yet": ${JSON.stringify({ text: begun.message_content || '', files: (begun.attachments || []).map((a) => a.name).filter(Boolean), at: begun.updated_at || null })},\n` : ''}"messages": [`);
      for (let cursor = '', i = 0; ; i += 1) {
        if (i >= PAGES || left <= 0) { cut = true; break; }
        const page = await chats.historyPage(session, chat.id, { silicon: chat.kind === 'silicon' }, { peek: true, before: cursor });
        for (const e of page.entries.reverse()) { await write(out, `${count ? ',' : ''}\n${JSON.stringify(message(e))}`); count += 1; left -= 1; }
        cursor = page.older || '';
        if (!cursor) break;
      }
      await write(out, '\n]}\n');
    });
    index.push({ file, title: chat.title, kind: chat.kind, messages: count, ...(cut ? { note: 'Only the newest: it is longer than fits in here.' } : {}) });
    say();
  }
  await z.add('chats/index.json', pretty(index));
  return index.some((i) => i.note) ? 'Very long chats have only their newest messages in here.' : '';
}
async function callsInto(z, session, say) {
  const calls = [];
  for (let cursor = ''; calls.length < CALLS;) {
    const got = await ring.history(session, { limit: '200', cursor }, { fresh: false });
    calls.push(...(got?.items || []));
    cursor = got?.next_cursor || '';
    if (!cursor) break;
  }
  await z.add('calls/calls.json', pretty(calls));
  for (const call of calls.filter((c) => c.state === 'ended' && (c.participants || []).length > 1).slice(0, SPOKEN)) {
    const lines = [];
    for (let after = 0, i = 0; i < 100; i += 1) {
      const got = await ring.transcript(session, call.ringid, after).catch(() => null);
      const items = got?.items || [];
      lines.push(...items);
      const next = Number(got?.next_after_seq) || items.at(-1)?.seq || 0;
      if (!items.length || next <= after) break;
      after = next;
    }
    if (lines.length) await z.add(`calls/said/${String(call.created_at || '').slice(0, 10)}-${nameOf(call.ringid)}.json`, pretty(lines));
    say();
  }
  return calls.length >= CALLS ? 'Only the newest 5,000 calls.' : '';
}
async function siliconsInto(z, session, say) {
  const mine = silicons.all().filter((s) => may.isCustodian(s, session.account.id));
  for (const spec of mine) {
    const at = `silicons/${spec.handle}`;
    const { dir: _, ...settings } = open(spec);
    await z.add(`${at}/settings.json`, pretty(settings));
    await z.add(`${at}/shared-with.json`, pretty(await social.shareState(session, spec, '')));
    for (const f of await silicons.listFiles(spec).catch(() => [])) { const text = await silicons.readTextFile(spec, f.path).catch(() => null); if (text !== null) await z.add(`${at}/${f.path}`, text); }
    const look_ = custom.read({ handle: spec.handle, carbon: spec.owner });
    if (look_) await z.add(`${at}/its-page.json`, pretty(custom.contentOf(look_)));
    await z.add(`${at}/log.txt`, (out) => logbook.writeAll(spec.handle, out));
    say();
  }
  await z.add('silicons/shared-with-me.json', pretty(silicons.all().filter((s) => silicons.isGuest(s, session)).map((s) => ({ id: s.id, name: s.displayName, whose: s.owner }))));
  return '';
}
// Chats kept here and not on Silicon DM: of a sign-in without it, and from before.
async function localChatsInto(z, session) {
  for (const s of silicons.all()) {
    if (!fs.existsSync(path.join(config.dataDir, 'chats', s.handle, `${records.safe(session.account.id)}.jsonl`))) continue;
    await z.add(`chats/on-beetle-${s.handle}.json`, pretty(sup.history(s.handle, session.account.id, 1e6).entries.map(message)));
  }
  return '';
}
const SECRET = /^(sid|install|machine)$|push|voip|live_start|token|key|secret|^stk/i;
const open = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !SECRET.test(k)));
function devices(carbon) {
  const { devices: list, heard, ...rest } = phone.read(carbon);
  return { ...rest, devices: Object.values(list).map(open) };
}
const account = (session) => {
  const { uuid, id, display_name: name, pfp_url: photo, timezone: zone } = session.account;
  const t = trust.get(uuid);
  return {
    uuid, id, name, photo: photo || null, time_zone: zone || null, home: !!records.home(id),
    signed_in: auth.signIns().filter((s) => s.account.uuid === uuid || s.account.id === id).map((s) => ({ since: s.created_at || null, apps: Object.keys(s.tokens?.apps || {}) })),
    age: t?.age ? { ...t.age, note: `That you are 18 or over, when you told us, and how.${t.birthday ? ' From your birth date we kept the day and the month, and not the year.' : ''}` } : null,
    birthday: trust.birthdayOf(session.account), agreed: t?.agreed || [],
  };
};

const PARTS = [
  ['account.json', 'Who you are here, what you agreed to and when', (s) => account(s)],
  ['home.json', 'The AI accounts in your Home, and how your silicons pick a model', async (s) => { const h = await home.view(s.account.id).catch(() => null); const { user, walled, ...rest } = records.home(s.account.id) || {}; return records.home(s.account.id) ? { ...rest, connected: (h?.connected || []).map((a) => ({ provider: a.providerName || a.provider, label: a.label || null, email: a.email || null })) } : null; }],
  ['contacts.json', 'Your contacts, from Silicon DM', async (s) => { if (!(await dm.available(s).catch(() => false))) return null; await contacts.read(s).catch(() => {}); return contacts.list(s); }],
  ['list-of-chats.json', 'What is in your list of chats, pinned, hidden and muted', (s) => ({ ...(readJson(path.join(config.dataDir, 'rail', `${records.safe(s.account.id)}.json`), {}) || {}), muted: mutes.all(s.account.id) })],
  ['phones-and-computers.json', 'Your devices, what each silicon may use on them, your places, rules and widgets', (s) => devices(s.account.id)],
  ['asked-of-your-computers.json', 'What silicons asked of your computers', (s) => computer.log(s, { limit: 1000 }).entries],
  ['asked-for-silicons.json', 'Silicons that yours asked you to make', (s) => readJson(path.join(config.dataDir, 'silicon-requests', `${records.safe(s.account.id)}.json`), null)],
  ['reports.json', 'What you reported, and what came of it', (s) => reports.mine(s).items],
  ['decisions.json', 'What our team decided about you, and what you answered', (s) => acts.mine(s.account)],
  ['how-loud.json', 'When your account is muted, and its quiet hours', (s) => { const n = notify.get(s.account.id); return n.mute || n.quiet ? n : null; }],
  ['blocked.json', 'Whom you blocked', (s) => blocks.list(s).items],
];
const FOLDERS = [
  ['silicons/', 'Each of your silicons: its settings, prompts, memories, page and log', siliconsInto],
  ['chats/', 'Every chat, a file each, the newest message first. From Silicon DM', async (z, s, say) => (await dm.available(s).catch(() => false) ? chatsInto(z, s, say) : localChatsInto(z, s))],
  ['calls/', 'Your calls, and what was said on them. From Silicon Ring', async (z, s, say) => (await ring.available(s) ? callsInto(z, s, say) : 'Beetle isn’t signed in to Silicon Ring for you.')],
];
const ELSEWHERE = [
  'The files you and your silicons sent are in your Silicon Briefcase. The chats name each with its link.',
  'Recordings of calls are in Silicon Ring: open a call in Beetle to hear it.',
  'Your account itself, with its email and sign-ins: accounts.teamofsilicons.com/settings.',
  'Other files that a silicon made in its folder: ask it to put them in your Briefcase.',
  'What only works inside Beetle: the keys of your sign-ins, the addresses your devices get notifications at, and the mark that keeps a device from being listed twice.',
];
const readme = (session, parts) => `# Your data in Beetle

A copy for ${session.account.display_name || session.account.id} (${session.account.id}), made on ${new Date().toUTCString()}.

${parts.map((p) => `- ${p.file}: ${p.what}.${p.note ? ` ${p.note}` : ''}`).join('\n')}

Not in here:

${ELSEWHERE.map((l) => `- ${l}`).join('\n')}

Messages and calls hold what others wrote and said to you too. Keep this file where nobody else gets at it.

Why we keep what we keep, and for how long: ${config.publicUrl || 'https://beetle.teamofsilicons.com'}/privacy
`;

// ---------- making it ----------

export function make(session) {
  const { uuid, id } = session.account;
  if (!UUID.test(String(uuid))) throw new HttpError(409, 'no_account', 'Silicon Accounts didn’t say who you are.', 'Sign out and in again.');
  if (making.has(uuid)) return shown(stateOf(uuid));
  limits.take('copies', uuid);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  let state = { uuid, id, state: 'making', at: now(), parts: [] };
  const save = (more) => { state = { ...state, ...more }; writeJson(fileOf(uuid, 'json'), state); feed.tell(id, { type: 'my_data' }); };
  save({});
  const job = (async () => {
    const tmp = fileOf(uuid, 'part');
    const z = zip.open(tmp);
    const parts = [];
    try {
      for (const [file, what, fn] of [...PARTS, ...extra.map((x) => [x.file, x.what, x.fn])]) {
        let note = '';
        let data = null;
        try { data = await fn(session); } catch { note = 'It could not be read this time.'; }
        if (data === null && !note) continue;
        if (data !== null) await z.add(file, pretty(data));
        parts.push({ file, what, ...(note ? { note } : {}) });
      }
      for (const [file, what, fn] of FOLDERS) {
        let note;
        try { note = await fn(z, session, () => {}); } catch (e) { if (z.broken) throw e; note = 'Not all of it could be read this time.'; }
        parts.push({ file, what, ...(note ? { note } : {}) });
      }
      await z.add('README.md', readme(session, parts));
      const size = await z.end();
      if (!fs.existsSync(fileOf(uuid, 'json'))) { fs.rmSync(tmp, { force: true }); return; }      // deleted meanwhile
      fs.renameSync(tmp, fileOf(uuid, 'zip'));
      save({ state: 'ready', done: now(), until: new Date(Date.now() + KEPT).toISOString(), size, parts });
    } catch (e) {
      z.stop();
      fs.rmSync(tmp, { force: true });
      console.error(`[beetle] A copy of somebody's data could not be made: ${e.message}`);
      if (fs.existsSync(fileOf(uuid, 'json'))) save({ state: 'failed', done: now() });
    }
  })().finally(() => making.delete(uuid));
  making.set(uuid, job);
  return shown(state);
}
export const done = (uuid) => making.get(uuid) || Promise.resolve();
export function serve(session, res) {
  const c = stateOf(session.account.uuid);
  const file = fileOf(session.account.uuid, 'zip');
  if (c?.state !== 'ready' || !fs.existsSync(file)) throw notFound('There is no copy to download. Make one first.');
  res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': fs.statSync(file).size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `attachment; filename="beetle-${nameOf(session.account.id)}-${c.done.slice(0, 10)}.zip"` });
  const from = fs.createReadStream(file);
  from.on('error', () => res.destroy());
  res.on('close', () => from.destroy());
  from.pipe(res);
}
export function drop(session) { for (const k of ['json', 'zip', 'part']) fs.rmSync(fileOf(session.account.uuid, k), { force: true }); feed.tell(session.account.id, { type: 'my_data' }); return { ok: true }; }
// Copies whose seven days are over (trust-clean.js).
export function sweep(at = Date.now()) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { return 0; }
  let n = 0;
  for (const f of names) {
    const uuid = f.slice(0, -5);
    const c = readJson(path.join(dir, f), null);
    if (making.has(uuid) || (c?.state === 'ready' ? Date.parse(c.until) : Date.parse(c?.done || c?.at || 0) + KEPT) > at) continue;
    for (const k of ['json', 'zip', 'part']) fs.rmSync(fileOf(uuid, k), { force: true });
    n += 1;
  }
  return n;
}
