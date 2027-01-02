// The Beetle shell: sign-in, the list of chats, and the pages. A chat lives in a sandboxed frame
// (tabhost.js); everything around it is here.
//
// Pins come first, then conversations by last message, then empty chats.
// The list shows what this host last knew at once (kept in the browser),
// then what the host says now, then whatever the live feed brings. A refresh that fails never
// empties it. On a narrow screen Beetle is one pane at a time, like messages on a phone: the list,
// or a chat or a page with a way back to the list.
import * as whose from './whose.js';
import { api, h, icon, avatar, groupAvatar, orgAvatar, toast, oops, modal, confirmBox, spinner, setApprover, onBuild, when, menu, debounce, topLayer } from './ui.js';
import * as tabhost from './tabhost.js';
import * as social from './social.js';
import * as homeMod from './home.js';
import * as notify from './notify.js';
import * as loudness from './loudness.js';
import * as here from './here.js';
import * as phone from './phone.js';
import * as wishes from './silicon-requests.js';
import * as devices from './devices.js';
import * as fresh from './fresh.js';
import * as updates from './updates.js';
import * as oncall from './oncall.js';
import * as prefs from './prefs.js';
import { restored as callRestored } from './call-past.js';
import { notice } from './call-notice.js';
import * as people from './people.js';
import { sharedDialog, searchDialog, pinsDialog, plainLine, marked } from './chat-finds.js';
import { newSilicon, resumeSilicon } from './create.js';
import { settingsPage } from './settings.js';
import { oneLine } from './one-line.js';
import * as group from './group.js';        // a group's own page, and the page its link opens
import { makeHub, isSection } from './hub.js';     // Settings: everything that is not a chat
import { addressOf } from './hub-sections.js';
import { sectionAt } from './org-sections.js';     // and the pages of an organization in it
import * as orgData from './org-data.js';
import { footPanel } from './foot.js';
import * as measure from './measure.js';         // the card for counting, and what is told of this page
import * as accounts from './accounts-here.js';     // everybody signed in on this device
import { inviteTo, shareSilicon } from './org-share.js';
import { inNote, orgTeaser } from './org-join.js';
import { askPage } from './org-ask.js';
import { oneHome } from './org-parts.js';
import { makeBegin, youFoot } from './start.js';     // the pages that fill the window: another account, the first choice, an organization to make or join
import * as celebrate from './celebrate.js';
import { trustPage } from './trust.js';
import * as myData from './my-data.js';
import * as trustCard from './trust-card.js';
import * as askNotify from './ask-notify.js';
import * as blocks from './blocks.js';
import * as reports from './report.js';
import { ownIs } from './trust-parts.js';
import './glide.js';                         // the sliding hover of every list here (the chats, menus, pickers)
import * as dock from './dock.js';           // the side window: what is opened inside Beetle, beside the chat
import { forgetOpened } from './open/forget.js';

const { homePage } = homeMod;
const root = document.getElementById('app');
// The beetle, on nothing: a small WebP, and a larger one for sharp screens at the big size.
const logo = (cls = '') => h('img', { class: `logo-img ${cls}`.trim(), src: '/beetle-192.webp', srcset: '/beetle-192.webp 192w, /beetle-384.webp 384w', sizes: /\bbig\b/.test(cls) ? '96px' : '28px', alt: '', decoding: 'async' });
const enc = encodeURIComponent;
const tabId = (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^\w-]/g, '').slice(0, 40);
const NOTE = 'beetle:note';                 // a word for the page after a reload ("You were signed out.")

const app = {
  me: null, silicons: [], home: null, homeFailed: false,
  hasRail: null,                            // false on a host from before the list (it answers 404 to it)
  rail: { dm: false, items: [], hidden: [], invitations: [], unread: 0, elsewhere: 0 },
  side: null, list: null, foot: null, search: null, compose: null, main: null, tabsBox: null, pagesBox: null,
  leave: [], route: null, token: 0, filter: '', kinds: new Set(), focus: null, fresh: null, jump: null,
};
const member = () => !!app.me?.member;
// What this account may do here. In an organization it goes by what its owners and admins gave, and changes with it.
const can = (what) => member() && (app.me.can ? !!app.me.can[what] : true);
const makes = () => can('make');
const seesHome = () => can('home');
const mine = () => app.silicons.filter((s) => s.role !== 'guest');
const firstName = (name) => String(name || '').split(/\s+/)[0];

// One pane at a time on a narrow screen. The class on <html> is what the styles go by; tabs are
// told too, so a chat's frame can show its own way back.
const mq = matchMedia('(max-width: 760px)');
const narrow = () => mq.matches;
document.documentElement.classList.toggle('narrow', narrow());

// ---------- what this browser remembers, so Beetle opens with the list already there ----------
// For each account apart, with what it may do, so that switching to it shows it whole before any answer comes.
const snapOf = (id) => `beetle:snap:${id}`;
const snapKey = () => snapOf(app.me.account.id);
let signingOut = false;                     // the page is about to start over: nothing more is kept
const snapped = (id) => { try { const d = JSON.parse(localStorage.getItem(snapOf(id)) || 'null'); return d?.v === 1 ? d : null; } catch { return null; } };
function loadSnap() {
  const d = snapped(app.me.account.id);
  if (!d) return false;
  app.rail = { ...app.rail, ...d.rail };
  app.silicons = d.silicons || [];
  app.home = d.home || null;
  wishes.recall(d.wishes);
  return true;
}
function saveSnapNow() {
  if (signingOut || !app.me?.account) return;
  try { localStorage.setItem(snapKey(), JSON.stringify({ v: 1, me: app.me, rail: app.rail, silicons: app.silicons, home: app.home, wishes: wishes.known() })); } catch { /* full, or private mode */ }
}
const saveSnap = debounce(saveSnapNow, 600);
// Beetle opens with the list and no chat, so that nobody is put into one and nothing is read by opening it. The address of a
// chat that was on screen carries a mark in the history: a reload, a tab the browser brings back and Back from another site come
// with it, and start at the list. A link somebody follows or types comes without one, and opens its chat. Beetle's own reload, for
// a new version, stays where they were (fresh.js).
const BEEN = 'been';
function openedAnew() {
  let stay = false;
  try {
    stay = sessionStorage.getItem('beetle:stay') === location.href;
    sessionStorage.removeItem('beetle:stay');
    for (const k of Object.keys(localStorage)) if (/^beetle:last(:|$)/.test(k)) localStorage.removeItem(k);      // the chat open last was kept there once
  } catch { /* a private window: nothing was kept */ }
  if (!stay && history.state?.[BEEN]) history.replaceState(null, '', '#/');
}
function takeNote() {
  try { const note = sessionStorage.getItem(NOTE); sessionStorage.removeItem(NOTE); return note; } catch { return null; }
}

// ---------- live events of one silicon, one stream however many things listen ----------
// The browser itself retries a stream that dropped. One the host refused (a 502 while Beetle
// restarts) is opened again here, later each time (3 s, doubling, up to a minute). Each time it is
// back, everyone listening hears { type: 'reconnected' }, so they read what they missed.
const streams = new Map();
function events(handle, fn) {
  let s = streams.get(handle);
  if (!s) {
    s = { subs: new Set(), es: null, opens: 0, fails: 0, timer: 0 };
    streams.set(handle, s);
    connect(handle, s);
  }
  s.subs.add(fn);
  return () => {
    s.subs.delete(fn);
    if (s.subs.size) return;
    clearTimeout(s.timer);
    s.es?.close();
    if (streams.get(handle) === s) streams.delete(handle);
  };
}
function connect(handle, s) {
  s.timer = 0;
  const es = new EventSource(`/api/silicons/${enc(handle)}/events`);
  s.es = es;
  es.onopen = () => {
    s.fails = 0;
    s.opens += 1;
    if (s.opens > 1) tellAll(s, { type: 'reconnected' });
  };
  es.onmessage = (m) => {
    let ev;
    try { ev = JSON.parse(m.data); } catch { return; }
    if (ev.type === 'status') noteStatus(handle, ev.status);
    tellAll(s, ev);
  };
  es.onerror = () => {
    if (es.readyState !== EventSource.CLOSED || s.es !== es || streams.get(handle) !== s) return;
    clearTimeout(s.timer);
    s.timer = setTimeout(() => { if (streams.get(handle) === s && s.subs.size) connect(handle, s); }, Math.min(60000, 3000 * 2 ** Math.min(5, s.fails++)));
  };
}
function tellAll(s, ev) {
  for (const f of [...s.subs]) { try { f(ev); } catch (e) { console.error(e); } }
}

function noteStatus(handle, status) {
  if (!status) return;
  const s = app.silicons.find((x) => x.handle === handle);
  if (s) s.status = status;
  const it = app.rail.items.find((x) => x.key === `s:${handle}`);
  if (it && it.state !== status.state) { it.state = status.state; scheduleSide(); }
  if ('doing' in status) noteDoing(handle, status.doing);
}

// Which silicons are at work now, whoever it is for, and at what, in a few fixed words: { say, since } by
// handle. Every new stream says the whole set. Only their dots change with it, so the list isn't drawn again.
const atWork = new Map();
function noteDoing(handle, doing) {
  askNotify.works(handle, !!doing);
  if (doing) atWork.set(handle, doing); else if (!atWork.delete(handle)) return;
  for (const dot of document.querySelectorAll(`.pic-dot[data-of="${CSS.escape(handle)}"]`)) dotSays(dot, app.rail.items.find((x) => x.handle === handle));
}
function noteDoings(all) {
  for (const handle of [...atWork.keys()]) if (!all[handle]) noteDoing(handle, null);
  for (const [handle, doing] of Object.entries(all)) noteDoing(handle, doing);
}

// ---------- the live feed: the list and every chat with people, as things happen ----------
// One stream per page. The browser retries one that dropped; one the host refused (a 502 while
// Beetle restarts, a sign-in that ended) is opened again here, later each time. Every `hello`
// after the first says something may have been missed (a gap, or DM lost the feed's place): the
// list and the chats kept open are read again.
let feed = null;
let feedFails = 0;
let feedTimer = 0;
let feedSeen = false;                       // a hello came since this page started
let feedGone = false;                       // a host from before the feed: the list is kept fresh the slow way
let feedLost = 0;                           // since when the page is without it
function openFeed() {
  clearTimeout(feedTimer);
  feed?.close();
  const es = new EventSource(`/api/feed?tab=${enc(tabId)}&says=1&beside=1`);     // the other accounts of this browser come along (`for`)
  feed = es;
  es.onopen = () => {
    feedFails = 0;
    if (feedLost && Date.now() - feedLost < 600000) measure.time('reconnect', Date.now() - feedLost);      // longer, and the computer slept
    feedLost = 0;
  };
  es.onmessage = (m) => { let ev; try { ev = JSON.parse(m.data); } catch { return; } onFeed(ev); };
  es.onerror = () => {
    feedLost ||= Date.now();
    if (es.readyState !== EventSource.CLOSED) return;      // the browser tries again by itself
    es.close();
    if (feed !== es) return;
    feed = null;
    clearTimeout(feedTimer);
    feedTimer = setTimeout(reopenFeed, Math.min(30000, 1000 * 2 ** Math.min(5, feedFails++)));
  };
}
// Whether the carbon is using this page, for their other devices to stay quiet meanwhile (web/here.js).
// Said only on an open feed: its page is what Beetle counts.
here.start((what) => (feed ? api(`/api/feed/${enc(tabId)}/here`, { method: 'POST', body: { ...what, notices: notify.isOn() ? 'on' : 'off' } }) : null));
function closeFeed() {
  clearTimeout(feedTimer);
  feed?.close();
  feed = null;
}
// A refused stream does not say why. One plain request does: a sign-in that ended starts the page
// over (api() sees the 401), and a host without the feed answers 404 and is not asked again.
async function reopenFeed() {
  clearTimeout(feedTimer);
  if (feed || feedGone || !app.side || signingOut) return;
  try { await api(`/api/feed/${enc(tabId)}/focus`, { method: 'POST', body: { cid: null } }); } catch (e) {
    if (e.status === 404) { feedGone = true; return; }
    if (!e.status || e.status >= 500) {                     // still away: later
      if (!feed) feedTimer = setTimeout(reopenFeed, Math.min(30000, 1000 * 2 ** Math.min(5, feedFails++)));
      return;
    }
  }
  if (!feed && app.side && !signingOut) openFeed();
}

// Chat events go to the tab of the item they belong to (`key`), which a chat with one of the
// carbon's silicons shares with that silicon.
const feedKey = (ev) => ev.key || (ev.cid ? `c:${ev.cid}` : null);
function toChat(ev, event) {
  const key = feedKey(ev);
  if (key) tabhost.deliver(key, event);
}
function onFeed(ev) {
  if (ev.for && ev.for !== app.me?.account?.id) { besides(ev); return; }
  switch (ev.type) {
    case 'org': orgData.changed(ev.change); if (ev.change === 'silicons') loadSilicons().catch(() => {}); break;
    case 'me': readMe(); orgData.changed('me'); break;                            // their role, their rights or their organization changed
    case 'accounts': accounts.load().catch(() => {}); window.dispatchEvent(new Event('beetle:accounts')); break;
    case 'account.gone': ended(); break;
    case 'trust': trustCard.read().then((t) => { if (t?.must) mustWait(); }); break;       // the terms, or how the account stands
    case 'my_data': myData.changed(); break;
    case 'blocks': blocks.load().catch(() => {}); loadRail(); break;
    case 'report': case 'act': reports.changed(); trustCard.read(); break;
    case 'notify': louder(ev, app.me.account.id); break;
    case 'attention': notify.setHow(ev); break;
    case 'hello': {
      const heard = here.again();
      if (app.rail.dm !== !!ev.dm) { app.rail.dm = !!ev.dm; scheduleSide(); }
      if (feedSeen) {
        readMe();
        loadRail();
        tabhost.resync();
        celebrate.ask();
        // Who is in the open chats, and what they are called, may have changed meanwhile too.
        for (const it of app.rail.items) if (it.key.startsWith('c:') && tabhost.has(it.key)) tellMembers(it.cid);
      } else if (railFailed) loadRail();                   // the read at the start failed: again, now the host answers
      if (!feedSeen) carryQuiet();
      window.dispatchEvent(new Event('beetle:accounts'));  // whoever waits for a yes looks again
      orgData.changed('again');                            // a page of the organization was read before this stream, or while there was none
      feedSeen = true;
      phone.load();                          // what silicons ask of their phone, waiting or answered meanwhile
      wishes.load();                         // and the silicons they ask for
      // A new stream knows nothing of this page yet: first whether someone is at it, then which chat it shows,
      // or one left open at an empty desk would be read.
      heard.finally(() => postFocus(true));
      break;
    }
    // Read while Silicon DM is away, an item has no last message to say: the one shown stays.
    case 'rail': if (ev.item && !itemByKey(ev.item.key)) people.peopleChanged(); unknownSilicon(ev.item); upsertItem(ev.stale && ev.item && !ev.item.last ? merge(ev.item, itemByKey(ev.item.key), true) : ev.item, ev.seen); break;
    case 'rail.hidden':
      touch('hidden');
      app.rail.hidden = ev.items || [];
      scheduleSide();
      saveSnap();
      break;
    case 'rail.gone':
      if (!ev.hidden && currentKey() === ev.key && ev.key.startsWith('s:')) taken(ev.key);
      if (!ev.hidden && String(ev.key || '').startsWith('s:')) app.silicons = app.silicons.filter((x) => `s:${x.handle}` !== ev.key);
      dropItem(ev.key);
      break;
    case 'message': toChat(ev, { type: 'message', entry: ev.changed ? { ...ev.entry, changed: true } : ev.entry }); break;
    case 'message.gone': toChat(ev, { type: 'message.gone', id: ev.id }); break;
    case 'receipt': toChat(ev, { type: 'receipt', id: ev.id, status: ev.status, at: ev.at }); break;
    case 'typing': toChat(ev, { type: 'typing', who: ev.who, on: !!ev.on }); break;
    case 'conversation': if (ev.cid && tabhost.has(`c:${ev.cid}`)) tellMembers(ev.cid); group.groupChanged(ev.cid); break;
    // What silicons made of a chat, and what is kept in it.
    case 'storage': toChat(ev, { ...ev, key: ev.item }); break;
    case 'custom': case 'toast': toChat(ev, ev); break;
    case 'invitations': touch('invitations'); app.rail.invitations = ev.items || []; scheduleSide(); saveSnap(); break;
    case 'elsewhere': app.rail.elsewhere = Number(ev.unread) || 0; scheduleSide(); saveSnap(); break;
    case 'home': checkHome(); break;
    case 'today': celebrate.ask(); break;                  // what is celebrated changed
    case 'status': noteStatus(ev.handle, ev.status); break;
    case 'doing': noteDoing(ev.handle, ev.doing); break;
    case 'doings': noteDoings(ev.doings || {}); break;
    // Calls coming in, from Silicon Ring: a banner for each while it rings.
    case 'calls': case 'call.on': case 'call.ring': case 'call.gone': case 'call.offer': case 'call.offer.gone': callSaid(ev, app.me.account.id); break;
    case 'call.open': oncall.goOn(ev.open); break;
    case 'call.log': toChat(ev, { type: 'call.log', call: ev.call }); break;
    case 'call.recording': callRestored(ev.ringid); break;
    case 'call.moved': tabhost.callMoved(ev.ringid, ev.device, ev.client); break;
    // Something about their phone changed: a silicon asks to use it, or they answered on the phone.
    case 'phone': phone.load(); break;
    case 'silicon-requests': wishes.load(); break;
    case 'computer': devices.changed(); break;             // what silicons do on their computers
    case 'app': readMe(); break;
    default: break;
  }
}

