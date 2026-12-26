// Devices, from the account menu: the carbon's phones and computers, which silicons may use what on
// each, and what those are doing there right now. Simple first: the devices, and what waits for an
// answer. One press further: a device's parts, silicon by silicon, everything on it off in one
// press, its terminals live, and what was done.
//
// Allowing is done here for a phone. What a silicon may do on a Mac or PC (its terminal, files,
// screen, apps) is allowed on that computer alone; here it can be seen, stopped and taken back.
import { listenServer } from './backend.js';
import { api, h, icon, avatar, modal, confirmBox, oops, spinner, ago, when } from './ui.js';
import * as phone from './phone.js';
import { terminalView } from './terminal.js';

const enc = encodeURIComponent;
const face = (s, size = 'sm') => avatar({ id: s.id, uuid: s.uuid, displayName: s.name, pfp: s.pfp, seed: s.seed }, size);
const listed = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const OVER = new Set(['done', 'failed', 'refused', 'stopped', 'closed', 'expired']);
const deviceIcon = (d) => (d.platform === 'windows' ? 'desktop' : d.computer ? 'laptop' : /iPad|tablet/i.test(d.kind) ? 'device-tablet' : 'device-mobile');

let work = null;                            // /api/computers: terminals and jobs
let page = null;                            // the open dialog: { draw, view }

export function changed() { if (page) { if (page.view.name === 'log') page.view.stale = true; read(); } }
let reading = null;
function read() {
  reading ||= api('/api/computers').then((got) => { work = got; page?.draw(); }, () => {}).finally(() => { reading = null; });
  return reading;
}
const running = (id) => [...(work?.terminals || []), ...(work?.jobs || [])].filter((x) => !OVER.has(x.state) && !x.stopping && (!id || x.computer.id === id));
const isTerminal = (x) => x.id.startsWith('t_');

// ---------- who may use a part of a device ----------

function markFor(s, cap, d) {
  const all = s.access[cap] || 'ask';
  if (all === 'no') return 'no';
  return d?.access?.[s.handle]?.[cap] || (d?.computer && capOf(cap)?.here_only ? 'ask' : all);
}
const capOf = (id) => phone.state()?.caps.find((c) => c.id === id);
const here = (d, cap) => d.computer && (!!capOf(cap)?.here_only || cap === 'clipboard');
function allowedOn(d, cap) {
  const c = capOf(cap);
  if (!c || c.mode === 'off' || d.off) return [];
  return phone.state().silicons.filter((s) => { const m = markFor(s, cap, d); return c.mode === 'all' && !here(d, cap) ? m !== 'no' : m === 'yes'; });
}
function levelWords(d, s, cap) {
  if (!['terminal', 'files', 'automation'].includes(cap)) return '';
  const l = d.levels?.[s.handle]?.[cap];
  if (!l || l.level === 'ask') return 'Each time asks you there first';
  return l.level === 'folders' ? `Freely in ${listed(l.folders)}, asks elsewhere` : 'Freely, without asking';
}
const settingWords = { ask: 'Not turned on there yet', denied: 'Turned off in its settings' };

// ---------- the dialog ----------

