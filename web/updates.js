// Beetle's apps, and whether a newer one waits for this person: the one line above the foot of the list, which can
// be put away, and "Updates and apps" in Settings, where all of it always is.
//
//   start({ api's answer to /api/me, redraw })   told by app.js
//   notice()   the line, or null when nothing waits (or it was put away)
//   page()     what Settings shows; it reads /api/apps itself
//
// Which one waits is the server's to say (server/newer.js and appStatus in server/phone.js). Put away is for this
// browser and that version: the next version shows again.
import { api, h, icon, modal, ago } from './ui.js';
import { deviceOf } from './get/device.js';
import * as fresh from './fresh.js';
import { noticeFor } from './waits.js';

const here = () => deviceOf(navigator.userAgent || '', navigator.maxTouchPoints);
const KEY = 'beetle.putaway';
const ICONS = { macos: 'laptop', windows: 'desktop', ios: 'device-mobile', android: 'device-mobile' };
const readAway = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
// On when the browser won't keep anything: at least until the page is loaded again.
let away = null;
const putAway = (id, version) => { away = { ...(away ||= readAway()), [id]: version }; try { localStorage.setItem(KEY, JSON.stringify(away)); } catch { /* until this page is closed */ } };

let told = () => null;
let redraw = () => {};
export function start({ download, changed }) { told = download; redraw = changed; }

// The download page starts it and shows what comes next (get/get.js).
const getPage = (go) => window.open(`/get${go ? '#start' : ''}`, '_blank', 'noopener');
function code(title, words) {
  const d = told() || {};
  if (!d.qr) { getPage(true); return; }
  modal({ title, body: h('div', { class: 'download-get' }, h('img', { class: 'download-qr', src: d.qr, alt: 'QR code for Beetle’s app', width: 176, height: 176 }), h('p', { class: 'lead' }, words)), actions: [{ label: 'Done', kind: 'primary' }] });
}

export function notice() {
  const n = noticeFor(told(), here(), away ||= readAway());
  if (!n) return null;
  return h('div', { class: 'foot-news', 'data-key': 'download' },
    h('button', { class: 'foot-row', type: 'button', onclick: () => (n.scan ? code(n.version ? `${n.label} to ${n.version}` : n.label, n.scan) : getPage(true)) },
      icon('download-simple'), h('span', { class: 'grow' }, n.label), n.version ? h('span', { class: 'badge info' }, n.version) : null),
    h('button', { 'data-count': 'app.later', class: 'foot-x', type: 'button', 'aria-label': n.version ? `Put away until the version after ${n.version}` : 'Put away', title: 'Put away. It stays in Settings, Updates and apps', onclick: () => { putAway(n.id, n.version || 'all'); redraw(); } }, icon('x')));
}

// ---------- Settings, "Updates and apps" ----------

const line = (...kids) => h('div', { class: 'dev-row' }, ...kids);
const words = (title, about) => h('span', { class: 'grow' }, h('b', {}, title), h('small', {}, about));

function appRows(a, on, qr) {
  const mine = a.id === on;
  const computer = a.id === 'macos' || a.id === 'windows';
  return a.devices.map((d) => line(h('span', { class: 'dev-icon' }, icon(ICONS[a.id])),
    words(d.name, [d.version ? `Beetle ${d.version}` : 'Beetle', d.waits ? `${a.version} is ready` : a.version && d.version ? 'up to date' : null, `seen ${ago(d.seen_at)}`].filter(Boolean).join(' · ')),
    !d.waits ? null : mine || (computer && a.devices.length === 1) ? h('button', { class: 'btn sm primary', type: 'button', onclick: () => (mine ? getPage(true) : window.open(a.url, '_blank', 'noopener')) }, 'Update')
      : qr && !computer ? h('button', { class: 'btn sm', type: 'button', onclick: () => code(`Update Beetle to ${a.version}`, a.id === 'ios' ? 'Scan this with your iPhone or iPad, then tap Update.' : 'Scan this with your Android phone, then open what was downloaded.') }, 'Update')
        : h('span', { class: 'badge info' }, 'Update there')));
}

export function page() {
  const box = h('div', { class: 'updates' });
  const on = here();
  const web = h('div', { class: 'dev-rows' });
  const drawWeb = () => web.replaceChildren(line(h('span', { class: 'dev-icon' }, icon('globe-simple')),
    words('Beetle in this browser', fresh.behind() ? 'A new version is ready.' : 'Up to date. It is the newest each time it opens.'),
    fresh.behind() ? h('button', { 'data-count': 'app.refresh', class: 'btn sm primary', type: 'button', onclick: fresh.refresh }, 'Refresh') : null));
  drawWeb();
  const rest = h('div', { class: 'updates' }, h('p', { class: 'dev-note' }, 'Looking for your apps…'));
  async function load() {
    let said;
    // A Beetle from before this answers 404: the download page is there all the same.
    try { said = await api('/api/apps'); } catch (e) { rest.replaceChildren(h('p', { class: 'dev-note' }, e.status === 404 ? 'The apps are on the ' : `${e.message} The apps are on the `, h('a', { class: 'link', href: '/get', target: '_blank', rel: 'noopener' }, 'download page'), '.')); return; }
    drawWeb();
    const apps = [...said.apps].sort((a, b) => Number(b.id === on) - Number(a.id === on));
    const have = apps.filter((a) => a.devices.length);
    const news = have.filter((a) => a.news.length);
    const out = apps.filter((a) => a.url);
    rest.replaceChildren(
      have.length ? h('section', { class: 'dev-group' }, h('h3', {}, 'On your devices'), h('div', { class: 'dev-rows' }, have.flatMap((a) => appRows(a, on, said.qr)))) : null,
      news.length ? h('section', { class: 'dev-group' }, h('h3', {}, 'What is new'), h('div', { class: 'dev-rows' }, news.map((a, i) => h('details', { class: 'news', open: i === 0 || a.devices.some((d) => d.waits) },
        h('summary', {}, h('b', {}, `${a.name} ${a.version}`), icon('caret-down', 'tail')), h('ul', {}, a.news.map((l) => h('li', {}, l))))))) : null,
      out.length ? h('section', { class: 'dev-group' }, h('h3', {}, 'Beetle for every device'), h('div', { class: 'dev-rows' },
        out.map((a) => h('a', { class: 'dev-row', href: a.id === on ? '/get#start' : a.url, target: '_blank', rel: 'noopener' }, h('span', { class: 'dev-icon' }, icon(ICONS[a.id])),
          words(`Beetle for ${a.name}`, [a.version, a.min_os && a.id !== 'windows' ? `${a.id === 'macos' ? 'macOS' : 'iOS'} ${a.min_os.replace(/\.0$/, '')} or later` : a.id === 'windows' ? 'Windows 10 or later' : null].filter(Boolean).join(' · ')), icon('download-simple', 'tail')))),
      said.qr && on !== 'ios' && on !== 'android' && out.some((a) => a.id === 'ios' || a.id === 'android') ? h('div', { class: 'updates-scan' }, h('img', { class: 'download-qr', src: said.qr, alt: 'QR code for Beetle’s app', width: 120, height: 120 }), h('p', {}, h('b', {}, 'For your phone or tablet'), h('small', {}, 'Scan this with its camera. It opens the right app.'))) : null) : null);
  }
  load();
  box.append(h('section', { class: 'dev-group' }, web), rest);
  return box;
}
// Until Settings has a place for it, and from anywhere else.
export const open = () => modal({ title: 'Updates and apps', wide: true, body: page(), actions: [{ label: 'Done', kind: 'primary' }] });
