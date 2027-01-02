// Whose page this is. A browser can be signed in with several accounts (one person's own, and one in each of their
// organizations), and two of them can be open in two tabs. The address says which: "/@alex.acme/#/…", and
// "/open/?as=c:alex.acme#…" for the viewer, whose pages have addresses of their own. "/" is the account used last, and where
// there is one alone it stays at that.
//
// Every request this page makes names that account, so nothing is ever read from or sent from another one (docs/organizations.md,
// "Several accounts on one device"). That is done here, once, for whoever asks, the front ends of Write and Calc too: the
// browser's own fetch and XMLHttpRequest get two headers, and a stream has the account in its address, as it can't carry
// any. Links, downloads and frames are given theirs with as(address).
//
// Switching changes the account without loading the page again. It starts a new turn: what was asked for before it is
// not answered any more (ui.js api()), and whoever keeps something of the account in memory puts it away (onSwitch).

const HANDLE = /^\/@([\w.-]{1,78})(?:\/|$)/;
const CARBON = /^c:[\w.-]{1,78}$/;
// Which account an address names, or ''.
export function inAddress({ pathname, search } = globalThis.location || {}) {
  const at = HANDLE.exec(pathname || '');
  if (at) return `c:${at[1].toLowerCase()}`;
  const as = /^\/(open|home)/.test(pathname || '') ? new URLSearchParams(search).get('as') || '' : '';
  return CARBON.test(as) ? as.toLowerCase() : '';
}

let id = inAddress();
let turns = 0;
const putAway = new Set();
export const account = () => id;
export const turn = () => turns;
// fn(was) runs as another account takes the page over: what was kept of the one before (`was`) goes.
export const onSwitch = (fn) => { putAway.add(fn); };
// Who the page is for, once Beetle said it, or from now on.
export function be(next) {
  const to = String(next || '').toLowerCase();
  if (to === id) return;
  const was = id;
  id = to;
  if (!was) return;                          // "/": now it is known whose it is, and nothing was anybody else's
  turns += 1;
  for (const fn of putAway) { try { fn(was); } catch (e) { console.error(e); } }
}

// Its page: "/@alex.acme/#/s/pebble".
export const pageOf = (who, hash = '#/') => `/@${String(who).replace(/^c:/, '')}/${hash}`;
// An address of Beetle's own with the account in it.
export const as = (address, who = id) => (who ? address.replace(/^([^?#]*)(\?[^#]*)?(#.*)?$/, (all, path, q = '', hash = '') => `${path}${q ? `${q}&` : '?'}as=${encodeURIComponent(who)}${hash}`) : address);

// ---------- naming it on every request ----------

const OURS = /^\/(api|auth)\//;
const names = () => ({ 'Beetle-Knows': 'orgs, trust', ...(id ? { 'Beetle-Account': id } : {}) });
const ours = (address) => { try { const u = new URL(address, location.href); return u.origin === location.origin && OURS.test(u.pathname); } catch { return false; } };
if (globalThis.window?.fetch && !window.fetch.names) {
  const plain = window.fetch.bind(window);
  window.fetch = (what, how) => {
    const asked = what instanceof Request;
    if (!ours(asked ? what.url : what)) return plain(what, how);
    const all = new Headers(how?.headers || (asked ? what.headers : undefined));
    for (const [k, v] of Object.entries(names())) if (!all.has(k)) all.set(k, v);
    return plain(what, { ...how, headers: all });
  };
  window.fetch.names = true;
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, address, ...more) {
    const r = open.call(this, method, address, ...more);
    if (ours(address)) for (const [k, v] of Object.entries(names())) this.setRequestHeader(k, v);
    return r;
  };
  window.EventSource = class extends EventSource {
    constructor(address, how) { super(ours(address) && !/[?&]as=/.test(address) ? as(String(address)) : address, how); }
  };
}