export async function open(at = null) {
  page = { view: { name: 'list' }, draw: () => {}, leave: null };
  const box = h('div', { class: 'devices' });
  const go = (view) => { page.leave?.(); page.leave = null; page.view = view; box.replaceChildren(); page.draw(); box.closest('.modal-body')?.scrollTo(0, 0); };
  page.draw = () => {
    const head = box.closest('.modal')?.querySelector('header h2');
    const { view } = page;
    const d = view.device && phone.state()?.devices.find((x) => x.id === view.device);
    if (view.device && !d) { go({ name: 'list' }); return; }
    if (view.name === 'terminal') { if (!box.childNodes.length) terminalPage(box, view, go, head); return; }
    const [title, back, kids] = view.name === 'device' ? devicePage(d, go) : view.name === 'log' ? logPage(view, go) : view.name === 'every' ? everyPage(go) : listPage(go);
    if (head) head.textContent = title;
    const open = new Set([...box.querySelectorAll('details[open]')].map((x) => x.dataset.key));
    const focus = box.contains(document.activeElement) ? document.activeElement.closest('[data-key]')?.dataset.key : null;
    box.replaceChildren(back ? backTo(back.label, () => go(back.view)) : null, ...kids);
    for (const x of box.querySelectorAll('details[data-key]')) if (open.has(x.dataset.key)) x.open = true;
    if (focus) box.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus?.({ preventScroll: true });
  };
  // Open at once with what is known, and drawn again as the answers come.
  const closed = modal({ title: 'Devices', body: box, wide: true });
  const off = phone.onChange(() => page?.draw());
  phone.load();
  read();
  go(at ? { name: 'terminal', id: at } : { name: 'list' });
  await closed;
  off();
  page?.leave?.();
  page = null;
}
const backTo = (label, run) => h('button', { class: 'dev-back', type: 'button', 'data-key': 'back', onclick: run }, icon('caret-left'), label);
const row = ({ key, lead, title, sub, tail, run }) => h(run ? 'button' : 'div', { class: 'dev-row', type: run ? 'button' : null, 'data-key': key, onclick: run }, lead, h('span', { class: 'grow' }, h('b', {}, title), sub ? h('small', {}, sub) : null), tail, run ? icon('caret-right', 'tail') : null);
const group = (title, rows, extra = null) => (rows.filter(Boolean).length ? h('section', { class: 'dev-group' }, title ? h('h3', {}, title, extra) : null, h('div', { class: 'dev-rows' }, rows)) : null);

function stateWords(d) {
  if (d.off) return 'Off for every silicon';
  // On a computer the triggers every silicon of theirs starts with say nothing about who may use it.
  const who = phone.state().silicons.filter((s) => Object.keys(d.caps).some((c) => !(d.computer && c === 'triggers') && allowedOn(d, c).includes(s))).map((s) => s.name);
  const on = d.computer ? (d.online ? 'Awake' : `Last seen ${ago(d.seen_at)}`) : null;
  return [on, who.length ? listed(who.length > 3 ? [...who.slice(0, 2), `${who.length - 2} more`] : who) : 'No silicon may use it'].filter(Boolean).join(' · ');
}

function listPage(go) {
  if (!phone.state()) return ['Devices', null, [spinner('Looking at your devices…')]];
  const { devices, requests } = phone.state();
  const now = running();
  return ['Devices', null, [
    waits(requests),
    devices.length ? group('', devices.map((d) => row({ key: d.id, lead: icon(deviceIcon(d), 'dev-icon'), title: d.name, sub: stateWords(d), run: () => go({ name: 'device', device: d.id }) })))
      : h('p', { class: 'dev-empty' }, 'Beetle isn’t on any of your devices yet.'),
    group('Running now', now.map((x) => workRow(x, go, { where: devices.filter((d) => d.computer).length > 1 }))),
    h('div', { class: 'dev-foot' },
      h('a', { class: 'btn sm', href: '/get', target: '_blank', rel: 'noopener' }, icon('plus'), 'Add a device'),
      devices.length ? h('button', { class: 'btn sm ghost', type: 'button', 'data-key': 'every', onclick: () => go({ name: 'every' }) }, 'All devices at once') : null,
      work?.computers.length ? h('button', { class: 'btn sm ghost', type: 'button', 'data-key': 'log', onclick: () => go({ name: 'log' }) }, 'History') : null),
  ]];
}

// What silicons ask, and commands that wait for a tap.
// A silicon's own reason, after what it wants: "…, to check the change." or, when it is a sentence of its own, “…”
const because = (words, why) => {
  const said = String(why || '').trim().replace(/[.\s]+$/, '');
  if (!said) return `${words}.`;
  return /^(to|so|for|because|when|while|if)\b/i.test(said) ? `${words}, ${said[0].toLowerCase()}${said.slice(1)}.` : `${words}. “${said}”`;
};
const folderWords = (f) => (f === '~' ? 'your home folder' : f);

