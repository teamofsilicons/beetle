// The Beetle shell: sign-in, the list of chats, and the pages. A chat lives in a sandboxed frame
// (tabhost.js); everything around it is here.
//
// Pins come first, then conversations by last message, then empty chats.
// The list shows what this host last knew at once (kept in the browser),
// then what the host says now, then whatever the live feed brings. A refresh that fails never
// empties it. On a narrow screen Beetle is one pane at a time, like messages on a phone: the list,
// or a chat or a page with a way back to the list.
import { api, h, icon, avatar, groupAvatar, toast, oops, modal, confirmBox, spinner, setApprover, onBuild, when, menu, debounce, hoverTip, dropTip } from './ui.js';
import * as tabhost from './tabhost.js';
import * as social from './social.js';
import * as homeMod from './home.js';
import * as notify from './notify.js';
import * as here from './here.js';
import * as phone from './phone.js';
import * as devices from './devices.js';
import * as fresh from './fresh.js';
import * as oncall from './oncall.js';
import { notice } from './call-notice.js';
import * as people from './people.js';
import { sharedDialog, searchDialog, pinsDialog, plainLine, marked } from './chat-finds.js';
import { newSilicon, resumeSilicon } from './create.js';
import { settingsPage } from './settings.js';
import { defaultDnaPage } from './default-dna.js';
import * as group from './group.js';        // a group's own page, and the page its link opens
import './glide.js';                         // the sliding hover of every list here (the chats, menus, pickers)
import * as dock from './dock.js';           // the side window: what is opened inside Beetle, beside the chat
import { forgetOpened } from './open/forget.js';

const { homePage, usageRings, usageTip, usageWords } = homeMod;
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
const mine = () => app.silicons.filter((s) => s.role !== 'guest');
const firstName = (name) => String(name || '').split(/\s+/)[0];

// One pane at a time on a narrow screen. The class on <html> is what the styles go by; tabs are
// told too, so a chat's frame can show its own way back.
const mq = matchMedia('(max-width: 760px)');
const narrow = () => mq.matches;
document.documentElement.classList.toggle('narrow', narrow());

