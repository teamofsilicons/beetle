// The carbon's phones and computers, from the web: what a silicon asks to use of them (a prompt,
// answered here or on the device), and the changes to who may use what (shown in devices.js).
//
// Each part of a device (notifications, location, its calendar, a Mac's terminal…) is given
// silicon by silicon: Always allow, Ask each time or Deny. Choosing one here is all it takes for a phone, unless the phone's own setting for
// it is off (Android's location permission, say): that can only be turned on from the phone, so
// Beetle sends it a notification and says so here. What reaches into a Mac or PC is allowed on it alone.
import { api, h, icon, avatar, modal, oops, toast } from './ui.js';
import * as notify from './notify.js';
import { onSwitch } from './whose.js';

export const ICONS = {
  notify: 'bell', location: 'map-pin', bluetooth: 'bluetooth', wifi: 'wifi-high', triggers: 'lightning', widgets: 'squares-four',
  sensors: 'gauge', apps: 'stack', calendar: 'calendar-blank', reminders: 'check-square', contacts: 'address-book', health: 'heartbeat', photos: 'image', media: 'music-notes', device: 'faders', clipboard: 'clipboard-text',
  terminal: 'terminal-window', files: 'folder', control: 'cursor-click', screen: 'monitor', automation: 'magic-wand',
};
const enc = encodeURIComponent;

let now = null;                             // what /api/phone last said
let open = null;                            // the id of the request whose prompt is up
const watchers = new Set();                 // told when it changed: Devices, while it is open
const passed = new Set();                   // prompts closed without an answer: not put up again on this page

export const state = () => now;
export const installed = () => !!now?.installed;
export const onChange = (fn) => { watchers.add(fn); return () => watchers.delete(fn); };
export const nameOf = (handle, id) => now?.silicons.find((s) => s.handle === handle)?.name || id || handle;
const labelOf = (cap) => now?.caps?.find((c) => c.id === cap)?.label || cap;
const listed = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const face = (s, size) => avatar({ id: s.id, uuid: s.uuid, displayName: s.name, pfp: s.pfp, seed: s.seed }, size);

export function took(next) {
  now = next;
  for (const fn of watchers) fn();
  for (const key of [...shown]) if (!now.requests.some((q) => q.id === key)) { notify.clear(`access:${key}`); shown.delete(key); }
  prompt();
}

// Read at the start, and whenever the host says something about the phone changed.
let reading = null;
export function load() {
  reading ||= api('/api/phone').then(took, () => {}).finally(() => { reading = null; });
  return reading;
}

// ---------- a silicon asks ----------

const shown = new Set();                    // requests this browser has put a notification up for
onSwitch((was) => { now = null; open = null; reading = null; passed.clear(); for (const id of shown) notify.clear(`access:${id}`, was); shown.clear(); });

// One prompt at a time, the oldest first.
function prompt() {
  if (open || !now?.requests?.length) return;
  const q = now.requests.find((x) => !passed.has(x.id));
  if (!q) return;
  open = q.id;
  if (!shown.has(q.id)) {
    shown.add(q.id);
    notify.show(`access:${q.id}`, { id: q.id, title: q.title || `${q.silicon.name} asks for access`, body: q.title ? q.text : q.says, sticky: true, onOpen: () => window.focus() });
  }
  // Each part it asks for can be left out. What only the computer itself can allow has no box here.
  const picked = new Set(q.caps);
  const there = q.caps.filter((c) => q.only_there.includes(c));
  const onlyThere = there.length === q.caps.length;
  const each = canAsk(q);
  const reply = async (word) => {
    const caps = ['always', 'each'].includes(word) ? q.caps.filter((c) => picked.has(c) && !there.includes(c)) : q.caps;
    if (!caps.length) { toast('Choose at least one.'); return false; }
    const got = await api(`/api/phone/requests/${enc(q.id)}`, { method: 'POST', body: { answer: word, caps } }).catch((e) => {
      if (e.status !== 404) throw e;        // answered on the device meanwhile
      return null;
    });
    notify.clear(`access:${q.id}`);
    return got || { gone: true };
  };
  modal({
    title: q.title || `${q.silicon.name} asks for access`,
    body: h('div', { class: 'ask-access' },
      h('div', { class: 'ask-who' }, face(q.silicon, 'lg'), h('p', { class: 'ask-why' }, q.title ? q.text : q.says)),
      h('ul', { class: 'cap-list' }, q.caps.map((cap) => capLine(cap, there.includes(cap) ? { note: onlyThere ? '' : `You allow this one on ${q.source.name}` } : { picked: q.caps.length > 1 ? picked : null }))),
      onlyThere ? h('p', { class: 'ask-there' }, icon('laptop'), `To allow it, open Beetle on ${q.source.name}.`) : null),
    actions: [
      { label: 'Not now', kind: 'ghost', run: () => reply('later') },
      { label: 'Deny', run: () => reply('deny') },
      each ? { label: 'Ask each time', run: () => reply('each') } : null,
      onlyThere ? null : { label: 'Always allow', kind: 'primary', run: () => reply('always') },
    ],
  }).then((got) => {
    open = null;
    if (!got) passed.add(q.id);             // closed: it waits in Devices, and on the device
    if (got?.gone) return load();
    if (got?.answered) {
      took(got);
      onPhone(got.answered.on_phone);
    } else prompt();
    return null;
  });
}

