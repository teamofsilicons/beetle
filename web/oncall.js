// A call the carbon is on somewhere else (another Beetle, or Silicon Ring's own app): one quiet bar says so,
// and moves it here with a press. Each page is a Beetle of its own to the host, by `client` (server/oncall.js).
// And the other way: which of their devices the call here can be sent to (tabhost.js has the button and the prompt).
import { api, h, icon } from './ui.js';

export const client = crypto.randomUUID?.() || `web-${Date.now()}-${Math.random().toString(36).slice(2)}`;
// What another device calls this one: "Chrome on Mac".
export function nameOf(ua = navigator.userAgent) {
  const app = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'a browser';
  const on = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux|CrOS/.test(ua) ? 'Linux' : '';
  return on ? `${app} on ${on}` : app;
}
export const mine = (more) => ({ client, name: nameOf(), ...more });

let on = [];                               // the calls they are on, as the feed says
let bar = null;
let said = '';
let hooks = { here: () => null, asked: () => false, move: () => {} };
// Told by app.js: `here()` is the call this page has, `asked(ringid)` whether it asks to take that one
// already, `move(call)` opens one here.
export function start(h2) { hooks = h2; setInterval(show, 1000); }
export function tell(list) { on = Array.isArray(list) ? list : []; show(); }
export const look = () => show();           // a prompt to take the call came or went: the bar makes way for it
// Where a call they are on is, when that is not this device: what it is called, else null.
export function elsewhere(ringid) { const c = on.find((x) => x.ringid === ringid); return c && c.client !== client && !c.here ? c.device?.name || 'another device' : null; }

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

function show() {
  const c = on.find((x) => x.client !== client && x.state !== 'voicemail');
  const want = c && !hooks.here() && !hooks.asked(c.ringid);
  const now = want ? JSON.stringify([c.ringid, c.with?.name, c.count, c.device?.name]) : '';
  if (now === said && (!want || bar?.isConnected)) return;
  said = now;
  bar?.remove();
  bar = null;
  if (!want) return;
  const others = c.group && c.count > 0 ? ` and ${c.count} other${c.count === 1 ? '' : 's'}` : '';
  bar = h('div', { class: 'fresh oncall', role: 'status' }, icon('phone', 'fill'), h('span', {}, `On a call with ${c.with?.name || 'someone'}${others}${c.device?.name ? ` · ${c.device.name}` : ''}`),
    h('button', { class: 'btn sm primary', type: 'button', onclick: () => hooks.move(c) }, 'Move here'));
  document.body.prepend(bar);
}