// ---------- what this browser remembers, so Beetle opens with the list already there ----------
const snapKey = () => `beetle:snap:${app.me.account.id}`;
let signingOut = false;                     // the page is about to start over: nothing more is kept
function loadSnap() {
  try {
    const d = JSON.parse(localStorage.getItem(snapKey()) || 'null');
    if (d?.v !== 1) return false;
    app.rail = { ...app.rail, ...d.rail };
    app.silicons = d.silicons || [];
    app.home = d.home || null;
    return true;
  } catch { return false; }
}
const saveSnap = debounce(() => {
  if (signingOut || !app.me?.account) return;
  try { localStorage.setItem(snapKey(), JSON.stringify({ v: 1, rail: app.rail, silicons: app.silicons, home: app.home })); } catch { /* full, or private mode */ }
}, 600);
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
function openFeed() {
  clearTimeout(feedTimer);
  feed?.close();
  const es = new EventSource(`/api/feed?tab=${enc(tabId)}&says=1`);
  feed = es;
  es.onopen = () => { feedFails = 0; };
  es.onmessage = (m) => { let ev; try { ev = JSON.parse(m.data); } catch { return; } onFeed(ev); };
  es.onerror = () => {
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
here.start((what) => (feed ? api(`/api/feed/${enc(tabId)}/here`, { method: 'POST', body: what }) : null));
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
  switch (ev.type) {
    case 'attention': notify.setHow(ev); break;
    case 'hello': {
      const heard = here.again();
      if (app.rail.dm !== !!ev.dm) { app.rail.dm = !!ev.dm; scheduleSide(); }
      if (feedSeen) {
        refreshDownload();
        loadRail();
        tabhost.resync();
        // Who is in the open chats, and what they are called, may have changed meanwhile too.
        for (const it of app.rail.items) if (it.key.startsWith('c:') && tabhost.has(it.key)) tellMembers(it.cid);
      } else if (railFailed) loadRail();                   // the read at the start failed: again, now the host answers
      if (!feedSeen) carryQuiet();
      feedSeen = true;
      phone.load();                          // what silicons ask of their phone, waiting or answered meanwhile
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
    case 'status': noteStatus(ev.handle, ev.status); break;
    case 'doing': noteDoing(ev.handle, ev.doing); break;
    case 'doings': noteDoings(ev.doings || {}); break;
    // Calls coming in, from Silicon Ring: a banner for each while it rings. `calls` is the whole
    // set, on every new stream: what rang while the stream was down is settled by it.
    case 'calls': tabhost.ringsNow(ev.ringing || []); tabhost.offersNow(ev.offers || [], app.me.account.id); oncall.tell(ev.on); oncall.goOn(ev.open); break;
    case 'call.open': oncall.goOn(ev.open); break;
    case 'call.on': oncall.tell(ev.on); break;
    case 'call.ring': tabhost.ringIn(ev.call); tellOfCall(ev.call); break;
    case 'call.gone': tabhost.ringGone(ev.ringid); notify.clear(`ring:${ev.ringid}`); break;
    case 'call.moved': tabhost.callMoved(ev.ringid, ev.device, ev.client); break;
    // A call they are on, sent to this device (`here`) or to another.
    case 'call.offer':
      tabhost.offerIn(ev.offer, ev.here, app.me.account.id);
      if (ev.here) notify.show(`offer:${ev.offer.ringid}`, { id: ev.offer.ringid, title: 'Take your call here?', body: ev.offer.with?.name || '', sticky: true, call: true });
      break;
    case 'call.offer.gone': tabhost.offerGone(ev.ringid, ev.reason); notify.clear(`offer:${ev.ringid}`); break;
    // Something about their phone changed: a silicon asks to use it, or they answered on the phone.
    case 'phone': phone.load(); break;
    case 'computer': devices.changed(); break;             // what silicons do on their computers
    case 'app': refreshDownload(); break;
    default: break;
  }
}

// ---------- the chat on screen ----------
// The host marks a conversation read while a page has it on screen, and says who is typing in it.
// On screen means this page's route shows it, the page is visible, and its window is the one in use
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
  focusNext = !document.hidden && document.hasFocus() ? app.focus : null;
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
  const n = app.side ? app.rail.items.reduce((sum, it) => sum + ((looking && it.cid === looking) || it.muted ? 0 : Math.max(0, Number(it.unread) || 0)), 0) : 0;   // a muted chat does not count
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
  if (currentKey() === next.key && here.looking()) return;                                          // they are looking at it
  if (app.rail.dm && !next.unread) return;                 // read already (on another device), or an old one only now heard of
  const group = next.kind === 'group' && last.from?.name;
  notify.show(next.key, {
    id: last.at, title: next.title, body: `${group ? `${last.from.name}: ` : ''}${last.text || 'New message'}`,
    icon: /^https:/.test(next.pfp || '') ? next.pfp : null, onOpen: () => go(next.href),
  });
}
function tellOfCall(c) {
  if (!c?.ringid) return;
  const name = c.from?.name || c.from?.id || 'Someone';
  notify.show(`ring:${c.ringid}`, { id: c.ringid, title: `${name} is ${c.video ? 'video calling' : 'calling'}${c.group ? ' the group' : ''}`, body: 'Open Beetle to answer.', icon: /^https:/.test(c.from?.pfp || '') ? c.from.pfp : null, sticky: true, call: true });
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
let vacated = false;                        // what was on screen went away, and nothing was picked since
function dropItem(key) {
  if (!key) return;
  const here = currentKey() === key;
  if (app.rail.items.some((x) => x.key === key)) social.forgetRecent?.();   // New chat may suggest it now
  app.rail.items = app.rail.items.filter((x) => x.key !== key);
  touch(key, true);
  tabhost.close(key);
  scheduleSide();
  saveSnap();
  // The chat on screen went away: the list, or where Beetle starts, takes its place, never a blank
  // pane (and never a chat with unread messages: see startRoute). Its entry in the history goes too,
  // so Back does not bring it back. One opened from the list on a narrow screen is left the way Back
  // leaves it, so the list is not in the history twice; the list shows at once, and a second word of
  // the same removal (the feed's) goes back no further.
  if (here && !backing) {
    vacated = true;
    if (history.state?.fromList) { backing = true; root.dataset.pane = 'list'; history.back(); } else { history.replaceState(null, '', '#/'); route(); }
  }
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
  if (!member()) { app.home = null; return; }
  const who = app.me.account.id;
  const accept = (v) => {
    if (app.me?.account?.id !== who || v.carbon !== who || (app.home?.checkedAt && app.home.checkedAt > v.checkedAt)) return;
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
  app.side.querySelector('.brand span').hidden = open;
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
    if (localStorage.getItem('beetle:last') === `#/s/${handle}`) localStorage.removeItem('beetle:last');
    dropItem(`s:${handle}`);
  },
  homeChanged(view) { app.home = view; app.homeFailed = false; scheduleSide(); saveSnap(); },
  share: (s) => social.shareDialog(ctx, s),
  signIn: () => { location.href = '/auth/start'; },
};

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

// What a chat's frame gets to use.
const shell = {
  get me() { return app.me; },
  get home() { return app.home; },
  events,
  go,
  patch: (view) => ctx.patch(view),
  share: (s) => social.shareDialog(ctx, s),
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
  if (!asking().length) app.kinds.delete('requests');       // the last one: back to the chats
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
    vacated = true;                                         // no unread chat opens in its place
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
oncall.start({ here: tabhost.onCall, asked: tabhost.isAsked, move: (c) => tabhost.moveHere(c, app.me.account.id), at: () => app.focus, join: (c) => tabhost.joinHere(c), changed: scheduleSide });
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
  social.keepInvite();
  social.inviteTeaser().then((node) => { if (node) teaser.replaceChildren(node); }).catch(() => {});
  group.keepJoin();
  group.joinTeaser().then((node) => { if (node) teaser.replaceChildren(node); }).catch(() => {});

  function signIn() {
    if (!app.me.host?.interface) {
      message.textContent = 'Silicon Accounts isn’t set up on this host yet.';
      return;
    }
    location.href = '/auth/start';
  }

  delete root.dataset.pane;
  const art = h('canvas', { class: 'signin-art', 'aria-hidden': 'true' });
  const stage = h('div', { class: 'signin-stage' }, art,
    h('div', { class: 'signin-content' },
      h('h1', {}, 'Beetle'),
      teaser,
      h('button', { class: 'btn primary lg signin-continue', type: 'button', onclick: signIn },
        'Continue with Silicon Accounts', icon('arrow-right')),
      message, h('a', { class: 'signin-about', href: '/about' }, 'What is Beetle?')));
  root.replaceChildren(h('main', { class: 'signin-hero' }, stage));

  // The beetle of the front page (web/site). Signing in never waits for it, or needs it.
  import('./site/scenes.js').then(({ carrier, holding }) => carrier(art, holding())).then((press) => {
    if (stage.isConnected) app.leave.push(() => press.end()); else press.end();
  }).catch(() => art.remove());
}

// Signing out, or being signed out, starts the page over: nothing of the account stays in it,
// and its list is not kept in this browser.
async function signOut() {
  if (!await confirmBox({ title: 'Sign out of Beetle?', text: 'Signing out deletes unsynced drafts and unsent messages from this browser. Synced drafts stay in your account.', action: 'Sign out', danger: true })) return;
  try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch (e) { oops(e); return; }
  // Drafts and messages not sent go too, as the list does. Being signed out (a session that ran out)
  // keeps them: the carbon did not choose to leave, and gets them back on signing in again.
  await Promise.all([tabhost.forgetKept(app.me.account.id), forgetOpened()]);
  history.replaceState(null, '', location.pathname + location.search);
  startOver('');
}
function startOver(note) {
  signingOut = true;
  try { localStorage.removeItem(snapKey()); } catch { /* nothing kept */ }
  if (note) { try { sessionStorage.setItem(NOTE, note); } catch { /* the word is lost, not the sign-out */ } }
  // Signing out leads to the front page. Being signed out leads back in, and says why.
  if (note) location.replace('/signin'); else location.reload();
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

function renderShell() {
  document.documentElement.classList.toggle('narrow', narrow());
  tabhost.layout({ narrow: narrow() });
  app.side = h('aside', { class: 'side', onpointerdown: pressed, ondragenter: dragFiles, ondragover: dragFiles, ondragleave: dragFiles, ondrop: dragFiles });
  app.tabsBox = h('div', { class: 'tabs', hidden: true });
  app.pagesBox = h('div', { class: 'pages' });
  // A page's way back to the list on a narrow screen (a chat's frame draws its own).
  const bar = h('div', { class: 'page-bar' }, h('button', { class: 'btn ghost sm page-back', type: 'button', onclick: goList }, icon('caret-left'), 'Chats'));
  app.main = h('main', { class: 'main', 'data-showing': 'pages' }, bar, app.tabsBox, app.pagesBox);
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
  app.searchToggle = h('button', { class: 'btn ghost icon sm', type: 'button', title: 'Search chats', 'aria-label': 'Search chats', 'aria-keyshortcuts': 'Control+k Meta+k', onclick: findChat }, icon('magnifying-glass'));
  const close = h('button', { class: 'btn ghost icon sm', type: 'button', 'aria-label': 'Close search', onclick: () => { toggleSearch(false); app.searchToggle.focus(); } }, icon('x'));
  const field = h('div', { class: 'side-search', hidden: true }, search, close);
  field.addEventListener('focusout', (e) => { if (!search.value && !field.contains(e.relatedTarget)) toggleSearch(false); });
  app.compose = h('button', { class: 'btn ghost icon sm', type: 'button', title: 'New', 'aria-label': 'New', onclick: (e) => composeMenu(e.currentTarget), onpointerenter: warmNew }, icon('plus'));
  app.list = h('nav', { class: 'side-scroll', 'aria-label': 'Chats', onkeydown: listKeys });
  app.below = h('div', { class: 'side-below', hidden: true });
  app.foot = h('div', { class: 'side-foot' });
  const filterPills = h('div', { class: 'side-filter-pills', role: 'toolbar', 'aria-label': 'Chat filters' },
    VISIBLE_FILTERS.map((value) => h('button', {
      class: 'side-filter-pill', type: 'button', 'data-filter': value,
      'aria-pressed': String(value === 'all'), onclick: () => pickFilter(value),
    }, FILTERS[value], value === 'requests' ? h('span', { class: 'side-filter-count', hidden: true }) : null)));
  app.side.append(
    h('div', { class: 'side-top' },
      h('a', { class: 'brand', href: '#/', title: 'Beetle', 'aria-label': 'Beetle' }, logo(), h('span', {}, 'Beetle')),
      app.searchToggle, field,
      app.compose),
    h('div', { class: 'side-filter' }, filterPills),
    app.list, app.below, app.foot, sideGrip());
  root.replaceChildren(app.side, app.main);
  root.dataset.pane = narrow() && parseRoute().name === 'start' ? 'list' : 'main';   // until the first route says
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
  sideOwed = false;
  renderTop();
  renderList();
  renderFoot();
  countUnread();
}

// "New" offers what this carbon can start; with one thing it just starts it, with none it is not there.
function composeItems() {
  return [
    app.rail.dm ? { label: 'New chat', icon: 'chat-circle', run: () => newChat(false) } : null,
    app.rail.dm ? { label: 'New group', icon: 'users-three', run: () => newChat(true) } : null,
    member() ? { label: 'New silicon', icon: 'sparkle', run: () => go('#/new') } : null,
  ].filter(Boolean);
}
function renderTop() {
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
const askSaid = debounce(() => readSaid(), 300);
async function readSaid(more = false) {
  const q = app.filter;
  if (q.length < 2 || !app.rail.dm) return;
  const turn = more ? saidFind.turn : ++saidFind.turn;
  let got = null;
  let problem = '';
  try { got = await api(`/api/search?q=${enc(q)}${more && saidFind.older ? `&before=${enc(saidFind.older)}` : ''}`); } catch (e) { problem = e.message; }
  if (turn !== saidFind.turn || q !== app.filter) return;
  Object.assign(saidFind, { q, items: got ? [...(more ? saidFind.items : []), ...(got.items || [])] : more ? saidFind.items : [], older: got ? got.older || null : saidFind.older, done: true, problem });
  renderList();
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
  app.side?.querySelectorAll('.side-filter-pill').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.filter === 'all' ? all : kinds.has(b.dataset.filter)));
    const n = b.querySelector('.side-filter-count');
    if (n) { n.hidden = !waiting.length; n.textContent = waiting.length > 99 ? '99+' : String(waiting.length); }
  });
  const fits = (it, kind) => inKinds(kind) && (!kinds.has('unread') || it.unread > 0);
  const match = (it) => !requests && fits(it, it.kind) && (!q || `${it.title} ${it.id || ''}`.toLowerCase().includes(q));
  const kids = [];
  if (requests || (all && q)) for (const r of waiting) { if (fits(r, r.with?.kind) && (!q || `${r.title || ''} ${r.with?.id || ''}`.toLowerCase().includes(q))) kids.push(requestRow(r, cur)); }
  if (all) {
    if (!q && waiting.length) kids.push(invitesRow(waiting, true));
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
      else if (saidFind.older && said.length) kids.push(h('button', { class: 'side-more', type: 'button', 'data-key': 'said-more', onclick: (e) => { e.currentTarget.disabled = true; readSaid(true); } }, icon('caret-down'), 'Earlier messages'));
    }
    if (!kids.length && dmAnswered() && saidFind.done) kids.push(h('div', { class: 'side-none' }, 'No matches'));
  } else if (rail.dm && kinds.size === 1 && KINDS.some((k) => kinds.has(k))) {
    const [kind] = kinds;
    kids.push(h('button', { class: 'side-more', type: 'button', 'data-key': 'browse', onclick: () => addTo(kind), onpointerenter: (e) => warmAdd(e, kind) },
      icon('plus'), 'Browse on Silicon DM'));
  } else if (!kids.length) {
    kids.push(h('div', { class: 'side-none' }, all ? 'No chats yet' : requests ? 'No requests' : kinds.has('unread') ? 'Nothing unread' : 'No chats here'));
  }
  draw(app.list, kids);
  // Unread on Silicon DM, in chats that are not in Beetle: one quiet line under the list, always in
  // sight at its bottom however long the list is. Not while searching: the search finds those chats.
  const elsewhere = !q && all && app.rail.dm && app.rail.elsewhere > 0;
  if (elsewhere || !app.below.hidden) draw(app.below, elsewhere ? [elsewhereRow()] : []);
  app.below.hidden = !elsewhere;
}

