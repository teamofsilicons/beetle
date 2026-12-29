// The newer half of beetle-interface phone: a phone's calendar, reminders, contacts, health data, photos, media,
// clipboard and the device itself; what it tells of itself; and rules that wait for several things at once.
// What Beetle answers is in server/actions.js and server/conditions.js.
const fs = require('node:fs');
const path = require('node:path');

const HELP = `  beetle-interface phone signals                what their devices tell of themselves: battery, network, motion…
  beetle-interface phone calendar [--from DAY] [--to DAY] [--days N] [--query Q]
  beetle-interface phone calendar add TITLE --start '2026-12-26 10:00' [--end WHEN | --minutes 30] [--all-day]
                    [--location L] [--notes N] [--remind MIN] [--calendar NAME]
  beetle-interface phone calendar change ID [the same] | rm ID
  beetle-interface phone reminders [--list NAME] [--done]
  beetle-interface phone reminders add TITLE [--due WHEN] [--notes N] [--list NAME] | done ID | change ID … | rm ID
  beetle-interface phone contacts [NAME | NUMBER | EMAIL] [--limit N]
  beetle-interface phone health steps|sleep|workouts|heart-rate [--days N]
  beetle-interface phone photos [--limit N] | photos get ID [FILE] | photos pick [FILE]     what they chose to show you
  beetle-interface phone media [play|pause|next|previous|volume N]    what is playing (alone: just says)
  beetle-interface phone clipboard | clipboard write TEXT
  beetle-interface phone device | device torch on|off | device brightness 40 | device volume 40 | device ringer|dnd on|off
  beetle-interface phone sensors | phone apps
  beetle-interface phone action ID [--wait S]   what came of one that was not done at once
                    each waits up to 25 s for the phone (--wait S); after that, or when it needs their tap, you hear back`;

const RULES = `                    Several together mean all of them at once, and fire as that begins to hold:
                    --between 15:00-16:00  --near "flower shop" --beside river [--beside-within M]  --app NAME  --no-app NAME
                    --battery-below 20  --battery-above 80  --charging  --not-charging  --signal motion=walking|steps>5000
                    --any: any one of them is enough. --when (FILE | JSON): the whole of it, nested, with all, any and not`;

const VALUES = ['between', 'beside', 'beside-within', 'app', 'no-app', 'battery-below', 'battery-above', 'signal', 'when', 'start', 'end', 'from', 'to', 'minutes', 'location', 'notes', 'remind', 'calendar',
  'query', 'list', 'due', 'priority', 'limit', 'size', 'url', 'wait'];
// What a rule waits for, in the order it was written.
const CONDITIONS = new Set(['place', 'near', 'at', 'daily', 'bluetooth', 'wifi', 'between', 'app', 'no-app', 'battery-below', 'battery-above', 'charging', 'not-charging', 'signal']);

const PARTS = { sensors: 'Sensors', apps: 'Installed apps', calendar: 'Calendar', reminders: 'Reminders', contacts: 'Contacts', health: 'Health', photos: 'Photos', media: 'Media', device: 'Device', clipboard: 'Clipboard' };

