// What of the page is counted beside the buttons (measure.js, docs/analytics.md): what somebody did, as the request that did
// it ended, and a choice they changed. Names from server/measure-names.json alone. Of a request only its kind is looked at:
// never an id, a title, a name or a word in it.
import * as measure from './measure.js';
import * as prefs from './prefs.js';
import { onAsked } from './ui.js';

const onOff = (v) => (v ? 'on' : 'off');
const ALLOW = { always: 'always', ask: 'ask', deny: 'never', folders: 'folders' };
const CAPS = { files: 'device_files', terminal: 'device_terminal', apps: 'device_apps', screen: 'device_screen', notify: 'device_notices' };
const first = (map) => Object.values(map || {})[0];
const MODELS = (b) => {
  const model = first(b.models);
  const how = first(b.modelOptions);
  return [...(model ? [['model', model]] : []), ...(how ? [['thinking', how.effort || 'default'], ['fast', how.fastMode === undefined ? 'default' : onOff(how.fastMode)]] : [])];
};
const CHAT = '/api/(?:silicons|chats)/[^/]+';

// [method, address, the feature]: done, or failed with our own error code.
const DID = [
  ['PATCH', `${CHAT}/chat/messages/[^/]+`, 'edit'], ['DELETE', `${CHAT}/chat/messages/[^/]+`, 'delete'],
  ['PUT', `${CHAT}/chat/messages/[^/]+/reaction`, (b) => (b.emoji && !b.remove ? 'reaction' : null)],
  ['PUT', `${CHAT}/chat/messages/[^/]+/pin`, 'pin'], ['POST', `${CHAT}/chat/messages/[^/]+/pin`, 'pin'],
  ['POST', '/api/chat/forward', 'forward'],
  ['POST', '/api/chats', (b) => (b.title || b.members?.length > 1 ? 'make_group' : null)],
  ['POST', '/api/silicons', 'make_silicon'], ['POST', '/api/silicon-requests/[^/]+/create', 'make_silicon'],
  ['PATCH', '/api/silicons/[^/]+/minds', 'change_dna'],
  ['POST', '/api/silicons/[^/]+/share', (b) => (b.action === 'invite' ? 'share_silicon' : null)],
  ['POST', '/api/orgs', 'make_org'],
  ['POST', '/api/sticker-packs(?:/[^/]+/stickers)?', 'make_sticker'],
];
// [method, address, the choices it made]: only once it was kept.
const CHOSE = [
  ['PUT', '/api/rail/[^/]+/mute', (b) => [['chat_notifications', b.muted ? 'none' : 'all']]],
  ['PUT', '/api/notify', (b) => ('quiet' in b ? [['quiet_hours', onOff(b.quiet)]] : [])],
  ['PUT', '/api/phone/attention', (b) => [['phone_hears', b.phone]]],
  ['PUT', '/api/phone/access/silicons/[^/]+', (b) => Object.entries(b.choices || {}).map(([cap, v]) => [CAPS[cap], ALLOW[v]])],
  ['PATCH', '/api/silicons/[^/]+', MODELS],
  ['PUT', '/api/silicons/[^/]+/who', (b) => [...(b.use?.who ? [['silicon_who', b.use.who === 'everyone' ? 'organization' : b.use.people?.length || b.use.teams?.length ? 'chosen' : 'only_me']] : []), ...('open' in b ? [['silicon_open_to_all', onOff(b.open)]] : [])]],
  ['PATCH', '/api/org/settings', (b) => [...(b.use ? [['org_new_silicons', b.use]] : []), ...(b.guests ? [['org_guests', b.guests]] : [])]],
];
// [method, address, the control]: a press that is this one request, whichever of our buttons or menus it was made with.
const yesNo = (yes, no) => (b) => (['yes', 'accept'].includes(b.answer) ? yes : no);
const PRESSED = [
  ['POST', `${CHAT}/chat/stop`, 'composer.stop'], ['POST', '/api/silicons/[^/]+/chat/fresh', 'composer.fresh'],
  ['POST', '/api/silicons/[^/]+/action', (b) => ({ pause: 'silicon.pause', resume: 'silicon.start', restart: 'silicon.restart' })[b.action]],
  ['PUT', '/api/silicons/[^/]+/who', () => 'silicon.who'], ['PATCH', '/api/silicons/[^/]+/minds', () => 'silicon.dna_edit'], ['POST', '/api/silicons/[^/]+/minds/undo', () => 'silicon.dna_back'],
  ['PATCH', '/api/silicons/[^/]+', (b) => (b.models || b.modelOptions ? 'silicon.model' : 'displayName' in b ? 'silicon.rename' : null)],
  ['POST', '/api/silicon-requests/[^/]+/create', 'silicon.yes'], ['POST', '/api/silicon-requests/[^/]+/decline', 'silicon.no'],
  ['POST', '/api/silicons/adopt', 'create.reuse'],
  ['POST', '/api/chats/[^/]+/members', 'group.add'], ['POST', '/api/chats/[^/]+/leave', 'group.leave'], ['PUT', '/api/chats/[^/]+/owners/[^/]+', 'group.owner'], ['PATCH', '/api/chats/[^/]+', (b) => ('title' in b ? 'group.rename' : null)],
  ['POST', '/api/chat-invitations/request/[^/]+/accept', 'list.accept'], ['POST', '/api/chat-invitations/request/[^/]+/decline', 'list.refuse'],
  ['POST', '/api/(?:chat-invitations/(?!request/)[^/]+|org-invites)/[^/]+/accept', 'invite.accept'], ['POST', '/api/(?:chat-invitations/(?!request/)[^/]+|org-invites)/[^/]+/decline', 'invite.refuse'],
  ['POST', '/api/(?:invites/[^/]+/accept|join/[^/]+|org-links/[^/]+/join)', 'invite.accept'],
  ['PUT', '/api/home/routing', 'home.order'],
  ['POST', '/api/phone/requests/[^/]+', (b) => ({ always: 'device.always', deny: 'device.deny', later: null })[b.answer] ?? (b.answer === 'later' ? null : 'device.allow')], ['POST', '/api/computers/asks/[^/]+', yesNo('device.allow', 'device.deny')],
  ['POST', '/api/org/asked/[^/]+', 'org.accept'], ['PATCH', '/api/org/members/[^/]+', (b) => ('role' in b ? 'org.role' : null)],
  ['POST', '/api/org/teams', 'org.team_make'], ['PATCH', '/api/org/teams/[^/]+', (b) => (b.add ? 'org.team_add' : b.remove ? 'org.team_remove' : null)], ['PATCH', '/api/org/settings', (b) => (b.rights ? 'org.rights' : null)],
  ['(?:PUT|DELETE)', '/api/org/members/[^/]+/silicons/[^/]+', 'org.silicon'], ['POST', '/api/org/silicon-requests', 'org.request'], ['POST', '/api/org/leave', 'org.leave'],
  ['DELETE', '/api/org/members/[^/]+/sign-ins/[^/]+', 'settings.sign_out_device'], ['POST', '/api/auth/logout', 'settings.sign_out'],
];
const rule = (list) => list.map(([method, at, what]) => ({ method: new RegExp(`^${method}$`), at: new RegExp(`^${at}$`), what }));
const did = rule(DID);
const chose = rule(CHOSE);
const pressed = rule(PRESSED);
const named = (r, b) => (typeof r?.what === 'function' ? r.what(b) : r?.what);
const find = (list, method, path) => list.find((r) => r.method.test(method) && r.at.test(path));

