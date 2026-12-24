// The carbon's phone, from the web: what a silicon asks to use of it (a prompt, answered here or
// on the phone), and who may use what (Phone access, in the account menu).
//
// Each part of the phone (notifications, location, Bluetooth, Wi-Fi, triggers, widgets) is given
// silicon by silicon. Allowing one here is all it takes, unless the phone's own setting for it is
// off (Android's location permission, say): that can only be turned on from the phone, so Beetle
// sends it a notification and says so here.
import { api, h, icon, avatar, modal, oops } from './ui.js';
import * as notify from './notify.js';

const ICONS = { notify: 'bell', location: 'map-pin', bluetooth: 'bluetooth', wifi: 'wifi-high', triggers: 'lightning', widgets: 'squares-four' };
const enc = encodeURIComponent;

let state = null;                           // what /api/phone last said
let open = null;                            // the id of the request whose prompt is up
let redraw = null;                          // draws Phone access again, while it is open
const passed = new Set();                   // prompts closed without an answer: not put up again on this page

export const installed = () => !!state?.installed;
const labelOf = (cap) => state?.caps?.find((c) => c.id === cap)?.label || cap;
const listed = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const face = (s, size) => avatar({ id: s.id, uuid: s.uuid, displayName: s.name, pfp: s.pfp, seed: s.seed }, size);

function took(next) {
  state = next;
  redraw?.();
  for (const key of [...shown]) if (!state.requests.some((q) => q.id === key)) { notify.clear(`access:${key}`); shown.delete(key); }
  prompt();
}

// Read at the start, and whenever the host says something about the phone changed.
let reading = null;
export function load() {
  reading ||= api('/api/phone').then(took, () => {}).finally(() => { reading = null; });
  return reading;
}

// ---------- a silicon asks ----------

const deviceLabel = (d) => [...new Set([d.name, d.kind]), d.id.slice(-4)].join(' · ');
const scopeLabel = (q) => q.source ? deviceLabel(q.source) : 'All your devices';
const shown = new Set();                    // requests this browser has put a notification up for

// One prompt at a time, the oldest first.
function prompt() {
  if (open || !state?.requests?.length) return;
  const q = state.requests.find((x) => !passed.has(x.id));
  if (!q) return;
  open = q.id;
  if (!shown.has(q.id)) {
    shown.add(q.id);
    notify.show(`access:${q.id}`, { id: q.id, title: `${q.silicon.name} asks to use ${listed(q.caps.map(labelOf))}`, body: [scopeLabel(q), q.why].filter(Boolean).join(' · '), sticky: true, onOpen: () => window.focus() });
  }
  const answer = async (word) => {
    const got = await api(`/api/phone/requests/${enc(q.id)}`, { method: 'POST', body: { answer: word, caps: q.caps } }).catch((e) => {
      if (e.status !== 404) throw e;        // answered on the phone meanwhile
      return null;
    });
    notify.clear(`access:${q.id}`);
    return got || { gone: true };
  };
  modal({
    title: `${q.silicon.name} asks for access`,
    body: h('div', { class: 'ask-access' },
      h('div', { class: 'ask-who' }, face(q.silicon, 'lg'), h('div', {}, h('b', {}, scopeLabel(q)), h('div', {}, q.silicon.id),
        q.why ? h('p', { class: 'ask-why' }, q.why) : null)),
      h('ul', { class: 'cap-list' }, q.caps.map((cap) => capLine(cap)))),
    actions: [
      { label: 'Don’t ask again', kind: 'ghost', run: () => answer('never') },
      { label: 'Not now', run: () => answer('later') },
      { label: 'Allow', kind: 'primary', run: () => answer('allow') },
    ],
  }).then((got) => {
    open = null;
    if (!got) passed.add(q.id);             // closed: it waits in Phone access, and on the phone
    if (got?.gone) return load();
    if (got?.answered) {
      took(got);
      onPhone(got.answered.on_phone);
    } else prompt();
    return null;
  });
}

function capLine(cap) {
  const c = state.caps.find((x) => x.id === cap) || { id: cap, label: cap, about: '' };
  return h('li', { class: 'cap-line' },
    icon(ICONS[cap] || 'device-mobile'),
    h('div', {}, h('b', {}, c.label), h('small', {}, c.on_phone === false ? `${c.about}. Turned on from your phone.` : c.about)));
}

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

const MODES = [['list', 'Allow list'], ['all', 'Everyone'], ['off', 'Off']];

function seg(options, value, pick, { disabled = false, label = '' } = {}) {
  return h('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([v, text]) => h('button', {
    type: 'button', 'aria-pressed': String(v === value), disabled: disabled || null, onclick: () => { if (v !== value) pick(v); },
  }, text)));
}

async function change(path, body) {
  try {
    const got = await api(path, { method: 'PUT', body });
    took(got);
    onPhone(got.changed?.on_phone);
  } catch (e) { oops(e); }
}

