// What stands in each section of Settings (hub.js), the same order and words as in Beetle's apps. A section is
// either rows, drawn and searched from one list (`groups`), or a page of its own (`page`) whose single settings
// are named for the search (`things`). Only what this browser can do is here; what takes an app says which.
import { api, h, avatar, modal, oops, toast } from './ui.js';
import * as prefs from './prefs.js';
import { like } from './counted.js';
import * as counting from './measure.js';
import { onSwitch } from './whose.js';
import * as notify from './notify.js';
import * as loudness from './loudness.js';
import * as here from './here.js';
import * as phone from './phone.js';
import * as devices from './devices.js';
import * as updates from './updates.js';
import { notice } from './call-notice.js';
import { homePage } from './home.js';
import { defaultDnaPage } from './default-dna.js';
import { every, note, toggle, pick, seg } from './hub-parts.js';
import { ORG_SECTIONS } from './org-sections.js';
import { hasPrivacy, privacyPage } from './privacy.js';
import * as trustCard from './trust-card.js';
import { dataPage } from './my-data.js';
import { rulesPage } from './report.js';
import { blockedPage } from './blocks.js';
import * as celebrations from './celebrate-settings.js';
import { readAll, asText, asJson, fileName, download } from './chat-save.js';

const enc = encodeURIComponent;
const mac = /Mac|iP(hone|ad|od)/.test(globalThis.navigator?.userAgent || '');
const CMD = mac ? '⌘' : 'Ctrl';
const pref = (id, more) => ({ id, prefs: [id], ...more, end: () => toggle(prefs.get(id), (on) => like({ [id]: on }), { label: more.title, key: id }) });

// The group of an organization has its name.
export const groupsFor = (ctx) => [['', ''], ['org', ctx.me.org?.name || ''], ['silicons', 'Silicons'], ['device', 'This computer'], ['account', 'Account']];

// ---------- General ----------

function general(ctx, t) {
  return [
    ['Look', [
      { id: 'text', title: 'Text size', about: 'Of the words in your chats.', words: 'font bigger smaller zoom letters appearance', prefs: ['text'], end: () => seg(prefs.SIZES, prefs.get('text'), (v) => like({ text: v }), { label: 'Text size' }) },
      ...celebrations.rows(t),
    ]],
    ['Writing', [
      pref('enter', { title: 'Return sends', about: prefs.get('enter') ? 'Shift Return starts a new line.' : `Return starts a new line. ${CMD} Return sends.`, words: 'enter key send new line composer keyboard' }),
    ]],
    ['Getting around', [
      { id: 'keys', title: 'Keyboard shortcuts', about: 'Every key Beetle knows here.', words: 'hotkeys', href: '#/settings/help/shortcuts' },
    ]],
  ];
}

// ---------- Notifications ----------

