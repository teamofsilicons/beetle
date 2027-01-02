// The download page: this device's app first, the others after it. `#start` in the address starts the download at
// once (Beetle's own "Update" and "Get the app" open it so). On a computer what comes next is shown while the
// browser gets the file: a picture of it (scene.js), and the same in words.
import { deviceOf } from './device.js';

export { deviceOf };

const $ = (id) => document.getElementById(id);
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

const APPS = {
  macos: { name: 'Mac', icon: 'laptop', label: 'Download for Mac' },
  windows: { name: 'Windows', icon: 'desktop', label: 'Download for Windows' },
  ios: { name: 'iPhone and iPad', icon: 'device-mobile', label: 'Get it for iPhone and iPad', note: '' },
  android: { name: 'Android', icon: 'device-mobile', label: 'Download for Android', note: 'Open the file when it is done. Android asks once to allow installs from your browser.' },
};
// What to do with the file, in the order of the picture.
export const stepsOf = (mine, file) => (mine === 'macos' ? [
  [`Open ${file}`, 'It is in your Downloads when your browser is done.'],
  ['Drag the beetle into Applications', 'Have Beetle already? Quit it first, then choose Replace.'],
  ['Open Beetle there', 'Look in Applications, or press ⌘ Space and type Beetle.'],
] : [
  [`Open ${file}`, 'It is in your Downloads when your browser is done.'],
  ['Let it run', 'If Windows says it protected your PC, choose More info, then Run anyway.'],
  ['Beetle opens by itself', 'It is in the Start menu from then on.'],
]);

async function start() {
  let app = {};
  try { app = await (await fetch('/api/get', { cache: 'no-store' })).json(); } catch { /* said below */ }
  const to = { macos: app.macos?.url, windows: app.windows?.url, ios: app.ios, android: app.android };
  const version = { macos: app.macos?.versionName, windows: app.windows?.versionName, ios: app.iosRelease?.versionName };
  const mine = deviceOf(navigator.userAgent || '', navigator.maxTouchPoints);
  const say = (lead, note) => { $('lead').textContent = lead; $('note').textContent = note || ''; $('note').hidden = !note; };
  const button = (label, href) => { const a = el('a', { className: 'btn lg primary', href, textContent: label }); $('area').append(a); return a; };
  const phone = mine === 'ios' || mine === 'android';

  if (!Object.values(to).some(Boolean)) { say('Beetle’s apps are not out yet. You can use Beetle in this browser meanwhile.'); return; }
  if (mine && to[mine]) {
    const a = APPS[mine];
    if (mine === 'ios') { say('Opening Beetle for iPhone and iPad…'); button('Get Beetle', to.ios); window.location.replace(to.ios); return; }
    if (mine === 'android') { say('Your download is starting.', a.note); button('Download again', to.android); window.location.href = to.android; } else computer(mine, app[mine], a, say, button(a.label, to[mine]));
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

// A Mac or a Windows PC: the picture, the button, and once it is pressed what to do with the file.
function computer(mine, release, a, say, button) {
  const mac = mine === 'macos';
  const own = release.url.startsWith('/');        // a file of ours: the browser gets it and this page stays
  document.body.classList.add('wide');
  const system = release.minOS && mac ? `macOS ${release.minOS.replace(/\.0$/, '')} or later` : mac ? '' : 'Windows 10 or later';
  say(`Beetle for ${a.name}${release.versionName ? ` ${release.versionName}` : ''}`, system);
  const canvas = $('scene');
  const steps = el('ol', { className: 'get-steps', hidden: true }, ...stepsOf(mine, decodeURIComponent(release.url.split('/').pop())).map(([title, more]) => el('li', {}, el('b', { textContent: title }), el('small', { textContent: more }))));
  $('area').after(steps);
  const light = (i) => [...steps.children].forEach((li, n) => li.classList.toggle('on', n === i));
  let play = null; let going = false;
  import('./scene.js').then((m) => m.scene(canvas, { folder: mac, step: light })).then((s) => { play = s; if (going) s.go(); else s.wait(); canvas.classList.add('on'); }).catch(() => canvas.parentNode.remove());

  function go() {
    if (going) return;
    going = true;
    $('title').textContent = 'Beetle is on its way';
    say('Your browser is getting it now.');
    button.textContent = 'Download again';
    button.classList.remove('primary');
    steps.after(button);
    button.classList.add('again');
    steps.hidden = false;
    play?.go();
  }
  if (!own) return;                                // a shop's page: that one says what to do
  button.addEventListener('click', () => setTimeout(go));
  if (window.location.hash === '#start') {
    window.history.replaceState(null, '', '/get');  // loading this page again does not download it again
    window.location.href = release.url;
    go();
  }
}
if (typeof document !== 'undefined') start();