function waits(requests, device = null) {
  const asks = running(device).filter((x) => x.needs && ['queued', 'asking'].includes(x.state));
  // One that names no device is about their phones.
  const mine = requests.filter((q) => !device || (q.source ? q.source.id === device : !phone.state().devices.find((d) => d.id === device)?.computer));
  const card = (key, silicon, words, more, buttons) => h('li', { class: 'dev-ask', 'data-key': key }, face(silicon), h('div', { class: 'grow' }, h('p', {}, words), more), h('div', { class: 'dev-ask-do' }, buttons));
  const btn = (label, run, kind = '') => h('button', { class: `btn sm ${kind}`.trim(), type: 'button', onclick: (e) => { const b = e.currentTarget; b.disabled = true; run().catch((err) => { b.disabled = false; oops(err); }); } }, label);
  const items = [
    ...mine.map((q) => {
      const there = q.caps.every((c) => q.only_there.includes(c));
      return card(q.id, q.silicon, q.says, there ? h('small', {}, `You allow this on ${q.source.name}, in Beetle.`) : null,
        [btn('Not now', () => phone.answer(q, 'later')), there ? null : btn('Allow', () => phone.answer(q, 'allow'), 'primary')]);
    }),
    ...asks.map((x) => card(x.id, x.silicon, because(`${x.silicon.name} wants to ${isTerminal(x) ? 'open a terminal' : x.kind === 'run' ? 'run this' : 'do this'} on ${x.computer.name}`, x.why),
      [isTerminal(x) ? null : h('code', { class: 'dev-code' }, x.what), h('small', {}, `${x.folder || x.cwd ? `In ${folderWords(x.folder || x.cwd)}. ` : ''}Allow it on ${x.computer.name}.`)],
      [btn('Don’t', () => api(`/api/computers/asks/${enc(x.id)}`, { method: 'POST', body: { answer: 'deny' } }).then(read))])),
  ];
  return items.length ? h('ul', { class: 'dev-asks' }, items) : null;
}

const doing = (x) => (isTerminal(x)
  ? (x.state !== 'open' ? 'Waiting to open' : x.secret ? `Asks for a password, on ${x.computer.name}` : x.waiting ? `${x.program || 'It'} waits for input` : x.busy ? `Running ${x.program || 'a program'}` : 'Idle')
  : x.state === 'running' ? `Running ${ago(x.started_at || x.at).replace(/ ago$/, '')}` : x.state === 'asking' ? 'Waits for your tap there' : 'Waits for the computer');

const canWatch = (x) => isTerminal(x) || x.kind === 'run' || x.kind === 'script.run';
function workRow(x, go, { where = false } = {}) {
  if (x.needs && x.state !== 'open' && x.state !== 'running') return null;     // it is up there, among what waits
  const label = isTerminal(x) ? `${x.silicon.name} · ${x.name}` : `${x.silicon.name} · ${x.what}`;
  const stopIt = h('button', { class: 'btn sm', type: 'button', 'aria-label': `Stop ${label}`, onclick: (e) => { e.stopPropagation(); stop(x); } }, 'Stop');
  const sub = [doing(x), where ? x.computer.name : null, isTerminal(x) ? x.cwd : x.folder].filter(Boolean).join(' · ');
  return h('div', { class: 'dev-row work' }, canWatch(x) ? h('button', { class: 'dev-open', type: 'button', 'data-key': x.id, onclick: () => go({ name: 'terminal', id: x.id, back: page.view }) }, face(x.silicon), h('span', { class: 'grow' }, h('b', {}, label), h('small', {}, sub)), icon('caret-right', 'tail'))
    : [face(x.silicon), h('span', { class: 'grow' }, h('b', {}, label), h('small', {}, sub))], stopIt);
}
// Gone from the page at once; put back if it could not be stopped.
async function stop(x) {
  x.stopping = true;
  page?.draw();
  try { await api(`/api/computers/${isTerminal(x) ? 'terminals' : 'jobs'}/${enc(x.id)}/stop`, { method: 'POST', body: {} }); } catch (e) { x.stopping = false; oops(e); }
  read();
}