let system = 'none';                                        // whether the browser says when they are at the computer
async function turn(on) {
  if (!on) { notify.turnOff(); counting.setting('notifications', 'off'); here.changed(); return true; }
  const got = await notify.turnOn();
  here.changed();
  if (got === 'on') counting.setting('notifications', 'on');
  if (got === 'blocked') toast('Your browser doesn’t let us notify you. You can change that in its settings for this site.', 'bad');
  return got === 'on';
}
async function phoneHears(when) {
  try { phone.took(await api('/api/phone/attention', { method: 'PUT', body: { phone: when } })); localStorage.removeItem('beetle.quiet'); return true; } catch (e) { oops(e); return false; }
}
let chatsFor = '';                                          // the chats looked for in the table
function notifications(ctx, t) {
  const quiet = phone.state()?.attention?.phone !== 'always';
  const still = prefs.get('still');
  const time = (key, name) => h('input', { class: 'input hub-time', type: 'time', value: prefs.get(key), 'aria-label': name, 'data-key': key, onchange: (e) => { if (prefs.minutes(e.target.value) != null) like({ [key]: e.target.value }); } });
  const supported = notify.supported();
  const chats = ctx.items().filter((it) => !it.stage || it.stage === 'deployed');
  const q = chatsFor.trim().toLowerCase();
  const shown = q ? chats.filter((it) => `${it.title} ${it.id || ''}`.toLowerCase().includes(q)) : chats;
  const off = chats.filter((it) => it.muted).length;
  const both = loudness.has(ctx);                           // the account has quiet hours of its own then: those of this browser only go on where they are used
  return [
    ...loudness.groups(ctx, t),
    ['In this browser', [
      supported ? { id: 'notify', title: 'Notifications', about: globalThis.Notification?.permission === 'denied' ? 'Your browser doesn’t let us notify you. You can change that in its settings for this site.' : 'So you don’t miss a message or a call while you’re elsewhere.', words: 'alerts banners push',
        end: () => toggle(notify.isOn(), async (on) => { const ok = await turn(on); t.redraw(); return ok; }, { label: 'Notifications', key: 'notify' }) }
        : { id: 'notify', title: 'Notifications', about: 'This browser can’t show them. Beetle’s app can.', words: 'alerts', href: '#/settings/updates' },
      supported ? pref('words', { title: 'Show what they say', about: 'Off: only who wrote.', words: 'preview message text privacy' }) : null,
      pref('sound', { title: 'Sound', about: 'When a message comes in.', words: 'noise ping mute silent' }),
      both && !still ? null : pref('still', { title: both ? 'Quiet hours in this browser' : 'Quiet hours', about: 'Messages come without a sound or a notification. Calls, and questions that wait for you, still do.', words: 'do not disturb night sleep schedule focus dnd' }),
      still ? { id: 'stillFrom', prefs: ['stillFrom', 'stillTo'], below: true, title: 'From and to', words: 'quiet hours time', end: () => h('span', { class: 'hub-times' }, time('stillFrom', 'From'), 'to', time('stillTo', 'To')) } : null,
    ]],
    phone.installed() ? ['Your phone', [
      { id: 'phone', title: 'Keep my phone quiet while I’m at a computer', about: 'What you haven’t read reaches it when you leave.', words: 'quiet phone notify mobile', end: () => toggle(quiet, async (on) => { const ok = await phoneHears(on ? 'waits' : 'always'); t.redraw(); return ok; }, { label: 'Keep my phone quiet while I’m at a computer', key: 'phone' }) },
      quiet && notify.isOn() && system === 'ask' ? { id: 'atit', title: 'Let this browser say when you’re here', about: 'Without it Beetle only knows when you use this page.', words: 'idle detection', end: () => h('button', { class: 'btn sm', type: 'button', 'data-key': 'atit', onclick: async () => { await here.askSystem(); system = await here.systemState(); t.redraw(); } }, 'Allow') } : null,
    ]] : null,
    ['Each chat', shown.map((it) => ({ id: `chat-${it.key}`, lead: ctx.picOf(it), title: it.title, words: 'mute',
      end: () => toggle(!it.muted, async (on) => { const ok = await ctx.mute(it.key, !on); t.redraw(); return ok; }, { label: `${it.title} notifies you`, key: `chat-${it.key}` }) })),
    { end: h('span', {}, off ? `${off} muted` : ''), empty: note(chats.length ? 'No chat by that name.' : 'No chats yet.'),
      above: chats.length > 8 ? h('input', { class: 'input hub-filter', type: 'search', placeholder: 'Find a chat', 'aria-label': 'Find a chat', 'data-key': 'chats', value: chatsFor, oninput: (e) => { chatsFor = e.target.value; t.redraw(); } }) : null,
      below: note('A chat that is off says nothing on any of your devices. It still counts what’s new, and calls still ring.') }],
  ].filter(Boolean);
}

// ---------- Calls ----------

const CAMERA = 'beetle:camera';                             // call-video.js keeps its choice there
let cameras = [];
async function lookForCameras(t) {
  try { cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.label && d.deviceId); } catch { cameras = []; }
  if (cameras.length) t.redraw();
}
function calls(ctx, t) {
  let camera = '';
  try { camera = localStorage.getItem(CAMERA) || ''; } catch { /* private window */ }
  return [
    ['In this browser', [
      pref('rings', { title: 'Ring in this browser', about: 'Calls ring here while Beetle is open. Turned off, a call only shows in Beetle, without a sound.', words: 'ringtone sound incoming call' }),
      cameras.length > 1 ? { id: 'camera', title: 'Camera', about: 'The one a video call starts with.', words: 'video webcam', end: () => pick([['', 'The browser’s choice'], ...cameras.map((d) => [d.deviceId, d.label])], cameras.some((d) => d.deviceId === camera) ? camera : '', (v) => { try { if (v) localStorage.setItem(CAMERA, v); else localStorage.removeItem(CAMERA); } catch { /* private window */ } }, { label: 'Camera', key: 'camera' }) } : null,
    ]],
    ['Recording', [
      { id: 'recording', title: 'Calls are recorded and written down', about: notice.agreed() ? 'You said yes to this, and to silicons seeing your camera or your screen while you share them.' : 'Beetle tells you all of it before your first call, and asks.', words: 'consent privacy video transcript transcribed deepgram',
        end: notice.agreed() ? () => h('button', { class: 'btn sm', type: 'button', 'data-key': 'recording', onclick: () => { notice.again(); toast('Beetle asks again before your next call.'); t.redraw(); } }, 'Ask me again') : null },
    ]],
  ];
}