// Something for another account that is signed in here: what is unread there, what comes in, and how loud it is.
const louder = (ev, of) => { loudness.heard(of, ev); accounts.heard(of, { notify: loudness.briefOf(ev) }); };
// The feed can be faster than the list of accounts: the first time in this browser, and as one is added in another tab. What comes
// for one the list doesn't have waits for the list, in its order, so that a call that rings now isn't missed.
let owed = null;
const lookedFor = new Map();                // an account the list didn't have -> when it was asked for: no more than twice a minute
function besides(ev) {
  const missing = !accounts.last().accounts.some((a) => a.account.id === ev.for) && Date.now() - (lookedFor.get(ev.for) || 0) > 30000;
  if (!owed && missing && ev.type !== 'account.gone') {
    owed = [];
    lookedFor.set(ev.for, Date.now());
    const run = boots;
    accounts.load().catch(() => {}).then(() => { const list = owed; owed = null; if (run === boots) for (const x of list) heardBesides(x); });
  }
  if (owed) owed.push(ev); else heardBesides(ev);
}
function heardBesides(ev) {
  const of = ev.for;
  if (ev.type === 'account.gone') { notify.clearAll(of); tabhost.ringsNow([], of); tabhost.offersNow([], of); oncall.tell([], of); accounts.load().catch(() => {}); return; }
  if (!accounts.all().some((a) => a.account.id === of)) return;                // it is no account of the menu: only its organizations are used
  switch (ev.type) {
    case 'rail.unread':
      accounts.heard(of, { unread: { chats: Number(ev.chats) || 0, calls: Number(ev.calls) || 0 } });
      if (!ev.chats) notify.clearAll(of, { chats: true });                       // read, on another device or in another tab
      break;
    case 'notify': louder(ev, of); break;
    case 'attention': notify.setHow(ev, of); break;
    case 'message': tellBesides(ev, of); break;
    case 'accounts': accounts.load().catch(() => {}); window.dispatchEvent(new Event('beetle:accounts')); break;
    default: callSaid(ev, of);
  }
}
// What Silicon Ring says of calls, for the page's own account or another one (`of`). `calls` is the whole set, on every new
// stream: what rang while the stream was down is settled by it.
function callSaid(ev, of) {
  switch (ev.type) {
    case 'calls': tabhost.ringsNow(ev.ringing || [], of); tabhost.offersNow(ev.offers || [], of); oncall.tell(ev.on, of); if (of === app.me.account.id) oncall.goOn(ev.open); break;
    case 'call.on': oncall.tell(ev.on, of); break;
    case 'call.ring': tabhost.ringIn(ev.call, of); tellOfCall(ev.call, of); break;
    case 'call.gone': tabhost.ringGone(ev.ringid, of); notify.clear(`ring:${ev.ringid}`, of); break;
    // A call they are on, sent to this device (`here`) or to another.
    case 'call.offer':
      tabhost.offerIn(ev.offer, ev.here, of);
      if (ev.here) notify.show(`offer:${ev.offer.ringid}`, { id: ev.offer.ringid, title: 'Take your call here?', body: ev.offer.with?.name || '', sticky: true, call: true, of });
      break;
    case 'call.offer.gone': tabhost.offerGone(ev.ringid, ev.reason); notify.clear(`offer:${ev.ringid}`, of); break;
    default: break;
  }
}
// What an account is called, while there is more than one in this browser to tell apart.
function placeOf(id) { const a = accounts.several() && accounts.all().find((x) => x.account.id === id); return a ? accounts.spaceName(a.space) : ''; }
notify.places(placeOf);
tabhost.accountsAre({ to: (id) => switchTo(id), place: placeOf });
// A chat of one of them, from a notification: the page goes over to that account first.
const openIn = (of, hash) => (of === whose.account() ? go(hash) : switchTo(of, hash));

// ---------- the chat on screen ----------
// The host marks a conversation read while a page has it on screen, and says who is typing in it.
// On screen means this page's route shows it with nothing over it, the page is visible, and its window is the one in use
// (document.hasFocus() stays true while the chat's frame has the focus; leaving the browser from
// inside the frame fires nothing here, hence the check every second). The host is told only when
// that changes, one request at a time, the newest value last.
let focusTold;                              // what the host was told last (undefined: nothing yet)
let focusNext = null;
let focusForce = false;
let focusBusy = false;
let focusRetry = 0;
function postFocus(force = false) {
  if (!app.side || feedGone) return;
  focusNext = !document.hidden && document.hasFocus() && !topLayer() && !dock.covers() ? app.focus : null;      // nor under a dialog, a call or a document
  if (force) focusForce = true;
  pumpFocus();
}
async function pumpFocus() {
  if (focusBusy) return;
  focusBusy = true;
  while (app.side && !signingOut && (focusForce || focusNext !== focusTold)) {
    const cid = focusNext;
    focusForce = false;
    focusTold = cid;
    if (cid && here.looking()) seen(cid);
    countUnread();
    try {
      await api(`/api/feed/${enc(tabId)}/focus`, { method: 'POST', body: { cid } });
    } catch (e) {
      if (e.status === 404) { feedGone = true; break; }      // a host from before the feed: nothing to tell
      clearTimeout(focusRetry);
      focusRetry = setTimeout(() => postFocus(true), 5000);
    }
  }
  focusBusy = false;
}
// What should count as on screen now, from the route and the list. Decided once per route, and
// again when the list gives the open silicon its conversation (its first message makes one).
function wantFocus() {
  const r = app.route;
  if (!r || r.off) return null;                            // a page, or a chat that could not be opened
  if (r.name === 'chat') return requestOf(r.id) ? null : r.id;   // one waiting in Requests is not read by looking at it
  if (r.name !== 'silicon') return null;
  const s = app.silicons.find((x) => x.handle === r.handle);
  if (!s || s.stage !== 'deployed') return null;           // not known yet, or a draft: no chat on screen
  return itemByKey(`s:${r.handle}`)?.cid || null;
}
function syncFocus() {
  const cid = wantFocus();
  if (cid === app.focus) return;
  app.focus = cid;
  postFocus();
}
// Being looked at, it is read: the host marks it so, and the list does not wait to hear that back.
function seen(cid) {
  const it = itemByCid(cid);
  if (it?.unread) { it.unread = 0; scheduleSide(); saveSnap(); }
}

// ---------- the count of what is unread, in the window's title ----------
// "(3) Scout · Beetle", whatever page or chat set the rest of the title. The chat on screen does
// not count while they are at it: it is being read.
const titleTag = document.querySelector('title');
let unreadN = 0;
function paintTitle() {
  const bare = document.title.replace(/^\(\d+\) /, '');
  const want = unreadN > 0 ? `(${unreadN}) ${bare}` : bare;
  if (document.title !== want) document.title = want;     // the observer runs once more and finds nothing to do
}
function countUnread() {
  const looking = (here.looking() && focusTold) || null;
  const n = !app.side ? 0 : accounts.elsewhere() + app.rail.items.reduce((sum, it) => sum + ((looking && it.cid === looking) || it.muted ? 0 : Math.max(0, Number(it.unread) || 0)), 0);   // a muted chat does not count, nor does a muted account
  if (n === unreadN) return;
  unreadN = n;
  paintTitle();
}

// ---------- the list ----------
const byNewest = (a, b) => (a.pin || Infinity) - (b.pin || Infinity)
  || (Date.parse(b.last?.at) || 0) - (Date.parse(a.last?.at) || 0)
  || (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0);
const itemByKey = (key) => app.rail.items.find((x) => x.key === key);
const itemByCid = (cid) => (cid ? app.rail.items.find((x) => x.cid === cid) : undefined);
// Someone who is not in the contacts, and wrote: their chat waits here until it is accepted or declined.
const asking = () => app.rail.invitations.filter((i) => i.kind === 'request');
const requestOf = (cid) => (cid ? app.rail.invitations.find((i) => i.kind === 'request' && i.cid === cid) : undefined);

// What the feed changed lately, so the answer to a read that was already on its way when it
// changed does not undo it (bring back a chat that left, or an older last message).
let stamp = 0;
const touched = new Map();                  // key -> { at: stamp, gone }
function touch(key, gone = false) {
  touched.delete(key);
  touched.set(key, { at: ++stamp, gone });
  if (touched.size > 300) touched.delete(touched.keys().next().value);
}

// Another silicon under a key of this host's: removed and made again with its id before this page
// heard the old one go.
const replaced = (was, item) => !!was && item.key.startsWith('s:') && was.kind === 'silicon' && !!was.uuid && !!item.uuid && was.uuid !== item.uuid;

function upsertItem(item, seen = false) {
  if (!item?.key) return;
  // The old one goes first, as rail.gone would have taken it, with its frame and what was read ahead of it.
  // Not before this page has read the list: until then its items are what the browser kept, and all it
  // opened since is of the silicon there now (nothing is read ahead before that first read).
  if (app.hasRail && replaced(itemByKey(item.key), item)) dropItem(item.key);
  const at = app.rail.items.findIndex((x) => x.key === item.key);
  const was = at >= 0 ? app.rail.items[at] : null;
  // A name never goes blank because one answer had none.
  const next = { ...was, ...item, title: item.title || was?.title || item.id };
  // A chat that listed itself is a request only while its item says so: kept, the open chat's bar goes.
  if (!item.request) delete next.request;
  if (!item.pin) delete next.pin;
  // Muted only while its item says so; a mute pressed here and not answered yet stays as pressed.
  if (muting.has(next.key) ? !muting.get(next.key) : !item.muted) delete next.muted; else next.muted = true;
  if (was && !!was.muted !== !!next.muted) tabhost.deliver(next.key, { type: 'muted', on: !!next.muted });
  if (was && !!was.request !== !!next.request) tabhost.deliver(next.key, { type: 'request', on: !!next.request });
  if (next.cid && next.cid === focusTold && (seen || here.looking())) next.unread = 0;  // on screen, with them at it: the host marks it read
  if (was) app.rail.items[at] = next; else app.rail.items.push(next);
  if (was?.draftVersion !== next.draftVersion) tabhost.draftChanged(next);
  app.rail.items.sort(byNewest);
  touch(next.key);
  if (!seen) tellOf(was, next);
  if (!was) social.forgetRecent?.();                        // New chat's suggestions included it
  // A chat renamed while it is open is renamed in its frame too.
  if (was?.unread && !next.unread && next.cid) notify.clear(next.key);      // read, here or on another device
  if (was && was.title !== next.title && next.key.startsWith('c:') && tabhost.has(next.key)) tellMembers(next.cid);
  syncFocus();
  scheduleSide();
  saveSnap();
}

// A message that just came in, for a carbon who is not looking (web/notify.js). Not what the list
// held when the page opened, and never their own.
function tellOf(was, next) {
  const last = next.last;
  if (!app.hasRail || !last?.at || last.mine || String(last.at) <= String(was?.last?.at || '')) return;
  if (next.muted) return;                                  // a muted chat says nothing
  if (next.handle) askNotify.answered(next.handle, next.title, here.changed);
  if (currentKey() === next.key && here.looking()) return;                                          // they are looking at it
  if (app.rail.dm && !next.unread) return;                 // read already (on another device), or an old one only now heard of
  tell({ ...next, of: app.me.account.id, at: last.at, from: last.from?.name, text: last.text });
}
// The same for another account that is signed in here. The page doesn't have its list: the message says which chat it is of, and
// its words as the list has them. Without a chat (a request, somebody they blocked) or words there is nothing to tell.
function tellBesides({ chat, entry, changed, seen }, of) {
  if (!chat?.says || chat.muted || changed || seen || entry?.role === 'user') return;
  tell({ ...chat, of, href: chat.key.startsWith('s:') ? `#/s/${chat.key.slice(2)}` : `#/c/${enc(chat.key.slice(2))}`, at: entry.at, from: entry.from?.name, text: chat.says });
}
function tell({ of, key, kind, title, pfp, href, at, from, text }) {
  const named = kind === 'group' && String(text || '').includes(`@${app.me.account.id}`);
  notify.show(key, { of, id: at, title, kind: named ? 'mention' : 'message', body: `${kind === 'group' && from ? `${from}: ` : ''}${text || 'New message'}`, icon: /^https:/.test(pfp || '') ? pfp : null, onOpen: () => openIn(of, href) });
}
function tellOfCall(c, of) {
  if (!c?.ringid) return;
  const name = c.from?.name || c.from?.id || 'Someone';
  notify.show(`ring:${c.ringid}`, { id: c.ringid, title: `${name} is ${c.video ? 'video calling' : 'calling'}${c.group ? ' the group' : ''}`, body: 'Open Beetle to answer.', icon: /^https:/.test(c.from?.pfp || '') ? c.from.pfp : null, sticky: true, call: true, of });
}

// ---------- mute ----------
// A muted chat stays in the list and still counts what is unread there (in grey), and says nothing:
// no notification, nothing in the window's title. Shown the moment it is pressed; put back, with a
// word why, if Beetle could not keep it.
const muting = new Map();                   // key -> what was pressed and is not answered yet
function paintMuted(it, on) {
  if (on) it.muted = true; else delete it.muted;
  tabhost.deliver(it.key, { type: 'muted', on: !!on });
  scheduleSide();
  saveSnap();
}
async function setMuted(key, on) {
  const it = itemByKey(key);
  if (!it) return false;
  const want = !!on;
  muting.set(key, want);
  paintMuted(it, want);
  try {
    await api(`/api/rail/${enc(key)}/mute`, { method: 'PUT', body: { muted: want } });
  } catch (e) {
    if (muting.get(key) !== want) return false;            // pressed again since: that press decides
    muting.delete(key);
    const now = itemByKey(key);
    if (now) paintMuted(now, !want);
    oops(e);
    return false;
  }
  if (muting.get(key) === want) muting.delete(key);
  return true;
}

let backing = false;                        // on the way back to the list through the history (dropItem)
function dropItem(key) {
  if (!key) return;
  const here = currentKey() === key;
  if (app.rail.items.some((x) => x.key === key)) social.forgetRecent?.();   // New chat may suggest it now
  app.rail.items = app.rail.items.filter((x) => x.key !== key);
  touch(key, true);
  tabhost.close(key);
  scheduleSide();
  saveSnap();
  // The chat on screen went away: the list, or Beetle's first page, takes its place, never a blank
  // pane (and never the next chat: nobody asked for it). Its entry in the history goes too,
  // so Back does not bring it back. One opened from the list on a narrow screen is left the way Back
  // leaves it, so the list is not in the history twice; the list shows at once, and a second word of
  // the same removal (the feed's) goes back no further.
  if (here && !backing) {
    if (history.state?.fromList) { backing = true; root.dataset.pane = 'list'; history.back(); } else { history.replaceState(null, '', '#/'); route(); }
  }
}

// A silicon of their organization they were talking to left the list: when that is because who can use it was changed, it says so.
async function taken(key) {
  const name = app.me.org && itemByKey(key)?.title;           // the list of silicons may have been read again already, without it
  const why = name && await api(`/api/silicons/${enc(key.slice(2))}`).then(() => null, (e) => e.code);
  if (why !== 'no_right') return;
  modal({ title: `${name} isn’t available to you any more`, body: h('p', { class: 'lead' }, `Somebody at ${app.me.org.name} changed who can use it. If you still need it, ask an owner or admin.`), actions: [{ label: 'OK', kind: 'primary' }] });
}

// A host from before the list existed: the silicons alone.
const fromSilicons = () => app.silicons.map((s) => ({
  key: `s:${s.handle}`, kind: 'silicon', href: `#/s/${s.handle}`, cid: null, title: s.displayName, id: s.id, uuid: s.uuid || null, pfp: s.pfp || null, seed: s.seed || null,
  handle: s.handle, role: s.role, stage: s.stage, state: s.status?.state || null, last: null, unread: 0, at: s.createdAt || s.updatedAt || '',
}));

// While Silicon DM is away the host answers what it last knew (or nothing): what is shown stays.
// A last message is never replaced by an older one either.
function merge(it, known, stale) {
  const title = it.title || known?.title || it.id;
  // A silicon removed and made again with its id is another one: the last message this browser kept
  // of the old one (another uuid, or from before the new one was made) is not shown for it. Only this
  // host's silicons are made again, and a stale read (Silicon DM away) says nothing of the last
  // message, so then only another uuid counts: one brought back with Adopt keeps its older thread.
  const another = it.kind === 'silicon' && !it.last && !!known?.last && ((!!known.uuid && !!it.uuid && known.uuid !== it.uuid)
    || (!stale && String(it.key || '').startsWith('s:') && Date.parse(known.last.at) < Date.parse(it.at)));
  if (known?.last && !another) {
    const was = String(known.last.at || '');
    const now = String(it.last?.at || '');
    if (!it.last || was > now || (stale && was >= now)) return { ...it, title, last: known.last, at: known.at, unread: known.unread };
  }
  return { ...it, title };
}

let railSeq = 0;
let railFailed = false;                     // the last read failed, or Silicon DM did not answer it: read again soon
let railFailing = 0;                        // since when: an outage that lasts is asked about once a minute, not every beat
async function loadRail() {
  const seq = ++railSeq;
  const from = stamp;
  let r;
  try { r = await api('/api/rail'); } catch (e) {
    if (seq !== railSeq) return;
    railFailed = e.status !== 404;                          // read again on the feed's next hello, or the next beat
    railFailing = railFailed ? railFailing || Date.now() : 0;
    if (e.status === 404) {
      app.hasRail = false;
      app.rail.items = fromSilicons();
      scheduleSide();
      saveSnap();
    }
    return;                                                 // anything else: keep what is shown
  }
  if (seq !== railSeq) return;                              // a newer read is on its way
  const first = app.hasRail === null;                       // the first this page could read
  railFailed = !!r.stale;
  railFailing = railFailed ? railFailing || Date.now() : 0;
  app.hasRail = true;
  const known = new Map(app.rail.items.map((x) => [x.key, x]));
  const newer = (key) => (touched.get(key)?.at || 0) > from;
  const items = [];
  for (const it of r.items || []) {
    if (newer(it.key)) { if (known.has(it.key)) items.push(known.get(it.key)); continue; }   // the feed's word is newer
    items.push(merge(it, known.get(it.key), r.stale));
  }
  for (const it of app.rail.items) if (newer(it.key) && !items.some((x) => x.key === it.key)) items.push(it);
  // One made again with its id while the feed was away: what was read ahead of the old one, and a frame
  // of it out of sight, are not used for it. One on screen stays, and reads its thread again (resync).
  for (const it of items) if (replaced(known.get(it.key), it) && currentKey() !== it.key) tabhost.close(it.key);
  if (!first) for (const it of items) unknownSilicon(it);
  for (const it of items) if (it.draftVersion !== known.get(it.key)?.draftVersion) tabhost.draftChanged(it);
  app.rail = {
    dm: !!r.dm,
    items: items.sort(byNewest),
    hidden: newer('hidden') ? app.rail.hidden : r.hidden || [],
    invitations: r.stale || newer('invitations') ? app.rail.invitations : r.invitations || [],
    unread: r.unread || 0,
    elsewhere: r.stale ? app.rail.elsewhere : Number(r.elsewhere) || 0,
  };
  const open = focusTold && itemByCid(focusTold);
  if (open && here.looking()) open.unread = 0;
  // What came while the feed was away is told now, and what was read meanwhile is put away.
  if (!first && !r.stale) for (const it of app.rail.items) { if (it.cid && !it.unread) notify.clear(it.key); else if (known.has(it.key)) tellOf(known.get(it.key), it); }
  syncFocus();
  scheduleSide();
  saveSnap();
  if (!r.stale) readAhead();                                // while Silicon DM is away, those reads would only fail
  if (r.dm && !r.stale) window.dispatchEvent(new Event('beetle:dm-answers'));   // a picker still waiting on DM asks again now
  // A start made before the list could be read is made again, now that it is here.
  if (first && parseRoute().name === 'start' && app.route?.name === 'welcome') route();
}
// The list has a silicon this page knows nothing else of: made or shared on another device.
function unknownSilicon(it) {
  if (it?.kind !== 'silicon' || !it.handle || siliconsOld || app.silicons.some((x) => x.handle === it.handle)) return;
  siliconsOld = true;
  loadSilicons().then(() => { siliconsOld = false; scheduleSide(); }, () => {});     // the next beat asks again
}
async function loadSilicons() {
  app.silicons = (await api('/api/silicons')).items;
  saveSnap();
}
async function loadHome() {
  if (!seesHome()) { app.home = null; return; }
  const who = app.me.account.id;
  const accept = (v) => {
    if (app.me?.account?.id !== who || v.carbon !== homeMod.homeKey(app.me) || (app.home?.checkedAt && app.home.checkedAt > v.checkedAt)) return;
    app.home = v;
    app.homeFailed = false;
    if (app.side) scheduleSide();
    saveSnap();
  };
  try { accept(await homeMod.readHome({ cached: accept })); } catch {
    if (app.me?.account?.id !== who) return;
    app.homeFailed = true;
    if (app.side) scheduleSide();
  }
}

