// beetle-interface, the half about chats: how one looks and what it can do, for a carbon or a whole
// group. Every command says whose it changed. What Beetle answers is in server/interface-routes.js.
const fs = require('node:fs');
const path = require('node:path');

const HELP = `
Look first
  beetle-interface whoami                       whose interfaces you can change: carbons, and groups you are in
  beetle-interface show [ID]                    what one is made of now; with a panel's, action's or block's ID, all of it
  beetle-interface screenshot [--size mobile] [-o FILE]   see it as they do (--draft: your draft; --open ID: a panel opened)
  beetle-interface docs [standard|mobile]       the guide; the parts every app draws; making it work on phones
  beetle-interface features                     everything Beetle can do, and which of it your custodian uses already

Whose (any command below; your custodian when you name nobody)
  --carbon c:ana                                Ana's chat with you. Only she sees it
  --group g:trip                                a group you are in. Everyone in it sees the same one

Buttons and panels, on the web, Mac, Windows, Android and iPhone
  beetle-interface action put ID --label L [--icon I] [--place header|composer|message]
                    (--opens PANEL | --sends TEXT | --tells) [--color C] [--on desktop|mobile]
  beetle-interface panel put ID (FILE | -) [--title T] [--icon I] [--place sheet|sidebar|banner] [--on desktop|mobile]
                                                FILE is JSON: beetle-interface docs standard has examples
                                                They can make a sidebar wider and put it away. --no-resize, --no-toggle: not this one
  beetle-interface action rm ID | panel rm ID
  beetle-interface theme set accent=violet --everywhere      also: bg bubble reply
  beetle-interface hide model call --everywhere
  beetle-interface standard show | set FILE | clear          all of these at once, as JSON

HTML, on the web only
  beetle-interface components [NAME]            Silicon UI parts to use in it: <sx-button>, <sx-card>, <sx-tabs>…
  beetle-interface block put ID [--slot SLOT] [--title T] [--order N] (FILE | - | --text HTML)
                                                --slot sidebar is beside the chat: --no-resize and --no-toggle here too
  beetle-interface block rm ID                  take a block away
  beetle-interface block ls
  beetle-interface css  (set|append) (FILE | - | --text CSS)      restyle anything
  beetle-interface js   (set|append) (FILE | - | --text JS)       scripts; they can use window.beetle
  beetle-interface head (set|append) (FILE | - | --text HTML)     fonts, meta, libraries
  beetle-interface theme set NAME=VALUE ...     accent=#ff6b35 bg=#fffaf5 radius=4px font='Georgia, serif'
  beetle-interface title TEXT                   the name shown at the top of the chat
  beetle-interface page set (FILE | -)          replace the whole chat with your own page

Remove and undo
  beetle-interface hide PART ...                header avatar status model call settings activity composer messages
  beetle-interface unhide PART ...
  beetle-interface theme reset | title reset | page reset | css set --text '' | js set --text ''
  beetle-interface reset                        back to the chat as Beetle makes it

Drafts and versions (a change is live at once; add --draft to any of the commands above to keep it to yourself)
  beetle-interface draft                        what is in your draft (draft update: take in others' changes; draft discard)
  beetle-interface commit -m "What it does"     keep your draft as a numbered version. Nobody sees it yet
  beetle-interface live N [--parity "…"]        show version N. New on a desktop? Say that web, macOS and Windows match
  beetle-interface log                          every version: who made it, and which one is live
  beetle-interface diff [A] [B]                 what changed between two (numbers, live or draft)
  beetle-interface checkout N                   version N as your draft

Talk and remember
  beetle-interface say TEXT                     put a message from you in the chat, unprompted
  beetle-interface toast TEXT                   a brief notice on their screen
  beetle-interface storage get [KEY]            values the interface and you share
  beetle-interface storage set KEY VALUE        VALUE is JSON, or plain text
  beetle-interface storage rm KEY
`;
const VALUES = ['group', 'base', 'message', 'parity', 'size', 'open', 'out', 'file', 'opens', 'sends', 'color', 'on'];
const SHORT = { '-m': 'message', '-o': 'out', '-f': 'file' };
const COMMANDS = ['docs', 'features', 'whoami', 'show', 'screenshot', 'components', 'action', 'panel', 'standard', 'css', 'js', 'head', 'page', 'block', 'hide', 'unhide', 'theme', 'title', 'reset',
  'draft', 'commit', 'live', 'log', 'diff', 'checkout', 'say', 'toast', 'storage'];
