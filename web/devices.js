// Devices and Computer use in Settings: the carbon's phones and computers, which silicons may use what on
// each, and what those are doing there right now. Simple first: the devices, and what waits for an
// answer. One press further: a device's parts, silicon by silicon, everything on it off in one
// press, its terminals live, and what was done.
//
// Each part has one menu for each silicon: Always allow, Ask each time, Deny. For a phone it is chosen here. What a silicon may do on a Mac or PC (its terminal, files,
// screen, apps) is allowed on that computer alone; here it can be seen, stopped and taken back.
import { api, h, icon, avatar, menu, confirmBox, oops, spinner, ago, when } from './ui.js';
import * as phone from './phone.js';
import { terminalView } from './terminal.js';
import { onSwitch } from './whose.js';

const enc = encodeURIComponent;
const face = (s, size = 'sm') => avatar({ id: s.id, uuid: s.uuid, displayName: s.name, pfp: s.pfp, seed: s.seed }, size);
const listed = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const OVER = new Set(['done', 'failed', 'refused', 'stopped', 'closed', 'expired']);
const deviceIcon = (d) => (d.platform === 'windows' ? 'desktop' : d.computer ? 'laptop' : /iPad|tablet/i.test(d.kind) ? 'device-tablet' : 'device-mobile');

let work = null;                            // /api/computers: terminals and jobs
let page = null;                            // what is open: { draw, view, only }

export function changed() { if (page) { if (page.view.name === 'log') page.view.stale = true; read(); } }
let reading = null;
onSwitch(() => { work = null; page = null; reading = null; });
function read() {
  reading ||= api('/api/computers').then((got) => { work = got; page?.draw(); }, () => {}).finally(() => { reading = null; });
  return reading;
}
const running = (id) => [...(work?.terminals || []), ...(work?.jobs || [])].filter((x) => !OVER.has(x.state) && !x.stopping && (!id || x.computer.id === id));
const isTerminal = (x) => x.id.startsWith('t_');

// ---------- who may use a part of a device ----------

const choiceFor = (s, cap, d) => d.choices?.[s.handle]?.[cap] ?? null;
const capOf = (id) => phone.state()?.all_caps.find((c) => c.id === id);
const here = (d, cap) => d.computer && (!!capOf(cap)?.here_only || cap === 'clipboard');
function allowedOn(d, cap) {
  const c = capOf(cap);
  if (!c || c.mode === 'off' || d.off) return [];
  return phone.state().silicons.filter((s) => ['always', 'ask', 'folders'].includes(choiceFor(s, cap, d)));
}
function levelWords(d, s, cap) {
  const choice = choiceFor(s, cap, d);
  if (choice === 'folders') return `Freely in ${listed(d.levels[s.handle][cap].folders)}, asks elsewhere`;
  return choice === 'ask' ? `Asks you on ${d.name} first` : '';
}
const settingWords = { ask: 'Not turned on there yet', denied: 'Turned off in its settings' };

// ---------- the page ----------

// Commands and terminals that wait for a tap, and what silicons ask of a computer: the count beside Computer use.
export const waiting = () => (phone.state()?.requests || []).filter((q) => phone.state().devices.find((d) => d.id === q.source?.id)?.computer).length
  + running().filter((x) => x.needs && ['queued', 'asking'].includes(x.state)).length;