// The chats most likely to be opened next are read ahead, once the page is quiet: the five with the
// newest messages, and the first of each part of the list. They are kept fresh while the page is in
// view, so opening one never waits. The one under the pointer is read as soon as the pointer is on it.
const AHEAD = 5;
function readAhead() {
  const go = () => {
    const items = app.rail.items;
    const newest = [...items].sort((a, b) => (Date.parse(b.last?.at) || 0) - (Date.parse(a.last?.at) || 0)).slice(0, AHEAD);
    const firsts = ['silicon', 'carbon', 'group'].map((kind) => items.find((x) => x.kind === kind)).filter(Boolean);
    for (const it of new Set([...newest, ...firsts])) tabhost.prefetch(it);
  };
  if (window.requestIdleCallback) window.requestIdleCallback(go, { timeout: 2500 }); else setTimeout(go, 800);
}
setInterval(() => { if (!document.hidden && app.side && !railFailed) readAhead(); }, 240000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && app.side && !railFailed) readAhead(); });
let hoverTimer = 0;
function hoverAhead(e, it) {
  if (e.pointerType !== 'mouse') return;
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => tabhost.prefetch(it), 40);  // not for every row the pointer flies over
}

// ---------- moving around ----------
function go(hash) {
  if (location.hash === hash) { route(); return; }
  if (overWindow(parseRoute(hash))) { hubGo(hash); return; }
  if (over() && under?.hash === hash) { closeHub(); return; }
  // A chat or page opened from the list on a narrow screen remembers it: its way back is then the
  // browser's own Back, so a swipe back and the button agree.
  if (narrow() && app.route?.name === 'list' && hash !== '#/') {
    history.pushState({ fromList: true }, '', hash);
    route();
    return;
  }
  location.hash = hash;
}
function goList() {
  if (app.route?.name === 'list') return;
  if (history.state?.fromList) history.back(); else go('#/');
}

// Cmd/Ctrl+K from anywhere (a chat's frame asks for it too): the search box, with the list in
// sight first on a narrow screen. Not while a dialog or a call fills the window: a small call
// leaves Beetle usable, so it works then.
function findChat() {
  if (!app.search || document.querySelector('.modal-back:not(.closing), .call:not(.mini)')) return;
  if (narrow() && app.route?.name !== 'list') {
    root.dataset.pane = 'list';                             // at once, so the box can take the focus
    goList();
  }
  toggleSearch(true);
  app.search.focus();
  app.search.select();
}

function toggleSearch(open) {
  const toggle = app.searchToggle;
  if (toggle.hidden === open) return;
  toggle.hidden = open;
  app.search.parentElement.hidden = !open;
  searched = false;
  if (!open) { app.search.value = ''; setFilter(''); }
}

// What the pages get to use.
const ctx = {
  get me() { return app.me; },
  get silicons() { return app.silicons; },
  get home() { return app.home; },
  // A chat of the list, muted or not (Chat info has the switch too).
  muted: (key) => !!itemByKey(key)?.muted,
  mute: (key, on) => setMuted(key, on),
  go,
  events,
  onLeave: (fn) => app.leave.push(fn),
  async refresh() { await Promise.all([loadSilicons(), loadRail()]); scheduleSide(); },
  patch(view) {
    const at = app.silicons.findIndex((x) => x.handle === view.handle);
    if (at >= 0) app.silicons[at] = { ...app.silicons[at], ...view }; else app.silicons.push(view);
    const it = itemByKey(`s:${view.handle}`);
    if (it) Object.assign(it, { title: view.displayName || it.title, stage: view.stage, state: view.status?.state || it.state, pfp: view.pfp === undefined ? it.pfp : view.pfp, seed: view.seed === undefined ? it.seed : view.seed });
    else loadRail();
    syncFocus();
    scheduleSide();
    saveSnap();
  },
  dropped(handle) {
    app.silicons = app.silicons.filter((x) => x.handle !== handle);
    dropItem(`s:${handle}`);
  },
  homeChanged(view) { app.home = view; app.homeFailed = false; scheduleSide(); saveSnap(); },
  share: (s, how) => share(s, how),
  signIn: () => { location.href = '/auth/start'; },
  // For Settings: the chats of the list, their pictures, and the way out.
  items: () => app.rail.items,
  picOf: (it) => picOf(it),
  signOut: (all) => signOut(all),
  leave: (handle) => leaveOrg(handle),
  // Opens the chat with somebody, and makes it if there is none yet.
  async writeTo(p) {
    try { const r = await social.startWith([p.id], ''); if (r.item?.key) upsertItem(r.item); go(r.item?.href || `#/c/${enc(r.id)}`); } catch (e) { oops(e); }
  },
  // A silicon as an organization's pages name it: what the list knows of it, else what they say.
  faceOfSilicon: (s, size = '') => avatar({ ...(app.silicons.find((x) => x.handle === s.handle) || { id: `si:${s.handle}`, handle: s.handle, displayName: s.displayName || s.name, pfp: s.pfp, seed: s.seed }) }, size),
  tookMe: (m) => tookMe(m),
  standing: () => mustWait(),
  firstSteps: (at) => firstSteps(at),
  // For a page that shows the silicons and the Home as they are now: told when one of them is another one. Answers how to stop.
  onShell(fn) { const one = { fn, was: shellNow() }; shells.add(one); return () => shells.delete(one); },
};
const shells = new Set();
const shellNow = () => JSON.stringify([app.silicons.map((s) => [s.handle, s.displayName, s.description, s.pfp, s.seed, s.stage, s.status?.state, s.use]), app.home?.connected?.map((a) => [a.id, a.name, a.meters?.map((m) => m.used)]), app.home?.ready, wishes.known().items.map((r) => [r.id, r.state, r.stopped])]);
function tellShells() { if (!shells.size) return; const now = shellNow(); for (const s of [...shells]) if (s.was !== now) { s.was = now; s.fn(); } }

// What a message with no words says in the chat list: what it carries.
const SENT_WORD = { image: 'Photo', gif: 'GIF', video: 'Video', audio: 'Audio', link: 'Link' };
// Its mentions ("@c:bo") as the carbon calls them (else the id), until Beetle's own line comes.
const calledOf = (id) => (id === app.me?.account?.id ? app.me.account.display_name : people.namedNow(app.me?.account?.id)[id]) || '';

