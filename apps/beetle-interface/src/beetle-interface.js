#!/usr/bin/env node
// beetle-interface: a silicon's hands on its own tab in Beetle.
//
// It signs in with the login Beetle put in the silicon's folder when it was deployed, so it only
// ever changes that silicon's tab, for that silicon's carbon. One file, no dependencies: it runs
// on node or bun, and `bun build --compile` makes the store's native binaries from it.
const fs = require('node:fs');
const path = require('node:path');

const VERSION = '0.5.0';
const APP_ID = 'beetle-interface';

const HELP = `beetle-interface ${VERSION}: change your own tab in your carbon's Beetle interface

  beetle-interface docs                         the full guide: slots, parts, the script API, examples
  beetle-interface show [--json]                what your tab is made of right now
  beetle-interface whoami                       who you are here, and whose tab you are changing

Add and change
  beetle-interface block put ID [--slot SLOT] [--title T] [--order N] (FILE | - | --text HTML)
  beetle-interface block rm ID                  take a block away
  beetle-interface block ls
  beetle-interface css  (set|append) (FILE | - | --text CSS)      restyle anything
  beetle-interface js   (set|append) (FILE | - | --text JS)       scripts; they can use window.beetle
  beetle-interface head (set|append) (FILE | - | --text HTML)     fonts, meta, libraries
  beetle-interface theme set NAME=VALUE ...     accent=#ff6b35 bg=#fffaf5 radius=4px font='Georgia, serif'
  beetle-interface title TEXT                   the name shown at the top of your tab
  beetle-interface page set (FILE | -)          replace the whole tab with your own page

Remove and undo
  beetle-interface hide PART ...                header avatar status model call settings activity composer messages
  beetle-interface unhide PART ...
  beetle-interface theme reset | title reset | page reset | css set --text '' | js set --text ''
  beetle-interface reset                        back to the tab as Beetle makes it

Talk and remember
  beetle-interface say TEXT                     put a message from you in the chat, unprompted
  beetle-interface toast TEXT                   a brief notice on their screen
  beetle-interface storage get [KEY]            values your tab's scripts and you share
  beetle-interface storage set KEY VALUE        VALUE is JSON, or plain text
  beetle-interface storage rm KEY

Their phone (the Beetle app for Android, iPhone and iPad: notifications, questions, photos, alarms, places,
reminders, widgets; on an iPhone or iPad also a Live Activity on the lock screen)
  beetle-interface phone                        whether they have the app, and what you may do with it
  beetle-interface phone devices --carbon c:ID  list their device IDs, names and types
  Add --carbon c:ID --device ID to any phone command to use or request access on just that device.
  beetle-interface phone access                 what you may use: notify, location, bluetooth, wifi, triggers, widgets
  beetle-interface phone request PART... [--why REASON]   ask them for parts you may not use yet (or for a phone
                    setting that is off); they answer with a tap on their phone or in Beetle, and you hear back
  beetle-interface phone notify TITLE [--text T] [--link URL]       a notification on their phone
  beetle-interface phone ask QUESTION [--options 'A,B,C'] [--text T]  answered with a tap (Yes or No unless given)
  beetle-interface phone photo WHAT             ask for a photo; it comes into your chat as theirs
  beetle-interface phone alarm HH:MM [--days mon,fri] [--label L]   an alarm on their phone, set with a tap
  beetle-interface phone timer 25m [--label L]  a timer on their phone, started with a tap
  beetle-interface phone where [--fresh]        which of their places they are at (--fresh asks the phone)
  beetle-interface phone places                 their places: home, office…
  beetle-interface phone places set NAME (--lat N --lng N | --here) [--radius M]
  beetle-interface phone places rm NAME
  beetle-interface phone rules                  the rules you set on their phone
  beetle-interface phone rules add (--place NAME [--leave] | --near KIND [--within M] [--tags K=V,…] [--again MIN]
                    | --at WHEN | --daily HH:MM [--days mon,fri]
                    | --bluetooth DEVICE [--disconnect] | --wifi NETWORK [--disconnect])
                    [--title T] [--text T] [--label L] [--once] [--silent]
                    KIND: a kind of place, wherever they are: "flower shop", "pharmacy", "ATM", a name
                          ("Starbucks"); fires within M metres of any (400: walking distance), and not
                          again for MIN minutes (180). --tags names the map's own (shop=florist)
                    WHEN: +30m, +2h, 14:30, "2026-12-09 09:00" (their time zone)
                    DEVICE: a paired device's name, or part of it (their car, headphones)
                    NETWORK: a Wi-Fi network's name, or part of it (home, the office)
  beetle-interface phone rules rm ID
  beetle-interface phone events                 what their phone told Beetle lately
  beetle-interface phone widgets                your widgets, and the Beetle widgets on their home screens (spots)
  beetle-interface phone widget set ID (FILE | - | --title T [--note T] [--icon NAME] [--tone COLOUR]
                    [--value V | --countdown WHEN] [--label L] [--progress 0.6] [--progress-label L]
                    [--row 'TEXT | DETAIL']... [--check TEXT]... [--done TEXT]... [--button LABEL]...
                    [--link URL]) [--quiet]       make or change one (all of it: what you leave out goes);
                                                  in JSON it can have a design of your own ("layout": pages,
                                                  charts, rings, pictures, buttons: beetle-interface docs)
  beetle-interface phone widget spots           each Beetle widget on their home screens: its size, what it shows
  beetle-interface phone widget place ID --spot SPOT   show one of yours in a spot (an empty one, or one of your own)
  beetle-interface phone widget show ID         what it shows now, as JSON (ticks as they left them)
  beetle-interface phone widget offer ID        offer it for their home screen again (they add it with a tap)
  beetle-interface phone widget rm ID
  beetle-interface phone live                   your Live Activities on their lock screen (iPhone and iPad only)
  beetle-interface phone live set ID (FILE | - | --title T [--note T] [--icon NAME] [--tone COLOUR]
                    [--value V | --countdown WHEN] [--label L] [--progress 0.6] [--progress-label L])
                    [--alert TEXT]                start one, or change it (all of it: what you leave out goes);
                                                  --alert lights their screen up with the change
  beetle-interface phone live end ID [--title T] [--value V] [--label L] [--note T] [--keep 10m]
                                                  end it; with words, those are its last (kept 5 min unless --keep)

Options: --carbon c:ID (defaults to your custodian)   --device ID (phone only)   --json   -h, --help   -V, --version
Slots:   header-left header-right banner sidebar above-messages below-messages above-composer composer-actions footer overlay
`;