// Draws in `box` until the answer is called. `only: 'computers'` leaves the phones out. `at`: a device by its id,
// 'history', 'every', or a terminal's or a command's id. `titled(words)` hears what is open.
export function mount(box, { only = null, at = null, titled = () => {} } = {}) {
  page?.leave?.();
  const me = page = { view: { name: 'list' }, draw: () => {}, leave: null, only };
  box.classList.add('devices');
  const head = { set textContent(words) { titled(words); } };
  const go = (view) => { page.leave?.(); page.leave = null; page.view = view; box.replaceChildren(); page.draw(); box.closest('.hub-body')?.scrollTo(0, 0); };
  page.draw = () => {
    const { view } = page;
    const d = view.device && phone.state()?.devices.find((x) => x.id === view.device);
    if (view.device && !d && phone.state()) { go({ name: 'list' }); return; }
    if (view.device && !d) { box.replaceChildren(spinner('Looking at your devices…')); return; }
    if (view.name === 'terminal') { if (!box.childNodes.length) terminalPage(box, view, go, head); return; }
    if (view.name === 'every' && !phone.state()) { box.replaceChildren(spinner('Looking at your devices…')); return; }
    const [title, back, kids] = view.name === 'device' ? devicePage(d, go) : view.name === 'log' ? logPage(view, go) : view.name === 'every' ? everyPage(go) : listPage(go);
    titled(title);
    const open = new Set([...box.querySelectorAll('details[open]')].map((x) => x.dataset.key));
    const focus = box.contains(document.activeElement) ? document.activeElement.closest('[data-key]')?.dataset.key : null;
    box.replaceChildren(back ? backTo(back.label, () => go(back.view)) : null, ...kids);
    for (const x of box.querySelectorAll('details[data-key]')) if (open.has(x.dataset.key)) x.open = true;
    if (focus) box.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus?.({ preventScroll: true });
  };
  // Open at once with what is known, and drawn again as the answers come.
  const off = phone.onChange(() => page?.draw());
  phone.load();
  read();
  go(!at ? { name: 'list' } : at === 'history' ? { name: 'log' } : at === 'every' ? { name: 'every' } : /^[tj]_/.test(at) ? { name: 'terminal', id: at } : { name: 'device', device: at });
  return () => {
    off();
    me.leave?.();
    if (page === me) page = null;
  };
}
const named = () => (page?.only ? 'Computer use' : 'Devices');
const shownHere = (list) => (page?.only ? list.filter((d) => d.computer) : list);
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
  if (!phone.state()) return [named(), null, [spinner('Looking at your devices…')]];
  const { requests } = phone.state();
  const devices = shownHere(phone.state().devices);
  const now = running();
  const empty = page.only ? [h('p', { class: 'dev-empty' }, 'Silicons can work on your Mac or PC once Beetle’s app is on it: open terminals, run commands, use your apps. You choose what each one may do, and can look back at it.'),
    h('div', { class: 'dev-foot' }, h('a', { class: 'btn sm primary', href: '#/settings/updates' }, 'Get Beetle for a computer'))] : [h('p', { class: 'dev-empty' }, 'Beetle isn’t on any of your devices yet.')];
  return [named(), null, [
    page.only ? waits(requests.filter((q) => devices.some((d) => d.id === q.source?.id))) : waits(requests),
    ...(devices.length ? [group(page.only ? 'Your computers' : '', devices.map((d) => row({ key: d.id, lead: icon(deviceIcon(d), 'dev-icon'), title: d.name, sub: stateWords(d), run: () => go({ name: 'device', device: d.id }) })))] : empty),
    group('Running now', now.map((x) => workRow(x, go, { where: devices.filter((d) => d.computer).length > 1 }))),
    h('div', { class: 'dev-foot' },
      page.only ? null : h('a', { class: 'btn sm', href: '#/settings/updates' }, icon('plus'), 'Add a device'),
      devices.length && !page.only ? h('button', { class: 'btn sm ghost', type: 'button', 'data-key': 'every', onclick: () => go({ name: 'every' }) }, 'All devices at once') : null,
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
      return card(q.id, q.silicon, q.says, there ? h('small', {}, phone.onlyThere(q)) : null,
        [btn('Decide later', () => phone.answer(q, 'later'), 'ghost'), ...phone.answers(q).map(([word, label]) => btn(label, () => phone.answer(q, word)))]);
    }),
    ...asks.map((x) => card(x.id, x.silicon, because(`${x.silicon.name} would like to ${isTerminal(x) ? 'open a terminal' : x.kind === 'run' ? 'run this' : 'do this'} on ${x.computer.name}`, x.why),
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
  const stopIt = h('button', { 'data-count': 'device.stop', class: 'btn sm', type: 'button', 'aria-label': `Stop ${label}`, onclick: (e) => { e.stopPropagation(); stop(x); } }, 'Stop');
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
  return [d.name, { label: named(), view: { name: 'list' } }, [
    h('div', { class: 'dev-top' }, icon(deviceIcon(d), 'dev-icon lg'),
      h('div', { class: 'grow' }, h('b', {}, d.kind), h('small', {}, [d.computer ? (d.online ? 'Awake' : `Last seen ${ago(d.seen_at)}`) : `Last seen ${ago(d.seen_at)}`, d.battery != null ? `${Math.round(d.battery * 100)}% ${d.charging ? 'and charging' : 'battery'}` : null].filter(Boolean).join(' · '))),
      h('label', { class: 'dev-switch', title: turnedOff ? `Turn it on again in Beetle on ${d.name}.` : null }, h('span', {}, d.off ? 'Off' : 'On'), h('span', { class: 'switch' }, h('input', { type: 'checkbox', 'data-key': 'switch', checked: !d.off, disabled: turnedOff, 'aria-label': `Silicons may use ${d.name}`, onchange: (e) => set(e.target.checked) }), h('i', {})))),
    d.off ? h('p', { class: 'dev-empty' }, turnedOff ? `No silicon can use anything on ${d.name}. Turn it on again in Beetle there.` : `No silicon can use anything on ${d.name}.`) : null,
    waits(state.requests, d.id),
    group('Running now', now.map((x) => workRow(x, go)), now.length > 1 ? h('button', { class: 'btn sm ghost danger', type: 'button', onclick: () => stopEverything(d) }, 'Stop all') : null),
    d.off ? null : table(d, parts),
    d.off ? null : group(on.length ? 'Allowed' : '', on.map((c) => partRow(d, c))),
    d.off || !rest.length ? null : h('details', { class: 'dev-more', 'data-key': 'rest', open: !on.length || null }, h('summary', { 'data-key': 'rest-s' }, `${on.length ? 'Not allowed' : 'Nothing is allowed yet'}`, h('small', {}, rest.length), icon('caret-down', 'tail')), h('div', { class: 'dev-rows' }, rest.map((c) => partRow(d, c)))),
    rulesOn(d),
    d.computer ? h('div', { class: 'dev-foot' }, h('button', { class: 'btn sm ghost', type: 'button', 'data-key': 'log', onclick: () => go({ name: 'log', device: d.id, computer: d.name }) }, 'History')) : null,
  ]];
}
async function stopEverything(d) {
  if (!await confirmBox({ title: `Stop everything on ${d.name}?`, text: 'Everything silicons are doing there ends right away. What isn’t finished may be lost.', keep: 'Let them work', action: 'Stop all', danger: true })) return;
  for (const x of running(d.id)) x.stopping = true;
  page?.draw();
  try { work = await api('/api/computers/stop', { method: 'POST', body: { computer: d.id } }); } catch (e) { oops(e); }
  read();
}

// Who may use what on a device, all at once: a silicon a row, a part a column. A press on a mark changes it, where
// this page may: what reaches into a computer is allowed on it alone, and only taken back here.
const MARK = { always: ['check-circle', 'Always allow', 'good'], folders: ['folder', 'Always in folders', 'good'], ask: ['question', 'Ask each time', 'info'], deny: ['prohibit', 'Deny', 'bad'] };
function table(d, parts) {
  const all = phone.state().silicons;
  const shown = parts.filter((c) => c.mode !== 'off');
  if (all.length < 2 || !shown.length) return null;
  const cell = (s, c) => {
    const choice = choiceFor(s, c.id, d);
    const [ic, words, tone] = MARK[choice] || ['minus', 'Not chosen yet', ''];
    const set = (v) => phone.change(`/api/phone/access/silicons/${enc(s.handle)}`, { choices: { [c.id]: v }, target: d.id }, phone.back(s.name, c.id, choice, v));
    const there = here(d, c.id);
    const free = s.access[c.id] !== 'no';
    const kinds = there ? ['deny'] : c.id === 'notify' || !d.can_ask ? ['always', 'deny'] : ['always', 'ask', 'deny'];
    return h('td', {}, h('button', { class: `dev-mark ${tone}`, type: 'button', 'data-key': `mark-${s.handle}-${c.id}`, title: `${s.name}, ${c.label}: ${free ? words : 'denied on every device'}`, 'aria-label': `${s.name}, ${c.label}: ${words}`, disabled: !free || (there && choice === 'deny'),
      onclick: (e) => menu(e.currentTarget, kinds.map((v) => ({ label: MARK[v][1], icon: v === choice ? 'check' : MARK[v][0], danger: v === 'deny', run: () => set(v) }))) }, icon(ic)));
  };
  return h('section', { class: 'dev-group' }, h('h3', {}, 'Who may do what'), h('div', { class: 'dev-table' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}), shown.map((c) => h('th', { scope: 'col', title: `${c.label}. ${c.about}` }, icon(phone.ICONS[c.id] || 'device-mobile'), h('span', {}, c.label))))),
    h('tbody', {}, all.map((s) => h('tr', {}, h('th', { scope: 'row' }, face(s), h('span', {}, s.name)), shown.map((c) => cell(s, c))))))));
}