// Forward: the chats to pass messages on to are picked here, on Beetle's own page, then sent.
// `from` is { handle } or { cid }, `codes` the messages' ids on Silicon DM. Resolves with how many
// chats got them, or null when nothing was sent.
function forwardDialog(from, codes) {
  const picked = new Set();
  const all = app.rail.items.filter((it) => (it.handle ? !it.stage || it.stage === 'deployed' : !!it.cid));
  const list = h('div', { class: 'pick-list', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Chats' });
  const draw = (q = '') => {
    const words = q.trim().toLowerCase();
    const shown = words ? all.filter((it) => `${it.title} ${it.id || ''}`.toLowerCase().includes(words)) : all;
    list.replaceChildren(...(shown.length ? shown.map((it) => h('button', {
      class: 'pick-row', type: 'button', role: 'option', 'aria-selected': String(picked.has(it.key)),
      onclick: (e) => { if (picked.has(it.key)) picked.delete(it.key); else picked.add(it.key); e.currentTarget.setAttribute('aria-selected', String(picked.has(it.key))); },
    }, picOf(it), h('span', { class: 'pick-name' }, it.title), h('span', { class: 'pick-mark', 'aria-hidden': 'true' }, icon('check')))) : [h('p', { class: 'pick-none' }, 'No chat by that name.')]));
  };
  draw();
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search', 'aria-label': 'Search chats', autocomplete: 'off', oninput: (e) => draw(e.target.value) });
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return modal({
    title: codes.length > 1 ? `Forward ${codes.length} messages` : 'Forward',
    body: h('div', { class: 'pick' }, all.length > 8 ? search : null, list),
    actions: [{ label: 'Cancel' }, { label: 'Forward', kind: 'primary', run: async () => {
      const to = all.filter((it) => picked.has(it.key)).map((it) => (it.handle ? { handle: it.handle } : { cid: it.cid }));
      if (!to.length) { toast('Choose a chat first.'); return false; }
      // The dialog closes at once; how it went is said when Beetle answers.
      api('/api/chat/forward', { method: 'POST', body: { from, codes, to, stamp } }).then((got) => {
        if (got.failed?.length) toast(`Forwarded to ${got.sent} of ${to.length} chats. ${got.failed[0].message}`, 'bad');
        else toast(to.length > 1 ? `Forwarded to ${to.length} chats` : 'Forwarded', 'good');
      }, oops);
      return { sent: to.length };
    } }],
  }).then((got) => (got && typeof got === 'object' ? got : null));
}

// Lets somebody in to a silicon. One of an organization asks first how far (org-share.js).
const share = (s, how) => (s.org && app.me.org ? shareSilicon(ctx, s, how) : social.shareDialog(ctx, s));
// What a chat's frame gets to use.
const shell = {
  get me() { return app.me; },
  get home() { return app.home; },
  events,
  go,
  patch: (view) => ctx.patch(view),
  share: (s) => share(s),
  chatInfo: (chat) => openChatInfo(chat),
  forward: (from, codes) => forwardDialog(from, codes),
  // A message the carbon just sent moves its chat to the top.
  sent(key, entry) {
    const it = itemByKey(key);
    const asked = requestOf(key.slice(2));
    if (asked && entry) { settled(asked); loadRail(); people.offerContact(asked.with, { changed: loadRail }); return; }   // writing back lets them in
    if (!it || !entry) return;
    const a = entry.attachments?.[0];
    const text = entry.text || (a ? (a.voice ? 'Voice note' : a.sticker ? a.name : SENT_WORD[a.kind] || 'File') : '');
    it.last = { text: plainLine(text, calledOf).slice(0, 140), at: entry.at || new Date().toISOString(), mine: true, from: null, status: entry.status || 'sent' };
    it.at = it.last.at;
    delete it.request;                                      // writing in a chat that listed itself keeps it
    app.rail.items.sort(byNewest);
    touch(key);
    scheduleSide();
    saveSnap();
    dock.sent(it, entry.text);
  },
  back: () => goList(),
  escape: (did) => tabEscaped(did),
  find: () => findChat(),
  // Whether a chat is muted, and muting it from inside it (the bell in its header, Chat info).
  muted: (key) => !!itemByKey(key)?.muted,
  mute: (key, on) => setMuted(key, on),
  // A link or a file opened inside Beetle (dock.js), and choosing a Briefcase file to send.
  open: (what) => dock.open(what),
  briefcasePick: () => dock.pick(),
  makeDoc: (kind) => dock.make(kind),
  named: (link, title) => dock.named(link, title),
  appStates: () => dock.appStates(),
  lookIn: (chat, what) => { lookIn(chat, what).catch(oops); },
  who: (id) => { whoIs(id).catch(oops); },
  // The bar of a chat that listed itself (from another person who uses this Beetle): kept, it is a
  // chat of the list like any other; removed, it leaves the list and does not list itself again.
  async request(cid, what) {
    const asked = requestOf(cid);
    if (asked) return answerRequest(asked, what !== 'remove');
    const it = itemByCid(cid);
    if (what === 'remove') { if (it) await removeFromList(it); return true; }
    const item = await api('/api/rail', { method: 'POST', body: { cid } });
    if (item?.key) upsertItem(item);
    return true;
  },
};

// ---------- requests ----------
// Someone wrote who is not in the contacts. Their chat can be read first; accepting puts it in the
// list and offers to save them, declining takes it away. Shown at once, and put back if it failed.
function settled(asked) {
  app.rail.invitations = app.rail.invitations.filter((i) => i !== asked && i.id !== asked.id);
  if (!asking().length && !wishes.waiting().length) app.kinds.delete('requests');       // the last one: back to the chats
  touch('invitations');
  scheduleSide();
  saveSnap();
}
async function answerRequest(asked, yes) {
  const key = `c:${asked.cid}`;
  settled(asked);
  if (!yes) dropItem(key);
  try {
    const got = await api(`/api/chat-invitations/request/${enc(asked.id)}/${yes ? 'accept' : 'decline'}`, { method: 'POST', body: {} });
    if (!yes) return true;
    await loadRail();
    tabhost.deliver(key, { type: 'request', on: false });
    if (got.contact) people.offerContact(got.contact, { changed: loadRail });
    return true;
  } catch (e) {
    if (!requestOf(asked.cid)) { app.rail.invitations = [asked, ...app.rail.invitations]; touch('invitations'); scheduleSide(); saveSnap(); }
    if (yes) throw e;
    toast(e.message, 'bad', { action: { label: 'Try again', run: () => answerRequest(asked, false) } });
    return false;
  }
}

// ---------- finding things in a chat ----------
// What was shared, said or pinned in it. A message picked there opens the chat at that message.
const LOOK = { shared: sharedDialog, search: searchDialog, pins: pinsDialog };
async function lookIn({ key, base, title, kind }, what) {
  const id = await fromSide(() => LOOK[what]({
    base, title, kind, open: dock.open,
    unpin: async (entry) => {
      const { entry: now } = await api(`${base}/chat/messages/${enc(entry.code)}/pin`, { method: 'DELETE' });
      if (now) tabhost.tellChat(key, { type: 'message', entry: { ...now, changed: true } });
    },
  }));
  if (id) showMessage(key, id);
}
function showMessage(key, id, href = itemByKey(key)?.href || `#/c/${enc(key.slice(2))}`) {
  app.jump = { key, id };
  if (currentKey() === key && ['chat', 'silicon'].includes(app.route?.name) && tabhost.has(key)) jumpNow(key); else go(href);
}
function jumpNow(key) {
  if (app.jump?.key !== key) return;
  tabhost.tellChat(key, { type: 'jump', id: app.jump.id });
  app.jump = null;
}
// Of another account Beetle knows them from when it was open here last. Not known: the mark stands.
const ownOnes = (id, of) => ((of ? snapped(of)?.silicons : app.silicons) || []).filter((s) => s.role !== 'guest' && (s.id === id || `si:${s.handle}` === id));
ownIs((id, of) => ownOnes(id, of).length > 0, (id, of) => ownOnes(id, of).some((s) => !s.org || s.maker?.id === (of || app.me?.account?.id)));
// Who a mention is: a card, from where they can be written to or saved.
async function whoIs(id) {
  const r = await people.personDialog(app.me.account.id, id, { changed: loadRail });
  if (r?.open) go(r.open);
  else if (r?.chat) go(itemByCid(r.chat)?.href || `#/c/${enc(r.chat)}`);
}

// ---------- who is in a chat ----------
// The open chat hears who is in it and what it is called whenever that changes: a rename or
// someone added or removed, here (Chat info) or anywhere else (the feed). One read at a time per
// chat; a change during it reads once more.
const telling = new Map();                  // cid -> read once more after this one
async function tellMembers(cid) {
  if (!cid) return;
  if (telling.has(cid)) { telling.set(cid, true); return; }
  try {
    do {
      telling.set(cid, false);
      const key = `c:${cid}`;
      if (!tabhost.has(key)) break;
      const info = await api(`/api/chats/${enc(cid)}`).catch(() => null);
      if (info && tabhost.has(key)) {
        // The name is the one the list shows; a group's own name as soon as it has a new one.
        const title = info.named && info.title ? info.title : itemByKey(key)?.title || info.title;
        tabhost.deliver(key, { type: 'members', members: info.members || [], title });
      }
    } while (telling.get(cid));
  } finally {
    telling.delete(cid);
  }
}

// What a group's page needs of the shell (group.js).
const groupDoes = Object.assign(Object.create(ctx), {
  who: (id) => whoIs(id),
  look: (cid, what, kind) => lookIn({ key: `c:${cid}`, base: `/api/chats/${enc(cid)}`, title: itemByCid(cid)?.title || '', kind }, what),
  call: (g, seen) => tabhost.callGroup(g, app.me, seen),
  changed: (cid) => { loadRail(); tellMembers(cid); },
  left(cid, { hidden = false, title = '' } = {}) {
    const it = itemByCid(cid) || { key: `c:${cid}`, cid, title, href: `#/c/${enc(cid)}` };
    dropItem(it.key);
    go('#/');
    if (hidden) { removedToast(it, false); loadRail(); }
  },
});
async function openChatInfo(chat) {
  if (chat.kind === 'group') { go(`#/g/${enc(chat.id)}`); return undefined; }
  const key = `c:${chat.id}`;
  const r = await fromSide(() => social.chatInfoDialog(ctx, chat));
  if (r?.removed) {
    const it = itemByKey(key) || { key, cid: chat.id, title: chat.title, href: `#/c/${enc(chat.id)}` };
    const here = currentKey() === key;
    dropItem(key);
    removedToast(it, here);
    loadRail();
  } else if (r?.changed) {
    loadRail();
    tellMembers(chat.id);
  }
  if (r?.look) await lookIn({ key, base: `/api/chats/${enc(chat.id)}`, title: itemByKey(key)?.title || chat.title }, r.look);
  return r;
}

async function removeFromList(it) {
  // Gone from the list at once; back in its place, with a word why, if Beetle could not take it off.
  const here = currentKey() === it.key;
  const was = { ...(itemByKey(it.key) || it) };
  const token = backing ? app.token + 1 : app.token;
  dropItem(it.key);
  try {
    await api(`/api/rail/${enc(it.key)}/hidden`, { method: 'PUT', body: { hidden: true } });
    loadRail();
  } catch (e) {
    touched.delete(was.key);
    upsertItem(was);
    if (here && (backing ? app.token + 1 : app.token) === token) go(was.href);
    oops(e);
    return;
  }
  removedToast(it, here);
}
// Taking a chat off the list changes nothing on Silicon DM, and can be undone straight away; if it
// was open and nothing else was opened since, it opens again. On the way back to the list through
// the history, the route that goes there has not run yet: it is the one Undo may follow.
function removedToast(it, wasOpen) {
  const token = backing ? app.token + 1 : app.token;
  toast(`${it.title} is hidden in Beetle.`, '', { action: { label: 'Undo', run: () => putBack(it, wasOpen && token) } });
}
async function putBack(it, token) {
  try {
    await api(`/api/rail/${enc(it.key)}/hidden`, { method: 'PUT', body: { hidden: false } });
    await loadRail();
    const item = itemByKey(it.key);
    if (token && token === app.token) go(item?.href || it.href || `#/c/${enc(it.cid)}`);
    else {
      // The note and its Undo are gone: the focus goes to the row that came back, unless it is
      // somewhere else by now.
      const a = document.activeElement;
      if (!a || a === document.body || a.closest?.('.toast')) {
        renderSide();
        app.side?.querySelector(`.chat-row[data-key="${CSS.escape(item?.key || it.key)}"]`)?.focus({ preventScroll: true });
      }
    }
  } catch (e) { oops(e); }
}

// ---------- approving account management ----------
// Signed in through the Interface, Beetle holds tokens for the apps but not one that can create
// or manage silicons. The carbon approves a code once; the request that needed it then goes on.
// Only something the carbon set out to do asks for it: a list Beetle reads by itself, like their
// silicons under the + beside Silicons, never does (social.js reads it without asking; its picker
// then offers "Show all my silicons", which asks when pressed). Once approved, that list is read again.
onBuild(fresh.saw, fresh.sending);
fresh.start(tabhost.onCall);
updates.start({ download: () => app.me?.download, changed: () => { footSig = ''; renderFoot(); } });
oncall.start({ here: tabhost.onCall, asked: tabhost.isAsked, place: placeOf, move: (c) => tabhost.moveHere(c, c.of), at: () => app.focus, join: (c) => tabhost.joinHere(c), changed: scheduleSide });
setApprover(() => modal({
  title: 'One more approval',
  body: (close) => {
    const area = h('div', { class: 'stack' });
    let stopped = false;
    let runs = 0;
    const watch = new MutationObserver(() => { if (!area.isConnected) { stopped = true; watch.disconnect(); } });
    queueMicrotask(() => { if (area.parentNode) watch.observe(document.body, { childList: true, subtree: true }); });
    const fail = (text) => area.replaceChildren(h('div', { class: 'note bad' }, text),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', onclick: begin }, 'Start again'),
        h('button', { class: 'btn', type: 'button', onclick: () => close(false) }, 'Close')));
    async function begin() {
      const run = ++runs;
      const gone = () => stopped || run !== runs;
      area.replaceChildren(spinner('Asking Silicon Accounts…'));
      let d;
      try { d = await api('/api/auth/manage/start', { method: 'POST', body: {} }); } catch (e) { if (!gone()) fail(e.message); return; }
      if (gone()) return;
      area.replaceChildren(
        h('p', { class: 'lead' }, 'Making and managing your silicons needs your approval on Silicon Accounts, once. Check the code there matches.'),
        h('div', { class: 'code' }, d.user_code),
        h('a', { class: 'btn primary lg', href: d.verification_uri_complete || d.verification_uri, target: '_blank', rel: 'noopener' }, 'Open Silicon Accounts', icon('arrow-square-out')),
        spinner('Waiting for you to approve'));
      const until = Date.now() + d.expires_in * 1000;
      while (!gone() && Date.now() < until) {
        await new Promise((r) => setTimeout(r, Math.max(2, d.interval) * 1000));
        if (gone()) return;
        try {
          const r = await api('/api/auth/manage/poll', { method: 'POST', body: { handle: d.handle } });
          if (r.status === 'done') { close(true); return; }
        } catch (e) { if (!gone()) fail(e.message); return; }
      }
      if (!gone()) fail('That approval expired.');
    }
    begin();
    return area;
  },
}).then((ok) => {
  if (ok === true) social.forgetTheirs?.();
  return ok === true;
}));

// ---------- sign-in ----------
function renderSignin(note) {
  const message = h('p', { class: 'signin-message', role: 'alert' }, note);
  const teaser = h('div', {});
  // What belongs to an organization is opened again after signing in: its link, an invitation to it.
  const back = /^#\/org\//.test(location.hash) ? `?back=${enc(`/${location.hash}`)}` : '';
  orgTeaser().then((node) => { if (node) teaser.replaceChildren(node); });
  social.keepInvite();
  social.inviteTeaser().then((node) => { if (node) teaser.replaceChildren(node); }).catch(() => {});
  group.keepJoin();
  group.joinTeaser().then((node) => { if (node) teaser.replaceChildren(node); }).catch(() => {});

  function signIn() {
    if (!app.me.host?.interface) {
      message.textContent = 'Silicon Accounts isn’t set up on this host yet.';
      return;
    }
    // Which page of ours led here: its path and nothing else, for counting (docs/analytics.md).
    let from = '';
    try { const was = new URL(document.referrer); if (was.origin === location.origin && !/^\/(signin|auth|api)/.test(was.pathname)) from = was.pathname; } catch { /* they came by themselves */ }
    location.href = `/auth/start${back}${from ? `${back ? '&' : '?'}from=${enc(from)}` : ''}`;
  }

  delete root.dataset.pane;
  const art = h('canvas', { class: 'signin-art', 'aria-hidden': 'true' });
  const stage = h('div', { class: 'signin-stage' }, art,
    h('div', { class: 'signin-content' },
      h('h1', {}, 'Beetle'),
      teaser,
      h('button', { 'data-count': 'site.sign_in', class: 'btn primary lg signin-continue', type: 'button', onclick: signIn },
        'Continue with Silicon Accounts', icon('arrow-right')),
      message, h('a', { class: 'signin-about', href: '/about' }, 'What is Beetle?')));
  root.replaceChildren(h('main', { class: 'signin-hero' }, stage));

  // The beetle of the front page (web/site). Signing in never waits for it, or needs it.
  import('./site/scenes.js').then(({ carrier, holding }) => carrier(art, holding())).then((press) => {
    if (stage.isConnected) app.leave.push(() => press.end()); else press.end();
  }).catch(() => art.remove());
}

// Signing out of one account opens another that is signed in here, if there is one. The last one, or all of them, starts
// the page over: nothing of an account stays in it, and its list is not kept in this browser.
async function signOut(everyone = false) {
  const me = app.me.account;
  const many = accounts.several();
  const gone = everyone ? accounts.all().map((a) => a.account.id) : [me.id];
  const short = me.id.replace(/^c:/, '');
  const { messages, drafts } = await tabhost.wouldLose(gone);
  const lost = [messages ? `${messages} message${messages > 1 ? 's haven’t' : ' hasn’t'} gone out yet` : '', drafts ? `${drafts} draft${drafts > 1 ? 's aren’t' : ' isn’t'} in your account yet` : ''].filter(Boolean).join(', ');
  if (!await confirmBox({
    title: everyone ? `Sign out of all ${gone.length} accounts?` : many ? `Sign out of ${short}?` : 'Sign out of Beetle?',
    text: lost ? `${lost.replace(', ', ' and ')}, and would be lost. Everything else is there when you come back.` : 'Everything is there when you come back.',
    keep: 'Stay', action: everyone ? 'Sign out of all' : 'Sign out', danger: !!lost,
  })) return;
  let left;
  ending = true;                                           // the feed says the same of it in a moment, and has nothing to do then
  try { left = await api('/api/auth/logout', { method: 'POST', body: everyone ? { all: true } : {} }); } catch (e) { ending = false; oops(e); return; }
  await putOut(gone, left, { everyone, said: `You’re signed out of ${short}.` });
}
// Leaving their organization: as signing out, and the account is over.
async function leaveOrg(handle) {
  const me = app.me.account;
  const { name } = app.me.org;
  let left;
  ending = true;
  try { left = await api('/api/org/leave', { method: 'POST', body: { handle } }); } catch (e) { ending = false; throw e; }
  hub.shut();
  await putOut([me.id], left, { said: `You’ve left ${name}.`, alone: `You’ve left ${name}. Your individual account is as it was: sign in with it to go on.` });
}
// These accounts aren't signed in here any more: what this browser kept of them goes, and the next one opens, if there is one.
// `alone` is said on the page for signing in when there is none; without it the front page opens.
async function putOut(gone, left, { everyone = false, said, alone = '' }) {
  // Drafts and messages not sent go too, as the list does. Being signed out (a session that ran out)
  // keeps them: the carbon did not choose to leave, and gets them back on signing in again.
  await Promise.all([...gone.map((id) => tabhost.forgetKept(id)), forgetOpened()]);
  for (const id of gone) { dropSnap(id); for (const k of ['last', 'in', 'today', 'opened']) { try { localStorage.removeItem(`beetle:${k}:${id}`); } catch { /* nothing kept */ } } }
  await accounts.load().catch(() => {});
  if (left?.next && !everyone) {
    await switchTo(left.next, '#/', { leaving: true });
    ending = false;
    if (said) toast(said);
    return;
  }
  accounts.forget();
  history.replaceState(null, '', '/');
  startOver(alone);
}
const dropSnap = (id) => { try { localStorage.removeItem(snapOf(id)); } catch { /* nothing kept */ } };
function startOver(note) {
  signingOut = true;
  if (app.me?.account) dropSnap(app.me.account.id);
  if (note) { try { sessionStorage.setItem(NOTE, note); } catch { /* the word is lost, not the sign-out */ } }
  // Signing out leads to the front page. Being signed out leads back in, and says why.
  if (note) location.replace('/signin'); else location.reload();
}
// The sign-in this page is for has ended: signed out on another device, by somebody of the organization, or run out. The
// account used before it opens, with a word why. The last one leads back to signing in.
let ending = false;
async function ended() {
  if (ending || signingOut || !app.me?.account) return;
  ending = true;
  try {
    const was = app.me.account.id;
    await accounts.load().catch(() => {});
    const next = accounts.ready().find((a) => a.account.id !== was);
    const row = accounts.all().find((a) => a.account.id === was);
    if (row?.state === 'ok') { boot(); return; }          // it was signed in again meanwhile, in another tab
    dropSnap(was);
    if (!next && row?.state === 'blocked') { blockedPage(row); return; }      // still signed in: it waits for an admin
    if (!next) { startOver(accounts.endedWords(row)); return; }
    await switchTo(next.account.id, '#/', { leaving: true });
    if (row?.state === 'blocked' || ['removed', 'by_admin'].includes(row?.why)) accounts.opened(row); else toast(`${was.replace(/^c:/, '')} was signed out.`, '', { action: { label: 'Sign in again', run: () => accounts.signInAs(was) } });
  } finally { ending = false; }
}

// Something has to be settled before the account goes on: when they were born, the terms, or what our team or they themselves
// decided about it. The page for it (trust.js) stands instead of Beetle, and Beetle opens again once it is.
let steps = null;
let waitsLater = 0;
function waits() {
  clearTimeout(waitsLater);
  if (steps || !app.me?.account || signingOut || ending) return;
  if (app.side && tabhost.onCall()) { waitsLater = setTimeout(mustWait, 10000); return; }        // not in the middle of a call
  closeFeed();
  tabhost.closeAll();
  hub.shut();
  begin.shut();
  app.side = null;
  delete root.dataset.pane;
  steps = trustPage({ root, foot: () => youFoot(ctx), out: () => signOut(),
    done: (said) => { steps = null; boot().then(() => { if (said) toast(said); }); },
    gone: async () => {
      const was = app.me.account.id;
      ending = true;
      await accounts.load().catch(() => {});
      await putOut([was], { next: accounts.ready().find((a) => a.account.id !== was)?.account.id || null }, { said: '' });
    } });
}
// Asked first: a request that was on its way may say it of an account that has gone on meanwhile.
let asksHow = false;
async function mustWait() {
  if (asksHow || steps) return;
  asksHow = true;
  await readMe();
  asksHow = false;
}
window.addEventListener('beetle:waits', mustWait);

// The account in use can't be opened, as its organization doesn't allow an app Beetle needs. It is still signed in: once an admin
// turns the app on it opens, by **Try again** or by itself.
let waitsFor = null;                        // whose page this is
function blockedPage(row) {
  waitsFor = row.account.id;
  closeFeed();
  tabhost.closeAll();
  hub.shut();
  begin.shut();
  app.side = null;
  delete root.dataset.pane;
  const other = accounts.ready().find((a) => a.account.id !== row.account.id);
  const { title, text } = accounts.blockedWords(row);
  const again = h('button', { class: 'btn lg primary', type: 'button', onclick: async () => {
    again.disabled = true;
    await accounts.load().catch(oops);
    if (waitsFor && again.isConnected) { again.disabled = false; toast(`${accounts.spaceName(row.space)} still hasn’t allowed it.`); }
  } }, 'Try again');
  document.title = 'Beetle';
  root.replaceChildren(h('div', { class: 'signin' }, h('div', { class: 'signin-card' }, logo('big'), h('h1', {}, title), h('p', { class: 'signin-lead' }, text), h('div', { class: 'stack' }, again,
    other ? h('button', { class: 'btn lg', type: 'button', onclick: () => switchTo(other.account.id, '#/', { leaving: true }) }, 'Use another account') : h('button', { class: 'btn lg', type: 'button', onclick: () => accounts.signInOther() }, 'Use another account')))));
}
accounts.onChange(() => { if (waitsFor && waitsFor === whose.account() && accounts.ready().some((a) => a.account.id === waitsFor)) boot(); });
setInterval(() => { if (waitsFor && !document.hidden) accounts.load().catch(() => {}); }, 60000);

// ---------- another account ----------
// The page goes over to it without being loaded again: what this browser remembers of it is on screen at once, and what
// Beetle says now follows, as at any start. What belonged to the one before is put away (whose.onSwitch). A call goes on
// on this page, so during one the other account opens in a tab of its own.
async function switchTo(id, hash = '#/', { leaving = false, moved = false } = {}) {
  if (id === whose.account()) { if (!moved) go(hash); return undefined; }
  if (tabhost.onCall()) { window.open(whose.pageOf(id, hash), '_blank', 'noopener'); return undefined; }
  if (!leaving) saveSnapNow();
  measure.leave();                                         // what was counted so far goes out for this account
  tabhost.leaving();                                       // what is being typed is kept, and on its way
  whose.be(id);
  if (!moved) history[leaving ? 'replaceState' : 'pushState'](null, '', whose.pageOf(id, hash));     // Back goes to the account before
  api('/api/device/accounts/use', { method: 'POST', body: { account: id }, device: true }).catch(() => {});
  return boot(snapped(id));
}
// Nothing of the account before stays in this file.
whose.onSwitch(() => {
  for (const fn of app.leave.splice(0)) { try { fn(); } catch (e) { console.error(e); } }
  for (const s of streams.values()) { clearTimeout(s.timer); s.es?.close(); }
  for (const kept of [streams, atWork, touched, muting, telling, app.kinds]) kept.clear();
  for (const t of [focusRetry, retryTimer, holdTimer, hoverTimer]) clearTimeout(t);
  tabhost.closeAll();
  hub.shut();
  begin.shut();
  closeFeed();
  Object.assign(app, { me: null, silicons: [], home: null, homeFailed: false, hasRail: null, rail: { dm: false, items: [], hidden: [], invitations: [], unread: 0, elsewhere: 0 }, side: null, route: null, filter: '', focus: null, fresh: null, jump: null });
  app.token += 1;
  railSeq += 1;
  focusTold = undefined;
  focusNext = null;
  feedGone = focusForce = focusBusy = railFailed = siliconsOld = backing = sideOwed = pressing = false;
  railFailing = 0;
  under = sidebarDrop = dropRow = menuKey = null;
  footSig = '';
  Object.assign(dmFind, { q: '', items: [], done: true, enter: null, turn: dmFind.turn + 1 });
  Object.assign(saidFind, { q: '', items: [], older: null, done: true, problem: '', turn: saidFind.turn + 1 });
});
// Back and Forward go between accounts too, where this page was for another one.
window.addEventListener('popstate', () => {
  const at = whose.inAddress();
  if (at && at !== whose.account() && accounts.ready().some((a) => a.account.id === at)) switchTo(at, location.hash, { moved: true });
  else nameAddress();
});
// The address names the account as soon as there is a second one in this browser. Alone, it stays "/".
function nameAddress() {
  const id = app.me?.account?.id;
  const at = whose.inAddress();
  if (!id || at === id || (!at && !accounts.several())) return;
  history.replaceState(history.state, '', whose.pageOf(id, location.hash || '#/'));
}
accounts.start({ open: (id, hash) => switchTo(id, hash) });
accounts.onChange(() => { nameAddress(); countUnread(); notice.of(app.me?.account?.id, accounts.ready().map((a) => a.account.id)); if (app.side) renderFoot(); });
document.addEventListener('keydown', (e) => {
  const a = app.side && accounts.byKey(e);
  if (!a || document.querySelector('.modal-back:not(.closing), .call:not(.mini)')) return;
  e.preventDefault();
  if (a.account.id === whose.account()) return;
  if (a.state === 'ok') switchTo(a.account.id); else accounts.opened(a);
});

// What this account is and may do, read again: its role changed, its organization got another name, or the photo came late.
async function readMe() {
  tookMe(await api('/api/me').catch(() => null));
}
function tookMe(m) {
  if (!m?.account || m.account.id !== app.me?.account?.id) return;
  const was = app.me;
  app.me = m;
  if (m.trust?.must) { waits(); return; }
  if (!app.side) return;
  saveSnap();
  renderSide();
  if (JSON.stringify(was.can) === JSON.stringify(m.can) && was.start === m.start) return;
  if (seesHome()) checkHome(); else app.home = null;
  loadSilicons().catch(() => {});
  // A page that goes by what they may do is drawn again; a chat is left as it is.
  if (!['chat', 'silicon', 'list'].includes(app.route?.name)) route();
}

// ---------- the sidebar ----------
// It is drawn again whenever something in it changes. Whatever had the keyboard focus keeps it
// (every control in it has a data-key), and while a pointer is pressed in it, drawing waits until
// it is let go, so a click never lands on a row that was replaced under it.
let sideFrame = 0;
let pressing = false;
let pressTimer = 0;
let sideOwed = false;
let dropRow = null;
let sidebarDrop = null;
function scheduleSide() {
  countUnread();                                            // the title counts even in a tab out of sight
  if (!app.side || sideFrame) return;
  if (pressing) { sideOwed = true; return; }
  sideFrame = requestAnimationFrame(() => { sideFrame = 0; renderSide(); });
}
function pressed() {
  pressing = true;
  clearTimeout(pressTimer);
  pressTimer = setTimeout(released, 5000);                  // a release this page never heard of
}
function released() {
  if (!pressing) return;
  pressing = false;
  clearTimeout(pressTimer);
  dropRow?.classList.remove('drop-target');
  dropRow = null;
  if (sideOwed) { sideOwed = false; scheduleSide(); }
}

function dragFiles(e) {
  const row = e.target.closest('.chat-row[data-drop]');
  if (e.type === 'dragleave') {
    if (row && row === dropRow && !row.contains(e.relatedTarget)) released();
    return;
  }
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();                                     // Don't let a miss open the file in this window.
  if (e.type === 'drop') {
    released();
    if (!row || !e.dataTransfer.files.length) return;
    sidebarDrop = { href: row.dataset.drop, files: [...e.dataTransfer.files] };
    toggleSearch(false);
    go(row.dataset.drop);
    return;
  }
  e.dataTransfer.dropEffect = row ? 'copy' : 'none';
  if (!row) { released(); return; }
  pressed();                                             // Keep incoming messages from moving the target.
  if (dropRow === row) return;
  dropRow?.classList.remove('drop-target');
  dropRow = row;
  row.classList.add('drop-target');
}

// New children for a part of the sidebar, with the keyboard focus and the scroll kept.
function draw(box, kids) {
  const had = box.contains(document.activeElement) ? document.activeElement.dataset?.key : null;
  const top = box.scrollTop;
  box.replaceChildren(...kids);
  box.scrollTop = top;
  if (had) box.querySelector(`[data-key="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
}

// A dialog gives the keyboard back to what opened it. One opened from the sidebar may close to find
// the sidebar drawn again, its opener replaced by a new node: the keyboard then goes to the control
// in the opener's place, unless it went somewhere else meanwhile. Answers what the dialog does.
async function fromSide(dialog) {
  const was = document.activeElement;
  const key = was && app.side?.contains(was) ? was.dataset?.key : null;
  const r = await dialog();
  if (key) {
    backTo(key);
    setTimeout(() => backTo(key));                         // a press on the backdrop gives it back a moment later
  }
  return r;
}
function backTo(key) {
  const a = document.activeElement;
  if (a && a !== document.body && a.isConnected && !a.closest('.modal-back.closing')) return;
  app.side?.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

function sideGrip() {
  const key = 'beetle:side-width';
  const min = 224;
  let width = 296;
  try { width = Number(localStorage.getItem(key)) || width; } catch { /* private window */ }
  const grip = h('div', { class: 'side-grip', role: 'separator', tabindex: '0', 'aria-label': 'Resize chat list',
    'aria-orientation': 'vertical', 'aria-valuemin': min, title: 'Drag to resize · Double-click to reset' });
  const max = () => Math.max(min, innerWidth - 320 - (innerWidth > 980 && root.querySelector('.dock:not([hidden])') ? 320 : 0));
  const resize = (wanted) => {
    const limit = max();
    const px = Math.max(min, Math.min(limit, Math.round(wanted ?? width)));
    if (wanted != null) width = px;
    root.style.setProperty('--side-width', `${px}px`);
    grip.setAttribute('aria-valuemax', limit);
    grip.setAttribute('aria-valuenow', px);
  };
  const save = () => { try { localStorage.setItem(key, width); } catch { /* private window */ } };
  grip.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    const offset = e.clientX - app.side.offsetWidth;
    grip.setPointerCapture(e.pointerId);
    grip.classList.add('sizing');
    grip.onpointermove = (ev) => { if (ev.pointerId === e.pointerId) resize(ev.clientX - offset); };
  };
  grip.onlostpointercapture = () => { grip.onpointermove = null; grip.classList.remove('sizing'); save(); };
  grip.ondblclick = () => { resize(296); save(); };
  grip.onkeydown = (e) => {
    const px = app.side.offsetWidth;
    const next = { ArrowLeft: px - 16, ArrowRight: px + 16, Home: min, End: max() }[e.key];
    if (next == null) return;
    e.preventDefault();
    resize(next);
    save();
  };
  resize();
  app.resizeSide = () => resize();
  return grip;
}
window.addEventListener('resize', () => app.resizeSide?.());

wishes.start({ ctx, go, changed: () => { scheduleSide(); saveSnap(); }, again: () => route() });
function renderShell() {
  document.documentElement.classList.toggle('narrow', narrow());
  tabhost.layout({ narrow: narrow() });
  app.side = h('aside', { class: 'side', onpointerdown: pressed, ondragenter: dragFiles, ondragover: dragFiles, ondragleave: dragFiles, ondrop: dragFiles });
  app.tabsBox = h('div', { class: 'tabs', hidden: true });
  app.pagesBox = h('div', { class: 'pages' });
  // A page's way back to the list on a narrow screen (a chat's frame draws its own).
  const bar = h('div', { class: 'page-bar' }, h('button', { class: 'btn ghost sm page-back', type: 'button', onclick: goList }, icon('caret-left'), 'Chats'));
  app.main = h('main', { class: 'main', 'data-showing': 'pages' }, bar, wishes.box, app.tabsBox, app.pagesBox);
  const search = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search chats', spellcheck: 'false', autocomplete: 'off', enterkeyhint: 'go' });
  search.addEventListener('input', () => setFilter(search.value));
  search.addEventListener('keydown', (e) => {
    if (e.isComposing) return;                             // Enter there picks a word, not a chat
    if (e.key === 'Escape') { e.preventDefault(); toggleSearch(false); app.searchToggle.focus(); }
    if (e.key === 'ArrowDown') {                           // on into the rows, where the arrows go on
      const row = app.list.querySelector('.chat-row');
      if (row) { e.preventDefault(); row.focus(); }
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!app.filter) return;
      const row = app.list.querySelector('.chat-row');
      if (row) openFound(row);
      else if (!dmAnswered()) dmFind.enter = app.filter;   // Silicon DM is still looking: the first it finds opens
    }
  });
  app.search = search;
  app.searchToggle = h('button', { 'data-count': 'list.search', class: 'side-find-open', type: 'button', 'aria-label': 'Search chats', 'aria-keyshortcuts': 'Control+k Meta+k', onclick: findChat }, icon('magnifying-glass'), h('span', {}, 'Search'), h('kbd', { 'aria-hidden': 'true' }, MAC ? '⌘K' : 'Ctrl K'));
  const close = h('button', { class: 'btn ghost icon sm', type: 'button', 'aria-label': 'Close search', onclick: () => { toggleSearch(false); app.searchToggle.focus(); } }, icon('x'));
  const field = h('div', { class: 'side-search', hidden: true }, icon('magnifying-glass'), search, close);
  field.addEventListener('focusout', (e) => { if (!search.value && !field.contains(e.relatedTarget)) toggleSearch(false); });
  const settings = h('button', { 'data-count': 'settings.open', class: 'btn ghost icon sm', type: 'button', 'data-key': 'settings', title: 'Settings', 'aria-label': 'Settings', 'aria-haspopup': 'dialog', 'aria-keyshortcuts': 'Control+, Meta+,', onclick: () => go('#/settings/') }, icon('gear-six'));
  app.compose = h('button', { 'data-count': 'list.new', class: 'btn ghost icon sm', type: 'button', title: 'New', 'aria-label': 'New', onclick: (e) => composeMenu(e.currentTarget), onpointerenter: warmNew }, icon('plus'));
  app.list = h('nav', { class: 'side-scroll', 'aria-label': 'Chats', onkeydown: listKeys });
  app.below = h('div', { class: 'side-below', hidden: true });
  app.foot = h('div', { class: 'side-foot' });
  const filterPills = oneLine(h('div', { class: 'side-filter-pills', role: 'toolbar', 'aria-label': 'Chat filters' },
    VISIBLE_FILTERS.map((value) => h('button', {
      class: 'side-filter-pill', type: 'button', 'data-count': 'list.filter', 'data-filter': value,
      'aria-pressed': String(value === 'all'), onclick: () => pickFilter(value),
    }, FILTERS[value], value === 'requests' ? h('span', { class: 'side-filter-count', hidden: true }) : null))));
  app.side.append(
    h('div', { class: 'side-top' },
      app.brand = h('a', { class: 'brand', href: '#/' }),
      settings, app.compose),
    h('div', { class: 'side-find' }, app.searchToggle, field),
    h('div', { class: 'side-filter' }, filterPills),
    app.list, app.below, askNotify.card(), trustCard.card(), measure.card(), app.foot, sideGrip());
  root.replaceChildren(app.side, app.main);
  root.dataset.pane = narrow() && parseRoute().name === 'start' ? 'list' : 'main';   // until the first route says
  celebrate.start(app.side, { narrow, redraw: scheduleSide, work: () => !!app.me?.org });
  renderSide();
}
// The search as a quick way to a chat: Enter opens the first row, and the list is whole again.
function openFound(row) {
  row.click();
  toggleSearch(false);
}
// The arrows go from row to row, past the buttons between them, and up from the first back to the
// search. Enter on a row the search found opens it as Enter in the box does.
function listKeys(e) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const row = e.target.closest('.chat-row');
  if (e.key === 'Enter' && row && app.filter) { e.preventDefault(); openFound(row); return; }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = [...app.list.querySelectorAll('.chat-row')];
  const next = e.key === 'ArrowDown'
    ? rows.find((n) => e.target.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)
    : rows.findLast((n) => e.target.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING);
  if (next) { e.preventDefault(); next.focus(); } else if (e.key === 'ArrowUp') { e.preventDefault(); findChat(); }
}

function renderSide() {
  if (!app.side) return;
  const shown = currentKey();
  wishes.show(shown && ['silicon', 'chat'].includes(app.route.name) ? itemByKey(shown)?.id || (shown.startsWith('s:') ? `si:${shown.slice(2)}` : null) : null);
  sideOwed = false;
  renderTop();
  renderList();
  renderFoot();
  countUnread();
  tellShells();
}

// "New" offers what this carbon can start; with one thing it just starts it, with none it is not there.
function composeItems() {
  return [
    app.rail.dm ? { count: 'list.new_chat', label: 'New chat', icon: 'chat-circle', run: () => newChat(false) } : null,
    app.rail.dm ? { count: 'list.new_group', label: 'New group', icon: 'users-three', run: () => newChat(true) } : null,
    makes() ? { count: 'list.new_silicon', label: 'New silicon', icon: 'sparkle', run: () => go('#/new') } : null,
  ].filter(Boolean);
}
// In an organization its picture and name stand where Beetle's are: which account this is, in the place looked at first.
function renderTop() {
  const { org } = app.me;
  const name = org ? org.name : 'Beetle';
  const sig = JSON.stringify([name, org?.logo_url]);
  if (app.brand.dataset.of !== sig) {
    app.brand.dataset.of = sig;
    app.brand.title = name;
    app.brand.href = org ? '#/org' : '#/';                   // in an organization its name leads to its overview
    app.brand.setAttribute('aria-label', name);
    app.brand.replaceChildren(org ? orgAvatar(org, 'sm') : logo(), h('span', { class: 'brand-name' }, name));
  }
  const items = composeItems();
  const label = items.length === 1 ? items[0].label : 'New';
  app.compose.hidden = !items.length;
  app.compose.title = label;
  app.compose.setAttribute('aria-label', label);
  if (items.length > 1) app.compose.setAttribute('aria-haspopup', 'menu'); else app.compose.removeAttribute('aria-haspopup');
}
function composeMenu(at) {
  const items = composeItems();
  if (items.length === 1) items[0].run();
  else if (items.length) menu(at, items);
}

const FILTERS = { all: 'All Chats', requests: 'Requests', unread: 'Unread', group: 'Groups', silicon: 'Silicons', carbon: 'Carbons' };
const VISIBLE_FILTERS = ['all', 'requests', 'unread', 'group', 'silicon', 'carbon'];
// Several at once: the kinds add up (Silicons and Carbons), Unread narrows whatever is shown, and
// Requests shows who waits for an answer in place of the chats. Only people and silicons ask, so
// Requests and Groups take each other's place. All Chats clears them.
const KINDS = ['group', 'silicon', 'carbon'];
const inKinds = (kind) => !KINDS.some((k) => app.kinds.has(k)) || app.kinds.has(kind);
function pickFilter(value) {
  const on = app.kinds;
  if (value === 'all') on.clear();
  else if (on.has(value)) on.delete(value);
  else {
    on.add(value);
    if (value === 'requests') on.delete('group');
    if (value === 'group') on.delete('requests');
  }
  app.list.scrollTop = 0;
  setFilter(app.search.value, true);
}

function currentKey() {
  const r = app.route;
  if (!r) return null;
  if (r.name === 'silicon' || r.name === 'settings') return `s:${r.handle}`;
  if (r.name === 'chat') return itemByCid(r.id)?.key || `c:${r.id}`;
  return null;
}

// ---------- searching Silicon DM from the list ----------
// The list holds only the chats added to Beetle. Searching it also asks Silicon DM for chats that
// are not in it yet (a moment after the typing stops; an answer for older words is dropped), and
// shows them after what matched here. Opening one adds it.
const dmFind = { q: '', items: [], done: true, turn: 0, enter: null };
const askDm = debounce(async () => {
  const q = app.filter;
  if (!q || !app.rail.dm) return;
  const turn = ++dmFind.turn;
  const result = await api(`/api/rail/more?q=${enc(q)}`).catch(() => null);
  if (turn !== dmFind.turn || q !== app.filter) return;
  Object.assign(dmFind, { q, items: result?.items || [], done: !result?.partial });
  if (result?.partial) askDm();
  renderList();
  if (dmFind.enter === q && dmFind.done) {
    dmFind.enter = null;
    const row = app.list.querySelector('.chat-row');
    if (row) openFound(row);
  }
}, 250);
function setFilter(text, changed = false) {
  const q = text.trim().toLowerCase();
  if (!changed && q === app.filter) return;
  app.filter = q;
  const remote = q && app.rail.dm && !app.kinds.has('requests');
  Object.assign(dmFind, { q, items: [], done: !remote, enter: null, turn: dmFind.turn + 1 });
  if (remote) askDm();
  const said = remote && q.length > 1;
  Object.assign(saidFind, { q, items: saidFind.q && q.startsWith(saidFind.q) ? saidFind.items : [], older: null, done: !said, problem: '', turn: saidFind.turn + 1 });
  if (said) askSaid();
  renderList();
}
// What was said, in every chat: Silicon DM looks for the words, and a message opens its chat there.
const saidFind = { q: '', items: [], older: null, done: true, problem: '', turn: 0 };
let searched = false;                       // one search, however long it is typed
const askSaid = debounce(() => readSaid(), 300);
async function readSaid(more = false) {
  const q = app.filter;
  if (q.length < 2 || !app.rail.dm) return;
  const turn = more ? saidFind.turn : ++saidFind.turn;
  let got = null;
  let problem = '';
  const there = more ? null : measure.clock('search');
  try { got = await api(`/api/search?q=${enc(q)}${more && saidFind.older ? `&before=${enc(saidFind.older)}` : ''}`); } catch (e) { problem = e.message; }
  if (turn !== saidFind.turn || q !== app.filter) return;
  Object.assign(saidFind, { q, items: got ? [...(more ? saidFind.items : []), ...(got.items || [])] : more ? saidFind.items : [], older: got ? got.older || null : saidFind.older, done: true, problem });
  renderList();
  if (got) there?.();
  if (!searched) { searched = true; measure.feature('search', got ? {} : { result: 'failed' }); }
}
const dmAnswered = () => !app.rail.dm || (dmFind.done && dmFind.q === app.filter);
// What Silicon DM answered, as far as it still matches the words in the box and is not in the list.
const foundOnDm = (match) => (app.rail.dm ? dmFind.items.filter((it) => match(it) && !itemByKey(it.key) && !itemByCid(it.cid)) : []);

function renderList() {
  if (dropRow) { sideOwed = true; return; }
  const cur = currentKey() || (app.route?.name === 'group' ? `c:${app.route.id}` : null);
  const q = app.filter;
  const { kinds, rail } = app;
  const all = !kinds.size;
  const requests = kinds.has('requests');
  const waiting = asking();
  const wanted = wishes.waiting();                         // silicons that silicons ask for
  const asks = waiting.length + wanted.length;
  app.side?.querySelectorAll('.side-filter-pill').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.filter === 'all' ? all : kinds.has(b.dataset.filter)));
    const n = b.querySelector('.side-filter-count');
    if (n) { n.hidden = !asks; n.textContent = asks > 99 ? '99+' : String(asks); }
  });
  const fits = (it, kind) => inKinds(kind) && (!kinds.has('unread') || it.unread > 0);
  const match = (it) => !requests && fits(it, it.kind) && (!q || `${it.title} ${it.id || ''}`.toLowerCase().includes(q));
  const kids = [];
  if (requests || (all && q)) for (const r of wanted) { if (inKinds('silicon') && wishes.fits(r, q)) kids.push(wishes.row(r)); }
  if (requests || (all && q)) for (const r of waiting) { if (fits(r, r.with?.kind) && (!q || `${r.title || ''} ${r.with?.id || ''}`.toLowerCase().includes(q))) kids.push(requestRow(r, cur)); }
  if (requests && !q) kids.push(...wishes.blocked().map(wishes.blockedRow));
  if (all) {
    if (!q && asks) kids.push(invitesRow([...wanted, ...waiting], true));
    const invites = rail.invitations.filter((i) => i.kind !== 'request' && (!q || `${i.title || ''} ${i.with?.id || ''}`.toLowerCase().includes(q)));
    if (invites.length) kids.push(invitesRow(invites, false));
  }
  for (const it of rail.items) if (match(it)) kids.push(rowOf(it, cur));
  if (q) {
    const found = foundOnDm(match);
    if (found.length) {
      kids.push(h('div', { class: 'side-label' }, h('h2', { class: 'side-title' }, 'On Silicon DM')));
      for (const it of found) kids.push(foundRow(it));
    }
    if (!requests) {
      const said = saidFind.items.filter((s) => fits(itemByKey(s.chat.key) || {}, s.chat.kind));
      if (said.length || saidFind.problem) kids.push(h('div', { class: 'side-label', 'data-key': 'said' }, h('h2', { class: 'side-title' }, 'Messages')));
      for (const s of said) kids.push(saidRow(s, q));
      if (saidFind.problem) kids.push(h('button', { class: 'side-more', type: 'button', 'data-key': 'said-again', title: saidFind.problem, onclick: () => readSaid() }, icon('arrow-clockwise'), 'Messages could not be searched. Try again'));
      else if (saidFind.older && said.length) kids.push(h('button', { 'data-count': 'list.more', class: 'side-more', type: 'button', 'data-key': 'said-more', onclick: (e) => { e.currentTarget.disabled = true; readSaid(true); } }, icon('caret-down'), 'Earlier messages'));
    }
    if (!kids.length && dmAnswered() && saidFind.done) kids.push(h('div', { class: 'side-none' }, 'No matches'));
  } else if (rail.dm && kinds.size === 1 && KINDS.some((k) => kinds.has(k))) {
    const [kind] = kinds;
    kids.push(h('button', { 'data-count': 'list.more', class: 'side-more', type: 'button', 'data-key': 'browse', onclick: () => addTo(kind), onpointerenter: (e) => warmAdd(e, kind) },
      icon('plus'), 'Browse on Silicon DM'));
  } else if (!kids.length && all && narrow() && !app.silicons.length) {
    kids.push(h('div', { class: 'welcome side-first' }, firstThing()));
  } else if (!kids.length) {
    kids.push(h('div', { class: 'side-none' }, all ? 'No chats yet' : requests ? 'No requests' : kinds.has('unread') ? 'Nothing unread' : 'No chats here'));
  }
  draw(app.list, [all && !q && celebrate.top(), ...kids].filter(Boolean));
  // Unread on Silicon DM, in chats that are not in Beetle: one quiet line under the list, always in
  // sight at its bottom however long the list is. Not while searching: the search finds those chats.
  const elsewhere = !q && all && app.rail.dm && app.rail.elsewhere > 0;
  if (elsewhere || !app.below.hidden) draw(app.below, elsewhere ? [elsewhereRow()] : []);
  app.below.hidden = !elsewhere;
}

async function addTo(kind) {
  if (!app.rail.dm) { if (kind === 'silicon' && makes()) go('#/new'); return; }    // drawn just before Silicon DM went
  const make = kind === 'silicon' ? (makes() ? 'New silicon' : null) : kind === 'group' ? 'New group' : null;
  const r = await fromSide(() => social.addDialog(ctx, kind, { listed: () => app.rail.items, make, theirs: makes() && !app.me.org }));
  if (!r) return;
  if (r.make) {
    if (kind === 'silicon') go('#/new'); else newChat(true);
    return;
  }
  if (r.open?.href) { go(r.open.href); return; }
  if (r.item?.key) upsertItem(r.item);
  if (r.id || r.item) go(r.item?.href || `#/c/${enc(r.id)}`);
}
// It opens with all of it already there when the pointer is on its way to it.
function warmAdd(e, kind) {
  if (e.pointerType !== 'mouse' || !app.rail.dm) return;
  social.warmKind?.(kind);
  if (kind === 'silicon' && makes() && !app.me.org) social.warmTheirs?.();
}
// Unread messages in Silicon DM chats that are not in Beetle: one quiet line at the bottom of the
// list, which opens the way to add them.
function elsewhereRow() {
  return h('button', { 'data-count': 'list.more', class: 'side-more elsewhere', type: 'button', 'data-key': 'elsewhere', title: 'Chats not in Beetle yet', onclick: () => newChat(false), onpointerenter: warmNew },
    icon('tray'), `${app.rail.elsewhere} unread on Silicon DM`);
}

// Someone waiting for an answer: what they wrote can be read before it is given.
function requestRow(r, cur) {
  const here = !!r.cid && cur === `c:${r.cid}`;
  const unread = here ? 0 : Number(r.unread) || 0;
  return h('button', {
    class: `chat-row${unread ? ' unread' : ''}`, type: 'button', 'data-key': r.cid ? `c:${r.cid}` : `request:${r.id}`, 'aria-current': here ? 'true' : null, title: tipOf({ title: r.title, id: r.with?.id }),
    'aria-label': [r.title, 'Request', r.preview || '', r.at ? when(r.at) : ''].filter(Boolean).join(', '),
    onclick: () => { toggleSearch(false); if (r.cid) go(`#/c/${enc(r.cid)}`); else openInvitations([r]); },
  }, picOf({ ...r.with, title: r.title }),
  h('span', { class: 'chat-words' },
    h('span', { class: 'chat-top' }, h('span', { class: 'chat-name' }, r.title), h('span', { class: 'chat-time' }, r.at ? when(r.at) : '')),
    h('span', { class: 'chat-sub' }, h('span', { class: 'chat-last' }, r.preview || r.with?.id || ''), unread ? h('span', { class: 'chat-count', 'aria-hidden': 'true' }, unread > 99 ? '99+' : String(unread)) : null)));
}
// A message the search found: its chat, when, and the words around what was looked for.
function saidRow({ chat, entry }, q) {
  const it = itemByKey(chat.key) || chat;
  const a = entry.attachments?.[0];
  const words = plainLine(entry.text, calledOf) || (a ? a.name || SENT_WORD[a.kind] || 'File' : '');
  const who = entry.role === 'user' ? 'You: ' : it.kind === 'group' && entry.from?.name ? `${firstName(entry.from.name)}: ` : '';
  return h('button', { class: 'chat-row said', type: 'button', 'data-key': `said:${chat.key}:${entry.id}`, 'aria-label': `${it.title}, ${who}${words}, ${when(entry.at)}`,
    onclick: () => { toggleSearch(false); showMessage(chat.key, entry.id, it.href || chat.href); } },
  picOf(it), h('span', { class: 'chat-words' },
    h('span', { class: 'chat-top' }, h('span', { class: 'chat-name' }, it.title), h('span', { class: 'chat-time' }, when(entry.at))),
    h('span', { class: 'chat-sub' }, h('span', { class: 'chat-last' }, who, marked(words, q)))));
}

function invitesRow(items, request) {
  const name = request ? 'request' : 'invitation';
  return h('button', { 'data-count': 'list.requests', class: 'chat-row invites', type: 'button', 'data-key': name, onclick: () => (request ? pickFilter('requests') : openInvitations(items)) },
    h('span', { class: 'pic' }, h('span', { class: 'avatar' }, icon('envelope-simple', 'fill'))),
    h('span', { class: 'chat-words' },
      h('span', { class: 'chat-top' }, h('span', { class: 'chat-name' }, `${items.length} ${name}${items.length === 1 ? '' : 's'}`)),
      h('span', { class: 'chat-sub' }, h('span', { class: 'chat-last' }, items.map((i) => i.title).filter(Boolean).join(', ')))));
}

const STATE_WORD = { running: 'Online', starting: 'Starting', paused: 'Paused', stopped: 'Stopped', crashed: 'Stopped unexpectedly' };
const isDraft = (it) => !!(it.handle && it.stage && it.stage !== 'deployed');
const showsState = (it) => !!(it.handle && it.stage === 'deployed');
// Its dot: whether it is there, and blue while it is at work.
const stateOf = (it) => (it.state === 'running' && atWork.has(it.handle) ? 'working' : it.state || 'stopped');
function dotSays(dot, it) {
  if (!it) return;
  dot.dataset.state = stateOf(it);
  dot.title = stateOf(it) === 'working' ? atWork.get(it.handle).say : STATE_WORD[it.state || 'stopped'] || '';
}

function picOf(it) {
  const pic = it.kind === 'group'
    ? groupAvatar({ id: it.id || it.cid, title: it.title, pfp: it.pfp })
    : avatar({ id: it.id, handle: it.handle || undefined, uuid: it.uuid, displayName: it.title, pfp: it.pfp, seed: it.seed });
  if (isDraft(it)) pic.classList.add('draft');
  const dot = showsState(it) ? h('span', { class: 'pic-dot', 'data-of': it.handle }) : null;
  if (dot) dotSays(dot, it);
  return h('span', { class: 'pic' }, pic, dot);
}

// A row's preview: the last message, nothing when there is none (the id is in the tooltip).
function lastLine(it) {
  const l = it.last;
  if (!l?.text) return '';
  if (l.mine) return `You: ${l.text}`;
  if (it.kind === 'group' && l.from?.name) return `${firstName(l.from.name)}: ${l.text}`;
  return l.text;
}

// What a screen reader says for a row: everything the row shows, in one line.
function rowLabel(it, unread) {
  const draft = tabhost.draftPreview(it);
  return [it.title, oncall.going(it.cid) ? 'On a call' : '', it.pin ? 'Pinned' : '', unread ? `${unread} unread` : '', it.muted ? 'Muted' : '', isDraft(it) ? 'Draft' : '', it.request ? 'New' : '', showsState(it) ? STATE_WORD[it.state || 'stopped'] : '',
    draft ? `Draft, ${draft}` : lastLine(it), it.last?.at ? when(it.last.at) : ''].filter(Boolean).join(', ');
}
function previewLine(it) {
  const draft = tabhost.draftPreview(it);
  return h('span', { class: 'chat-last' }, draft ? h('strong', { class: 'draft-label' }, 'Draft') : it.last?.call ? icon('phone-x', 'chat-missed') : null, draft || lastLine(it));
}
function updateDraftRow(key, saved) {
  const it = itemByKey(key);
  if (!it || !app.list) return;
  if (saved) { Object.assign(it, saved); saveSnap(); }
  const row = app.list.querySelector(`[data-key="${CSS.escape(key)}"]`);
  if (!row) return;
  row.querySelector('.chat-last')?.replaceWith(previewLine(it));
  row.setAttribute('aria-label', rowLabel(it, currentKey() === key ? 0 : it.unread));
}
function rowInside(it, unread) {
  return [
    picOf(it),
    h('span', { class: 'chat-words' },
      h('span', { class: 'chat-top' }, h('span', { class: 'chat-name' }, it.title), h('span', { class: 'chat-time' }, it.last?.at ? when(it.last.at) : '')),
      h('span', { class: 'chat-sub' },
        previewLine(it),
        isDraft(it) ? h('span', { class: 'chat-tag' }, 'Draft') : null,
        it.request ? h('span', { class: 'chat-tag' }, 'New') : null,
        oncall.going(it.cid) ? h('span', { class: 'chat-live', title: 'A call is going on' }, icon('phone', 'fill')) : null,
        it.muted ? icon('bell-slash', 'chat-muted') : null,
        it.pin ? h('span', { class: 'chat-pin', title: 'Drag to reorder pinned chats' }, icon('push-pin', 'fill')) : null,
        unread ? h('span', { class: 'chat-count', 'aria-hidden': 'true' }, unread > 99 ? '99+' : String(unread)) : null)),
  ];
}
const tipOf = (it) => (it.id && it.id !== it.title ? `${it.title} · ${it.id}` : it.title);

function rowOf(it, cur) {
  const here = cur === it.key;
  const unread = it.unread && !here ? it.unread : 0;
  return h('button', {
    class: `chat-row${unread ? ' unread' : ''}${it.muted ? ' muted' : ''}${it.key === menuKey ? ' menu-for' : ''}`, type: 'button', 'data-key': it.key, 'aria-current': here ? 'true' : null,
    title: tipOf(it), 'aria-label': rowLabel(it, unread), 'data-drop': !isDraft(it) && !it.request && it.href,
    onclick: (e) => { if (heldRow(e)) return; toggleSearch(false); go(it.href); },
    oncontextmenu: (e) => { const items = rowActions(it); if (items.length) { e.preventDefault(); rowMenu(it.key, { x: e.clientX, y: e.clientY }, items); } },
    // A finger held on a row opens the same menu (a phone's browser has no right-click).
    onpointerdown: (e) => {
      if (it.pin && e.button === 0 && (e.pointerType === 'mouse' || e.target.closest('.chat-pin'))) dragPin(e, it);
      else holdRow(e, () => rowActions(itemByKey(it.key) || it));
    },
    onpointerenter: (e) => hoverAhead(e, it),
    onpointerleave: () => clearTimeout(hoverTimer),
  }, rowInside(it, unread));
}
// A Silicon DM chat found by the search: opening it adds it to Beetle (route() does that).
function foundRow(it) {
  const unread = Number(it.unread) || 0;
  const href = it.href || `#/c/${enc(it.cid)}`;
  return h('button', {
    class: `chat-row found-dm${unread ? ' unread' : ''}`, type: 'button', 'data-key': `found:${it.cid || it.key}`,
    title: tipOf(it), 'aria-label': rowLabel(it, unread), 'data-drop': !it.request && href,
    onclick: () => { toggleSearch(false); go(href); },
  }, rowInside(it, unread));
}

// A row's menu: the row stays lit for as long as its menu is open, so the menu reads as its own.
let menuKey = null;
function rowMenu(key, at, items) {
  const light = (on) => { for (const n of app.side?.querySelectorAll('.chat-row.menu-for') || []) n.classList.remove('menu-for'); if (on) app.side?.querySelector(`.chat-row[data-key="${CSS.escape(key)}"]`)?.classList.add('menu-for'); };
  menu(at, items, { onClose: () => { if (menuKey === key) { menuKey = null; light(false); } } });
  menuKey = key;
  light(true);
}

// A finger held still on a row for half a second opens its menu where it is; the click that follows
// the release opens nothing.
let holdTimer = 0;
let heldAt = 0;
const heldRow = (e) => { if (Date.now() - heldAt < 800) { e.preventDefault(); return true; } return false; };
function holdRow(e, items) {
  if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
  const row = e.currentTarget;
  const { clientX: x, clientY: y } = e;
  const ends = ['pointerup', 'pointercancel', 'pointermove', 'contextmenu'];   // (a browser that opens it itself on a long press: its own menu event does)
  const done = () => { clearTimeout(holdTimer); for (const t of ends) row.removeEventListener(t, moved); };
  function moved(ev) { if (ev.type !== 'pointermove' || Math.hypot(ev.clientX - x, ev.clientY - y) > 10) done(); }
  clearTimeout(holdTimer);
  for (const t of ends) row.addEventListener(t, moved, { passive: true });
  holdTimer = setTimeout(() => {
    done();
    const list = items();
    if (!list.length || !row.isConnected) return;
    heldAt = Date.now();
    navigator.vibrate?.(8);
    rowMenu(row.dataset.key, { x, y }, list);
  }, 500);
}

async function pin(it, pinned, target) {
  // In its place at once; Beetle's own order takes over when it answers, or the old one if it could not.
  if (!target) {
    const top = Math.max(0, ...app.rail.items.map((x) => x.pin || 0));
    if (pinned) it.pin = top + 1; else delete it.pin;
    app.rail.items.sort(byNewest);
    scheduleSide();
  }
  try {
    await api(`/api/rail/${enc(it.key)}/pin`, { method: 'PUT', body: { pinned, target: target?.key } });
    await loadRail();
  } catch (e) { loadRail(); toast(e.message, 'bad', { action: { label: 'Try again', run: () => pin(itemByKey(it.key) || it, pinned, target) } }); }
}

function dragPin(e, it) {
  const row = e.currentTarget;
  const { pointerId, clientY } = e;
  let over;
  row.setPointerCapture(pointerId);
  const clear = () => over?.classList.remove('pin-before', 'pin-after');
  function move(ev) {
    if (ev.pointerId !== pointerId || Math.abs(ev.clientY - clientY) < 5 && !over) return;
    row.classList.add('dragging');
    const { top, bottom } = app.list.getBoundingClientRect();
    if (ev.clientY < top + 24) app.list.scrollTop -= 14;
    if (ev.clientY > bottom - 24) app.list.scrollTop += 14;
    clear();
    over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.chat-row');
    const dest = itemByKey(over?.dataset.key);
    if (dest?.pin && over !== row) over.classList.add(dest.pin < it.pin ? 'pin-before' : 'pin-after');
  }
  function finish(ev) {
    if (ev.pointerId !== pointerId) return;
    row.removeEventListener('pointermove', move);
    row.removeEventListener('pointerup', finish);
    row.removeEventListener('lostpointercapture', finish);
    if (!row.classList.contains('dragging')) return;
    heldAt = Date.now();
    row.classList.remove('dragging');
    clear();
    const dest = itemByKey(over?.dataset.key);
    if (ev.type === 'pointerup' && dest?.pin && dest.key !== it.key) pin(it, true, dest);
  }
  row.addEventListener('pointermove', move);
  row.addEventListener('pointerup', finish);
  row.addEventListener('lostpointercapture', finish);
}

function rowActions(it) {
  const out = [{ count: 'list.pin', label: it.pin ? 'Unpin' : 'Pin to top', icon: it.pin ? 'push-pin-slash' : 'push-pin', run: () => pin(it, !it.pin) }];
  if (it.pin) {
    const pins = app.rail.items.filter((i) => i.pin);
    const at = pins.findIndex((i) => i.key === it.key);
    if (at > 0) out.push({ count: 'list.move', label: 'Move up', icon: 'arrow-up', run: () => pin(it, true, pins[at - 1]) });
    if (pins[at + 1]) out.push({ count: 'list.move', label: 'Move down', icon: 'arrow-down', run: () => pin(it, true, pins[at + 1]) });
  }
  const s = it.handle && app.silicons.find((x) => x.handle === it.handle);
  if (s && s.role !== 'guest' && s.stage === 'deployed') {
    out.push({ label: 'Settings', icon: 'gear', run: () => go(`#/s/${s.handle}/settings`) });
    out.push({ count: 'silicon.share', label: 'Share', icon: 'user-plus', opens: true, run: () => fromSide(() => share(s)) });
  }
  if (!isDraft(it)) out.push(it.muted ? { count: 'list.mute', label: 'Unmute', icon: 'bell', run: () => setMuted(it.key, false) } : { count: 'list.mute', label: 'Mute', icon: 'bell-slash', run: () => setMuted(it.key, true) });
  if (it.key.startsWith('c:')) {
    out.push({ label: it.kind === 'group' ? 'Group info' : 'Chat info', icon: 'info', opens: true, run: () => openChatInfo({ id: it.cid, kind: it.kind === 'group' ? 'group' : 'direct', title: it.title, pfp: it.pfp }) });
  }
  out.push('sep', { count: 'list.hide', label: 'Hide from Beetle', icon: 'eye-slash', run: () => removeFromList(it) });
  return out;
}


// Drawn again only when something in it changed. An update that waits stands above the panel, until it is put away.
let footSig = '';
function renderFoot() {
  const { me } = app;
  const sig = JSON.stringify([me, app.home, app.homeFailed, accounts.last(), whose.account()]);
  if (sig === footSig && app.foot.firstChild) return;
  if (app.foot.querySelector('.foot-me[aria-expanded="true"]')) return;      // its menu is open: drawn a moment after that closes, when the keyboard is back on it
  footSig = sig;
  draw(app.foot, [
    updates.notice(),
    footPanel({ me, sees: seesHome(), home: app.home, homeFailed: app.homeFailed, go, signOut: me.host.dev ? null : signOut, closed: scheduleSide }),
  ]);
}

// Chosen in this browser before the choice went with the person: "Notify my phone too".
async function carryQuiet() {
  if (localStorage.getItem('beetle.quiet') !== '0') return;
  try { phone.took(await api('/api/phone/attention', { method: 'PUT', body: { phone: 'always' } })); localStorage.removeItem('beetle.quiet'); } catch { /* the next time the page opens */ }
}

// New chat opens with its suggestions already there when the pointer is on its way to it.
function warmNew(e) {
  if (e.pointerType === 'mouse' && app.rail.dm) social.warmRecent?.();
}
async function newChat(group) {
  const r = await fromSide(() => social.newChatDialog(ctx, { group }));
  if (!r?.id && !r?.item) return;
  if (r.item?.key) upsertItem(r.item);
  go(r.item?.href || `#/c/${enc(r.id)}`);
}

async function openInvitations(items) {
  const r = await fromSide(() => social.invitationsDialog(ctx, { invitations: items }));
  if (r?.item?.key) upsertItem(r.item);
  if (r?.id) go(r.item?.href || `#/c/${enc(r.id)}`);
  if (r) loadRail();
  if (r?.contact) people.offerContact(r.contact, { changed: loadRail });
}

// ---------- the page when nothing is open ----------
// Also what is left when the open chat goes away and every other one has something unread, so it
// speaks of a first silicon, or of waiting for one, only when that is true.
function welcomePage(box) {
  document.title = 'Beetle';
  const name = firstName(app.me.account.display_name || app.me.account.id.replace(/^c:/, ''));
  box.replaceChildren(h('div', { class: 'welcome' }, app.silicons.length && member()
    ? h('div', { class: 'welcome-in' }, celebrate.head(logo('big'), h('h1', {}, `Hello, ${name}`)), h('div', { class: 'row' },
      makes() ? h('button', { class: 'btn primary lg', type: 'button', onclick: () => go('#/new') }, icon('sparkle'), 'New silicon') : null,
      app.rail.dm ? h('button', { class: 'btn lg', type: 'button', onclick: () => newChat(false) }, 'New chat') : null))
    : firstThing()));
}
// What there is to do while there is no silicon yet: beside the empty list on a wide screen, in its place on a narrow one.
function firstThing() {
  const { org } = app.me;
  const chat = (words) => (app.rail.dm ? h('p', { class: 'welcome-or' }, 'or ', h('button', { 'data-count': 'list.new_chat', class: 'link', type: 'button', 'data-key': 'first-chat', onclick: () => newChat(false) }, words)) : null);
  const main = (label, run, mark = null) => h('button', { class: 'btn primary lg', type: 'button', 'data-key': 'first', onclick: run }, mark ? icon(mark) : null, label);
  const box = (...kids) => h('div', { class: 'welcome-in' }, celebrate.head(org ? orgAvatar(org, 'xl') : logo('big')), ...kids);
  if (!member()) return box(h('h1', {}, `Hello, ${firstName(app.me.account.display_name || app.me.account.id.replace(/^c:/, ''))}`), h('p', {}, guestNote()), app.rail.items.length ? null : h('p', {}, 'A silicon someone shares with you shows up here.'));
  if (org && makes()) {
    return box(h('h1', {}, `Make ${org.name}’s first silicon`), h('p', {}, WHAT_IS_IT), h('div', { class: 'row wrap' }, main('Make a silicon', () => go('#/new'), 'sparkle'),
      can('invite') ? h('button', { 'data-count': 'org.invite', class: 'btn lg', type: 'button', 'data-key': 'first-invite', onclick: () => inviteTo(ctx) }, 'Invite people') : null));
  }
  if (org) return box(h('h1', {}, `${org.name} has no silicons for you yet`), can('ask') ? main('Ask for a silicon', () => go('#/new')) : null, chat(`start a chat with someone in ${org.name}`));
  return box(h('h1', {}, 'Make your first silicon'), h('p', {}, WHAT_IS_IT), main('Make a silicon', () => go('#/new'), 'sparkle'), chat('start a chat with someone you know'));
}
const WHAT_IS_IT = 'A silicon is an AI agent with a name, a memory and work of its own.';
// Nothing of theirs can think yet: there is no Home, or no model account in it.
const noHome = () => !(app.me.org ? app.silicons : mine()).length && (app.me.home_made === false || (!!app.home && !app.home.ready));

// The first silicon has two steps, and the first of them is the Home it lives in.
async function homeFirst(box, still) {
  const { org } = app.me;
  const whose = org ? `${org.name}’s` : 'Your';
  if (!can('configure')) {
    document.title = 'New silicon · Beetle';
    box.replaceChildren(h('div', { class: 'welcome' }, h('div', { class: 'welcome-in' }, org ? orgAvatar(org, 'xl') : logo('big'), h('h1', {}, `${whose} Home isn’t ready`), h('p', {}, 'Ask an owner or admin.'), h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => go('#/') }, 'Back')))));
    return undefined;
  }
  return homePage(Object.create(ctx, { first: { value: {
    title: `${whose} Home`, make: org ? `Make ${org.name}’s Home` : 'Make my Home',
    text: org ? `${org.name}’s silicons live in this Home and think with the model accounts you connect here. ${oneHome(org.name)}` : 'Your silicons live in your Home and think with the model accounts you connect there.',
    steps: firstSteps(1),
    done: async () => { app.me = { ...app.me, home_made: true }; readMe(); if (still()) route(); },
  } } }), box);
}
// "1 Your Home · 2 Your silicon", with the one they are at.
const firstSteps = (at) => h('ol', { class: 'first-steps' }, [app.me.org ? `${app.me.org.name}’s Home` : 'Your Home', 'Your silicon'].map((name, i) => h('li', { 'aria-current': i + 1 === at ? 'step' : null, class: i + 1 < at ? 'done' : null }, h('i', {}, i + 1 < at ? icon('check') : String(i + 1)), name)));