// ---------- Storage ----------

const bytes = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`);
let used = null;
async function measure(t) { try { used = (await navigator.storage.estimate()).usage ?? null; } catch { used = null; } t.redraw(); }
function storage(ctx, t) {
  return [
    ['In this browser', [
      { id: 'kept', title: 'Kept here', about: `${used == null ? 'Your' : `${bytes(used)}: your`} chat list, drafts, and pictures of files you opened.`, words: 'space cache disk free up clear pictures files',
        end: () => h('button', { class: 'btn sm', type: 'button', 'data-key': 'kept', onclick: async (e) => {
          e.currentTarget.disabled = true;
          try { await caches.delete('beetle-preview-1'); } catch { /* none here */ }
          (await import('./open/files.js')).files.forget();
          toast('Pictures of files are gone from this browser. Your drafts stay.');
          measure(t);
        } }, 'Clear pictures') },
    ]],
    ['Your chats', [
      { id: 'save', title: 'Save a chat as a file', about: 'Every message in it, to read or to keep.', words: 'export download backup transcript history text json', run: () => saveDialog(ctx) },
    ]],
  ];
}
function saveDialog(ctx) {
  const chats = ctx.items().filter((it) => it.cid || it.handle);
  if (!chats.length) { toast('There is no chat to save yet.'); return null; }
  const which = h('select', { class: 'select', 'aria-label': 'Chat' }, chats.map((it, i) => h('option', { value: String(i) }, it.title)));
  let as = 'text';
  const line = h('p', { class: 'hub-note', role: 'status' });
  let open = true;
  return modal({
    title: 'Save a chat as a file',
    body: h('div', { class: 'stack' }, h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Chat'), which),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'As'), seg([['text', 'Text to read'], ['json', 'JSON']], as, (v) => { as = v; }, { label: 'As' })),
      note('Photos and files are named in it, not saved with it.'), line),
    actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', run: async () => {
      const it = chats[Number(which.value)];
      const said = { title: it.title, me: ctx.me.account.display_name || ctx.me.account.id };
      line.textContent = 'Reading…';
      const all = await readAll(it, { get: api, so: (n) => { line.textContent = `${n.toLocaleString()} messages…`; }, still: () => open }).catch((e) => { line.textContent = ''; throw e; });
      if (!all) return false;
      if (!all.length) { line.textContent = 'Nothing was written there yet.'; return false; }
      counting.feature('save_chat');
      if (as === 'json') download(fileName(it.title, 'json'), asJson(all, said), 'application/json');
      else download(fileName(it.title, 'txt'), asText(all, said), 'text/plain;charset=utf-8');
      toast(`${it.title} is saved.`, 'good');
      return true;
    } }],
  }).finally(() => { open = false; });
}

// ---------- Your silicons ----------

const STATE = { running: 'Running', starting: 'Starting', paused: 'Paused', stopped: 'Stopped', crashed: 'Stopped unexpectedly' };
const ready = (s) => !s.stage || s.stage === 'deployed';
const mine = (ctx) => ctx.silicons.filter((s) => s.role !== 'guest');
const runs = (s) => ['running', 'starting'].includes(s.status?.state);
const PARTS = [['general', 'General', 'name photo about pause start remove'], ['models', 'Models', 'claude gpt thinking speed mind'], ['apps', 'Apps', 'installed tools'], ['dna', 'Prompts and DNA', 'instructions genes system prompt'], ['info', 'Info', 'id path version'], ['logs', 'Logs', 'errors activity']];
function silicons(ctx, t) {
  const all = mine(ctx);
  const up = all.filter((s) => ready(s) && runs(s));
  const down = all.filter((s) => ready(s) && !runs(s));
  const shared = ctx.silicons.filter((s) => s.role === 'guest' && ready(s));
  const say = (s) => (!ready(s) ? 'Not finished. Press to go on.' : [STATE[s.status?.state] || 'Stopped', s.description].filter(Boolean).join(' · '));
  const btn = (text, action, list) => (list.length > 1 ? h('button', { class: 'btn sm ghost', type: 'button', 'data-key': action, onclick: () => every(ctx, action, list, t.redraw) }, text) : null);
  return [
    ['Yours', all.map((s) => ({ id: s.handle, lead: avatar(s), title: s.displayName, about: say(s), run: () => ctx.go(ready(s) ? `#/s/${s.handle}/settings` : `#/s/${s.handle}`) })),
      { end: h('span', { class: 'hub-acts' }, btn('Start all', 'resume', down), btn('Pause all', 'pause', up)), empty: note(ctx.me.member ? 'You have none yet.' : 'Making silicons here is for this Beetle’s members.') }],
    ctx.me.member ? ['New silicons', [
      { id: 'new', lead: 'sparkle', title: 'New silicon', about: 'An AI of your own, with a name and a place to work.', words: 'create make add', run: () => ctx.go('#/new') },
      ctx.me.owner ? { id: 'default-dna', lead: 'dna', title: 'Default DNA', about: 'What every new silicon on this Beetle starts with.', words: 'prompts genes', run: () => ctx.go('#/settings/silicons/default-dna') } : null,
    ]] : null,
    shared.length ? ['Shared with you', shared.map((s) => ({ id: s.handle, lead: avatar(s), title: s.displayName, about: s.description || s.id, run: () => ctx.go(`#/s/${s.handle}`) }))] : null,
  ].filter(Boolean);
}
const partsOf = (ctx) => mine(ctx).filter(ready).flatMap((s) => PARTS.map(([id, name, words]) => ({ id: `${s.handle}-${id}`, title: `${s.displayName}: ${name}`, words: `${words} ${s.handle}`, where: ctx.me.org ? 'Silicons' : 'Your silicons', go: `#/s/${s.handle}/settings/${id}` })));