// ui.js: a request that changes something has ended. `status` 0: there was no answer. `mine`: it was for the account the page is on.
onAsked(asked);
function asked({ method, path, body, status, code, ms, mine }) {
  if (!mine || method === 'GET') return;
  const at = path.split('?')[0];
  const b = body && !(body instanceof Blob) ? body : {};
  const control = named(find(pressed, method, at), b);
  if (control) measure.control(control);
  const name = named(find(did, method, at), b);
  const ok = status >= 200 && status < 300;
  if (name) measure.feature(name, { ms: Math.round(ms), ...(ok ? {} : { result: 'failed', code: code || undefined }) });
  if (ok) for (const [setting, value] of find(chose, method, at)?.what(b) || []) if (setting && value) measure.setting(setting, String(value));
}

// What a message brought along (tabhost.js). `files`: as the chat names them, with what each is.
export function sent(text, files, { ms, error = null } = {}) {
  const how = { ms: Math.round(ms), ...(error ? { result: 'failed', code: error.code || undefined } : {}) };
  const kinds = new Map();
  for (const f of files || []) {
    const kind = f.gif ? 'gif' : f.sticker ? 'sticker' : f.voice ? 'voice_note' : /^(image|video)\//.test(f.mime || f.type || '') ? 'photo' : 'file';
    kinds.set(kind, (kinds.get(kind) || 0) + (Number(f.size) || 0));
  }
  if (String(text || '').trim()) measure.feature('text', how);
  for (const [kind, size] of kinds) measure.feature(kind, { ...how, ...(size ? { size } : {}) });
}

// What they like in this browser, changed by them in Settings: it is kept, and counted where it became another choice.
const SIZE = { 13.5: 'small', 15: 'usual', 17: 'large', 19: 'larger' };
const LIKES = { text: ['text_size', (v) => SIZE[v]], enter: ['return_sends', onOff], sound: ['sounds', onOff], words: ['notification_words', onOff], rings: ['ringing', onOff], still: ['quiet_hours', onOff] };
export function like(change) {
  const was = prefs.all();
  for (const [key, v] of Object.entries(change)) if (LIKES[key] && was[key] !== v) measure.setting(LIKES[key][0], LIKES[key][1](v));
  prefs.set(change);
}