// ---------- one device ----------

function devicePage(d, go) {
  const state = phone.state();
  const set = async (on) => {
    const was = d.off;
    d.off = !on;
    page.draw();
    try { phone.took(await api(`/api/phone/access/devices/${enc(d.id)}`, { method: 'PUT', body: { on } })); read(); } catch (e) { d.off = was; page?.draw(); oops(e); }
  };
  // What reaches furthest comes first.
  const parts = Object.keys(d.caps).map(capOf).filter(Boolean).sort((a, b) => here(d, b.id) - here(d, a.id));
  const on = parts.filter((c) => allowedOn(d, c.id).length);
  const rest = parts.filter((c) => !on.includes(c));
  const now = running(d.id);
  const turnedOff = d.off && d.computer;    // only the computer itself comes on again
  return [d.name, { label: 'Devices', view: { name: 'list' } }, [
    h('div', { class: 'dev-top' }, icon(deviceIcon(d), 'dev-icon lg'),
      h('div', { class: 'grow' }, h('b', {}, d.kind), h('small', {}, [d.computer ? (d.online ? 'Awake' : `Last seen ${ago(d.seen_at)}`) : `Last seen ${ago(d.seen_at)}`, d.battery != null ? `${Math.round(d.battery * 100)}% ${d.charging ? 'and charging' : 'battery'}` : null].filter(Boolean).join(' · '))),
      h('label', { class: 'dev-switch', title: turnedOff ? `Turn it on again in Beetle on ${d.name}.` : null }, h('span', {}, d.off ? 'Off' : 'On'), h('span', { class: 'switch' }, h('input', { type: 'checkbox', 'data-key': 'switch', checked: !d.off, disabled: turnedOff, 'aria-label': `Silicons may use ${d.name}`, onchange: (e) => set(e.target.checked) }), h('i', {})))),
    d.off ? h('p', { class: 'dev-empty' }, turnedOff ? `No silicon can use anything on ${d.name}. Turn it on again in Beetle there.` : `No silicon can use anything on ${d.name}.`) : null,
    waits(state.requests, d.id),
    group('Running now', now.map((x) => workRow(x, go)), now.length > 1 ? h('button', { class: 'btn sm ghost danger', type: 'button', onclick: () => stopEverything(d) }, 'Stop all') : null),
    d.off ? null : group(on.length ? 'Allowed' : '', on.map((c) => partRow(d, c))),
    d.off || !rest.length ? null : h('details', { class: 'dev-more', 'data-key': 'rest', open: !on.length || null }, h('summary', { 'data-key': 'rest-s' }, `${on.length ? 'Not allowed' : 'Nothing is allowed yet'}`, h('small', {}, rest.length), icon('caret-down', 'tail')), h('div', { class: 'dev-rows' }, rest.map((c) => partRow(d, c)))),
    rulesOn(d),
    d.computer ? h('div', { class: 'dev-foot' }, h('button', { class: 'btn sm ghost', type: 'button', 'data-key': 'log', onclick: () => go({ name: 'log', device: d.id, computer: d.name }) }, 'History')) : null,
  ]];
}
async function stopEverything(d) {
  if (!await confirmBox({ title: `Stop everything on ${d.name}?`, text: 'Every terminal and command silicons have there ends, with what it started.', action: 'Stop all', danger: true })) return;
  for (const x of running(d.id)) x.stopping = true;
  page?.draw();
  try { work = await api('/api/computers/stop', { method: 'POST', body: { computer: d.id } }); } catch (e) { oops(e); }
  read();
}