// ---------- Widgets ----------

function widgets() {
  const got = phone.state()?.widgets || [];
  return [['', got.map((w) => ({ id: w.key, lead: w.silicon ? avatar({ id: w.silicon.id, uuid: w.silicon.uuid, displayName: w.silicon.name, pfp: w.silicon.pfp, seed: w.silicon.seed }) : 'squares-four', title: w.title || 'Widget', about: w.silicon?.name || w.handle })),
    { empty: note('No silicon has made one yet. Ask for it in a chat: “Make me a widget with today’s plan.”'), below: [note('They live on your desktop and your home screen. Beetle for Mac, Windows, iPhone and Android keeps them there.'),
      h('div', {}, h('a', { class: 'btn sm', href: '#/settings/updates' }, 'Get Beetle for a device'))] }]];
}

// ---------- Account ----------

let access = null;
onSwitch(() => { access = null; used = null; chatsFor = ''; });
async function readAccess(t) { try { access = (await api('/api/access')); } catch { access = null; } t.redraw(); }
const ACCESS = { allowed: ['Connected', 'good'], not_asked: ['Not asked yet', 'info'], denied: ['You said no', ''], unavailable: ['Doesn’t answer now', 'warn'] };
const APP_ICON = { briefcase: 'briefcase', write: 'note-pencil', calc: 'table', ring: 'phone', dm: 'chat-circle', present: 'presentation' };
function account(ctx) {
  const me = ctx.me.account;
  const dev = ctx.me.host.dev;
  const apps = Object.entries(access?.apps || {});
  const ask = apps.some(([, a]) => a.state === 'not_asked' || a.state === 'denied');
  return [
    ['', [{ id: 'you', lead: avatar({ id: me.id, uuid: me.uuid, displayName: me.display_name || me.id, pfp: me.pfp_url }, 'lg'), title: me.display_name || me.id, about: dev ? `${me.id} · dev mode` : me.id, words: 'name photo picture id profile' },
      dev ? null : { id: 'accounts', title: 'Silicon Accounts', about: 'Your name, photo and sign-in are kept there.', words: 'password email profile', href: ctx.me.host.accountsUrl }]],
    ['This Beetle', [{ id: 'beetle', title: globalThis.location.host, about: ctx.me.owner ? 'You are its owner.' : ctx.me.member ? 'You are a member: you can make silicons here.' : 'You are a guest: you talk to silicons shared with you.', words: 'server host address role owner member' }]],
    apps.length ? ['What Beetle opens for you', apps.map(([id, a]) => { const [text, tone] = ACCESS[a.state] || ACCESS.unavailable; return { id: `app-${id}`, lead: APP_ICON[id] || 'squares-four', title: a.name, words: 'access apps permissions connect', about: a.state === 'denied' ? 'Its links open its own website.' : null, end: () => h('span', { class: `badge ${tone}` }, text) }; }),
      { below: ask && !dev ? h('div', { class: 'hub-below' }, note('Sign in again once, and Beetle can open these too. Your drafts stay.'), h('a', { class: 'btn sm', href: access.signin }, 'Sign in again')) : null }] : null,
    dev ? null : ['', [{ id: 'out', lead: 'sign-out', title: 'Sign out', about: 'Drafts that are not synced and messages not sent go from this browser.', words: 'log out leave', danger: true, run: () => ctx.signOut() }]],
  ].filter(Boolean);
}

