// The download page: this device's app first, the others after it.
import { askServer, serverUrl } from '../backend.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

// What a browser says it runs on. An iPad says it is a Mac; a Mac has no touch screen.
export function deviceOf(ua, touch) {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  if (/Macintosh/.test(ua)) return 'macos';
  return /Windows NT/.test(ua) ? 'windows' : null;
}

const APPS = {
  macos: { name: 'Mac', icon: 'laptop', label: 'Download for Mac', note: 'Open the file, then drag Beetle into Applications.' },
  windows: { name: 'Windows', icon: 'desktop', label: 'Download for Windows', note: 'Open the file when it is done.' },
  ios: { name: 'iPhone and iPad', icon: 'device-mobile', label: 'Get it for iPhone and iPad', note: '' },
  android: { name: 'Android', icon: 'device-mobile', label: 'Download for Android', note: 'Open the file when it is done. Android asks once to allow installs from your browser.' },
};

async function start() {
  let app = {};
  try { app = await (await askServer('/api/get', { cache: 'no-store' })).json(); } catch { /* said below */ }
  const to = { macos: serverUrl(app.macos?.url), windows: serverUrl(app.windows?.url), ios: app.ios, android: serverUrl(app.android) };
  const version = { macos: app.macos?.versionName, windows: app.windows?.versionName, ios: app.iosRelease?.versionName };
  const mine = deviceOf(navigator.userAgent || '', navigator.maxTouchPoints);
  const say = (lead, note) => { $('lead').textContent = lead; $('note').textContent = note || ''; $('note').hidden = !note; };
  const button = (label, href) => $('area').append(el('a', { className: 'btn lg primary', href, textContent: label }));
  const phone = mine === 'ios' || mine === 'android';

  if (!Object.values(to).some(Boolean)) { say('Beetle’s apps are not out yet. You can use Beetle in this browser meanwhile.'); return; }
  if (mine && to[mine]) {
    const a = APPS[mine];
    if (mine === 'ios') { say('Opening Beetle for iPhone and iPad…'); button('Get Beetle', to.ios); window.location.replace(to.ios); return; }
    say(mine === 'android' ? 'Your download is starting.' : `Beetle for ${a.name}${version[mine] ? ` ${version[mine]}` : ''}`, a.note);
    button(mine === 'android' ? 'Download again' : a.label, to[mine]);
    if (mine === 'android') window.location.href = to.android;
  } else say(mine ? `Beetle for ${APPS[mine].name} is not out yet. You can use Beetle in this browser meanwhile.` : 'Beetle on your devices');

  const more = $('more');
  const rest = Object.keys(APPS).filter((k) => to[k] && k !== mine);
  // On a computer a phone's app is a scan away.
  if (!phone && app.qr && (to.ios || to.android)) {
    more.append(el('div', { className: 'get-phone' }, el('img', { className: 'get-qr', src: app.qr, alt: 'QR code for this page', width: 176, height: 176 }), el('h2', { textContent: 'Scan this with your phone’s camera' })));
  }
  if (rest.length) {
    if (!more.childElementCount) more.append(el('h2', { textContent: 'Other devices' }));
    more.append(el('div', { className: 'get-list' }, ...rest.map((k) => el('a', { href: to[k] }, el('i', { className: `ic ph ph-${APPS[k].icon}`, ariaHidden: 'true' }), APPS[k].name, el('small', { textContent: version[k] || '' })))));
  }
  more.hidden = !more.childElementCount;
}
if (typeof document !== 'undefined') start();