async function addTo(kind) {
  if (!app.rail.dm) { if (kind === 'silicon' && member()) go('#/new'); return; }    // drawn just before Silicon DM went
  const make = kind === 'silicon' ? (member() ? 'New silicon' : null) : kind === 'group' ? 'New group' : null;
  const r = await fromSide(() => social.addDialog(ctx, kind, { listed: () => app.rail.items, make, theirs: member() }));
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
  if (kind === 'silicon' && member()) social.warmTheirs?.();
}
// Unread messages in Silicon DM chats that are not in Beetle: one quiet line at the bottom of the
// list, which opens the way to add them.
function elsewhereRow() {
  return h('button', { class: 'side-more elsewhere', type: 'button', 'data-key': 'elsewhere', title: 'Chats not in Beetle yet', onclick: () => newChat(false), onpointerenter: warmNew },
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
  return h('button', { class: 'chat-row invites', type: 'button', 'data-key': name, onclick: () => (request ? pickFilter('requests') : openInvitations(items)) },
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
  return h('span', { class: 'chat-last' }, draft ? h('strong', { class: 'draft-label' }, 'Draft') : null, draft || lastLine(it));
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
  const out = [{ label: it.pin ? 'Unpin' : 'Pin to top', icon: it.pin ? 'push-pin-slash' : 'push-pin', run: () => pin(it, !it.pin) }];
  if (it.pin) {
    const pins = app.rail.items.filter((i) => i.pin);
    const at = pins.findIndex((i) => i.key === it.key);
    if (at > 0) out.push({ label: 'Move up', icon: 'arrow-up', run: () => pin(it, true, pins[at - 1]) });
    if (pins[at + 1]) out.push({ label: 'Move down', icon: 'arrow-down', run: () => pin(it, true, pins[at + 1]) });
  }
  const s = it.handle && app.silicons.find((x) => x.handle === it.handle);
  if (s && s.role !== 'guest' && s.stage === 'deployed') {
    out.push({ label: 'Settings', icon: 'gear', run: () => go(`#/s/${s.handle}/settings`) });
    out.push({ label: 'Share', icon: 'user-plus', opens: true, run: () => fromSide(() => social.shareDialog(ctx, s)) });
  }
  if (!isDraft(it)) out.push(it.muted ? { label: 'Unmute', icon: 'bell', run: () => setMuted(it.key, false) } : { label: 'Mute', icon: 'bell-slash', run: () => setMuted(it.key, true) });
  if (it.key.startsWith('c:')) {
    out.push({ label: it.kind === 'group' ? 'Group info' : 'Chat info', icon: 'info', opens: true, run: () => openChatInfo({ id: it.cid, kind: it.kind === 'group' ? 'group' : 'direct', title: it.title, pfp: it.pfp }) });
  }
  out.push('sep', { label: 'Hide from Beetle', icon: 'eye-slash', run: () => removeFromList(it) });
  return out;
}

const appleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const androidMobile = /Android/i.test(navigator.userAgent);
// The computer this is, where Beetle has an app for it.
const desktop = !appleMobile && !androidMobile && (/Macintosh/.test(navigator.userAgent) ? { id: 'macos', name: 'Mac' } : /Windows NT/.test(navigator.userAgent) ? { id: 'windows', name: 'Windows' } : null);
function appUpdate() {
  const here = desktop && app.me.download?.[`${desktop.id}Update`];
  if (here) return { label: `Update ${desktop.name} app`, version: here, url: app.me.download[desktop.id]?.url };
  const android = !appleMobile && app.me.download?.androidUpdate;
  const ios = !androidMobile && app.me.download?.iosUpdate;
  if (ios && android) return { label: 'Update mobile apps', help: 'Scan with each phone to get its latest version of Beetle.' };
  if (ios) return { label: 'Update iOS app', version: ios, help: 'Scan with your iPhone or iPad, then tap Update.' };
  if (android) return { label: 'Update Android app', version: android, help: 'Scan with your Android phone, then open the downloaded APK to update Beetle.' };
  return null;
}

async function refreshDownload() {
  const me = await api('/api/me').catch(() => null);
  if (me?.account && me.account.id === app.me?.account?.id && app.side) {
    app.me.download = me.download;
    renderFoot();
  }
}

// Drawn again only when something in it changed, so an open account menu keeps the button it
// gives the focus back to.
let footSig = '';
function renderFoot() {
  const me = app.me.account;
  const sig = JSON.stringify([me, member(), app.route?.name === 'home', app.home, app.homeFailed, app.me.download]);
  if (sig === footSig && app.foot.firstChild) return;
  footSig = sig;
  const name = me.display_name || me.id;
  const download = app.me.download;
  const update = appUpdate();
  draw(app.foot, [
    member() ? homeRow() : null,
    download && (!download.installed || update) ? h('button', { class: 'foot-row', type: 'button', 'data-key': 'download', onclick: downloadDialog },
      icon('download-simple'), h('span', { class: 'grow' }, update?.label || 'Download App'),
      update?.version ? h('span', { class: 'badge info' }, update.version) : null) : null,
    h('button', { class: 'foot-row', type: 'button', 'data-key': 'account', title: me.id, 'aria-label': `${name}, account`, 'aria-haspopup': 'menu', onclick: (e) => accountMenu(e.currentTarget) },
      avatar({ id: me.id, uuid: me.uuid, displayName: name, pfp: me.pfp_url }, 'sm'),
      h('span', { class: 'grow' }, name),
      icon('dots-three', 'tail')),
  ]);
}

// Home, at the foot of the list: the AI accounts your silicons think with, each as its company's
// logo inside rings of what is left of its limits (the shorter limit inside, the longer outside).
// Resting the mouse on one says which account it is and what the rings mean. The whole row goes
// to Home. Up to three: with more, the three nearest a limit.
function homeRow() {
  const home = app.home;
  const accounts = home?.connected || [];
  const warn = app.homeFailed || (!!home && (!home.ready || home.live === false));
  const signedOut = warn && home?.providers?.some((p) => p.accounts?.length);
  const least = (a) => homeMod.tightest?.(a)?.left ?? 101;
  const shown = accounts.length > 3 ? [...accounts].sort((a, b) => least(a) - least(b)).slice(0, 3).sort((a, b) => accounts.indexOf(a) - accounts.indexOf(b)) : accounts;
  dropTip();
  const label = warn ? null : ['Home', ...shown.map(usageWords)].join('. ');
  return h('button', { class: `foot-row${warn ? ' warn' : ''}`, type: 'button', 'data-key': 'home', 'aria-label': label, 'aria-current': app.route?.name === 'home' ? 'true' : null, onclick: () => go('#/home') },
    icon(warn ? 'warning-circle' : 'house-simple'),
    h('span', { class: 'grow' }, app.homeFailed ? 'Check Home' : home?.live === false ? 'Home is offline' : warn ? (signedOut ? 'Home is signed out' : 'Set up your Home') : 'Home'),
    !app.homeFailed && (!home || home.refreshing) ? h('span', { class: 'spin', 'aria-label': 'Checking Home' }) : null,
    !warn && shown.length ? h('span', { class: 'foot-logos' }, shown.map((a) => hoverTip(usageRings(a), () => usageTip(a)))) : null);
}

async function accountMenu(at) {
  const me = app.me.account;
  const dev = app.me.host.dev;
  // Their phone stays quiet while they are at a computer (server/attention.js). Offered once more while the
  // browser could say when they are and was not asked: without that Beetle only knows of this page.
  const quiet = phone.installed() ? { on: phone.state()?.attention?.phone !== 'always', system: notify.isOn() ? await here.systemState() : 'none' } : null;
  menu(at, [
    app.me.download ? { label: appUpdate()?.label || 'Download App', icon: 'download-simple', run: downloadDialog } : null,
    app.me.download?.installed || phone.installed() ? { label: 'Devices', icon: 'devices', run: () => devices.open() } : null,
    notify.supported() ? (notify.isOn()
      ? { label: 'Turn off notifications', icon: 'bell-slash', run: () => { notify.turnOff(); here.changed(); toast('Notifications are off.'); } }
      : { label: 'Turn on notifications', icon: 'bell', run: notifyOn }) : null,
    quiet ? (quiet.on && quiet.system !== 'ask'
      ? { label: 'Notify my phone too', icon: 'device-mobile', run: () => phoneHears('always', 'Your phone hears of every message at once, wherever you are.') }
      : { label: 'Quiet my phone while I’m here', icon: 'moon', run: quietOn }) : null,
    app.me.owner ? { label: 'Default DNA', icon: 'dna', run: () => go('#/default-dna') } : null,
    dev ? null : { label: 'Silicon Accounts', icon: 'arrow-square-out', run: () => window.open(app.me.host.accountsUrl, '_blank', 'noopener') },
    dev ? null : 'sep',
    dev ? null : { label: 'Sign out', icon: 'sign-out', run: signOut },
  ], { head: h('div', { class: 'menu-head' }, avatar({ id: me.id, uuid: me.uuid, displayName: me.display_name || me.id, pfp: me.pfp_url }, 'lg'),
    h('div', {}, h('b', {}, me.display_name || me.id), h('small', {}, dev ? `${me.id} · dev mode` : me.id))) });
}

// Chosen in this browser before the choice went with the person: "Notify my phone too".
async function carryQuiet() {
  if (localStorage.getItem('beetle.quiet') !== '0') return;
  try { phone.took(await api('/api/phone/attention', { method: 'PUT', body: { phone: 'always' } })); localStorage.removeItem('beetle.quiet'); } catch { /* the next time the page opens */ }
}
async function phoneHears(when, words) {
  try { phone.took(await api('/api/phone/attention', { method: 'PUT', body: { phone: when } })); localStorage.removeItem('beetle.quiet'); toast(words); } catch (e) { oops(e); }
}
async function quietOn() {
  if (notify.isOn() && here.canAskSystem()) await here.askSystem();
  await phoneHears('waits', 'Your phone stays quiet while you’re at a computer. What you haven’t read reaches it when you leave.');
}

async function notifyOn() {
  const got = await notify.turnOn();
  here.changed();
  if (got === 'on') toast('Notifications are on in this browser.');
  else if (got === 'blocked') toast('This browser is blocking notifications from Beetle. Allow them in its site settings.', 'bad');
}

// Beetle's app: a QR code to scan with the phone. It opens one page (/get) that sends an Android
// phone, an iPhone or an iPad each to its own app. On a phone there is nothing to scan: the page itself.
function downloadDialog() {
  const d = app.me.download || {};
  const update = appUpdate();
  const onPhone = appleMobile || androidMobile;
  if (update?.url) { window.location.href = update.url; return; }
  const own = desktop && !update && d[desktop.id]?.url;
  if (onPhone || (!d.qr && !own)) { window.open(d.url || '/get', '_blank', 'noopener'); return; }
  modal({
    title: update?.version ? `Update Beetle to ${update.version}` : update?.label || 'Download App',
    body: h('div', { class: 'download-get' },
      own ? h('a', { class: 'btn primary lg', href: own }, icon('download-simple'), `Download for ${desktop.name}`) : null,
      d.qr ? h('img', { class: 'download-qr', src: d.qr, alt: 'QR code for Beetle’s app', width: 176, height: 176 }) : null,
      d.qr ? h('p', { class: 'lead' }, update?.help || (own ? 'On your phone, scan this with its camera.' : 'Scan this with your phone’s camera.')) : null),
    actions: [{ label: 'Done', kind: own ? '' : 'primary' }],
  });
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
  box.replaceChildren(h('div', { class: 'welcome' }, h('div', { class: 'welcome-in' },
    logo('big'),
    h('h1', {}, `Hello, ${name}`),
    member()
      ? h('div', { class: 'row' },
        h('button', { class: 'btn primary lg', type: 'button', onclick: () => go('#/new') }, icon('sparkle'), mine().length ? 'New silicon' : 'Create your first silicon'),
        app.rail.dm ? h('button', { class: 'btn lg', type: 'button', onclick: () => newChat(false) }, 'New chat') : null)
      : h('div', {}, h('p', {}, guestNote()), app.rail.items.length ? null : h('p', {}, 'A silicon someone shares with you shows up here.')))));
}
// Making silicons here is for the members. A guest is told who those are, so they know who to ask.
function guestNote() {
  const ids = (app.me.owners || []).filter((id) => id && id !== app.me.account.id);
  const who = !ids.length ? 'its owners' : ids.length === 1 ? ids[0] : `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}`;
  return `Only ${who} can make silicons on this Beetle. Ask them to add you.`;
}

// ---------- routes ----------
function parseRoute() {
  const p = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  if (p[0] === 'new') return { name: 'new' };
  if (p[0] === 'home') return { name: 'home' };
  if (p[0] === 'default-dna') return { name: 'default-dna' };
  if (p[0] === 'invite' && p[1]) return { name: 'invite', token: p[1] };
  if (p[0] === 'join' && p[1]) return { name: 'join', token: p[1] };
  if (p[0] === 'g' && p[1]) return { name: 'group', id: p.slice(1).join('/') };
  if (p[0] === 'c' && p[1]) return { name: 'chat', id: p.slice(1).join('/') };
  if (p[0] === 's' && p[1]) return { name: p[2] === 'settings' ? 'settings' : 'silicon', handle: p[1], section: p[3] || '' };
  return { name: 'start' };
}

// Where Beetle opens on a wide screen: the chat last open, else the newest one, else a welcome. In
// place of something that went away, only a chat with nothing unread: opening one marks it read.
function startRoute() {
  const last = localStorage.getItem('beetle:last');
  const ok = (x) => !vacated || !x.unread;
  const it = (last && app.rail.items.find((x) => x.href === last && ok(x))) || app.rail.items.find((x) => (!x.stage || x.stage === 'deployed') && ok(x)) || (vacated ? null : app.rail.items[0]);
  if (!it) return { name: 'welcome' };
  return it.handle ? { name: 'silicon', handle: it.handle, section: '', replace: it.href } : { name: 'chat', id: it.cid, replace: it.href };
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
  // Somewhere named: a start is an ordinary one again. A start keeps it: after a removal, Beetle may
  // pass through a start more than once before anything is picked by name.
  if (r.name !== 'start') vacated = false;
  // The first thing a new member does is set up their Home: nothing can think without an account in it.
  const needsHome = member() && app.home && !app.home.ready && !mine().length;
  // A narrow screen starts at the list; a wide one opens a chat beside it.
  if (r.name === 'start') r = narrow() ? { name: 'list' } : needsHome ? { name: 'home' } : startRoute();
  if (needsHome && r.name === 'new') { r = { name: 'home', replace: '#/home' }; toast('Set up your Home first.'); }
  if ((!member() && (r.name === 'home' || r.name === 'new')) || (r.name === 'default-dna' && !app.me.owner)) r = { name: 'welcome' };
  // A chat with one of the carbon's silicons is that silicon's tab.
  if (r.name === 'chat') { const it = itemByCid(r.id); if (it?.handle) r = { name: 'silicon', handle: it.handle, section: '', replace: it.href }; }
  if (r.replace && location.hash !== r.replace) history.replaceState(history.state, '', r.replace);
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
      try { localStorage.setItem('beetle:last', r.name === 'chat' ? `#/c/${enc(r.id)}` : `#/s/${r.handle}`); } catch { /* full, or private mode: the chat opens all the same */ }
      showTabs();
      const opened = tabhost.openTab(shell, app.tabsBox, target, still);
      jumpNow(currentKey());                                // a message picked in a search is gone to once the chat shows
      const tab = await opened;
      if (files && still()) await tab.attach(files);
      return undefined;
    }
    showPages();
    if (r.name === 'list') {
      document.title = 'Beetle';
      box.replaceChildren();
      // Back from a chat or a page: the focus goes to its row in the list, and never stays in the
      // chat now out of sight (a keyboard would type into it).
      const at = document.activeElement;
      if (!app.side.contains(at)) {
        const row = from && app.side.querySelector(`[data-key="${CSS.escape(from)}"]`);
        if (row) row.focus({ preventScroll: true }); else if (at && app.main.contains(at)) at.blur();
      }
      return undefined;
    }
    if (r.name === 'home') return await homePage(ctx, box);
    if (r.name === 'default-dna') return await defaultDnaPage(ctx, box);
    if (r.name === 'new') return newSilicon(ctx, box);
    if (r.name === 'welcome') return welcomePage(box);
    if (r.name === 'invite') return await social.invitePage(ctx, box, r.token);
    if (r.name === 'join') return await group.joinPage(ctx, box, r.token);
    if (r.name === 'group') return await group.groupPage(groupDoes, box, r.id);
    if (r.name === 'settings') {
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
      if (early) { try { await settingsPage(ctx, box, { ...early }, r.section); usable(false); } catch (e) { console.error(e); early = null; } }
      const s = await read;
      if (!still()) return undefined;
      if (early && (s === known || shownOf(s) === drawn)) { usable(true); return undefined; }   // on screen as the read found it
      ctx.patch(s);
      if (s.role === 'guest') return go(`#/s/${s.handle}`);
      if (s.stage !== 'deployed') return resumeSilicon(ctx, box, s);
      return await settingsPage(ctx, box, s, r.section);
    }
  } catch (e) {
    if (!still()) return undefined;
    r.off = true;                                           // nothing of it is on screen
    for (const fn of app.leave.splice(0)) { try { fn(); } catch (err) { console.error(err); } }   // nor running: what it started stops
    syncFocus();
    if (r.handle) tabhost.close(`s:${r.handle}`); else if (r.id) tabhost.close(`c:${r.id}`);
    if (e.status === 404 && r.handle) {
      vacated = true;                                       // it went away: Back from here opens no unread chat either
      localStorage.removeItem('beetle:last');
      await loadSilicons().catch(() => {});
      if (!still()) return undefined;
      loadRail();
    }
    sorry(e.status === 404 ? (r.name === 'chat' ? 'That chat isn’t here' : 'That silicon isn’t here') : 'Couldn’t open that', e.hint ? `${e.message} ${e.hint}` : e.message);
  }
  return undefined;
}