// ---------- Help ----------

const KEYS = [[`${CMD} K`, 'Find a chat'], ['↑ ↓', 'From chat to chat in the list'], ['Return', 'Send'], ['Shift Return', 'New line'], ['↑ in an empty message', 'Change your last one'], ['/', 'Everything a chat can do'], ['@', 'Name someone'], [':', 'Emoji by name'], ['Esc', 'Close, or go back'], [`${CMD} F  or  /`, 'In Settings: find a setting']];
function help() {
  return [
    ['', [
      { id: 'features', lead: 'sparkle', title: 'Everything Beetle can do', about: 'With what to say to your silicon for each.', words: 'features guide how to', href: '/all-features' },
      { id: 'docs', lead: 'book-open', title: 'How Beetle works', about: 'For the curious, and for those who build on it.', words: 'docs documentation manual', href: '/docs/' },
    ]],
    ['Keyboard shortcuts', KEYS.map(([k, what], i) => ({ id: i ? `key-${i}` : 'shortcuts', title: what, words: 'keyboard shortcuts keys', end: () => h('kbd', { class: 'hub-kbd' }, prefs.get('enter') || !/^(Shift )?Return$/.test(k) ? k : k === 'Return' ? `${CMD} Return` : 'Return') }))],
  ];
}

// ---------- the sections, in their order ----------