function partRow(d, c) {
  const names = allowedOn(d, c.id).map((s) => s.name);
  const setting = d.caps[c.id];
  const there = here(d, c.id);
  const everyone = c.mode === 'all' && !there;
  const rows = c.mode === 'off' ? [h('p', { class: 'dev-note' }, 'Off on every device. ', h('button', { class: 'link', type: 'button', onclick: () => phone.change(`/api/phone/access/caps/${enc(c.id)}`, { mode: 'list' }) }, 'Turn it on'))]
    : phone.state().silicons.map((s) => {
      const mark = markFor(s, c.id, d);
      const value = everyone && mark !== 'no' ? 'ask' : mark;
      const options = everyone ? [['ask', 'Allowed'], ['no', 'Blocked']] : [['yes', 'Allowed', there && mark !== 'yes'], ['ask', 'Ask'], ['no', 'Blocked']];
      const level = value === 'yes' ? levelWords(d, s, c.id) : '';
      return h('li', { class: 'access-row' }, face(s), h('span', { class: 'grow' }, s.name, level ? [h('br'), h('small', {}, level)] : null),
        phone.seg(options, value, (v) => phone.change(`/api/phone/access/silicons/${enc(s.handle)}`, { [c.id]: v, target: d.id }), { disabled: s.access[c.id] === 'no' && !d.access?.[s.handle]?.[c.id], label: `${s.name}: ${c.label}`, why: `Allow it in Beetle on ${d.name}.` }));
    });
  return h('details', { class: 'access-cap', 'data-key': `cap-${c.id}` }, h('summary', { 'data-key': `cap-${c.id}-s` }, icon(phone.ICONS[c.id] || 'device-mobile'),
    h('div', { class: 'grow' }, h('b', {}, c.label), h('small', {}, names.length ? (everyone && names.length === phone.state().silicons.length ? 'Everyone' : listed(names)) : c.about)),
    settingWords[setting] && names.length ? h('span', { class: 'access-off' }, settingWords[setting]) : null, icon('caret-down', 'tail')),
  h('div', { class: 'access-body' }, names.length ? h('p', { class: 'dev-note' }, c.about) : null, there ? h('p', { class: 'dev-note' }, `Allowed on ${d.name} itself. You can take it back here.`) : null,
    rows.length ? h('ul', { class: 'access-rows' }, rows) : null));
}

// The rules silicons set there, each as a sentence.
function rulesOn(d) {
  const rules = (phone.state().rules || []).filter((r) => (r.target ? r.target === d.id : !d.computer) && r.says);
  return group('Triggers', rules.map((r) => h('div', { class: 'dev-row' }, face(r.who || { id: r.silicon, name: r.handle }), h('span', { class: 'grow' }, h('b', {}, r.title), h('small', {}, r.says)),
    h('button', { class: 'btn sm icon ghost', type: 'button', 'aria-label': `Remove “${r.title}”`, onclick: async () => {
      if (!await confirmBox({ title: `Remove “${r.title}”?`, text: r.says, action: 'Remove', danger: true })) return;
      try { phone.took(await api(`/api/phone/rules/${enc(r.id)}`, { method: 'DELETE' })); } catch (e) { oops(e); }
    } }, icon('trash')))));
}

// ---------- every device at once ----------