function partRow(d, c) {
  const names = allowedOn(d, c.id).map((s) => s.name);
  const setting = d.caps[c.id];
  const there = here(d, c.id);
  const everyone = c.mode === 'all' && !there;
  const rows = c.mode === 'off' ? [h('p', { class: 'dev-note' }, 'Off on every device. ', h('button', { class: 'link', type: 'button', onclick: () => phone.change(`/api/phone/access/caps/${enc(c.id)}`, { mode: 'list' }) }, 'Turn it on'))]
    : phone.state().silicons.map((s) => {
      const level = levelWords(d, s, c.id);
      const elsewhere = `Choose this on ${d.name}`;
      const closed = there ? { always: elsewhere, ask: elsewhere } : d.can_ask ? {} : { ask: `Update Beetle on ${d.name} first` };
      return h('li', { class: 'access-row' }, face(s), h('span', { class: 'grow' }, s.name, level ? [h('br'), h('small', {}, level)] : null),
        phone.menu(choiceFor(s, c.id, d), (v) => phone.change(`/api/phone/access/silicons/${enc(s.handle)}`, { choices: { [c.id]: v }, target: d.id }, phone.back(s.name, c.id, choiceFor(s, c.id, d), v)), { closed, options: c.id === 'notify' ? ['always', 'deny'] : undefined, disabled: s.access[c.id] === 'no', label: `${s.name}: ${c.label}`, why: 'Denied on every device. Change it in “All devices at once”.' }));
    });
  return h('details', { class: 'access-cap', 'data-key': `cap-${c.id}` }, h('summary', { 'data-key': `cap-${c.id}-s` }, icon(phone.ICONS[c.id] || 'device-mobile'),
    h('div', { class: 'grow' }, h('b', {}, c.label), h('small', {}, names.length ? (everyone && names.length === phone.state().silicons.length ? 'Everyone' : listed(names)) : c.about)),
    settingWords[setting] && names.length ? h('span', { class: 'access-off' }, settingWords[setting]) : null, icon('caret-down', 'tail')),
  h('div', { class: 'access-body' }, names.length ? h('p', { class: 'dev-note' }, c.about) : null, there ? h('p', { class: 'dev-note' }, `Choose this on ${d.name}. You can deny it here.`) : null,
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
  const { caps, silicons, devices } = phone.state();
  const canAsk = devices.some((d) => d.can_ask);
  return ['All devices', { label: 'Devices', view: { name: 'list' } }, [
    h('p', { class: 'dev-note' }, 'What you change here applies on every device. “Everyone” also means silicons of other people who share one with you.'),
    h('div', { class: 'dev-rows' }, caps.filter((c) => !c.here_only).map((c) => {
      const names = silicons.filter((s) => ['always', 'ask'].includes(s.choices[c.id])).map((s) => s.name);
      const blocked = silicons.filter((s) => s.access[c.id] === 'no').map((s) => s.name);
      return h('details', { class: 'access-cap', 'data-key': `every-${c.id}` }, h('summary', { 'data-key': `every-${c.id}-s` }, icon(phone.ICONS[c.id] || 'device-mobile'),
        h('div', { class: 'grow' }, h('b', {}, c.label), h('small', {}, c.mode === 'off' ? 'Off' : c.mode === 'all' ? (blocked.length ? `Everyone but ${listed(blocked)}` : 'Everyone') : names.length ? listed(names) : 'Only where you allowed it')), icon('caret-down', 'tail')),
      h('div', { class: 'access-body' }, h('div', { class: 'access-mode' }, h('span', { class: 'grow' }, c.about), phone.seg(MODES, c.mode, (v) => phone.change(`/api/phone/access/caps/${enc(c.id)}`, { mode: v }), { label: `${c.label}: who may use it` })),
        c.mode === 'off' ? null : h('ul', { class: 'access-rows' }, silicons.map((s) => {
          return h('li', { class: 'access-row' }, face(s), h('span', { class: 'grow' }, s.name), phone.menu(s.choices[c.id], (v) => phone.change(`/api/phone/access/silicons/${enc(s.handle)}`, { choices: { [c.id]: v } }, phone.back(s.name, c.id, s.choices[c.id], v)), { closed: canAsk ? {} : { ask: 'Update Beetle on your phone first' }, options: c.id === 'notify' ? ['always', 'deny'] : undefined, label: `${s.name}: ${c.label}` }));
        }))));
    })),
    h('p', { class: 'dev-note' }, 'What a silicon may do on a Mac or PC is chosen on that computer alone.'),
  ]];
}

// ---------- what was done ----------

// "Scout ran this", "Scout opened a terminal, which you stopped"
function didWhat(e) {
  const end = e.by === 'carbon' ? ', which you stopped' : e.by === 'revoked' ? ', which ended with its permission' : '';
  if (e.kind === 'terminal') return e.what === 'asked' ? ' wants to open a terminal' : e.what === 'refused' ? ' asked to open a terminal. You didn’t allow it' : e.what === 'expired' ? ' asked to open a terminal' : ` opened a terminal${end}`;
  const verb = e.kind === 'run' || e.kind === 'script.run' ? ['ran', 'run'] : ['did', 'do'];
  if (e.what === 'refused') return ` asked to ${verb[1]} this. You didn’t allow it`;
  if (e.what === 'expired') return ` asked to ${verb[1]} this. Nobody answered`;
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
  return ['History', view.device ? { label: view.computer, view: { name: 'device', device: view.device } } : { label: named(), view: { name: 'list' } }, [list]];
}

// ---------- a terminal, live ----------

function terminalPage(box, view, go, head) {
  const what = isTerminal(view) ? 'terminals' : 'jobs';
  const back = view.back || { name: 'list' };
  const term = terminalView({ cols: 120, rows: 30 });
  const line = h('small', {}, 'Opening…');
  const lead = h('span', {});
  const stopIt = h('button', { 'data-count': 'device.stop', class: 'btn sm danger', type: 'button', onclick: async () => {
    stopIt.disabled = true;
    try { await api(`/api/computers/${what}/${enc(view.id)}/stop`, { method: 'POST', body: {} }); } catch (e) { stopIt.disabled = false; oops(e); }
  } }, 'Stop');
  if (head) head.textContent = 'Terminal';
  box.replaceChildren(backTo(back.name === 'log' ? 'History' : (back.device && phone.state()?.devices.find((d) => d.id === back.device)?.name) || named(), () => go(back)),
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
    es = new EventSource(`/api/computers/${what}/${enc(view.id)}/stream?since=${seq}`);
    es.addEventListener('output', (m) => { const d = JSON.parse(m.data); again = 0; if (d.missed) term.clear(); term.write(what === 'jobs' ? d.output.replace(/\r?\n/g, '\r\n') : d.output); seq = d.seq + new TextEncoder().encode(d.output).length; });
    es.addEventListener('state', (m) => { again = 0; const s = JSON.parse(m.data); show(s.terminal || s.job); if (over) es.close(); });
    // The browser would come back to where this began; it goes on where it is instead.
    es.onerror = () => { es.close(); if (left || over) return; line.replaceChildren(h('b', {}, known ? `${known.silicon.name} on ${known.computer.name}` : 'Terminal'), h('br'), 'Connecting…'); setTimeout(connect, Math.min(15000, 500 * 2 ** again++)); };
  }
  connect();
  page.leave = () => { left = true; es?.close(); };
  term.node.focus({ preventScroll: true });
}