// "Scout, Juniper", "Everyone", "Everyone but Scout", "Nobody yet", "Off"
function markFor(s, cap, device) {
  const global = s.access[cap.id];
  return global === 'no' ? global : device?.access?.[s.handle]?.[cap.id] || global;
}

function who(cap, device) {
  const names = (mark) => state.silicons.filter((s) => markFor(s, cap, device) === mark).map((s) => s.name);
  if (cap.mode === 'off') return 'Off';
  if (!device && state.devices?.some((d) => state.silicons.some((s) => markFor(s, cap, d) !== s.access[cap.id]))) return 'Varies by device';
  if (cap.mode === 'all') return names('no').length ? `Everyone but ${listed(names('no'))}` : 'Everyone';
  return names('yes').length ? listed(names('yes')) : 'Nobody yet';
}

function capSection(cap, opened, device) {
  const rows = cap.mode === 'off' ? [] : state.silicons.map((s) => {
    const mark = markFor(s, cap, device);
    // Open to all, a silicon is either in or blocked: nobody asks.
    const options = cap.mode === 'all' ? [['ask', 'Allowed'], ['no', 'Blocked']] : [['yes', 'Allowed'], ['ask', 'Ask'], ['no', 'Blocked']];
    const value = cap.mode === 'all' && mark !== 'no' ? 'ask' : mark;
    return h('li', { class: 'access-row' }, face(s, 'sm'), h('span', { class: 'grow' }, s.name, h('br'), h('small', {}, s.id)),
      seg(options, value, (v) => change(`/api/phone/access/silicons/${enc(s.handle)}`, { [cap.id]: v, target: device?.id }), { disabled: !!device && s.access[cap.id] === 'no', label: `${s.name}: ${cap.label}` }));
  });
  return h('details', { class: 'access-cap', open: opened.has(cap.id) || null, ontoggle: (e) => { if (e.currentTarget.open) opened.add(cap.id); else opened.delete(cap.id); } },
    h('summary', {}, icon(ICONS[cap.id] || 'device-mobile'),
      h('div', { class: 'grow' }, h('b', {}, cap.label), h('small', {}, who(cap, device))),
      cap.on_phone === false && (cap.mode === 'all' || (cap.mode === 'list' && state.silicons.some((x) => x.access[cap.id] === 'yes'))) ? h('span', { class: 'access-off', title: 'Turn it on in Beetle on your phone: Settings, Phone tools.' }, 'Off on your phone') : null,
      icon('caret-down', 'tail')),
    h('div', { class: 'access-body' },
      h('div', { class: 'access-mode' }, h('span', { class: 'grow' }, cap.about),
        device ? null : seg(MODES, cap.mode, (v) => change(`/api/phone/access/caps/${enc(cap.id)}`, { mode: v }), { label: `${cap.label}: who may use it` })),
      rows.length ? h('ul', { class: 'access-rows' }, rows) : null));
}

function waiting(q) {
  const answer = (word) => api(`/api/phone/requests/${enc(q.id)}`, { method: 'POST', body: { answer: word, caps: q.caps } })
    .then((got) => { took(got); onPhone(got.answered?.on_phone); }, (e) => (e.status === 404 ? load() : oops(e)));
  return h('li', { class: 'access-row ask' }, face(q.silicon, 'sm'),
    h('div', { class: 'grow' }, h('b', {}, `${q.silicon.name} (${q.silicon.id}) asks for ${listed(q.caps.map(labelOf))} on ${scopeLabel(q)}`), q.why ? h('small', {}, q.why) : null),
    h('button', { class: 'btn sm', type: 'button', onclick: () => answer('later') }, 'Not now'),
    h('button', { class: 'btn sm primary', type: 'button', onclick: () => answer('allow') }, 'Allow'));
}

// Phone access, from the account menu: each part of the phone, and which silicons may use it.
export async function accessDialog() {
  await load();
  if (!state) return;
  const box = h('div', { class: 'access' });
  const opened = new Set();
  let target = '';
  redraw = () => {
    const device = state.devices?.find((d) => d.id === target);
    box.replaceChildren(
      h('label', { class: 'access-mode' }, 'Manage access for',
        h('select', { 'aria-label': 'Device', onchange: (e) => { target = e.target.value; redraw(); } },
          h('option', { value: '' }, 'All devices'),
          (state.devices || []).map((d) => h('option', { value: d.id, selected: d === device }, deviceLabel(d))))),
      h('small', {}, device ? 'Account-wide blocks and Off apply to every device.' : 'Changes here apply to all devices. Everyone includes silicons from other accounts.'),
      state.requests.length ? h('ul', { class: 'access-rows asks' }, state.requests.map(waiting)) : '',
      ...state.caps.map((cap) => capSection(cap, opened, device)));
  };
  redraw();
  await modal({ title: 'Phone access', body: box });
  redraw = null;
}