const looksAt = (ctx, t) => { ctx.onLeave(phone.onChange(t.redraw)); if (!phone.state()) phone.load(); };
export const SECTIONS = [
  { id: 'general', group: '', label: 'General', icon: 'sliders-horizontal', words: 'look writing keyboard celebrations', groups: general, open: (ctx, t) => celebrations.load(t) },
  { id: 'notifications', group: '', label: 'Notifications', icon: 'bell', words: 'alerts sounds mute quiet', groups: notifications, open: (ctx, t) => { looksAt(ctx, t); loudness.open(ctx, t); here.systemState().then((s) => { system = s; if (s === 'ask') t.redraw(); }); } },
  { id: 'calls', group: '', label: 'Calls', icon: 'phone', words: 'ring video camera recording', groups: calls, open: (ctx, t) => lookForCameras(t) },
  { id: 'storage', group: '', label: 'Storage', icon: 'hard-drives', words: 'space files export save', groups: storage, open: (ctx, t) => measure(t) },
  { id: 'home', group: 'silicons', label: 'Home', icon: 'house-simple', words: 'ai accounts usage limits claude chatgpt models', has: (ctx) => ctx.me.can?.home ?? ctx.me.member, under: (ctx) => (ctx.me.can?.settings ? 'org-home' : ''), whole: true, page: (ctx, box) => homePage(ctx, box),
    things: (ctx) => [
      { id: 'accounts', title: 'AI accounts', about: 'What your silicons think with, and what is left of each.', words: 'claude chatgpt openai anthropic connect sign in subscription api key', go: '#/settings/home' },
      { id: 'usage', title: 'Usage', about: 'What is left of each account, and the last 24 hours.', words: 'limits quota tokens requests left reset', go: '#/settings/home' },
      { id: 'models', title: 'Which model does what', about: 'For each kind of work, the models your Home tries, in order.', words: 'routing board advanced opus gpt lanes' },
      ...(ctx.home?.connected || []).map((a) => ({ id: a.id, title: a.name, about: a.plan || '', words: `${a.provider} account limits usage`, go: '#/settings/home' })),
    ] },
  ...ORG_SECTIONS.map((s) => (s.id === 'org-silicons' ? { ...s, things: partsOf } : s)),
  { id: 'silicons', group: 'silicons', label: 'Your silicons', icon: 'sparkle', words: 'agents ais', has: (ctx) => !ctx.me.org, groups: silicons, things: partsOf,
    pages: { 'default-dna': { label: 'Default DNA', when: (ctx) => ctx.me.owner, page: defaultDnaPage } } },
  { id: 'widgets', group: 'silicons', label: 'Widgets', icon: 'squares-four', words: 'desktop home screen', groups: widgets, open: looksAt },
  { id: 'computer', group: 'device', label: 'Computer use', icon: 'laptop', words: 'permissions rules terminals commands screen files control mac pc', count: () => devices.waiting(), page: (ctx, box, t) => ctx.onLeave(devices.mount(box, { only: 'computers', at: t.at, titled: t.titled })),
    things: () => [
      { id: 'terminals', title: 'Terminals and what runs now', about: 'Live, and stopped from here.', words: 'commands shell running stop kill', go: '#/settings/computer' },
      { id: 'history', title: 'What silicons did on your computers', about: 'Every command and terminal.', words: 'log activity history' },
      ...(phone.state()?.devices || []).filter((d) => d.computer).map((d) => ({ id: d.id, title: `What silicons may do on ${d.name}`, words: 'permissions allow deny terminal files screen control clipboard apps' })),
    ] },
  { id: 'account', group: 'account', label: 'Account', icon: 'user-circle', words: 'profile sign out name photo', groups: account, open: (ctx, t) => readAccess(t) },
  { id: 'privacy', group: 'account', label: 'Privacy', icon: 'lock-simple', words: 'what admins see about me activity share how i use beetle counting statistics copy delete', has: hasPrivacy, page: privacyPage },
  { id: 'blocked', group: 'account', label: 'Blocked', icon: 'prohibit', words: 'block unblock people silicons stop messages calls', page: blockedPage },
  { id: 'your-data', group: 'account', label: 'Your data', icon: 'database', words: 'copy export download my data gdpr birthday delete my account leave close', page: (ctx, box, t) => dataPage(box, { still: t.still, left: () => ctx.standing() }),
    things: () => [
      { id: 'copy', title: 'A copy of what’s yours', about: 'Your chats, calls, silicons and settings, as a file.', words: 'export download backup data' },
      { id: 'leave', title: 'Delete my Beetle account', words: 'remove close leave erase' },
    ] },
  { id: 'rules', group: 'account', label: 'Rules and reports', icon: 'shield-check', words: 'terms report abuse safety privacy policy contact decision object appeal', count: () => trustCard.news(), page: rulesPage },
  { id: 'devices', group: 'account', label: 'Devices', icon: 'devices', words: 'phone tablet computer', page: (ctx, box, t) => ctx.onLeave(devices.mount(box, { at: t.at, titled: t.titled })),
    things: () => [
      { id: 'every', title: 'All devices at once', about: 'Who may use a part on every device.', words: 'permissions location calendar contacts photos everyone' },
      ...(phone.state()?.devices || []).map((d) => ({ id: d.id, title: d.name, about: `${d.kind}. Who may use what on it.`, words: 'device permissions access' })),
    ] },
  { id: 'updates', group: 'account', label: 'Updates and apps', icon: 'arrow-circle-down', words: 'version download install mac windows iphone android', page: (ctx, box) => box.replaceChildren(updates.page()) },
  { id: 'help', group: 'account', label: 'Help', icon: 'question', words: 'guide docs support', groups: help },
];
export const sectionsFor = (ctx) => SECTIONS.filter((s) => s.has?.(ctx) ?? true);
// Its address, and where the silicons stand that a silicon's own settings are a part of.
export const addressOf = (s) => s.go || `#/settings/${s.id}`;
export const siliconsAt = (ctx) => sectionsFor(ctx).find((s) => s.id === (ctx.me.org ? 'org-silicons' : 'silicons'));

// The single settings of a section, as the search needs them: { id, title, about, words }.
export function thingsOf(s, ctx) {
  const quiet = { redraw() {}, still: () => false };
  const rows = s.groups ? s.groups(ctx, quiet).flatMap(([title, items]) => items.filter((it) => it?.title).map((it) => ({ id: it.id, title: it.title, about: typeof it.about === 'string' ? it.about : '', words: `${it.words || ''} ${title}`, go: it.href?.startsWith('#') ? it.href : undefined,
    ...(s.id === 'silicons' && it.run && it.id !== 'default-dna' ? { run: it.run } : {}) }))) : [];
  return [...rows, ...(s.things?.(ctx) || [])];
}