function capLine(cap, { picked = null, note = '' } = {}) {
  const c = now.caps.find((x) => x.id === cap) || { id: cap, label: cap, about: '' };
  const kids = [icon(ICONS[cap] || 'device-mobile'),
    h('div', { class: 'grow' }, h('b', {}, c.label), h('small', {}, note || (c.on_phone === false ? `${c.about}. Turned on from your phone.` : c.about)))];
  if (!picked) return h('li', { class: 'cap-line' }, kids);
  return h('li', {}, h('label', { class: 'cap-line' }, kids, h('span', { class: 'switch' }, h('input', { type: 'checkbox', checked: true, 'aria-label': c.label, onchange: (e) => { if (e.target.checked) picked.add(cap); else picked.delete(cap); } }), h('i', {}))));
}

// Whether the devices it is about can ask each time, for something that can be asked about.
export function canAsk(q) {
  const on = now.devices.filter((d) => !q.source || d.id === q.source.id);
  return on.some((d) => d.can_ask) && q.caps.some((c) => c !== 'notify' && !q.only_there.includes(c));
}

// The same answers from Devices.
export const answer = (q, word) => api(`/api/phone/requests/${enc(q.id)}`, { method: 'POST', body: { answer: word, caps: q.caps.filter((c) => !['always', 'each'].includes(word) || !q.only_there.includes(c)) } })
  .then((got) => { took(got); onPhone(got.answered?.on_phone); }, (e) => { if (e.status !== 404) throw e; return load(); });

// What was just allowed is off in the phone's own settings: only the phone can turn it on.
function onPhone(caps) {
  if (!caps?.length) return;
  const what = listed(caps.map(labelOf));
  modal({
    title: 'One more step, on your phone',
    body: h('div', { class: 'download-get' },
      icon('device-mobile', 'phone-mark'),
      h('p', { class: 'lead' }, `${what} can only be turned on from the phone itself. Beetle sent it a notification: tap it there.`)),
    actions: [{ label: 'OK', kind: 'primary' }],
  });
}

// ---------- who may use what ----------

// An option is [value, words, closed?]; `why` says why a closed one is.
export function seg(options, value, pick, { disabled = false, label = '', why = '' } = {}) {
  return h('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([v, text, closed]) => h('button', {
    type: 'button', 'aria-pressed': String(v === value), disabled: disabled || closed || null, title: closed ? why : null,
    onclick: (e) => {
      if (v === value) return;
      for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));   // at once; drawn again with the answer
      pick(v);
    },
  }, text)));
}

// One menu for a part: Always allow, Ask each time, Deny. `closed`: { <choice>: why it can't be chosen here }.
const WORDS = { always: 'Always allow', ask: 'Ask each time', deny: 'Deny' };
export function menu(value, pick, { closed = {}, options = ['always', 'ask', 'deny'], disabled = false, label = '', why = '' } = {}) {
  const now = value ?? '';
  const more = value === 'folders' ? ['folders', 'Always in folders…'] : value === null || value === undefined ? ['', 'Not chosen yet'] : null;
  return h('select', { class: 'select choice', 'aria-label': label, title: disabled ? why : null, disabled: disabled || null, onchange: (e) => pick(e.target.value) },
    more ? h('option', { value: more[0], selected: true, disabled: true }, more[1]) : null,
    options.map((v) => h('option', { value: v, selected: v === now, disabled: (!!closed[v] && v !== now) || null, title: closed[v] || null }, WORDS[v])));
}

export async function change(path, body) {
  try {
    const got = await api(path, { method: 'PUT', body });
    took(got);
    onPhone(got.changed?.on_phone);
  } catch (e) { oops(e); for (const fn of watchers) fn(); }
}