// The `when` of a rule from its flags. `given`: [[flag, value], …] as they were written.
function whenFrom(given, flags, fail) {
  const s = (k) => (typeof flags[k] === 'string' ? flags[k] : undefined);
  if (s('when') !== undefined) {
    const v = s('when').trim();
    let text = v;
    if (!v.startsWith('{')) { try { text = fs.readFileSync(v === '-' ? 0 : v, 'utf8'); } catch (e) { fail(`Can't read ${v}: ${e.code || e.message}`); } }
    try { return JSON.parse(text); } catch (e) { return fail(`That is not JSON: ${e.message}`); }
  }
  const days = s('days') ? s('days').split(',') : [];
  const tz = flags.tz ? { tz: flags.tz } : {};
  const one = {
    place: (v) => ({ kind: 'place', place: v, event: flags.leave ? 'exit' : 'enter' }),
    near: (v) => ({ kind: 'near', what: v, ...(s('within') ? { within: Number(s('within')) } : {}), ...(s('again') ? { again: Number(s('again')) } : {}), ...(s('tags') ? { tags: s('tags').split(',') } : {}),
      ...(s('beside') ? { beside: { what: s('beside'), ...(s('beside-within') ? { within: Number(s('beside-within')) } : {}) } } : {}) }),
    at: (v) => ({ kind: 'time', at: v, ...tz }),
    daily: (v) => ({ kind: 'time', time: v, days, ...tz }),
    bluetooth: (v) => ({ kind: 'bluetooth', device: v, event: flags.disconnect ? 'disconnect' : 'connect' }),
    wifi: (v) => ({ kind: 'wifi', network: v, event: flags.disconnect ? 'disconnect' : 'connect' }),
    between: (v) => { const m = /^\s*(\d{1,2}(?::\d{2})?)\s*(?:-|–|to|and)\s*(\d{1,2}(?::\d{2})?)\s*$/.exec(v); if (!m) return fail(`“${v}” is not a part of the day.`, 'Like --between 15:00-16:00.'); const [from, to] = [m[1], m[2]].map((x) => (x.includes(':') ? x : `${x}:00`)); return { kind: 'between', from, to, days, ...tz }; },
    app: (v) => ({ kind: 'app', name: v, installed: true }),
    'no-app': (v) => ({ kind: 'app', name: v, installed: false }),
    'battery-below': (v) => ({ kind: 'battery', below: v }),
    'battery-above': (v) => ({ kind: 'battery', above: v }),
    charging: () => ({ kind: 'charging', on: true }),
    'not-charging': () => ({ kind: 'charging', on: false }),
    signal: (v) => { const m = /^\s*([\w-]+)\s*(=|>|<)\s*(.+?)\s*$/.exec(v); if (!m) return fail(`“${v}” is not a signal.`, 'Like --signal motion=walking or --signal "steps>5000".'); return { kind: 'signal', name: m[1], [{ '=': 'is', '>': 'above', '<': 'below' }[m[2]]]: m[3] }; },
  };
  const list = given.map(([k, v]) => { if (v === '' || (v === true && !['charging', 'not-charging'].includes(k))) fail(`--${k} needs a value.`); return one[k](v); });
  if (s('beside') && !list.some((w) => w.kind === 'near')) fail('--beside goes with --near: near what, that is beside it?');
  if (!list.length) fail('When should it fire? --place NAME [--leave], --near KIND [--beside KIND], --between 15:00-16:00, --at WHEN, --daily HH:MM [--days mon,tue], --bluetooth DEVICE [--disconnect], --wifi NETWORK [--disconnect], --app NAME, --no-app NAME, --battery-below N, --charging or --signal NAME=VALUE.', 'Several mean all of them together (--any: one is enough).');
  if (list.length === 1) return list[0];
  return { [flags.any ? 'any' : 'all']: list, ...(s('again') ? { again: Number(s('again')) } : {}) };
}