// "You're in Acme", once on this browser: after joining, and for who was let in lately and opens it here for the first time.
async function welcomeIn(joined = false) {
  const { account, org } = app.me;
  const key = `beetle:in:${account.id}`;
  try { if (!org || localStorage.getItem(key)) return; } catch { return; }
  if (!joined) {
    const got = await api('/api/org').catch(() => null);
    if (!got) return;
    if (!(Date.now() - Date.parse(got.me.joined_at) < 3 * 86400000) || got.me.role === 'owner') { try { localStorage.setItem(key, '1'); } catch { /* asked again the next time */ } return; }
  }
  await app.fresh;
  if (app.me?.account?.id !== account.id || parseRoute().name === 'begin') return;
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { return; }   // both ways in end here
  inNote(app.me, app.silicons, { go });
}
// Making silicons here is for the members. A guest is told who those are, so they know who to ask.
function guestNote() {
  const ids = (app.me.owners || []).filter((id) => id && id !== app.me.account.id);
  const who = !ids.length ? 'its owners' : ids.length === 1 ? ids[0] : `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}`;
  return `Only ${who} can make silicons on this Beetle. Ask them to add you.`;
}

// ---------- routes ----------
function parseRoute(hash = location.hash) {
  const p = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  if (p[0] === 'new') return { name: 'new' };
  if (p[0] === 'today') return { name: 'welcome' };        // what the beetle wears leads to its picture (celebrate.js)
  // Settings, and the addresses its pages had before it was one place.
  if (p[0] === 'settings') return { name: 'hub', section: isSection(p[1]) ? p[1] : '', at: p.slice(2).join('/') };
  if (p[0] === 'home') return { name: 'hub', section: 'home', at: p[1] || '', replace: '#/settings/home' };
  if (p[0] === 'default-dna') return { name: 'hub', section: 'silicons', at: 'default-dna', replace: '#/settings/silicons/default-dna' };
  if (p[0] === 'invite' && p[1]) return { name: 'invite', token: p[1] };
  // The pages that fill the window (start.js).
  if (p[0] === 'accounts') return { name: 'begin', page: 'add' };
  if (p[0] === 'start') return { name: 'begin', page: p[1] === 'org' ? 'orgs' : 'choose' };
  if (p[0] === 'org' && (p[1] === 'new' || p[1] === 'welcome')) return { name: 'begin', page: p[1] === 'new' ? 'make' : 'welcome' };
  if (p[0] === 'org' && p[1] === 'join' && p[2]) return { name: 'begin', page: 'join', token: p[2] };
  if (p[0] === 'org' && p[1] === 'invite' && p[2]) return { name: 'begin', page: 'invited', id: p[2] };
  if (p[0] === 'org' && p[1] === 'in') return { name: 'in' };
  if (p[0] === 'org') return { name: 'hub', section: sectionAt(p[1]), at: p.slice(2).join('/'), up: p[2] ? `#/org/${p[1]}` : '' };
  // Back from Silicon Accounts with another account than the one that was wanted.
  if (p[0]?.startsWith('signed-in')) return { name: 'signed-in', want: new URLSearchParams(hash.split('?')[1] || '').get('want') || '' };
  if (p[0] === 'join' && p[1]) return { name: 'join', token: p[1] };
  if (p[0] === 'g' && p[1]) return { name: 'group', id: p.slice(1).join('/') };
  if (p[0] === 'requests' && p[1]) return { name: 'request', id: p[1] };
  if (p[0] === 'c' && p[1]) return { name: 'chat', id: p.slice(1).join('/') };
  if (p[0] === 's' && p[1]) return { name: p[2] === 'settings' ? 'settings' : 'silicon', handle: p[1], section: p[3] || '' };
  return { name: 'start' };
}

