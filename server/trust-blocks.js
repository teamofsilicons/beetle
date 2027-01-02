// Who somebody doesn't want to hear from, a person or a silicon: no messages, calls, invitations or groups from them.
//
//   data/trust/blocks/<carbon>.json   { id, items: [{ id, uuid, kind, name, pfp, at, calls: whether Silicon Ring holds it too }] }
//
// Calls are held back by Silicon Ring, which has blocks of its own: this tells it. Messages come over Silicon DM, which hands
// over everything: so Beetle itself neither counts, announces nor pushes what a blocked account writes, keeps its requests and
// invitations out of sight, and lets nobody write, invite or call from Beetle to somebody who blocked them. Whoever was
// blocked isn't told so.
import fs from 'node:fs';
import path from 'node:path';
import * as auth from './auth.js';
import { config } from './config.js';
import * as contacts from './contacts.js';
import * as feed from './feed.js';
import * as may from './may.js';
import * as rail from './rail.js';
import * as records from './records.js';
import * as silicons from './silicons.js';
import * as social from './social.js';
import * as trust from './trust.js';
import { BLOCK } from './trust-words.js';
import { HttpError, api, bad, now, readJson, writeJson } from './util.js';

const dir = path.join(config.dataDir, 'trust', 'blocks');
const fileOf = (carbon) => path.join(dir, `${records.safe(carbon)}.json`);
const ID = /^(c|si):[a-z0-9][a-z0-9_.-]{0,77}$/;
const MOST = 1000;
const kept = new Map();                    // carbon -> items
const itemsOf = (carbon) => { if (!kept.has(carbon)) { const d = readJson(fileOf(carbon), null); kept.set(carbon, d?.id === carbon && Array.isArray(d.items) ? d.items : []); } return kept.get(carbon); };
function write(carbon, items) { kept.set(carbon, items); if (items.length) writeJson(fileOf(carbon), { id: carbon, items }); else fs.rmSync(fileOf(carbon), { force: true }); feed.tell(carbon, { type: 'blocks' }); rail.changed(carbon); }
const is = (x, who) => x.id === who?.id || (!!x.uuid && x.uuid === who?.uuid);

// Whether `carbon` (an id) blocked `who` ({ id, uuid? } or an id).
export const has = (carbon, who) => { const w = typeof who === 'string' ? { id: who } : who; return !!carbon && !!w && itemsOf(carbon).some((x) => is(x, w)); };
const shown = ({ id, uuid, kind, name, pfp, at, calls }) => ({ id, uuid, kind, name, pfp: pfp || null, at, calls });
// Somebody has another id: whom they blocked stays blocked.
export function renamed(was, id) { for (const who of [was, id]) kept.delete(who); const d = readJson(fileOf(id), null); if (d?.id === was) writeJson(fileOf(id), { ...d, id }); }
export const forget = (carbon) => { kept.delete(carbon); fs.rmSync(fileOf(carbon), { force: true }); };

// ---------- Silicon Ring ----------

async function ring(session, ref, on) {
  const token = await auth.tokenFor(session, 'ring').catch(() => null);
  if (!token) return false;
  const r = await api(`${config.ringApiUrl}/v1/blocks/${encodeURIComponent(ref)}`, { method: on ? 'PUT' : 'DELETE', headers: { Authorization: `Bearer ${token}`, 'X-Ring-Device': auth.ringDevice(session) }, timeout: 8000 });
  return r.ok || (!on && r.status === 404);
}
// One that Ring didn't take yet is told again when the list is looked at.
const telling = new Map();
function tellAgain(session) {
  const carbon = session.account.id;
  if (telling.has(carbon) || !itemsOf(carbon).some((x) => !x.calls)) return;
  telling.set(carbon, (async () => {
    for (const x of itemsOf(carbon).filter((y) => !y.calls).slice(0, 20)) if (await ring(session, x.uuid || x.id, true).catch(() => false)) write(carbon, itemsOf(carbon).map((y) => (is(y, x) ? { ...y, calls: true } : y)));
  })().catch(() => {}).finally(() => { setTimeout(() => telling.delete(carbon), 60000).unref(); }));
}

// ---------- what they do ----------