function fail(message, hint, code = 1) {
  process.stderr.write(`beetle-interface: ${message}\n${hint ? `  ${hint}\n` : ''}`);
  process.exit(code);
}

function findLogin() {
  const tried = [];
  const candidates = [];
  if (process.env.BEETLE_INTERFACE_LOGIN) candidates.push(process.env.BEETLE_INTERFACE_LOGIN);
  if (process.env.SILICON_HOME) candidates.push(path.join(process.env.SILICON_HOME, '.beetle', 'interface.json'));
  let dir = process.cwd();
  for (let i = 0; i < 8; i += 1) {
    candidates.push(path.join(dir, '.beetle', 'interface.json'));
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  for (const file of candidates) {
    tried.push(file);
    try {
      const login = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (login.token && login.url) return login;
    } catch { /* keep looking */ }
  }
  return null;
}

function parse(argv) {
  const flags = {};
  const words = [];
  const takesValue = new Set(['slot', 'title', 'order', 'text', 'carbon', 'device', 'link', 'lat', 'lng', 'radius', 'place', 'at', 'daily', 'days', 'tz', 'label', 'options', 'bluetooth', 'wifi', 'why', 'timer', 'near', 'within', 'tags', 'again', 'spot',
    'note', 'icon', 'tone', 'value', 'countdown', 'progress', 'progress-label', 'row', 'check', 'done', 'button', 'alert', 'keep']);
  // Given again and again, in order: a widget's rows (and tick boxes) and buttons.
  const many = new Set(['row', 'check', 'done', 'button']);
  flags.list = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '-h') flags.help = true;
    else if (a === '-V') flags.version = true;
    else if (a.startsWith('--')) {
      const [k, inline] = a.slice(2).split(/=(.*)/s);
      let v = inline;
      if (v === undefined && takesValue.has(k)) { i += 1; v = argv[i] ?? ''; }
      if (many.has(k) && v !== undefined) flags.list.push([k, v]);
      else flags[k] = v === undefined ? true : v;
    } else words.push(a);
  }
  return { flags, words };
}

function readContent(flags, source) {
  if (typeof flags.text === 'string') return flags.text;
  if (source === '-' || (!source && !process.stdin.isTTY)) return fs.readFileSync(0, 'utf8');
  if (!source) fail('Nothing to send.', 'Give a file, "-" to read standard input, or --text "...".');
  try {
    return fs.readFileSync(source, 'utf8');
  } catch (e) {
    return fail(`Can't read ${source}: ${e.code || e.message}`);
  }
}