// The card for counting stands above the foot of the list, and what is told of this page goes by names of our own.
let measuring = false;
function counting() {
  if (app.me.host.dev) return;
  if (measuring) { measure.read().catch(() => {}); return; }
  measuring = true;
  measure.start({ busy: () => tabhost.onCall() || !!topLayer() || hub.on || begin.on });
  measure.time('start', performance.now());
}
const PAGES = { list: 'chats', new: 'new_silicon', invite: 'invite', join: 'join', group: 'group_info', begin: 'start' };
const MAKING = { make: 'org_new', join: 'join', invited: 'invite' };
const IN_SETTINGS = { home: 'home', computer: 'settings_device', org: 'organization', 'org-members': 'org_people', 'org-teams': 'org_teams', 'org-silicons': 'org_silicons', 'org-home': 'org_home', 'org-invites': 'org_invites', 'org-activity': 'org_activity' };
const OF_SILICON = { models: 'silicon_models', dna: 'silicon_dna', apps: 'silicon_apps', logs: 'silicon_logs', info: 'silicon_info', who: 'silicon_people' };
const SETTINGS = ['general', 'notifications', 'calls', 'devices', 'silicons', 'storage', 'account', 'privacy', 'updates', 'widgets', 'help'];
function screenOf(r) {
  if (r.name === 'silicon') return 'chat';
  if (r.name === 'chat') return itemByCid(r.id)?.kind === 'group' ? 'chat_group' : 'chat_person';
  if (r.name === 'settings') return OF_SILICON[r.section] || 'silicon_general';
  if (r.name === 'hub') return IN_SETTINGS[r.section] || (SETTINGS.includes(r.section) ? `settings_${r.section}` : r.section?.startsWith('org') ? 'org_settings' : 'settings');
  return (r.name === 'begin' && MAKING[r.page]) || PAGES[r.name] || (app.rail.items.length ? 'chats' : 'welcome');
}