const MODES = [['list', 'Allow list'], ['all', 'Everyone'], ['off', 'Off']];
function everyPage() {
  const { caps, silicons } = phone.state();
  return ['All devices', { label: 'Devices', view: { name: 'list' } }, [
    h('p', { class: 'dev-note' }, 'What you change here applies on every device. “Everyone” includes silicons of other people.'),
    h('div', { class: 'dev-rows' }, caps.filter((c) => !c.here_only).map((c) => {
      const names = silicons.filter((s) => s.access[c.id] === 'yes').map((s) => s.name);
      const blocked = silicons.filter((s) => s.access[c.id] === 'no').map((s) => s.name);
      return h('details', { class: 'access-cap', 'data-key': `every-${c.id}` }, h('summary', { 'data-key': `every-${c.id}-s` }, icon(phone.ICONS[c.id] || 'device-mobile'),
        h('div', { class: 'grow' }, h('b', {}, c.label), h('small', {}, c.mode === 'off' ? 'Off' : c.mode === 'all' ? (blocked.length ? `Everyone but ${listed(blocked)}` : 'Everyone') : names.length ? listed(names) : 'Only where you allowed it')), icon('caret-down', 'tail')),
      h('div', { class: 'access-body' }, h('div', { class: 'access-mode' }, h('span', { class: 'grow' }, c.about), phone.seg(MODES, c.mode, (v) => phone.change(`/api/phone/access/caps/${enc(c.id)}`, { mode: v }), { label: `${c.label}: who may use it` })),
        c.mode === 'off' ? null : h('ul', { class: 'access-rows' }, silicons.map((s) => {
          const mark = s.access[c.id];
          const options = c.mode === 'all' ? [['ask', 'Allowed'], ['no', 'Blocked']] : [['yes', 'Allowed'], ['ask', 'Ask'], ['no', 'Blocked']];
          return h('li', { class: 'access-row' }, face(s), h('span', { class: 'grow' }, s.name), phone.seg(options, c.mode === 'all' && mark !== 'no' ? 'ask' : mark, (v) => phone.change(`/api/phone/access/silicons/${enc(s.handle)}`, { [c.id]: v }), { label: `${s.name}: ${c.label}` }));
        }))));
    })),
    h('p', { class: 'dev-note' }, 'What a silicon may do on a Mac or PC is allowed on that computer alone.'),
  ]];
}

// ---------- what was done ----------

// "Scout ran this", "Scout opened a terminal, which you stopped"
function didWhat(e) {
  const end = e.by === 'carbon' ? ', which you stopped' : e.by === 'revoked' ? ', which ended with its permission' : '';
  if (e.kind === 'terminal') return e.what === 'asked' ? ' wants to open a terminal' : e.what === 'refused' ? ' wanted to open a terminal. You said no' : e.what === 'expired' ? ' wanted to open a terminal' : ` opened a terminal${end}`;
  const verb = e.kind === 'run' || e.kind === 'script.run' ? ['ran', 'run'] : ['did', 'do'];
  if (e.what === 'refused') return ` wanted to ${verb[1]} this. You said no`;
  if (e.what === 'expired') return ` wanted to ${verb[1]} this. Nobody answered`;
  if (e.what === 'asked') return ` wants to ${verb[1]} this`;
  return ` ${verb[0]} this${end || (e.what === 'failed' ? ', and it failed' : '')}`;
}
function logPage(view, go) {
  const list = h('div', { class: 'dev-log' }, spinner('Reading…'));
  // Read once, and again as something changes: what is there stays meanwhile.
  if (!view.entries || view.stale) {
    view.stale = false;
    api('/api/computers/log?limit=300').then((got) => { view.entries = got.entries; if (page?.view === view) page.draw(); }, (e) => { if (!view.entries) oops(e); });
  }
  if (view.entries) {
    // One line for each thing: how it stands now. The list is newest first, so its first is its last.
    const seen = new Set();
    const lines = view.entries.filter((e) => (!view.computer || e.target === view.device) && !seen.has(e.id) && seen.add(e.id));
    let day = '';
    list.replaceChildren(...(lines.length ? lines.flatMap((e) => {
      const date = new Date(e.at);
      const name = date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
      const head = name === day ? [] : [h('h3', {}, day = name)];
      // A terminal or a command opens, as it was (it is kept a week).
      const opens = (e.kind === 'terminal' || e.kind === 'run') && !['asked', 'refused', 'expired'].includes(e.what) && Date.now() - date < 6.5 * 86400000;
      const about = e.about ? h(opens ? 'button' : 'div', { class: 'dev-code', type: opens ? 'button' : null, 'data-key': e.id, onclick: opens ? () => go({ name: 'terminal', id: e.id, back: view }) : null }, e.about) : null;
      return [...head, h('div', { class: 'dev-line' }, h('time', { datetime: e.at }, date.toLocaleTimeString(undefined, { timeStyle: 'short' })),
        h('div', { class: 'grow' }, h('p', {}, h('b', {}, phone.nameOf(e.handle, e.silicon)), didWhat(e), view.computer ? null : h('small', {}, ` · ${e.computer}`)), about))];
    }) : [h('p', { class: 'dev-empty' }, 'Nothing yet.')]));
  }
  return ['History', view.device ? { label: view.computer, view: { name: 'device', device: view.device } } : { label: 'Devices', view: { name: 'list' } }, [list]];
}