async function main() {
  const { flags, words } = parse(process.argv.slice(2));
  const [cmd, sub, ...rest] = words;
  if (flags.version) return console.log(VERSION);
  if (!cmd || flags.help || cmd === 'help') return process.stdout.write(HELP);

  if (flags.carbon === '' || flags.device === '') fail('Give an ID after --carbon or --device.');
  if (flags.device && cmd !== 'phone') fail('--device only applies to phone commands.');
  const login = findLogin();

  // The two commands every Silicon app answers, so the runtime and Silicon Apps can read its state.
  if (cmd === 'accounts') {
    return console.log(JSON.stringify({ app_id: APP_ID, version: VERSION, sign_in: 'beetle-host', docs: 'beetle-interface docs' }));
  }
  if (cmd === 'login') {
    // Beetle signs this app in itself when it deploys a silicon, so there is nothing to log in with.
    // Being signed out is an answer, not a failure: it exits 0 like every other Silicon app.
    const out = login ? { authenticated: true, id: login.silicon, kind: 'silicon', carbon: login.carbon, host: login.url }
      : { authenticated: false, hint: 'No Beetle login in this folder. Beetle writes one when it deploys a silicon.' };
    console.log(flags.json ? JSON.stringify(out) : out.authenticated ? `Signed in as ${out.id} on ${out.host}` : out.hint);
    return undefined;
  }

  if (!login) {
    fail('This folder has no Beetle login.', 'Run it from your own silicon folder, on the host where Beetle deployed you.', 2);
  }

  async function call(method, route, body) {
    const params = new URLSearchParams();
    if (flags.carbon) params.set('carbon', flags.carbon);
    if (flags.device) params.set('device', flags.device);
    const q = params.size ? (route.includes('?') ? '&' : '?') + params : '';
    let res;
    try {
      res = await fetch(`${login.url}/api/interface/v1${route}${q}`, {
        method,
        headers: { Authorization: `Bearer ${login.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      return fail(`Can't reach Beetle at ${login.url}.`, 'Is the Beetle host running?', 3);
    }
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    if (!res.ok) fail(data.error?.message || `Beetle answered ${res.status}.`, data.error?.hint);
    return data;
  }
  const done = (data, line) => console.log(flags.json ? JSON.stringify(data) : line);
  const tab = (d) => `their tab is updated (version ${d.version}, ${d.carbon})`;

  switch (cmd) {
    case 'docs': {
      const d = await call('GET', '/docs');
      return process.stdout.write(d.text || HELP);
    }
    case 'whoami': {
      const d = await call('GET', '/whoami');
      return done(d, `${d.silicon} (${d.name}). You change the tab of: ${d.carbons.join(', ')}`);
    }
    case 'show': {
      const d = await call('GET', '/custom');
      if (flags.json) return console.log(JSON.stringify(d, null, 1));
      const size = (s) => (s ? `${s.length} characters` : 'empty');
      return console.log([
        `version   ${d.version}${d.updatedAt ? `, changed ${d.updatedAt}` : ' (as Beetle makes it)'}`,
        `title     ${d.title || '(your name)'}`,
        `theme     ${Object.entries(d.theme).map(([k, v]) => `${k}=${v}`).join('  ') || '(default)'}`,
        `hidden    ${d.hidden.join(', ') || '(nothing)'}`,
        `blocks    ${d.blocks.map((b) => `${b.id} in ${b.slot}`).join(', ') || '(none)'}`,
        `css       ${size(d.css)}`,
        `js        ${size(d.js)}`,
        `head      ${size(d.head)}`,
        `page      ${d.page ? `replaced (${d.page.length} characters)` : 'Beetle’s own'}`,
        `storage   ${Object.keys(d.storage).join(', ') || '(empty)'}`,
        '', 'See the parts in full with --json.',
      ].join('\n'));
    }
    case 'css': case 'js': case 'head': {
      if (!['set', 'append'].includes(sub)) fail(`Say set or append: beetle-interface ${cmd} set FILE`);
      const d = await call('PUT', `/custom/${cmd}`, { content: readContent(flags, rest[0]), mode: sub });
      return done(d, `${cmd} ${sub === 'set' ? 'set' : 'added to'}; ${tab(d)}`);
    }
    case 'page': {
      if (sub === 'reset') return done(await call('PUT', '/custom/page', { content: '' }), 'Back to Beetle’s own page.');
      if (sub !== 'set') fail('Say set or reset: beetle-interface page set FILE');
      const d = await call('PUT', '/custom/page', { content: readContent(flags, rest[0]) });
      return done(d, `Your page replaces the tab; ${tab(d)}`);
    }
    case 'block': {
      if (sub === 'ls') {
        const d = await call('GET', '/custom');
        return done(d.blocks, d.blocks.map((b) => `${b.id.padEnd(20)} ${b.slot.padEnd(18)} ${b.html.length} characters${b.title ? `  "${b.title}"` : ''}`).join('\n') || 'No blocks.');
      }
      const id = rest[0];
      if (!id) fail('Which block? Give its id.');
      if (sub === 'rm') return done(await call('DELETE', `/blocks/${encodeURIComponent(id)}`), `Block ${id} removed.`);
      if (sub !== 'put') fail('Say put, rm or ls: beetle-interface block put notes --slot sidebar FILE');
      const body = { html: readContent(flags, rest[1]), slot: flags.slot || 'sidebar', title: flags.title || '', order: Number(flags.order) || 0 };
      const d = await call('PUT', `/blocks/${encodeURIComponent(id)}`, body);
      return done(d, `Block ${id} is in ${body.slot}; ${tab(d)}`);
    }
    case 'hide': case 'unhide': {
      const parts = [sub, ...rest].filter(Boolean);
      if (!parts.length) fail('Which parts? e.g. beetle-interface hide call model');
      const d = await call('PUT', '/hidden', cmd === 'hide' ? { add: parts } : { remove: parts });
      return done(d, `${cmd === 'hide' ? 'Hidden' : 'Showing again'}: ${parts.join(', ')}; ${tab(d)}`);
    }
    case 'theme': {
      if (sub === 'reset') return done(await call('PUT', '/theme', { values: {}, replace: true }), 'Theme back to Beetle’s own.');
      if (sub !== 'set' || !rest.length) fail('Say what to set: beetle-interface theme set accent=#ff6b35 radius=4px');
      const values = {};
      for (const pair of rest) {
        const at = pair.indexOf('=');
        if (at < 1) fail(`"${pair}" is not NAME=VALUE.`);
        values[pair.slice(0, at)] = pair.slice(at + 1);
      }
      const d = await call('PUT', '/theme', { values });
      return done(d, `Theme changed; ${tab(d)}`);
    }
    case 'title': {
      const text = sub === 'reset' ? '' : [sub, ...rest].filter(Boolean).join(' ');
      const d = await call('PUT', '/title', { title: text });
      return done(d, text ? `Your tab is titled "${text}".` : 'Title back to your name.');
    }
    case 'reset':
      return done(await call('DELETE', '/custom'), 'Your tab is back to the way Beetle makes it. Its storage is kept.');
    case 'say': {
      const text = typeof flags.text === 'string' ? flags.text : [sub, ...rest].filter(Boolean).join(' ') || readContent(flags, '-');
      return done(await call('POST', '/say', { text }), 'Said in the chat.');
    }
    case 'toast': {
      const text = [sub, ...rest].filter(Boolean).join(' ');
      if (!text) fail('What should the notice say?');
      return done(await call('POST', '/toast', { text }), 'Shown.');
    }
    case 'storage': {
      if (sub === 'get' || !sub) {
        const d = await call('GET', '/storage');
        const v = rest[0] ? d.storage[rest[0]] : d.storage;
        return console.log(v === undefined ? '' : typeof v === 'string' && !flags.json ? v : JSON.stringify(v, null, 1));
      }
      if (!rest[0]) fail('Which key?');
      if (sub === 'rm') return done(await call('PUT', `/storage/${encodeURIComponent(rest[0])}`, { value: null }), `Removed ${rest[0]}.`);
      if (sub !== 'set') fail('Say get, set or rm.');
      const raw = rest.length > 1 ? rest.slice(1).join(' ') : readContent(flags, '-');
      let value;
      try { value = JSON.parse(raw); } catch { value = raw; }
      return done(await call('PUT', `/storage/${encodeURIComponent(rest[0])}`, { value }), `Stored ${rest[0]}.`);
    }
    case 'phone':
      return phone(sub, rest);
    default:
      return fail(`There is no "${cmd}" command.`, 'beetle-interface --help lists them.');
  }

  // ---------- their phone ----------

  async function phone(what, args) {
    const ago = (iso) => {
      const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
      return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} minutes ago` : s < 129600 ? `${Math.round(s / 3600)} hours ago` : `${Math.round(s / 86400)} days ago`;
    };
    // A moment as their phone's clock shows it.
    const clock = (iso, tz) => {
      const zone = tz || 'UTC';
      try { return `${new Date(iso).toLocaleString('en-GB', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} (${zone})`; } catch { return iso; }
    };
    // 5400 -> "1 h 30 min"
    const spoken = (seconds) => [[3600, 'h'], [60, 'min'], [1, 's']]
      .reduce(([left, out], [unit, name]) => { const k = Math.floor(left / unit); return [left - k * unit, k ? [...out, `${k} ${name}`] : out]; }, [seconds, []])[1].join(' ');
    const ruleText = (r) => {
      const w = r.when || {};
      const on = w.kind === 'place' ? `when they ${w.event === 'exit' ? 'leave' : 'reach'} ${w.place}`
        : w.kind === 'near' ? `when they are within ${w.within} m of any “${w.what}”${w.tags?.length ? ` (${w.tags.join(', ')})` : ''}, at most every ${w.again} min`
        : w.kind === 'bluetooth' ? `when their phone ${w.event === 'disconnect' ? 'disconnects from' : 'connects to'} ${w.device}`
        : w.kind === 'wifi' ? `when their phone ${w.event === 'disconnect' ? 'leaves the Wi-Fi network' : 'joins the Wi-Fi network'} ${w.network}`
          : w.at ? `at ${clock(w.at, w.tz)}` : `at ${w.time}${w.days?.length && w.days.length < 7 ? ` on ${w.days.join(', ')}` : ' every day'} (${w.tz})`;
      const shows = r.notify ? `shows "${r.notify.title || r.notify.text}"` : 'shows nothing';
      return `${on}; ${shows}${r.ting === false ? '' : ', tells you'}${r.once ? ', once' : ''}${r.paused ? ' (paused by them)' : ''}${r.label ? `  "${r.label}"` : ''}`;
    };
    const ruleLine = (r) => `${r.id.padEnd(12)} ${ruleText(r)}`;
    const whereLine = (w) => {
      if (!w) return 'Beetle doesn’t know where their phone is.';
      const at = w.inside?.length ? `At ${w.inside.join(', ')}.` : 'At none of their places.';
      const loc = w.location ? ` Last fix ${w.location.lat.toFixed(5)}, ${w.location.lng.toFixed(5)} (within ${Math.round(w.location.accuracy || 0)} m), ${ago(w.location.at)}.` : '';
      const last = w.last ? ` Last change: ${w.last.event === 'exit' ? 'left' : 'reached'} ${w.last.place}, ${ago(w.last.at)}.` : '';
      return at + loc + last;
    };
    // Where each kind of phone gets the app: Android's link always, the iPhone and iPad one once it is out.
    const installWords = (d) => (d.install?.ios ? `for Android, ${d.install.android}; for iPhone and iPad, ${d.install.ios}` : `${d.install?.android || d.install_url} (Android)`);
    // One of their phones, as it is: an iPhone lets an app do less with Bluetooth and Wi-Fi, and has Live Activities.
    const deviceName = (p) => `${p.id}  ${p.name} (${p.kind || 'Android phone'})`;
    const deviceList = (d) => [`${d.carbon} devices`, ...d.devices.map(deviceName), `Use --carbon ${d.carbon} --device ID with phone commands.`].join('\n');
    const deviceLine = (p) => {
      if (!p.platform && p.kind) return [deviceName(p), p.network && 'Wi-Fi ' + p.network, p.paired?.length && 'Bluetooth ' + p.paired.join(', ')].filter(Boolean).join(' · ');
      const apple = p.platform === 'ios';
      const location = p.location === 'always'
        ? (p.places === false ? `all the time, but it can’t watch places (${apple ? 'iOS is not letting Beetle watch regions' : 'Google Location Accuracy is off'})` : 'all the time')
        : p.location === 'foreground' ? 'only while Beetle is open' : 'off';
      const bluetooth = apple ? 'only audio devices, and only while Beetle is awake (iOS shows an app no more)'
        : p.bluetooth ? `on${p.paired?.length ? ` (paired: ${p.paired.join(', ')})` : ''}` : 'off';
      const wifi = p.wifi ? `on${p.network ? ` (on “${p.network}”)` : ''}${apple ? ', looked at when Beetle wakes' : ''}` : 'off';
      return `${p.id}  ${p.name} (${apple ? `${p.kind || 'iPhone'}, iOS ${p.os || '?'}` : `Android ${p.os || '?'}`}), seen ${ago(p.seen_at)}. Notifications ${p.notifications}; location ${location}; Bluetooth ${bluetooth}; Wi-Fi ${wifi}${apple ? `; Live Activities ${p.live_activities ? 'on' : 'off'}` : ''}.`;
    };
    const warn = (d) => { if (d.warning && !flags.json) process.stderr.write(`Note: ${d.warning}\n`); return d; };
    // What this silicon may use of their phone, a line for each part.
    const PARTS = { notify: 'Notifications', location: 'Location', bluetooth: 'Bluetooth', wifi: 'Wi-Fi', triggers: 'Triggers', widgets: 'Widgets' };
    const selector = (flags.carbon ? ' --carbon ' + flags.carbon : '') + (flags.device ? ' --device ' + flags.device : '');
    const accessLines = (access) => Object.entries(PARTS).filter(([k]) => access?.[k]).map(([k, label]) => {
      const a = access[k];
      const said = a.state === 'allowed' ? (a.on_phone === false ? `allowed, but off in the phone’s own settings (beetle-interface phone${selector} request ${k} asks them to turn it on)` : 'allowed')
        : a.state === 'waiting' ? 'asked; they have not answered yet'
          : a.state === 'blocked' ? 'they said no (only they can change that)'
            : a.state === 'off' ? 'off for every silicon'
              : `not yet: beetle-interface phone${selector} request ${k} --why "…"`;
      return `  ${label.padEnd(14)} ${said}`;
    });
    if (what === 'devices' || what === 'access') {
      const d = await call('GET', '/phone');
      if (what === 'devices' || d.select_device) return done({ carbon: d.carbon, devices: d.devices }, d.installed ? deviceList(d) : `${d.carbon} has no active devices.`);
      if (flags.json) return console.log(JSON.stringify({ carbon: d.carbon, installed: d.installed, access: d.access }, null, 1));
      if (!d.installed) return console.log(`${d.carbon} doesn’t have Beetle on a phone yet, so there is nothing to use. When it would help, ask them to install it: ${installWords(d)}`);
      return console.log([`What you may use of ${d.carbon}’s phone:`, ...accessLines(d.access)].join('\n'));
    }
    if (what === 'request') {
      if (!args.length) fail('Ask for what? e.g. beetle-interface phone request location triggers --why "to remind you when you get home"', 'Parts: notify, location, bluetooth, wifi, triggers, widgets.');
      const d = await call('POST', '/phone/requests', { caps: args, why: typeof flags.why === 'string' ? flags.why : '' });
      return done(d, d.note || 'Asked.');
    }
    if (!what) {
      const d = await call('GET', '/phone');
      if (flags.json) return console.log(JSON.stringify(d, null, 1));
      if (!d.installed) {
        return console.log(`${d.carbon} doesn’t have Beetle on a phone yet. Notifications, places and reminders need the Beetle app on their phone.\nWhen it would help, ask them to install it: ${installWords(d)} (then sign in, and allow notifications and location).`);
      }
      if (d.select_device) return console.log(deviceList(d));
      const lines = d.devices.map(deviceLine);
      const located = d.access ? d.access.location?.state === 'allowed' : d.allowed;
      return console.log([
        `${d.carbon} has Beetle on ${d.devices.length === 1 ? 'a phone' : `${d.devices.length} phones`}:`, ...lines.map((l) => `  ${l}`),
        ...(d.access ? ['What you may use (ask for the rest with beetle-interface phone request):', ...accessLines(d.access)] : [d.allowed ? 'You may use it.' : 'They turned off phone access for you.']),
        ...(d.allowed ? [
          located ? `Places: ${d.places.map((p) => p.name).join(', ') || 'none yet'}.` : '',
          located ? `Where: ${whereLine(d.where)}` : '',
          `Your rules: ${d.rules.length ? '' : 'none.'}`, ...d.rules.map((r) => `  ${ruleLine(r)}`),
          ...(d.lives?.length ? ['Your Live Activities on their lock screen:', ...d.lives.map((l) => `  ${liveLine(l)}`)] : []),
          d.push ? '' : d.devices.every((p) => p.platform === 'ios')
            ? 'Beetle can’t wake their phone here, so what you send shows when iOS next lets Beetle look, or when they open Beetle.'
            : 'Beetle can’t wake their phone here, so what you send shows when it next checks in (within about 15 minutes, or when they open Beetle).',
        ] : []),
      ].filter((l) => l !== '').join('\n'));
    }
    if (what === 'notify') {
      const title = args.join(' ') || (typeof flags.title === 'string' ? flags.title : '');
      const d = warn(await call('POST', '/phone/notify', { title, text: typeof flags.text === 'string' ? flags.text : '', link: flags.link || '' }));
      return done(d, d.delivered === 'now' ? 'Sent to their phone.' : `Sent. It shows ${d.delivered}.`);
    }
    const asked = (d, what) => `${d.delivered === 'now' ? `${what} on their phone.` : `${what}; it shows ${d.delivered}.`} ${d.note}`;
    if (what === 'ask') {
      const question = args.join(' ');
      if (!question) fail('What is the question? e.g. beetle-interface phone ask "Book the 7pm table?"');
      // Answers are separated by commas, or by | when one has a comma in it.
      const list = typeof flags.options === 'string' ? flags.options.split(flags.options.includes('|') ? '|' : ',').map((o) => o.trim()).filter(Boolean) : [];
      const d = warn(await call('POST', '/phone/ask', { question, options: list, text: typeof flags.text === 'string' ? flags.text : '' }));
      return done(d, asked(d, 'Asked'));
    }
    if (what === 'photo') {
      const prompt = args.join(' ') || (typeof flags.text === 'string' ? flags.text : '');
      if (!prompt) fail('A photo of what? e.g. beetle-interface phone photo "the label on the router"');
      const d = warn(await call('POST', '/phone/photo', { prompt }));
      return done(d, asked(d, 'Asked for it'));
    }
    if (what === 'alarm' || what === 'timer') {
      const label = typeof flags.label === 'string' ? flags.label : '';
      const timer = what === 'timer' ? args[0] : typeof flags.timer === 'string' ? flags.timer : undefined;
      if (what === 'timer' && !timer) fail('How long? e.g. beetle-interface phone timer 25m --label "Tea"');
      if (what === 'alarm' && !timer && !args[0]) fail('At what time? e.g. beetle-interface phone alarm 06:30 --label "Flight"');
      const body = timer ? { timer, label } : { time: args[0], days: typeof flags.days === 'string' ? flags.days.split(',') : [], label };
      const d = warn(await call('POST', '/phone/alarm', body));
      const a = d.alarm || {};
      const offered = a.timer ? `a ${spoken(a.timer)} timer` : `an alarm at ${a.time}${a.days?.length ? ` on ${a.days.join(', ')}` : ''}`;
      return done(d, asked(d, `Offered ${offered}`));
    }
    if (what === 'where') {
      if (flags.fresh) process.stderr.write('Asking their phone…\n');
      const d = await call('GET', `/phone/where${flags.fresh ? '?fresh=1' : ''}`);
      return done(d, whereLine(d) + (d.pending ? `\n${d.note}` : ''));
    }
    if (what === 'places') {
      const [act, name] = args;
      if (!act) {
        const d = await call('GET', '/phone/places');
        return done(d, d.places.map((p) => `${p.name.padEnd(16)} ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}  within ${p.radius} m  (saved by ${p.set_by})`).join('\n') || 'No places yet. Save one: beetle-interface phone places set office --lat … --lng …, or ask them to save it in Beetle on their phone.');
      }
      if (!name) fail('Which place? e.g. beetle-interface phone places set office --here');
      if (act === 'rm') {
        const d = await call('DELETE', `/phone/places/${encodeURIComponent(name)}`);
        return done(d, `Removed ${name}${d.removed_rules ? `, and the ${d.removed_rules} rule${d.removed_rules === 1 ? '' : 's'} on it` : ''}.`);
      }
      if (act !== 'set') fail('Say set or rm: beetle-interface phone places set NAME --lat N --lng N');
      const body = flags.here ? { here: true } : { lat: Number(flags.lat), lng: Number(flags.lng) };
      if (!flags.here && (flags.lat === undefined || flags.lng === undefined)) fail('Where is it? Give --lat and --lng, or --here for where their phone is now.');
      if (flags.radius !== undefined) body.radius = Number(flags.radius);
      const d = warn(await call('PUT', `/phone/places/${encodeURIComponent(name)}`, body));
      return done(d, `Saved ${name} (within ${d.place.radius} m).`);
    }
    if (what === 'rules') {
      const [act, ruleId] = args;
      if (!act) {
        const d = await call('GET', '/phone/rules');
        return done(d, d.rules.map(ruleLine).join('\n') || 'You have no rules on their phone.');
      }
      if (act === 'rm') {
        if (!ruleId) fail('Which rule? Give its id (beetle-interface phone rules lists them).');
        return done(await call('DELETE', `/phone/rules/${encodeURIComponent(ruleId)}`), `Rule ${ruleId} removed.`);
      }
      if (act !== 'add') fail('Say add or rm: beetle-interface phone rules add --place office --title "Meeting at 12"');
      let when;
      if (typeof flags.place === 'string') when = { kind: 'place', place: flags.place, event: flags.leave ? 'exit' : 'enter' };
      else if (typeof flags.near === 'string') when = { kind: 'near', what: flags.near, ...(typeof flags.within === 'string' ? { within: Number(flags.within) } : {}), ...(typeof flags.again === 'string' ? { again: Number(flags.again) } : {}), ...(typeof flags.tags === 'string' ? { tags: flags.tags.split(',') } : {}) };
      else if (typeof flags.at === 'string') when = { kind: 'time', at: flags.at, ...(flags.tz ? { tz: flags.tz } : {}) };
      else if (typeof flags.daily === 'string') when = { kind: 'time', time: flags.daily, days: typeof flags.days === 'string' ? flags.days.split(',') : [], ...(flags.tz ? { tz: flags.tz } : {}) };
      else if (typeof flags.bluetooth === 'string') when = { kind: 'bluetooth', device: flags.bluetooth, event: flags.disconnect ? 'disconnect' : 'connect' };
      else if (typeof flags.wifi === 'string') when = { kind: 'wifi', network: flags.wifi, event: flags.disconnect ? 'disconnect' : 'connect' };
      else fail('When should it fire? --place NAME [--leave], --near KIND [--within M], --at WHEN, --daily HH:MM [--days mon,tue], --bluetooth DEVICE [--disconnect], or --wifi NETWORK [--disconnect]');
      const body = {
        when, label: typeof flags.label === 'string' ? flags.label : '',
        notify: { title: typeof flags.title === 'string' ? flags.title : '', text: typeof flags.text === 'string' ? flags.text : '' },
        ting: !flags.silent, once: !!flags.once,
      };
      const d = warn(await call('POST', '/phone/rules', body));
      return done(d, `Rule ${d.rule.id} set: ${ruleText(d.rule)}`);
    }
    if (what === 'events') {
      const d = await call('GET', '/phone/events');
      const why = (e) => (e.place ? ` (${e.event === 'exit' ? 'left' : 'reached'} ${e.place})` : e.near ? ` (near ${e.near.name}${e.near.meters != null ? `, ${e.near.meters} m` : ''})` : e.device ? ` (${e.event === 'disconnect' ? 'disconnected from' : 'connected to'} ${e.device})` : e.network ? ` (${e.event === 'disconnect' ? 'left' : 'joined'} Wi-Fi ${e.network})` : '');
      const line = (e) => `${e.at}  ${e.source ? `${e.carbon || d.carbon} · ${deviceName(e.source)}  ` : ''}${e.kind === 'place' ? `${e.event === 'exit' ? 'left' : 'reached'} ${e.place}`
        : e.kind === 'rule' ? `rule ${e.rule} fired${why(e)}`
          : e.kind === 'location' ? `said where it is${e.found ? '' : ' (no fix)'}`
          : e.kind === 'wifi' ? `${e.event === 'disconnect' ? 'left' : 'joined'} Wi-Fi ${e.network || ''}`
            : e.kind === 'answer' ? (e.dismissed ? `${e.answer} swiped away` : `${e.answer} answered: ${e.choice}`)
              : e.kind === 'widget' ? (e.button ? `widget ${e.widget}: tapped ${e.button}` : `widget ${e.widget}: ${e.checked ? 'ticked' : 'unticked'} ${e.row}`)
                : e.kind}`;
      return done(d, d.events.map(line).join('\n') || 'Nothing from their phone yet.');
    }
    if (what === 'widgets') {
      const d = await call('GET', '/phone/widgets');
      return done(d, [d.widgets.map(widgetLine).join('\n') || 'You have no widgets on their phone. Make one: beetle-interface phone widget set ID --title …', spotLines(d.spots)].join('\n'));
    }
    if (what === 'widget') {
      const [act, wid, file] = args;
      if (!act) fail('Say set, show, spots, place, offer or rm: beetle-interface phone widget set bus --title "Bus 42" --value "7 min" --label "next bus"');
      if (act === 'spots') { const d = await call('GET', '/phone/widgets'); return done({ spots: d.spots }, spotLines(d.spots)); }
      if (!wid) fail(`Which widget? Give it a short id: beetle-interface phone widget ${act} bus …`);
      const route = `/phone/widgets/${encodeURIComponent(wid)}`;
      if (act === 'show') {
        const d = await call('GET', route);
        return console.log(JSON.stringify(flags.json ? d : d.widget, null, 1));
      }
      if (act === 'rm') return done(await call('DELETE', route), `Widget ${wid} removed from their phone.`);
      if (act === 'offer') { const d = warn(await call('POST', `${route}/offer`)); return done(d, d.note); }
      if (act === 'place') {
        if (typeof flags.spot !== 'string') fail('Which spot? --spot names it: beetle-interface phone widget spots lists them.');
        const d = await call('PUT', `${route}/spot`, { spot: flags.spot });
        return done(d, d.note);
      }
      if (act !== 'set') fail('Say set, show, spots, place, offer or rm.');
      const d = warn(await call('PUT', route, { ...widgetBody(file), ...(flags.quiet ? { quiet: true } : {}) }));
      return done(d, `${d.new ? 'Made' : 'Changed'} your widget “${d.widget.title}”. ${d.note}`);
    }
    if (what === 'live') {
      const [act, lid, file] = args;
      if (!act) {
        const d = await call('GET', '/phone/live');
        return done(d, d.lives.map(liveLine).join('\n') || (d.iphone
          ? 'You have no Live Activity on their lock screen. Start one: beetle-interface phone live set ID --title … --value …'
          : 'Their phone is an Android phone: a Live Activity is something only an iPhone or iPad has. A widget does much the same: beetle-interface phone widget set ID --title …'));
      }
      if (!['set', 'end'].includes(act)) fail('Say set or end: beetle-interface phone live set cab --title "Cab to the airport" --value "4 min" --label away');
      if (!lid) fail(`Which one? Give it a short id: beetle-interface phone live ${act} cab …`);
      const route = `/phone/live/${encodeURIComponent(lid)}`;
      if (act === 'end') {
        const last = liveBody(file, false);
        const d = await call('DELETE', route, { ...last, ...(typeof flags.keep === 'string' ? { keep: flags.keep } : {}) });
        return done(d, d.note);
      }
      const d = warn(await call('PUT', route, { ...liveBody(file, true), ...(typeof flags.alert === 'string' ? { alert: flags.alert } : {}) }));
      return done(d, `${d.new ? 'Started' : 'Changed'} your Live Activity “${d.live.title}”. ${d.note}`);
    }
    return fail(`There is no "phone ${what}" command.`, 'beetle-interface --help lists them.');
  }

  // A Live Activity's description: a JSON file (or - for standard input), else the flags.
  function liveBody(file, needsTitle) {
    if (file) {
      const raw = readContent({}, file);
      try { return JSON.parse(raw); } catch (e) { return fail(`That isn't JSON: ${e.message}`, 'A Live Activity is { "title": …, "value": …, "label": …, "progress": … }: beetle-interface docs shows every part.'); }
    }
    const pick = (k) => (typeof flags[k] === 'string' ? flags[k] : undefined);
    const body = {
      title: pick('title'), note: pick('note'), icon: pick('icon'), tone: pick('tone'), value: pick('value'), countdown: pick('countdown'),
      label: pick('label'), progress: pick('progress'), progress_label: pick('progress-label'),
    };
    if (needsTitle && !body.title) fail('A Live Activity needs a title: --title "Cab to the airport" (or give its JSON in a file, or - for standard input).');
    return Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
  }

  function liveLine(l) {
    const shows = l.countdown ? `counts down to ${l.countdown}` : l.value ? `shows ${l.value}${l.label ? ` ${l.label}` : ''}` : 'shows its title';
    return `${l.id.padEnd(16)} “${l.title}”: ${shows}; ${l.showing ? 'up on their lock screen' : 'not up yet (it comes up when Beetle reaches their iPhone)'}; ends by itself ${l.ends_at}`;
  }

  // A widget's description: a JSON file (or - for standard input), else the flags.
  function widgetBody(file) {
    if (file) {
      const raw = readContent({}, file);
      try { return JSON.parse(raw); } catch (e) { return fail(`That isn't JSON: ${e.message}`, 'A widget is { "title": …, "value": …, "rows": [ … ], "buttons": [ … ] }: beetle-interface docs shows every part.'); }
    }
    const pick = (k) => (typeof flags[k] === 'string' ? flags[k] : undefined);
    const body = {
      title: pick('title'), note: pick('note'), icon: pick('icon'), tone: pick('tone'), value: pick('value'), countdown: pick('countdown'),
      label: pick('label'), progress: pick('progress'), progress_label: pick('progress-label'), link: pick('link'),
      rows: flags.list.filter(([k]) => k !== 'button').map(([k, v]) => (k === 'row' ? v : { text: v, check: k === 'done' })),
      buttons: flags.list.filter(([k]) => k === 'button').map(([, v]) => v),
    };
    if (!body.title) fail('A widget needs a title: --title "Bus 42" (or give its JSON in a file, or - for standard input).');
    return Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
  }

  // The Beetle widgets on their home screens, one a line.
  function spotLines(spots) {
    if (!spots?.length) return 'Spots: none. They have no Beetle widget on a home screen yet (or their app is from before spots).';
    return `Spots (each a Beetle widget on a home screen):\n${spots.map((x) => `  ${x.spot.padEnd(14)} ${x.size.padEnd(7)} ${x.widget ? `${x.widget} ` : ''}on ${x.phone}: ${x.shows ? `shows ${x.shows}` : 'empty'}${x.pinned ? ' (their own choice)' : ''}`).join('\n')}`;
  }

  function widgetLine(w) {
    const shows = w.layout || w.layouts ? 'its own design' : w.countdown ? `counts down to ${w.countdown}` : w.value ? `shows ${w.value}${w.label ? ` ${w.label}` : ''}` : `${w.rows.length} row${w.rows.length === 1 ? '' : 's'}`;
    return `${w.id.padEnd(16)} “${w.title}”: ${shows}; ${w.placed ? `on their home screen${w.spots?.length ? ` (${w.spots.join(', ')})` : ''}` : 'not on their home screen'}; changed ${w.updated_at}`;
  }
}

main().catch((e) => fail(e.message || String(e)));