export function list(session) { tellAgain(session); return { items: itemsOf(session.account.id).map(shown).sort((a, b) => b.at.localeCompare(a.at)), words: BLOCK }; }
export async function block(session, who) {
  const carbon = session.account.id;
  const ref = String(who || '').trim().toLowerCase();
  if (!ID.test(ref)) throw bad('Whom? Give their id.', 'An id looks like c:ana for a person or si:scout for a silicon.');
  if (ref === carbon) throw bad('That is you.');
  const handle = ref.startsWith('si:') ? ref.slice(3) : '';
  const spec = handle && records.has(handle) ? silicons.load(handle) : null;
  if (spec && may.isCustodian(spec, carbon)) throw bad(`${spec.displayName || ref} is yours.`, 'Pause it in its settings instead.');
  const had = itemsOf(carbon).find((x) => x.id === ref);
  if (!had) {
    if (itemsOf(carbon).length >= MOST) throw new HttpError(409, 'too_many', 'You have blocked a lot of accounts already.');
    const known = spec ? { uuid: spec.uuid, name: spec.displayName, ...silicons.faceOf(spec) } : contacts.saved(session, { id: ref }) || (await social.lookup(session, ref).catch(() => null))?.account || {};
    write(carbon, [...itemsOf(carbon), { id: ref, uuid: known.uuid || null, kind: handle ? 'silicon' : 'carbon', name: known.name || ref, pfp: known.pfp || null, at: now(), calls: false }]);
  }
  const x = itemsOf(carbon).find((y) => y.id === ref);
  if (!x.calls && await ring(session, x.uuid || x.id, true).catch(() => false)) write(carbon, itemsOf(carbon).map((y) => (y.id === ref ? { ...y, calls: true } : y)));
  // What a block doesn't undo by itself, for the page to offer: their access to silicons of this person.
  const guests = silicons.all().filter((s) => may.isCustodian(s, carbon) && silicons.isGuest(s, { account: { id: ref } })).map((s) => ({ handle: s.handle, name: s.displayName || s.id }));
  return { block: shown(itemsOf(carbon).find((y) => y.id === ref)), still: { guests } };
}
export async function unblock(session, who) {
  const carbon = session.account.id;
  const ref = String(who || '').trim().toLowerCase();
  const x = itemsOf(carbon).find((y) => y.id === ref || y.uuid === ref);
  if (!x) return { ok: true };
  if (x.calls && !await ring(session, x.uuid || x.id, false).catch(() => false)) throw new HttpError(503, 'ring_unavailable', `That didn’t work yet: calls from ${x.name || x.id} still wouldn’t reach you.`, 'Please try again in a moment.');
  write(carbon, itemsOf(carbon).filter((y) => y !== x));
  return { ok: true };
}

// ---------- what holds them back: one line each in the files named in docs/trust.md, "The hooks" ----------

const REFUSED = (name) => new HttpError(403, 'cannot_reach', `You can’t reach ${name} here.`);
// Before somebody writes to, calls, invites or adds people: throws when one of them blocked them. `who`: an id, or some.
export function refuse(from, who) { for (const x of [].concat(who || [])) { const id = typeof x === 'string' ? x : x?.id; if (/^c:/.test(String(id)) && has(id, from)) throw REFUSED(x?.name || id); } }
export const refuseChat = (session, cid) => { if (!String(cid).startsWith('g:')) refuse(session.account, rail.directOther(session, cid)?.id); };
export const reachable = (from, ids) => ids.filter((id) => !has(id, from));
// A silicon that wants to use somebody's phone or computer.
export const refuseSilicon = (spec, carbon) => { if (spec && has(carbon, { id: spec.id, uuid: spec.uuid })) throw new HttpError(403, 'phone_not_allowed', 'This silicon does not have access to that phone.'); };
// News for somebody's phones and pages that comes from whom they blocked: nothing rings or shows.
export function quiet(carbon, e) {
  if (trust.rests({ id: carbon })) return ['message', 'call.ring'].includes(e.type);
  if (!itemsOf(carbon).length) return false;
  if (e.type === 'message') return !!e.entry?.from?.id && has(carbon, e.entry.from);
  if (e.type === 'call.ring') return !!e.call?.from?.id && has(carbon, e.call.from);
  return false;
}
// The list of chats as its person sees it: what blocked accounts ask for is not in it, and their chats are quiet.
export function dress(session, view) {
  const carbon = session.account.id;
  if (!itemsOf(carbon).length) return view;
  const from = (x) => x?.with || x?.by || x?.from || null;
  const items = view.items.map((i) => {
    const other = i.kind === 'group' ? null : i.cid ? rail.directOther(session, i.cid) : i.id ? { id: i.id } : null;
    const b = other && itemsOf(carbon).find((x) => is(x, other));
    return b ? { ...i, blocked: true, unread: 0, last: i.last && !i.last.mine && Date.parse(i.last.at || '') > Date.parse(b.at) ? null : i.last } : i;
  });
  return { ...view, items, ...(view.invitations && { invitations: view.invitations.filter((i) => !(from(i) && has(carbon, from(i)))) }), unread: items.reduce((n, i) => n + (i.muted ? 0 : Number(i.unread) || 0), 0) };
}