// A moment as it is written on the device's own clock: "2026-12-26T10:00:00+05:30" -> "Sat 26 Dec, 10:00".
function moment(v, tz) {
  const d = new Date(v);
  if (!v || Number.isNaN(d.getTime())) return String(v ?? '');
  try { return d.toLocaleString('en-GB', { ...(tz ? { timeZone: tz } : {}), weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return String(v); }
}

// What a phone answered, a line for each thing. What it does not know it prints as it is.
function lines(part, action, r, tz) {
  const at = (v) => moment(v, tz);
  const join = (...x) => x.filter(Boolean).join('  ');
  const event = (e) => join(e.id, e.all_day ? `${at(e.start).split(',')[0]}, all day` : `${at(e.start)}${e.end ? ` to ${at(e.end).split(', ').at(-1)}` : ''}`, e.title, e.location && `(${e.location})`);
  const todo = (t) => join(t.id, t.done ? '[x]' : '[ ]', t.title, t.due && `due ${at(t.due)}`, t.list && `(${t.list})`);
  const word = part === 'calendar' ? event : todo;
  if (r === null || r === undefined) return 'Done.';
  if (typeof r !== 'object') return String(r);
  if (r.empty === true && r.note) return r.note;
  for (const k of ['added', 'changed', 'removed']) if (r[k] && typeof r[k] === 'object') return `${k[0].toUpperCase()}${k.slice(1)}: ${word(r[k])}`;
  const list = r.events ?? r.reminders ?? r.contacts ?? r.days ?? r.nights ?? r.workouts ?? r.photos;
  if (Array.isArray(list)) {
    if (!list.length) return { calendar: 'Nothing in their calendar then.', reminders: 'No reminders.', contacts: 'Nobody by that.', photos: 'They show you no photos.' }[part] || 'Nothing.';
    const say = part === 'calendar' || part === 'reminders' ? word
      : part === 'contacts' ? (c) => join(c.name, c.nickname && `“${c.nickname}”`, c.company !== c.name && c.company, ...(c.phones || []), ...(c.emails || []), c.birthday && `born ${c.birthday}`, ...(c.addresses || []))
        : part === 'photos' ? (p) => join(p.id, at(p.at), p.width && `${p.width}×${p.height}`)
          : r.nights ? (n) => join(n.day, `${n.hours} h`, n.from && `${at(n.from).split(', ').at(-1)} to ${at(n.to).split(', ').at(-1)}`)
            : r.workouts ? (w) => join(at(w.at), w.kind, `${w.minutes} min`, w.km && `${w.km} km`, w.kcal && `${w.kcal} kcal`)
              : (d) => Object.values(d).join('  ');
    return `${list.map(say).join('\n')}${r.more ? '\n(there are more: ask for fewer days, or say what you look for)' : ''}`;
  }
  if (Array.isArray(r.installed)) return r.installed.join('\n') || 'None that it can tell of.';
  if (part === 'clipboard' && typeof r.text === 'string') return r.text;
  if (part === 'media' && r.state) return [join(r.state, r.title && `“${r.title}”`, r.artist && `by ${r.artist}`, r.app && `(${r.app})`, r.volume !== undefined && `volume ${r.volume}%`), r.note].filter(Boolean).join('\n');
  return Object.entries(r).filter(([, v]) => v !== null).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n');
}

// Saves the pictures an answer has, and says where.
function pictures(r, file, fail) {
  const all = r?.image ? [r] : (r?.photos || r?.images || []).filter((p) => p?.image);
  return all.map((p, i) => {
    const m = /^data:image\/(\w+);base64,(.+)$/s.exec(p.image);
    if (!m) return fail('Their phone sent something that is not a picture.');
    const kind = m[1] === 'jpeg' ? '.jpg' : `.${m[1]}`;
    const base = file || `photo-${Date.now()}${kind}`;
    const to = path.resolve(i ? base.replace(/(\.\w+)?$/, (x) => `-${i + 1}${x || kind}`) : base);
    fs.writeFileSync(to, Buffer.from(m[2], 'base64'));
    return to;
  });
}

const on = (v, fail) => { if (v === undefined || ['on', 'yes', 'true'].includes(v)) return true; if (['off', 'no', 'false'].includes(v)) return false; return fail(`Say on or off, not “${v}”.`); };
const number = (v, what, fail) => { const n = Number(String(v ?? '').replace(/%$/, '')); if (v === undefined || !Number.isFinite(n)) fail(`${what}, as a number.`); return n; };

// The words of a command -> { action, args, file }.
function asked(part, words, flags, fail) {
  const [act, ...rest] = words;
  const args = {};
  const take = (...keys) => { for (const k of keys) if (typeof flags[k] === 'string') args[k] = ['days', 'minutes', 'remind', 'limit', 'priority', 'size'].includes(k) ? number(flags[k], `--${k}`, fail) : flags[k]; };
  const needId = () => { if (!rest[0]) fail(`Which one? Give its ID: beetle-interface phone ${part} lists them.`); args.id = rest[0]; };
  const title = (from) => { const t = rest.slice(from).join(' ') || flags.title; if (typeof t === 'string' && t) args.title = t; };
  if (part === 'calendar' || part === 'reminders') {
    const fields = part === 'calendar' ? ['start', 'end', 'minutes', 'location', 'notes', 'url', 'remind', 'calendar'] : ['due', 'notes', 'list', 'priority'];
    if (!act || act === 'list') { take('from', 'to', 'days', 'query', 'list'); if (flags.done) args.done = true; return { action: 'list', args }; }
    if (act === 'add') { title(0); if (!args.title) fail('What is it called?'); take(...fields); if (flags['all-day']) args.all_day = true; if (part === 'calendar' && !args.start) fail('When does it start? --start "2026-12-26 10:00" on their clock, or --start 2026-12-26 --all-day.'); return { action: 'add', args }; }
    if (act === 'change') { needId(); title(1); take(...fields); return { action: 'change', args }; }
    if (act === 'done' && part === 'reminders') { needId(); return { action: 'done', args: { ...args, on: on(rest[1], fail) } }; }
    if (['rm', 'remove'].includes(act)) { needId(); return { action: 'remove', args }; }
    return fail(`There is no phone ${part} ${act}.`, `list, add, change${part === 'reminders' ? ', done' : ''} or rm.`);
  }
  if (part === 'contacts') { take('limit'); const query = (act === 'search' || act === 'list' ? rest : words).join(' ') || flags.query; return query ? { action: 'search', args: { query, ...args } } : { action: 'list', args }; }
  if (part === 'health') { const what = (act || '').replace(/-/g, '_'); if (!['steps', 'sleep', 'workouts', 'heart_rate'].includes(what)) fail('Which? beetle-interface phone health steps, sleep, workouts or heart-rate [--days N].'); take('days', 'from', 'to'); return { action: 'read', args: { what, ...args } }; }
  if (part === 'photos') {
    take('limit', 'size');
    if (!act || act === 'list') return { action: 'list', args };
    if (act === 'get') { needId(); return { action: 'get', args, file: rest[1] }; }
    if (act === 'pick') return { action: 'pick', args, file: rest[0] };
    return fail(`There is no phone photos ${act}.`, 'list, get ID [FILE] or pick [FILE].');
  }
  if (part === 'media') { const a = act || 'now'; if (!['now', 'play', 'pause', 'next', 'previous', 'volume'].includes(a)) fail(`There is no phone media ${a}.`, 'play, pause, next, previous, volume N; alone, what is playing.'); return { action: a, args: a === 'volume' ? { level: number(rest[0], 'How loud, 0 to 100', fail) / 100 } : {} }; }
  if (part === 'clipboard') { if (!act || act === 'read') return { action: 'read', args }; if (act !== 'write') fail('beetle-interface phone clipboard reads it; phone clipboard write TEXT copies.'); const text = rest.join(' ') || flags.text; if (typeof text !== 'string' || !text) fail('Copy what?'); return { action: 'write', args: { text } }; }
  if (part === 'device') {
    if (!act || act === 'state') return { action: 'state', args };
    if (act === 'torch' || act === 'dnd') return { action: act, args: { on: on(rest[0], fail) } };
    if (act === 'ringer') return { action: act, args: ['silent', 'vibrate', 'normal'].includes(rest[0]) ? { mode: rest[0] } : { mode: on(rest[0], fail) ? 'normal' : 'silent' } };
    if (act === 'brightness' || act === 'volume') return { action: act, args: { level: number(rest[0], `The ${act}, 0 to 100`, fail) / 100 } };
    return fail(`There is no phone device ${act}.`, 'torch, brightness, volume, ringer or dnd; alone, how it is.');
  }
  return { action: part === 'apps' ? 'list' : 'read', args };
}

// One of the parts, or `action`: true when it was one of these commands.
async function run({ what, args, flags, call, done, fail }) {
  const wait = flags.wait === undefined ? undefined : number(flags.wait, 'How many seconds to wait', fail);
  let d;
  let file;
  if (what === 'action') {
    if (!args[0]) fail('Which one? Give its ID, p_….');
    d = await call('GET', `/phone/actions/${encodeURIComponent(args[0])}${wait === undefined ? '' : `?wait=${wait}`}`);
    file = args[1];
  } else if (Object.hasOwn(PARTS, what)) {
    const a = asked(what, args, flags, fail);
    file = a.file;
    d = await call('POST', '/phone/actions', { part: what, action: a.action, args: a.args, ...(typeof flags.why === 'string' ? { why: flags.why } : {}), ...(wait === undefined ? {} : { wait }) });
  } else return false;
  if (['failed', 'refused', 'expired'].includes(d.state)) {
    if (flags.json) { console.log(JSON.stringify(d)); process.exitCode = 1; return true; }
    fail(d.state === 'expired' ? 'Their phone did not do it in time, so it was dropped.' : d.error || 'It was not done.');
  }
  if (d.state !== 'done') { done(d, `${d.note} (${d.id})`); return true; }
  if (!flags.json) {
    const saved = pictures(d.result, file, fail);
    if (saved.length) { console.log(saved.join('\n')); return true; }
  }
  done(d, lines(d.part, d.action, d.result, d.tz));
  return true;
}

// What they chose for a part, where their app knows of choices; undefined where it does not.
function chosen(a, folders = []) {
  if (a.choice === undefined || a.state === 'off') return undefined;
  if (a.choice === 'always') return 'Always allow';
  if (a.choice === 'ask') return 'Ask each time: they are asked as you use it';
  if (a.choice === 'folders') return `Always allow in ${folders.join(', ')}; Ask each time elsewhere`;
  if (a.choice === 'deny') return 'Deny (only they can change that)';
  return a.first ? 'not chosen yet: just use it, and they are asked' : undefined;
}

const SIGNALS = { battery: (v) => `battery ${Math.round(v * 100)}%`, charging: (v) => (v ? 'charging' : 'not charging'), volume: (v) => `volume ${Math.round(v * 100)}%`, apps: (v) => `apps: ${v.join(', ') || 'none it can tell of'}` };
function signalLines(d) {
  return d.devices.map((p) => {
    const s = Object.entries(p.signals || {});
    const rest = s.filter(([k]) => k !== 'apps').map(([k, v]) => (SIGNALS[k] ? SIGNALS[k](v) : `${k.replace(/_/g, ' ')} ${v === true ? 'on' : v === false ? 'off' : v}`));
    const apps = (p.signals || {}).apps;
    return [`${p.id}  ${p.name} (${p.kind || p.platform || 'Android phone'})`, s.length ? `  ${rest.join(' · ')}` : '  tells nothing of itself yet', ...(apps ? [`  ${SIGNALS.apps(apps)}`] : [])].join('\n');
  }).join('\n');
}

module.exports = { HELP, RULES, VALUES, CONDITIONS, PARTS, whenFrom, run, signalLines, lines, chosen };