const DRAFTED = new Set(['action', 'panel', 'standard', 'css', 'js', 'head', 'page', 'block', 'hide', 'unhide', 'theme', 'title', 'reset']);

const id = (v) => encodeURIComponent(v);

async function run({ cmd, sub, args, flags, login, fail, readContent }) {
  const rest = args;
  if (flags.group === '' || flags.group === true) fail('Give a group’s ID after --group.', 'See yours with: beetle-interface whoami');
  if (flags.draft && ![...DRAFTED, 'show', 'screenshot'].includes(cmd)) fail(`--draft doesn’t go with ${cmd}.`, 'It goes with the commands that change how a chat looks, and with show and screenshot.');
  const target = flags.group ? ` --group ${flags.group}` : flags.carbon ? ` --carbon ${flags.carbon}` : '';

  // ---------- what it last saw of a group's, so it never writes over what it has not seen ----------

  const seenFile = login.file ? path.join(path.dirname(login.file), 'interface-seen.json') : null;
  const seenAll = () => { try { return JSON.parse(fs.readFileSync(seenFile, 'utf8')) || {}; } catch { return {}; } };
  const seenKey = `${login.silicon || ''} ${flags.group}`;
  function saw(d) {
    if (!flags.group || !seenFile || !/^\d+(\.\d+)?$/.test(d?.seen)) return;
    try { fs.writeFileSync(seenFile, `${JSON.stringify({ ...seenAll(), [seenKey]: d.seen }, null, 1)}\n`, { mode: 0o600 }); } catch { /* a folder it can't write: it is asked to look again */ }
  }

  // ---------- asking Beetle ----------

  async function call(method, route, body, { base = false } = {}) {
    const params = new URLSearchParams();
    if (flags.carbon) params.set('carbon', flags.carbon);
    if (flags.group) params.set('group', flags.group);
    if (flags.draft && !/[?&]draft=/.test(route)) params.set('draft', '1');
    if (base) {
      const from = flags.base ?? (flags.group ? seenAll()[seenKey] : undefined);
      if (from !== undefined) params.set('base', String(from));
    }
    const q = params.size ? (route.includes('?') ? '&' : '?') + params : '';
    let res;
    try {
      res = await fetch(`${login.url}/api/interface/v1${route}${q}`, {
        method,
        headers: { Authorization: `Bearer ${login.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      return fail(`Can't reach Beetle at ${login.url}.`, 'Is the Beetle host running?', 3);
    }
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    if (!res.ok) {
      const e = data.error || {};
      // What others did, in words: having read it, the same command goes through.
      if (e.code === 'stale' && e.details) {
        for (const c of e.details.changes || []) process.stderr.write(`  ${c.by || 'Someone'}, ${ago(c.at)}: ${c.did === 'live' ? `put version ${c.version} live` : `version ${c.version}`}${c.what ? `. ${c.what}` : ''}${c.message && c.message !== c.what ? ` (“${c.message}”)` : ''}\n`);
        saw(e.details);
      }
      fail(e.message || `Beetle answered ${res.status}.`, e.hint);
    }
    return data;
  }
  const change = async (method, route, body) => {
    const d = await call(method, route, body, { base: true });
    if (!d.draft) saw(d);
    return d;
  };

  // ---------- saying it ----------

  const done = (data, line) => console.log(flags.json ? JSON.stringify(data) : line);
  const who = (d) => d.whose || d.carbon || 'them';
  // The line after a change: what, whose, and whether they see it.
  function said(d, line) {
    if (flags.json) return console.log(JSON.stringify(d));
    if (d.draft) {
      return console.log(`${line}. In your draft for ${who(d)}: nobody sees it yet.\n  See it: beetle-interface screenshot --draft${target}\n  Keep it: beetle-interface commit -m "…"${target}`);
    }
    console.log(d.same ? `${line}, as it already was, for ${who(d)} (version ${d.version}).` : `${line}. ${who(d).replace(/^the group/, 'The group')} sees it now (version ${d.version}).`);
    for (const n of d.notes || []) console.log(`Note: ${n}`);
    return undefined;
  }
  function ago(iso) {
    const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} minutes ago` : s < 129600 ? `${Math.round(s / 3600)} hours ago` : `${Math.round(s / 86400)} days ago`;
  }
  const HOW = { added: '+', removed: '-', changed: '~' };
  const list = (changes) => (changes || []).map((c) => `  ${HOW[c.how] || '~'} ${c.what}`);

  // ---------- what is given ----------

  function json(source, what) {
    const text = readContent(flags, source);
    try {
      const v = JSON.parse(text);
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch (e) { fail(`That is not JSON: ${e.message}`, `${what}: beetle-interface docs standard has examples.`); }
    return fail(`${what} is written as { … }.`, 'beetle-interface docs standard has examples.');
  }
  // --title, --icon… over what the file says.
  const given = (names) => Object.fromEntries(names.filter((n) => typeof flags[n] === 'string').map((n) => [n, flags[n]]));

  // A sidebar they can make wider and put away, or not: --no-resize, --no-toggle, and --resize, --toggle for later.
  const side = () => Object.fromEntries(['resize', 'toggle'].flatMap((k) => (flags[`no-${k}`] ? [[k, false]] : flags[k] ? [[k, true]] : [])));
  const stays = (x) => [x.resize === false && 'one width', x.toggle === false && 'always there'].filter(Boolean).map((w) => `, ${w}`).join('');

  const actionLine = (a) => `${a.id.padEnd(16)} “${a.label}” in the ${a.place === 'composer' ? 'message box' : a.place === 'message' ? 'menu of a message' : 'header'}, ${a.opens ? `opens ${a.opens}` : a.sends ? `sends “${a.sends}”` : 'tells you'}${a.on ? `, ${a.on} only` : ''}${a.by && flags.group ? ` (${a.by})` : ''}`;
  const panelLine = (p) => `${p.id.padEnd(16)} “${p.title}”, ${{ sheet: 'opened by an action', sidebar: 'a column beside the messages', banner: 'along the top' }[p.place]}${stays(p)}${p.on ? `, ${p.on} only` : ''}${p.by && flags.group ? ` (${p.by})` : ''}`;
  const blockLine = (b) => `${b.id.padEnd(20)} ${b.slot.padEnd(18)} ${b.html.length} characters${stays(b)}${b.title ? `  "${b.title}"` : ''}${b.by && flags.group ? ` (${b.by})` : ''}`;
  const look = async () => { const d = await call('GET', '/custom'); saw(d); return d; };

  switch (cmd) {
    case 'docs': {
      const d = await call('GET', `/docs${sub ? `?topic=${id(sub)}` : ''}`);
      return process.stdout.write(d.text);
    }
    case 'features': {
      const d = await call('GET', '/features');
      return flags.json ? done(d) : process.stdout.write(`${d.text}\nAlways current: ${d.page}\n`);
    }
    case 'whoami': {
      const d = await call('GET', '/whoami');
      if (flags.json || !d.people) return done(d, `${d.silicon} (${d.name}). You change the tab of: ${d.carbons.join(', ')}`);
      const wide = Math.max(...[...d.people, ...d.groups].map((x) => x.id.length));
      return console.log([
        `${d.silicon} (${d.name}). You can change what these see in their chat with you:`,
        ...d.people.map((p) => `  ${p.id.padEnd(wide)}  ${p.name}${p.custodian ? ' (your custodian, when you name nobody)' : ''}`),
        ...(d.groups.length ? ['And what everyone sees in these groups, together with the other silicons in them:', ...d.groups.map((g) => `  ${g.id.padEnd(wide)}  ${g.name}: ${g.members.filter((m) => m.id !== d.silicon).map((m) => `${m.name}${/^si:/.test(m.id) ? ' (silicon)' : ''}`).join(', ')}`)] : ['You are in no group with anyone here.']),
        ...(d.groups_missing ? ['Silicon DM did not say about every group just now, so some may be missing.'] : []),
        '', 'Say whose with --carbon c:… or --group g:… on any command.',
      ].join('\n'));
    }
    case 'show': {
      const d = await look();
      if (sub) {
        const found = [...d.standard.panels, ...d.standard.actions, ...d.blocks].find((x) => x.id === sub);
        if (!found) fail(`There is no panel, action or block “${sub}” for ${who(d)}.`, `See what there is: beetle-interface show${target}`);
        return console.log(found.html !== undefined && !flags.json ? found.html : JSON.stringify(found, null, 2));
      }
      if (flags.json) return console.log(JSON.stringify(d, null, 1));
      const size = (s) => (s ? `${s.length} characters` : 'empty');
      const s = d.standard;
      return console.log([
        `This is what ${who(d)} sees${d.showing === 'draft' ? ' if your draft goes live' : ''}.`,
        `version   ${d.version}${d.updatedAt ? `, changed ${d.updatedAt}` : ' (as Beetle makes it)'}${d.latest > d.live ? `; the newest is ${d.latest}, not live` : ''}${d.draft && d.showing !== 'draft' ? '; you have a draft (--draft shows it)' : ''}`,
        '', 'On the web, Mac, Windows and phones',
        `actions   ${s.actions.map(actionLine).join('\n          ') || '(none)'}`,
        `panels    ${s.panels.map(panelLine).join('\n          ') || '(none)'}`,
        `theme     ${Object.entries(s.theme).map(([k, v]) => `${k}=${v}`).join('  ') || '(default)'}`,
        `hidden    ${s.hidden.join(', ') || '(nothing)'}`,
        '', 'On the web only',
        `title     ${d.title || (flags.group ? '(the group’s name)' : '(your name)')}`,
        `theme     ${Object.entries(d.theme).map(([k, v]) => `${k}=${v}`).join('  ') || '(default)'}`,
        `hidden    ${d.hidden.join(', ') || '(nothing)'}`,
        `blocks    ${d.blocks.map((b) => `${b.id} in ${b.slot}`).join(', ') || '(none)'}`,
        `css       ${size(d.css)}`,
        `js        ${size(d.js)}`,
        `head      ${size(d.head)}`,
        `page      ${d.page ? `replaced (${d.page.length} characters)` : 'Beetle’s own'}`,
        '', `storage   ${Object.keys(d.storage).join(', ') || '(empty)'}`,
        '', 'One of them in full: beetle-interface show ID. All: --json. To see it: beetle-interface screenshot',
      ].join('\n'));
    }
    case 'screenshot': {
      const q = new URLSearchParams({ size: flags.size || 'desktop', ...(sub ? { version: sub } : {}), ...(flags.open ? { open: flags.open } : {}) });
      const d = await call('GET', `/screenshot?${q}`);
      const file = path.resolve(flags.out || `interface-${(flags.group || flags.carbon || 'chat').replace(/[^\w-]+/g, '-')}-${d.size}.png`);
      try { fs.writeFileSync(file, Buffer.from(d.png, 'base64')); } catch (e) { fail(`Can’t write ${file}: ${e.code || e.message}`, 'Say where with -o FILE.'); }
      const { png, ...about } = d;
      if (flags.json) return console.log(JSON.stringify({ ...about, file }));
      console.log(`${file}\nWhat ${who(d)} sees on ${d.size === 'mobile' ? 'a phone' : 'a desktop'}: ${d.showing}. Open the picture and look at it.`);
      for (const n of d.notes) console.log(`Note: ${n}`);
      if (d.errors.length) console.log(`Your code went wrong while it was drawn:\n${d.errors.map((e) => `  ${e}`).join('\n')}`);
      return undefined;
    }
    case 'components': {
      const d = await call('GET', `/components${sub ? `/${id(sub)}` : ''}`);
      if (flags.json) return console.log(JSON.stringify(d, null, 1));
      const one = (p) => `<sx-${p.name}>  ${p.about}\n  Takes: ${p.takes}\n\n${p.example}\n`;
      if (d.example) return console.log(`${one(d)}\nPut it in a block: beetle-interface block put my-${d.name} --slot sidebar FILE`);
      if (sub) return console.log(`${d.parts.map(one).join('\n')}\n${d.colours}`);
      return console.log([...d.parts.map((p) => `  ${p.name.padEnd(12)} ${p.about}`), '', d.colours, 'How to write one: beetle-interface components NAME (or all)'].join('\n'));
    }

    // ---------- what every app draws ----------

    case 'action': {
      const name = rest[0];
      if (sub === 'ls' || !sub) { const d = await look(); return done(d.standard.actions, d.standard.actions.map(actionLine).join('\n') || `No actions for ${who(d)}.`); }
      if (!name) fail('Which action? Give its id.');
      if (sub === 'show') { flags.json = true; const d = await look(); const a = d.standard.actions.find((x) => x.id === name); if (!a) fail(`There is no action “${name}” for ${who(d)}.`); return console.log(JSON.stringify(a, null, 2)); }
      if (sub === 'rm') return said(await change('DELETE', `/actions/${id(name)}`), `Action ${name} removed`);
      if (sub !== 'put') fail('Say put, rm, show or ls: beetle-interface action put trip --label Trip --icon airplane-tilt --opens trip');
      const source = flags.file || rest[1];
      const item = { ...(source ? json(source, 'An action') : {}), ...given(['label', 'icon', 'place', 'opens', 'sends', 'color', 'on']), ...(flags.tells ? { tells: true } : {}) };
      const d = await change('PUT', `/actions/${id(name)}`, { item });
      return said(d, `Action ${name} is in the ${item.place === 'composer' ? 'message box' : item.place === 'message' ? 'menu of each message' : 'header'}`);
    }
    case 'panel': {
      const name = rest[0];
      if (sub === 'ls' || !sub) { const d = await look(); return done(d.standard.panels, d.standard.panels.map(panelLine).join('\n') || `No panels for ${who(d)}.`); }
      if (!name) fail('Which panel? Give its id.');
      if (sub === 'show') { const d = await look(); const p = d.standard.panels.find((x) => x.id === name); if (!p) fail(`There is no panel “${name}” for ${who(d)}.`); return console.log(JSON.stringify(p, null, 2)); }
      if (sub === 'rm') return said(await change('DELETE', `/panels/${id(name)}`), `Panel ${name} removed`);
      if (sub !== 'put') fail('Say put, rm, show or ls: beetle-interface panel put trip trip.json --title Goa');
      const source = flags.file || rest[1];
      const settings = { ...given(['title', 'icon', 'place', 'color', 'on']), ...side() };
      let item;
      if (source || typeof flags.text === 'string') {
        const got = json(source, 'A panel');
        item = { ...(typeof got.type === 'string' ? { layout: got } : got), ...settings };     // the whole panel, or only its layout
      } else {
        // Only a new title, icon or place for one that is there.
        const was = (await look()).standard.panels.find((p) => p.id === name);
        if (!was) fail('What is in it? Give a JSON file.', 'beetle-interface docs standard has examples.');
        if (!Object.keys(settings).length) fail('Nothing to change.', 'Give a JSON file, or --title, --icon, --place, --on, --no-resize, --no-toggle.');
        item = { ...was, ...settings };
      }
      const d = await change('PUT', `/panels/${id(name)}`, { item });
      return said(d, `Panel ${name} ${item.place === 'sidebar' ? 'is beside the messages' : item.place === 'banner' ? 'is along the top' : 'is ready for an action to open'}`);
    }
    case 'standard': {
      if (sub === 'show' || !sub) return console.log(JSON.stringify((await look()).standard, null, 2));
      if (sub === 'clear') return said(await change('PUT', '/standard', { standard: {} }), 'Buttons, panels and colours for every app cleared');
      if (sub !== 'set') fail('Say show, set or clear: beetle-interface standard set interface.json');
      return said(await change('PUT', '/standard', { standard: json(flags.file || rest[0], 'The description') }), 'Buttons, panels and colours for every app set');
    }

    // ---------- the web's own ----------

    case 'css': case 'js': case 'head': {
      if (sub === 'show') return process.stdout.write((await look())[cmd]);
      if (!['set', 'append'].includes(sub)) fail(`Say set or append: beetle-interface ${cmd} set FILE`);
      const d = await change('PUT', `/custom/${cmd}`, { content: readContent(flags, flags.file || rest[0]), mode: sub });
      return said(d, `${cmd} ${sub === 'set' ? 'set' : 'added to'}`);
    }
    case 'page': {
      if (sub === 'reset') return said(await change('PUT', '/custom/page', { content: '' }), 'Back to Beetle’s own page');
      if (sub === 'show') return process.stdout.write((await look()).page || '');
      if (sub !== 'set') fail('Say set or reset: beetle-interface page set FILE');
      return said(await change('PUT', '/custom/page', { content: readContent(flags, flags.file || rest[0]) }), 'Your page replaces the chat');
    }
    case 'block': {
      if (sub === 'ls') { const d = await look(); return done(d.blocks, d.blocks.map(blockLine).join('\n') || 'No blocks.'); }
      const name = rest[0];
      if (!name) fail('Which block? Give its id.');
      if (sub === 'show') { const d = await look(); const b = d.blocks.find((x) => x.id === name); if (!b) fail(`There is no block “${name}” for ${who(d)}.`); return process.stdout.write(b.html); }
      if (sub === 'rm') return said(await change('DELETE', `/blocks/${id(name)}`), `Block ${name} removed`);
      if (sub !== 'put') fail('Say put, rm or ls: beetle-interface block put notes --slot sidebar FILE');
      const body = { html: readContent(flags, flags.file || rest[1]), slot: flags.slot || 'sidebar', title: flags.title || '', order: Number(flags.order) || 0, ...side() };
      return said(await change('PUT', `/blocks/${id(name)}`, body), `Block ${name} is in ${body.slot}`);
    }
    case 'hide': case 'unhide': {
      const parts = [sub, ...rest].filter(Boolean);
      if (!parts.length) fail('Which parts? e.g. beetle-interface hide call model');
      const d = await change('PUT', flags.everywhere ? '/standard/hidden' : '/hidden', cmd === 'hide' ? { add: parts } : { remove: parts });
      return said(d, `${cmd === 'hide' ? 'Hidden' : 'Showing again'}${flags.everywhere ? ' in every app' : ''}: ${parts.join(', ')}`);
    }
    case 'theme': {
      const route = flags.everywhere ? '/standard/theme' : '/theme';
      if (sub === 'reset') return said(await change('PUT', route, { values: {}, replace: true }), 'Theme back to Beetle’s own');
      if (sub !== 'set' || !rest.length) fail('Say what to set: beetle-interface theme set accent=#ff6b35 radius=4px');
      const values = {};
      for (const pair of rest) {
        const at = pair.indexOf('=');
        if (at < 1) fail(`"${pair}" is not NAME=VALUE.`);
        values[pair.slice(0, at)] = pair.slice(at + 1);
      }
      return said(await change('PUT', route, { values }), `Theme changed${flags.everywhere ? ' in every app' : ''}`);
    }
    case 'title': {
      const text = sub === 'reset' ? '' : [sub, ...rest].filter(Boolean).join(' ');
      return said(await change('PUT', '/title', { title: text }), text ? `Titled "${text}"` : 'Title back to the usual name');
    }
    case 'reset':
      return said(await change('DELETE', '/custom'), 'Back to the way Beetle makes it, with its storage kept (beetle-interface log has the versions before)');

    // ---------- drafts and versions ----------

    case 'draft': {
      if (sub === 'discard') { const d = await call('DELETE', '/draft'); return done(d, d.dropped ? `Your draft for ${who(d)} is gone. What they see did not change.` : `You had no draft for ${who(d)}.`); }
      if (sub === 'update') {
        const d = await call('POST', '/draft/update', {});
        saw(d);
        return done(d, [`Your draft for ${who(d)} now starts from version ${d.base}.`, ...list(d.changes), ...(d.both.length ? [`You both changed ${d.both.join(', ')}. Yours is in the draft: look at theirs with beetle-interface diff ${d.from} ${d.base}${target}`] : [])].join('\n'));
      }
      if (sub) fail('Say draft, draft update or draft discard.');
      const d = await call('GET', '/diff?to=draft');
      return done(d, d.changes.length ? [`Your draft for ${who(d)}, against ${d.from}:`, ...list(d.changes), '', `See it: beetle-interface screenshot --draft${target}. Keep it: beetle-interface commit -m "…"${target}`].join('\n') : `Your draft for ${who(d)} is the same as ${d.from}.`);
    }
    case 'commit': {
      const d = await call('POST', '/versions', { message: typeof flags.message === 'string' ? flags.message : [sub, ...rest].filter(Boolean).join(' ') });
      saw(d);
      return done(d, [`Version ${d.version} for ${who(d)}, not live yet:`, ...list(d.changes), `Show it to them: beetle-interface live ${d.version}${target}`].join('\n'));
    }
    case 'live': {
      if (!sub) fail('Which version? e.g. beetle-interface live 3', `See them with: beetle-interface log${target}`);
      const d = await call('PUT', '/live', { version: sub, ...(typeof flags.parity === 'string' ? { parity: flags.parity } : {}) }, { base: true });
      saw(d);
      if (flags.json) return console.log(JSON.stringify(d));
      if (d.same) return console.log(`Version ${d.version} is already what ${who(d)} sees.`);
      return console.log([`${who(d).replace(/^the group/, 'The group')} sees version ${d.version} now${d.was ? ` (it was ${d.was}: beetle-interface live ${d.was}${target} goes back)` : ''}.`, ...list(d.changes), ...(d.suggestion ? ['', d.suggestion] : [])].join('\n'));
    }
    case 'log': {
      const d = await call('GET', '/versions');
      saw(d);
      if (flags.json) return console.log(JSON.stringify(d, null, 1));
      return console.log([
        `Versions for ${who(d)}:`,
        ...(d.versions.length ? d.versions.map((v) => `${v.live ? '*' : ' '} ${String(v.version).padStart(4)}  ${ago(v.at).padEnd(15)} ${(v.by || '').padEnd(14)} ${v.message}${v.parity ? `\n        parity: ${v.parity}` : ''}`) : ['  none yet: it is as Beetle makes it']),
        ...(d.live === 0 && d.versions.length ? ['Nothing is live: it is as Beetle makes it.'] : d.versions.length ? ['* is what they see.'] : []),
        ...(d.draft ? [`You have a draft, from version ${d.draft.base} (${ago(d.draft.at)}).`] : []),
      ].join('\n'));
    }
    case 'diff': {
      const q = new URLSearchParams({ ...(sub ? { from: sub } : {}), ...(rest[0] ? { to: rest[0] } : {}) });
      const d = await call('GET', `/diff${q.size ? `?${q}` : ''}`);
      saw(d);
      if (flags.json) return console.log(JSON.stringify(d, null, 1));
      if (!d.changes.length) return console.log(`${d.from} and ${d.to} are the same, for ${who(d)}.`);
      return console.log([`From ${d.from} to ${d.to}, for ${who(d)}:`, ...d.changes.flatMap((c) => ['', `${HOW[c.how] || '~'} ${c.what}`, ...c.lines.map((l) => `    ${l}`)])].join('\n'));
    }
    case 'checkout': {
      if (!sub) fail('Which version? e.g. beetle-interface checkout 3', `See them with: beetle-interface log${target}`);
      const d = await call('POST', '/draft', { version: sub, ...(flags.force ? { force: true } : {}) });
      return done(d, `Version ${d.from} is your draft for ${who(d)}. What they see did not change.\nGo on with --draft on any change${target ? ` (and${target})` : ''}, then commit.`);
    }

    // ---------- talking and remembering ----------

    case 'say': {
      const text = typeof flags.text === 'string' ? flags.text : [sub, ...rest].filter(Boolean).join(' ') || readContent(flags, '-');
      const d = await call('POST', '/say', { text });
      return done(d, `Said in the chat with ${who(d)}.`);
    }
    case 'toast': {
      const text = [sub, ...rest].filter(Boolean).join(' ');
      if (!text) fail('What should the notice say?');
      const d = await call('POST', '/toast', { text });
      return done(d, `Shown to ${who(d)}, if they have the chat open.`);
    }
    case 'storage': {
      if (sub === 'get' || !sub) {
        const d = await call('GET', '/storage');
        const v = rest[0] ? d.storage[rest[0]] : d.storage;
        return console.log(v === undefined ? '' : typeof v === 'string' && !flags.json ? v : JSON.stringify(v, null, 1));
      }
      if (!rest[0]) fail('Which key?');
      if (sub === 'rm') { const d = await call('PUT', `/storage/${id(rest[0])}`, { value: null }); return done(d, `Removed ${rest[0]} for ${who(d)}.`); }
      if (sub !== 'set') fail('Say get, set or rm.');
      const raw = rest.length > 1 ? rest.slice(1).join(' ') : readContent(flags, '-');
      let value;
      try { value = JSON.parse(raw); } catch { value = raw; }
      const d = await call('PUT', `/storage/${id(rest[0])}`, { value });
      return done(d, `Stored ${rest[0]} for ${who(d)}.`);
    }
    default:
      return fail(`There is no "${cmd}" command.`, 'beetle-interface --help lists them.');
  }
}

module.exports = { HELP, VALUES, SHORT, COMMANDS, run };