// ---------- a terminal, live ----------

function terminalPage(box, view, go, head) {
  const what = isTerminal(view) ? 'terminals' : 'jobs';
  const back = view.back || { name: 'list' };
  const term = terminalView({ cols: 120, rows: 30 });
  const line = h('small', {}, 'Opening…');
  const lead = h('span', {});
  const stopIt = h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
    stopIt.disabled = true;
    try { await api(`/api/computers/${what}/${enc(view.id)}/stop`, { method: 'POST', body: {} }); } catch (e) { stopIt.disabled = false; oops(e); }
  } }, 'Stop');
  if (head) head.textContent = 'Terminal';
  box.replaceChildren(backTo(back.name === 'log' ? 'History' : (back.device && phone.state()?.devices.find((d) => d.id === back.device)?.name) || 'Devices', () => go(back)),
    h('div', { class: 'dev-top' }, lead, h('div', { class: 'grow' }, line), stopIt), term.node, h('p', { class: 'dev-note foot' }));
  const foot = box.lastChild;
  let seq = 0;
  let es = null;
  let again = 0;
  let over = false;
  let left = false;
  let known = null;
  const show = (t) => {
    known = t;
    if (head) head.textContent = t.name || t.what;
    if (!lead.firstChild) lead.replaceChildren(face(t.silicon, ''));
    over = OVER.has(t.state);
    line.replaceChildren(h('b', {}, `${t.silicon.name} on ${t.computer.name}`), h('br'), over ? `${t.ended_by === 'carbon' ? 'You stopped it' : t.ended_by === 'revoked' ? 'Ended with its permission' : 'Ended'} ${when(t.ended_at)}${t.exit && !t.ended_by ? `, exit ${t.exit}` : ''}` : `${doing(t)}${t.cwd || t.folder ? ` · ${t.cwd || t.folder}` : ''}`);
    stopIt.hidden = over;
    stopIt.disabled = !!t.stopping;
    if (what === 'terminals') term.size(t.cols, t.rows);
    foot.textContent = over || what === 'jobs' ? '' : t.secret ? `Type the password on ${t.computer.name}. No silicon can.` : `You can watch and stop it here. Typing is on ${t.computer.name}.`;
    if (over) term.end();
  };
  function connect() {
    if (left) return;
    es = listenServer(`/api/computers/${what}/${enc(view.id)}/stream?since=${seq}`);
    es.addEventListener('output', (m) => { const d = JSON.parse(m.data); again = 0; if (d.missed) term.clear(); term.write(what === 'jobs' ? d.output.replace(/\r?\n/g, '\r\n') : d.output); seq = d.seq + new TextEncoder().encode(d.output).length; });
    es.addEventListener('state', (m) => { again = 0; const s = JSON.parse(m.data); show(s.terminal || s.job); if (over) es.close(); });
    // The browser would come back to where this began; it goes on where it is instead.
    es.onerror = () => { es.close(); if (left || over) return; line.replaceChildren(h('b', {}, known ? `${known.silicon.name} on ${known.computer.name}` : 'Terminal'), h('br'), 'Connecting…'); setTimeout(connect, Math.min(15000, 500 * 2 ** again++)); };
  }
  connect();
  page.leave = () => { left = true; es?.close(); };
  term.node.focus({ preventScroll: true });
}