// Which pane a narrow screen shows: the list, or what was opened from it. A wide one shows both.
function setPane() {
  if (app.side) root.dataset.pane = narrow() && app.route?.name === 'list' ? 'list' : 'main';
}
function showPages() {
  tabhost.hideAll();
  app.tabsBox.hidden = true;
  app.pagesBox.hidden = false;
  app.main.dataset.showing = 'pages';
}
function showTabs() {
  app.pagesBox.hidden = true;
  app.pagesBox.replaceChildren();
  app.tabsBox.hidden = false;
  app.main.dataset.showing = 'tabs';
}
const sorry = (title, text) => {
  showPages();
  document.title = 'Beetle';
  app.pagesBox.replaceChildren(h('div', { class: 'welcome' }, h('div', { class: 'welcome-in' },
    h('h1', {}, title), text ? h('p', {}, text) : null,
    h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => go('#/') }, 'Back')))));
};

// Opening a chat that is not in the list adds it: that is how a chat gets in. Meanwhile the chat
// area is empty, with a spinner if it takes a moment. A chat that is not the carbon's (or a host
// without Silicon DM for them) is said so rather than opened broken; a host from before the list
// answers 404 to all of this, and there the chat just opens.
async function addChat(cid, still) {
  showTabs();
  tabhost.hideAll();
  const wait = h('div', { class: 'tab-wait' }, h('span', { class: 'spin' }));
  const later = setTimeout(() => { if (still()) app.tabsBox.append(wait); }, 160);
  try {
    const it = await api('/api/rail', { method: 'POST', body: { cid } }).catch((e) => {
      if (e.status >= 400 && e.status < 500 && !(e.status === 404 && app.hasRail === false)) throw e;
      return null;
    });
    if (it?.key) upsertItem(it);
    return it;
  } finally {
    clearTimeout(later);
    wait.remove();
  }
}

// A silicon as its settings show it: all of it but the turns it is busy with, which change all the time.
const shownOf = (s) => JSON.stringify({ ...s, status: s.status && { ...s.status, busy: null } });
async function route({ files } = {}) {
  if (sidebarDrop?.href === location.hash) files = sidebarDrop.files;
  sidebarDrop = null;
  backing = false;
  if (!app.me?.account || !app.side) return undefined;
  let r = parseRoute();
  // A silicon that asks for a silicon, from a notification: over whatever Beetle opens with.
  if (r.name === 'signed-in') { accounts.notWanted(r.want); history.replaceState(history.state, '', '#/'); r = { name: 'start' }; }
  if (r.name === 'request') { wishes.look(r.id); history.replaceState(history.state, '', '#/'); r = { name: 'start' }; }
  // The first time in an organization, the silicons there are for them, over whatever Beetle opens with.
  if (r.name === 'in') { history.replaceState(history.state, '', '#/'); r = { name: 'start' }; welcomeIn(true); }
  // Who is new says first how they use Beetle; who came by a link to one silicon, once they want one of their own.
  const choose = app.me.start === 'choose' ? !['begin', 'invite', 'join'].includes(r.name) : app.me.start === 'later' && (r.name === 'new' || (r.name === 'hub' && r.section === 'home'));
  if (choose) r = { name: 'begin', page: 'choose', then: r.name === 'new' || r.section === 'home' ? '#/new' : '', replace: '#/start' };
  if (r.name === 'begin' && r.page === 'choose' && app.me.org) r = { name: 'start', replace: '#/' };
  // Where Beetle starts, no chat is open: the list, and on a wide screen its first page beside it.
  if (r.name === 'start') r = { name: narrow() ? 'list' : 'welcome', replace: r.replace };
  // While there is no Home with an account in it, setting it up is the first step of making a silicon.
  if (noHome() && makes() && r.name === 'hub' && r.section === 'home') r = { name: 'new', replace: '#/new' };
  if (!makes() && !can('ask') && r.name === 'new') r = { name: 'welcome' };
  // An organization's pages are for who is in one, and its silicons stand in the place of one's own.
  if (r.name === 'hub' && r.section === 'silicons' && app.me.org) r = { name: 'hub', section: 'org-silicons', at: '', replace: '#/org/silicons' };
  if (r.name === 'hub' && r.section.startsWith('org') && !app.me.org) r = { name: 'hub', section: '', at: '', replace: '#/settings' };
  // Settings with no section named: its list on a narrow screen, the section open last on a wide one.
  if (r.name === 'hub' && ((!r.section && !narrow()) || (r.section === 'home' && !seesHome()))) { const s = hub.lastOne(); r = { name: 'hub', section: s.id, at: '', replace: addressOf(s) }; }
  // A chat with one of the carbon's silicons is that silicon's tab.
  if (r.name === 'chat') { const it = itemByCid(r.id); if (it?.handle) r = { name: 'silicon', handle: it.handle, section: '', replace: it.href }; }
  if (r.replace && location.hash !== r.replace) history.replaceState(history.state, '', r.replace);
  // Settings lies over the window, and so do the pages that fill it. What is under them stays as it is, and is there again
  // when they close.
  measure.screen(screenOf(r));
  if (overWindow(r)) return r.name === 'begin' ? openBegin(r) : openHub(r);
  if (over()) { hub.shut(); begin.shut(); if (!files && backUnder()) return undefined; }
  under = null;
  routedAt = location.hash;
  for (const fn of app.leave.splice(0)) { try { fn(); } catch (e) { console.error(e); } }
  tabhost.leaving();
  const from = app.route?.name === 'home' ? 'home' : currentKey();    // the row the list gives the focus back to
  app.route = r;
  app.token += 1;
  const token = app.token;
  const still = () => token === app.token;
  setPane();
  syncFocus();
  renderSide();
  const box = app.pagesBox;
  try {
    if (r.name === 'chat' || r.name === 'silicon') {
      // The chat shows at once; anything it still needs is read while it opens.
      const there = measure.clock('open_chat');
      let target;
      if (r.name === 'chat') {
        let it = itemByCid(r.id);
        // Opening a chat adds it to the list, except one that waits in Requests: that one is only looked at.
        if (!it && app.fresh) { await app.fresh; if (!still()) return undefined; it = itemByCid(r.id); }
        const asked = it ? null : requestOf(r.id);
        if (!it && !asked) {
          it = await addChat(r.id, still);
          if (!still()) return undefined;
          // The host keeps a chat with one of the carbon's silicons as that silicon's item.
          if (it?.handle) { history.replaceState(history.state, '', it.href); return route({ files }); }
        }
        target = { chat: { id: r.id, title: it?.title || asked?.title || '', kind: it?.kind === 'group' ? 'group' : 'direct', pfp: it?.pfp || asked?.with?.pfp || null, request: !!asked || !!it?.request } };
      } else {
        let s = app.silicons.find((x) => x.handle === r.handle);
        if (s) api(`/api/silicons/${enc(r.handle)}`).then((v) => ctx.patch(v)).catch(() => {});
        else { s = await api(`/api/silicons/${enc(r.handle)}`); if (!still()) return undefined; ctx.patch(s); }
        if (s.stage !== 'deployed') {
          showPages();
          if (s.role === 'guest') return sorry(`${s.displayName} isn’t ready yet`);
          return resumeSilicon(ctx, box, s);
        }
        target = s;
      }
      if (!history.state?.[BEEN]) history.replaceState({ ...history.state, [BEEN]: true }, '');
      showTabs();
      const opened = tabhost.openTab(shell, app.tabsBox, target, still);
      jumpNow(currentKey());                                // a message picked in a search is gone to once the chat shows
      const tab = await opened;
      if (still()) requestAnimationFrame(there);
      if (files && still()) await tab.attach(files);
      return undefined;
    }
    showPages();
    if (r.name === 'list' || r.name === 'welcome') {
      if (r.name === 'welcome') welcomePage(box); else { document.title = 'Beetle'; box.replaceChildren(); }
      // Back from a chat or a page: the focus goes to its row in the list, where the arrows go on and Enter opens, and never
      // stays in the chat now out of sight (a keyboard would type into it).
      const at = document.activeElement;
      if (closing || !app.side.contains(at)) {
        const row = (from && app.side.querySelector(`[data-key="${CSS.escape(from)}"]`)) || (closing && app.list.querySelector('.chat-row'));
        if (row) { row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'nearest' }); } else if (at && app.main.contains(at)) at.blur();
      }
      closing = false;
      return undefined;
    }
    if (r.name === 'new') return !makes() ? askPage(ctx, box) : noHome() ? await homeFirst(box, still) : newSilicon(ctx, box);
    if (r.name === 'invite') return await social.invitePage(ctx, box, r.token);
    if (r.name === 'join') return await group.joinPage(ctx, box, r.token);
    if (r.name === 'group') return await group.groupPage(groupDoes, box, r.id);
  } catch (e) {
    if (!still()) return undefined;
    r.off = true;                                           // nothing of it is on screen
    for (const fn of app.leave.splice(0)) { try { fn(); } catch (err) { console.error(err); } }   // nor running: what it started stops
    syncFocus();
    if (r.handle) tabhost.close(`s:${r.handle}`); else if (r.id) tabhost.close(`c:${r.id}`);
    const away = r.handle && e.code === 'no_right';           // it is there, for others in their organization
    if ((e.status === 404 || away) && r.handle) {
      await loadSilicons().catch(() => {});
      if (!still()) return undefined;
      loadRail();
    }
    if (away) return sorry('This silicon isn’t available to you', 'If you need it, ask an owner or admin.');
    sorry(e.status === 404 ? (r.name === 'chat' ? 'That chat isn’t here' : 'That silicon isn’t here') : 'Couldn’t open that', e.hint ? `${e.message} ${e.hint}` : e.message);
  }
  return undefined;
}

