// A call the carbon is on somewhere else (another Beetle, or Silicon Ring's own app): one quiet bar says so,
// and moves it here with a press. A call that goes on without them in the group on screen has the same bar, to join it. Each page is a Beetle of its own to the host, by `client` (server/oncall.js).
// And the other way: which of their devices the call here can be sent to (tabhost.js has the button and the prompt).
import { api, h, icon } from './ui.js';
import { account, onSwitch } from './whose.js';

export const client = crypto.randomUUID?.() || `web-${Date.now()}-${Math.random().toString(36).slice(2)}`;
// What another device calls this one: "Chrome on Mac".
export function nameOf(ua = navigator.userAgent) {
  const app = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'a browser';
  const on = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux|CrOS/.test(ua) ? 'Linux' : '';
  return on ? `${app} on ${on}` : app;
}
export const mine = (more) => ({ client, name: nameOf(), ...more });

const all = new Map();                     // account -> the calls they are on as that one, as the feed says
const on = () => [...(all.get(account()) || []), ...[...all].filter(([of]) => of !== account()).flatMap(([, list]) => list)];
let bar = null;
let said = '';
let open = [];                             // the calls of their groups that go on without them
let hooks = { place: () => '', here: () => null, asked: () => false, move: () => {}, at: () => null, join: () => {}, changed: () => {} };
// Told by app.js: `here()` is the call this page has, `asked(ringid)` whether it asks to take that one
// already, `move(call)` opens one here (`call.of`: as which account), `place(of)` is what an account is called while there are several. `at()` is the chat on screen, `join(call)` joins the one going on in it, and
// `changed()` hears that those changed (the list of chats marks them).
onSwitch(() => { open = []; show(); });
export function start(h2) { hooks = h2; setInterval(show, 1000); }
export function tell(list, of = account()) { if (Array.isArray(list) && list.length) all.set(of, list.map((c) => ({ ...c, of }))); else all.delete(of); show(); }
export function goOn(list) { open = Array.isArray(list) ? list : []; show(); hooks.changed(); }
export const going = (cid) => (cid && open.find((c) => c.cid === cid)) || null;
export const look = () => show();           // a prompt to take the call came or went: the bar makes way for it
// Where a call they are on is, when that is not this device: what it is called, else null.
export function elsewhere(ringid) { const c = on().find((x) => x.ringid === ringid); return c && c.client !== client && !c.here ? c.device?.name || 'another device' : null; }

// Their other devices, as { id, name, icon, ring } to send a call to; `ring`: Ring's app is on this very device
// (or may be): a call can be opened in it from here, where its address is known.
const ICON = { ios: 'device-mobile', android: 'device-mobile', ipados: 'device-tablet', macos: 'laptop', windows: 'desktop', linux: 'desktop', web: 'browser' };
const HERE = () => { const ua = navigator.userAgent; return /iPhone/.test(ua) ? 'ios' : /iPad/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1) ? 'ipados' : /Android/.test(ua) ? 'android' : /Mac/.test(ua) ? 'macos' : null; };
export async function places() {
  const { devices } = await api('/api/calls/devices');
  const ring = devices.filter((d) => d.app === 'Ring' && d.platform === HERE());
  return {
    ring: ring.length ? { id: ring.length === 1 && ring[0].reachable ? ring[0].id : null } : null,
    to: devices.filter((d) => d.reachable && !(ring.length === 1 && d === ring[0])).map((d) => ({ id: d.id, name: d.name || d.app, icon: ICON[d.platform] || 'devices', label: d.app === 'Ring' ? `${d.name || 'Ring'} · Ring` : d.name || d.app })),
  };
}
export const inRing = (ringid) => `com.teamofsilicons.ring:/call/${encodeURIComponent(ringid)}`;

// "Ana", "Ana and Bo", "Ana, Bo and 3 others": the first two of `total`.
const among = (names, total) => (total < 3 ? names.slice(0, 2).join(' and ') : `${names.slice(0, 2).join(', ')} and ${total - 2} other${total === 3 ? '' : 's'}`);
function show() {
  const c = on().find((x) => x.client !== client && x.state !== 'voicemail');
  const want = c && !hooks.here() && !hooks.asked(c.ringid);
  const g = want || hooks.here() ? null : going(hooks.at());
  const place = want ? hooks.place(c.of) : '';
  const now = want ? JSON.stringify([c.ringid, c.with?.name, c.count, c.device?.name, place]) : g ? JSON.stringify([g.ringid, g.count, g.on.map((p) => p.name)]) : '';
  if (now === said && (!now || bar?.isConnected)) return;
  said = now;
  bar?.remove();
  bar = null;
  if (g) {
    const names = g.on.map((p) => (/^c:/.test(p.id) ? p.name.split(/\s+/)[0] : p.name));
    bar = h('div', { class: 'fresh oncall', role: 'status' }, icon(g.video ? 'video-camera' : 'phone', 'fill'), h('span', {}, `${among(names, g.count)} ${g.count === 1 ? 'is' : 'are'} on a call`),
      h('button', { class: 'btn sm primary', type: 'button', onclick: () => hooks.join(g) }, 'Join'));
    document.body.prepend(bar);
    return;
  }
  if (!want) return;
  const others = c.group && c.count > 0 ? ` and ${c.count} other${c.count === 1 ? '' : 's'}` : '';
  bar = h('div', { class: 'fresh oncall', role: 'status' }, icon('phone', 'fill'), h('span', {}, ['On a call with ' + (c.with?.name || 'someone') + others, place, c.device?.name].filter(Boolean).join(' · ')),
    h('button', { class: 'btn sm primary', type: 'button', onclick: () => hooks.move(c) }, 'Move here'));
  document.body.prepend(bar);
}