// ---------- start ----------
// Unreachable at the start (offline, or the host restarting): tried again by itself, and as soon
// as the connection is back.
let unreachable = false;
let retryTimer = 0;
let boots = 0;
async function boot() {
  const run = ++boots;
  unreachable = false;
  clearTimeout(retryTimer);
  for (const fn of app.leave.splice(0)) { try { fn(); } catch { /* leaving anyway */ } }
  tabhost.closeAll();
  tabhost.ringsNow([]);                                    // the new stream says what is ringing
  closeFeed();
  app.side = null;
  feedSeen = false;
  const note = takeNote();
  if (note) toast(note);
  let me;
  try { me = await api('/api/me'); } catch (e) {
    if (run !== boots) return undefined;
    unreachable = true;
    retryTimer = setTimeout(boot, 15000);
    delete root.dataset.pane;
    root.replaceChildren(h('div', { class: 'signin' }, h('div', { class: 'signin-card' }, logo('big'), h('h1', {}, 'Beetle can’t be reached'), h('p', { class: 'signin-lead' }, e.message), h('button', { class: 'btn lg', type: 'button', onclick: boot }, 'Try again'))));
    return undefined;
  }
  if (run !== boots) return undefined;
  app.me = me;
  notice.of(me.account?.id);
  if (!app.me.account) {
    const err = new URLSearchParams(location.search).get('signin_error');
    if (err) history.replaceState(null, '', location.pathname + location.hash);
    renderSignin(err || '');
    return undefined;
  }
  tabhost.resumeDrafts(me.account.id, updateDraftRow);
  // What this browser last saw is shown straight away; what the host says now follows.
  const known = loadSnap();
  if (!known) { delete root.dataset.pane; root.replaceChildren(h('div', { class: 'signin' }, spinner('Opening Beetle…'))); }
  const homeRead = loadHome();
  const fresh = Promise.all([loadSilicons().catch(oops), loadRail()]);
  app.fresh = fresh.finally(() => { app.fresh = null; });
  if (!known) await fresh;
  if (run !== boots) return undefined;
  renderShell();
  dock.start({ root, items: () => app.rail.items, picOf, go, renamed: (key, link) => tabhost.deliver(key, { type: 'card.again', link }), me: () => app.me?.account, resizeSide: () => app.resizeSide() });
  openFeed();
  fresh.then(() => { if (app.rail.dm) people.everyone(app.me.account.id).catch(() => {}); });   // who can be mentioned, read before it is asked for
  homeRead.then(() => {
    if (run === boots && app.route?.name === 'welcome' && parseRoute().name === 'start' && !app.home?.ready && member() && !mine().length) route();
  });
  // The photo may arrive a moment after sign-in.
  if (!app.me.account.pfp_url) setTimeout(() => api('/api/me').then((m) => { if (m.account?.pfp_url && m.account.id === app.me?.account?.id) { app.me = m; scheduleSide(); } }).catch(() => {}), 4000);
  // An invite link opened before signing in comes back once signed in.
  const kept = social.takeInvite();
  if (kept && parseRoute().name !== 'invite') { go(`#/invite/${kept}`); return undefined; }
  const join = group.takeJoin();
  if (join && parseRoute().name !== 'join') { go(`#/join/${join}`); return undefined; }
  await route();
  if (known) {
    await fresh;
    // A start that was a guess from what the browser remembered is made again from what is true now.
    if (parseRoute().name === 'start' && app.route?.name === 'welcome') route();
  }
  return undefined;
}

window.addEventListener('hashchange', route);
window.addEventListener('beetle:signed-out', () => { if (app.me?.account && !signingOut) startOver('You were signed out.'); });
// Cmd/Ctrl+K finds a chat.
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && String(e.key || '').toLowerCase() === 'k' && app.search) { e.preventDefault(); findChat(); }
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
// differs (the list on a narrow screen, the last chat beside it on a wide one), so a start is made again.
function onLayout() {
  document.documentElement.classList.toggle('narrow', narrow());
  if (!app.side) return;
  tabhost.layout({ narrow: narrow() });
  if (parseRoute().name === 'start') route();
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
  if (member() && app.side && app.route?.name !== 'home' && !document.hidden) loadHome();
}
setInterval(checkHome, 300000);                          // the feed says when it changed (`home`)
document.addEventListener('visibilitychange', checkHome);
window.addEventListener('online', checkHome);

boot();