// ---------- Settings, over the window ----------
// hub.js draws it; the address opens, changes and closes it. What it was opened over keeps running under it: the
// chat on screen isn't drawn again, and a silicon half made is still there. Within it a wide window's history has
// one entry, so Back closes it; a narrow one goes back section by section.
const hub = makeHub({ root, ctx, narrow, close: closeHub, replace: hubGo });
let under = null;                                          // { hash, route, title, from }: what it lies over, and the button of the list that opened it
let routedAt = '';                                         // the address of what is under it
const overWindow = (r) => r.name === 'hub' || r.name === 'settings' || r.name === 'begin';
const over = () => hub.on || begin.on;
// The pages that fill the window (start.js), each an entry of its own: Back goes from one to the one before it.
const begin = makeBegin({ root, ctx, close: closeHub, go: hubGo });
function hubGo(hash) {
  const r = parseRoute(hash);
  if (!overWindow(r)) { if (location.hash === hash) return route(); if (over() && under?.hash === hash) return closeHub(); location.hash = hash; return undefined; }
  if (location.hash !== hash) {
    const depth = over() ? history.state?.hub || 0 : 0;
    if (narrow() || !hub.on || r.name === 'begin') history.pushState({ hub: depth + 1 }, '', hash); else history.replaceState(history.state, '', hash);
  }
  return route();
}
function closeHub() {
  const depth = history.state?.hub;
  if (depth && !under) { history.replaceState(null, '', '#/'); route(); return; }      // loaded again at this address: the chat it lay over stays closed
  if (depth) history.go(-depth); else location.hash = under?.hash || '#/';
}
function keepUnder() {
  if (over() || !app.route || app.route.off) return;
  under = { hash: routedAt, route: app.route, title: document.title, from: app.side?.contains(document.activeElement) ? document.activeElement.dataset.key : null };
  if (!history.state?.hub) history.replaceState({ ...history.state, hub: 1 }, '');   // a link came here: one step back is what was there
}
function openBegin(r) {
  keepUnder();
  tabhost.leaving();
  hub.shut();
  begin.show(r, { closable: app.me.start !== 'choose' });
  app.route = r;
  syncFocus();
  renderSide();
}
async function openHub(r) {
  keepUnder();
  tabhost.leaving();
  begin.shut();
  const there = hub.on ? null : measure.clock('open_settings');
  const on = hub.show(r);
  if (there) requestAnimationFrame(there);
  app.route = r;
  syncFocus();
  renderSide();
  if (r.name !== 'settings') return undefined;
  try { return await siliconSettings(r, on); } catch (e) {
    if (!on.still()) return undefined;
    if (e.status === 404) { await loadSilicons().catch(() => {}); loadRail(); if (!on.still()) return undefined; }
    return on.sorry(e.status === 404 ? 'That silicon isn’t here' : 'Couldn’t open that', e.hint ? `${e.message} ${e.hint}` : e.message);
  }
}
// The chat or page it lay over is on screen again, as it was left. False when it went away meanwhile.
function backUnder() {
  const was = under;
  if (!was || was.hash !== location.hash) return false;
  const { route: r } = was;
  const key = r.name === 'silicon' ? `s:${r.handle}` : r.name === 'chat' ? `c:${r.id}` : null;
  if (key && !tabhost.has(key)) return false;
  under = null;
  app.route = r;
  document.title = was.title;
  setPane();
  syncFocus();
  renderSide();
  if (!narrow()) backTo(was.from || 'settings');
  return true;
}
// A silicon's own settings, in Settings.
async function siliconSettings(r, { box, ctx: own, still }) {
  // Settings of a silicon already known to be deployed and the carbon's own are drawn at once,
  // so on a phone their own way back is there from the first frame, not the shell's '‹ Chats'
  // for as long as the read takes. Drawn again if the read finds it changed, a draft or not theirs.
  // Until the read answers, only the way back and the sections can be used (and the page scrolled):
  // a change made in an older copy would save its other fields over what was changed elsewhere.
  const known = app.silicons.find((x) => x.handle === r.handle);
  let early = known?.stage === 'deployed' && known.role !== 'guest' ? known : null;
  const drawn = early && shownOf(early);
  const read = api(`/api/silicons/${enc(r.handle)}`).catch((e) => { if (!known || e.status === 404 || e.status === 403) throw e; return known; });
  read.catch(() => {});                                 // a refusal is answered below, once the early page is drawn
  const usable = (on) => { for (const n of box.querySelectorAll(':scope > .settings > .settings-body > *')) n.inert = !on; };
  if (early) { try { await settingsPage(own, box, { ...early }, r.section); usable(false); } catch (e) { console.error(e); early = null; } }
  const s = await read;
  if (!still()) return undefined;
  if (early && (s === known || shownOf(s) === drawn)) { usable(true); return undefined; }   // on screen as the read found it
  ctx.patch(s);
  if (s.role === 'guest') return go(`#/s/${s.handle}`);
  if (s.org && !s.can?.manage) { go(`#/s/${s.handle}`); if (r.section === 'who' && s.can?.guests) share(s, { guests: true }); return undefined; }
  if (s.stage !== 'deployed') return go(`#/s/${s.handle}`);
  return settingsPage(own, box, s, r.section);
}

// ---------- start ----------
// Unreachable at the start (offline, or the host restarting): tried again by itself, and as soon
// as the connection is back.
let unreachable = false;
let retryTimer = 0;
let boots = 0;
// `known`: what this browser remembers of the account, when the page goes over to it and doesn't have to ask who it is.
async function boot(known = null) {
  const run = ++boots;
  waitsFor = null;
  steps?.shut();
  steps = null;
  unreachable = false;
  clearTimeout(retryTimer);
  for (const fn of app.leave.splice(0)) { try { fn(); } catch { /* leaving anyway */ } }
  tabhost.closeAll();
  hub.shut();
  begin.shut();
  under = null;
  tabhost.onlyFor([whose.account(), ...accounts.ready().map((a) => a.account.id)]);         // the new stream says what is ringing for each
  closeFeed();
  app.side = null;
  feedSeen = false;
  const note = takeNote();
  if (note) toast(note);
  const asked = api('/api/me');
  let me = known?.me?.account?.id === whose.account() ? known.me : null;
  if (me) asked.then((m) => { if (run === boots) tookMe(m); }, (e) => { if (run === boots && e.status === 401) ended(); });
  else {
    const name = accounts.here();
    if (whose.turn() && name) { delete root.dataset.pane; root.replaceChildren(h('div', { class: 'signin' }, spinner(`Opening ${accounts.spaceName(name.space)}…`))); }
    try { me = await asked; } catch (e) {
      if (run !== boots) return undefined;
      if (e.code === 'account_not_here') return notHere();
      unreachable = true;
      retryTimer = setTimeout(boot, 15000);
      delete root.dataset.pane;
      root.replaceChildren(h('div', { class: 'signin' }, h('div', { class: 'signin-card' }, logo('big'), h('h1', {}, 'Beetle can’t be reached'), h('p', { class: 'signin-lead' }, e.message), h('button', { class: 'btn lg', type: 'button', onclick: () => boot() }, 'Try again'))));
      return undefined;
    }
    if (run !== boots) return undefined;
  }
  app.me = me;
  if (!me.account) {
    accounts.forget();
    notice.of('');
    const err = new URLSearchParams(location.search).get('signin_error');
    if (err) history.replaceState(null, '', location.pathname + location.hash);
    renderSignin(err || '');
    return undefined;
  }
  if (me.org?.state === 'blocked') {
    whose.be(me.account.id);
    await accounts.load().catch(() => {});
    if (run !== boots) return undefined;
    const row = accounts.last().accounts.find((a) => a.account.id === me.account.id);
    if (row?.state !== 'ok') { blockedPage(row || { account: me.account, space: me.space }); return undefined; }
  }
  whose.be(me.account.id);
  prefs.of(me.account.id, !me.org);
  notice.of(me.account.id, accounts.ready().map((a) => a.account.id));
  nameAddress();
  if (!me.host.dev) accounts.load().catch(() => {});
  if (me.trust?.must) { waits(); return undefined; }
  tabhost.resumeDrafts(me.account.id, updateDraftRow);
  // What this browser last saw is shown straight away; what the host says now follows.
  const snap = loadSnap();
  if (!snap) { delete root.dataset.pane; root.replaceChildren(h('div', { class: 'signin' }, spinner(me.org ? `Opening ${me.org.name}…` : 'Opening Beetle…'))); }
  const homeRead = loadHome();
  const wasNoHome = noHome();
  celebrate.know(me.account);
  const fresh = Promise.all([loadSilicons().catch(oops), loadRail()]);
  app.fresh = fresh.finally(() => { app.fresh = null; });
  if (!snap) await fresh;
  if (run !== boots) return undefined;
  renderShell();
  dock.start({ root, escape: () => escape(), items: () => app.rail.items, picOf, go, renamed: (key, link) => tabhost.deliver(key, { type: 'card.again', link }), me: () => app.me?.account, resizeSide: () => app.resizeSide() });
  counting();
  trustCard.read();
  blocks.load().catch(() => {});
  openFeed();
  fresh.then(() => { if (run === boots && app.rail.dm) people.everyone(app.me.account.id).catch(() => {}); });   // who can be mentioned, read before it is asked for
  // What was drawn as if there were a Home with an account in it, or as if there were none, is drawn again once it is known.
  homeRead.then(() => { if (run === boots && app.route?.name === 'new' && noHome() !== wasNoHome) route(); });
  if (me.org && !snap) fresh.then(() => { if (run === boots) welcomeIn(); });
  // The photo may arrive a moment after sign-in.
  if (!me.account.pfp_url) setTimeout(() => { if (run === boots) readMe(); }, 4000);
  // An invite link opened before signing in comes back once signed in.
  const kept = social.takeInvite();
  if (kept && parseRoute().name !== 'invite') { go(`#/invite/${kept}`); return undefined; }
  const join = group.takeJoin();
  if (join && parseRoute().name !== 'join') { go(`#/join/${join}`); return undefined; }
  await route();
  if (snap) {
    await fresh;
    // A start that was a guess from what the browser remembered is made again from what is true now.
    if (run === boots && parseRoute().name === 'start' && app.route?.name === 'welcome') route();
  }
  return undefined;
}
// The account the address names isn't signed in here (any more): the one used last opens, and says so.
async function notHere() {
  const was = whose.account();
  await accounts.load().catch(() => {});
  const next = accounts.ready()[0] && (accounts.last().accounts.find((a) => a.state === 'ok' && a.chosen !== false));
  if (!next) { whose.be(''); history.replaceState(null, '', `/${location.hash}`); return boot(); }
  const hash = location.hash || '#/';
  await switchTo(next.account.id, '#/');
  toast(`${was.replace(/^c:/, '')} isn’t signed in here.`, '', { action: { label: 'Sign in', run: () => accounts.signInAs(was, { back: hash }) } });
  return undefined;
}

window.addEventListener('hashchange', route);
window.addEventListener('beetle:signed-out', () => { ended(); });
// Cmd/Ctrl+K finds a chat (in Settings, a setting); Cmd/Ctrl+comma opens Settings, where the browser lets it.
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || !app.search) return;
  const key = String(e.key || '').toLowerCase();
  if (key === 'k') { e.preventDefault(); if (hub.on) hub.search(); else findChat(); }
  if (key === ',' && !hub.on && !document.querySelector('.modal-back:not(.closing), .call:not(.mini)')) { e.preventDefault(); go('#/settings'); }
});
// ---------- Esc ----------
// Each press closes one thing, the topmost. What lies over the window sees to itself: a menu, a dialog, a call (which only gets
// small), Settings. Then, in this order: a document over the chat, the search, what is half done in the chat (its frame knows what,
// and answers), what is open beside it, and last the chat itself: then the list has the focus, on that chat. What was typed stays
// as its draft. With no chat open it does nothing.
let closing = false;                                       // a chat is being closed by Esc: the list takes the focus
let askedTab = 0;
function escape(asked = false) {
  clearTimeout(askedTab);
  askedTab = 0;
  if (!app.side || topLayer() || over()) return;
  const open = document.querySelector('.menu');
  if (open) { open.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return; }
  if (dock.covers() && dock.escape()) return;
  const r = app.route;
  const chat = ['chat', 'silicon'].includes(r?.name);
  if (!narrow() && app.searchToggle.hidden) { toggleSearch(false); return; }
  if (!asked && chat && tabhost.escape()) { askedTab = setTimeout(() => escape(true), 400); return; }      // a frame that says nothing has nothing open
  if (dock.escape()) return;
  if (r?.name === 'group') { closing = false; go(`#/c/${enc(r.id)}`); return; }
  if (!chat) return;
  closing = true;
  goList();
}
// The chat's own word: it closed something (`did`), or there was nothing.
function tabEscaped(did) { clearTimeout(askedTab); askedTab = 0; if (!did) escape(true); }
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || e.repeat || e.isComposing || e.keyCode === 229 || document.fullscreenElement) return;
  if (e.target.closest?.('.menu, .count-place, .modal-back')) return;
  escape();
});
// Safari on iPhone shows a press (:active) only where a touch listener exists.
document.addEventListener('touchstart', () => {}, { passive: true });
// A press in the sidebar holds its drawing until it is let go, wherever that happens.
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, released, true);
// Whether the chat on screen is being looked at.
document.addEventListener('visibilitychange', () => postFocus());
window.addEventListener('focus', () => postFocus());
window.addEventListener('blur', () => { released(); setTimeout(postFocus, 0); });   // focus moving into the chat's frame blurs this window too
setInterval(() => postFocus(), 1000);
// Back online: what waits for a retry goes now.
window.addEventListener('online', () => {
  if (unreachable) { boot(); return; }
  if (app.side && !feed) reopenFeed();
  for (const [handle, s] of streams) if (s.timer) { clearTimeout(s.timer); connect(handle, s); }
});
// Crossing the narrow width: the panes, and the chats' way back, follow. Where Beetle starts
// differs (the list on a narrow screen, its first page beside it on a wide one), so a start is made again.
function onLayout() {
  document.documentElement.classList.toggle('narrow', narrow());
  if (!app.side) return;
  tabhost.layout({ narrow: narrow() });
  if (parseRoute().name === 'start' || over()) route();
  else { setPane(); scheduleSide(); }
}
if (mq.addEventListener) mq.addEventListener('change', onLayout); else mq.addListener(onLayout);
if (titleTag) new MutationObserver(paintTitle).observe(titleTag, { childList: true, characterData: true, subtree: true });
// The feed says what changes in the list, and which silicons are in it. A read of the list that failed is made
// again on the next beat; without the feed the silicons are asked for on each one, and the list on every other.
let beat = 0;
let siliconsOld = false;                                 // the list has one this page knows nothing of, and asking failed
const handlesOf = (list) => list.map((s) => s.handle).sort().join(' ');
setInterval(async () => {
  if (!app.me?.account || !app.side || document.hidden) return;
  beat += 1;
  if (feed && !railFailed && !siliconsOld) return;
  try {
    const items = (await api('/api/silicons')).items;
    if (handlesOf(items) !== handlesOf(app.silicons)) { app.silicons = items; saveSnap(); loadRail(); } else for (const s of items) noteStatus(s.handle, s.status);
    siliconsOld = false;
    const again = railFailed && (Date.now() - railFailing < 60000 || beat % 4 === 0);
    if (again || (!feed && beat % 2 === 0)) await loadRail();
  } catch { /* the next round will do */ }
}, 15000);

// Independent of the rail and its network requests. Home itself owns its checks while on screen.
function checkHome() {
  if (seesHome() && app.side && app.route?.name !== 'home' && app.route?.section !== 'home' && !document.hidden) loadHome();
}
setInterval(checkHome, 300000);                          // the feed says when it changed (`home`)
document.addEventListener('visibilitychange', checkHome);
window.addEventListener('online', checkHome);

openedAnew();
boot();
