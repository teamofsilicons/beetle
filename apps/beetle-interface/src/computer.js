// beetle-interface computer …: a carbon's Mac or PC, where they allowed it. Terminals that stay open,
// commands, files, the screen and other apps. What Beetle answers is in server/computer.js.
const fs = require('node:fs');
const path = require('node:path');
const { chosen } = require('./phone-parts.js');

const HELP = `
Their Mac or PC (Beetle's app on it; they choose there: Always allow, Ask each time or Deny)
  beetle-interface computer                     their computers, whether they are awake, and what you may do on them
                    Your custodian's: just use what you need, with --why. The first time, that computer asks them.
  beetle-interface computer request PART... --why REASON    ask before you need it. Someone else's computer: always
                    ask first, and so where a part says "not yet"
                    PART: terminal files screen control clipboard automation apps
  beetle-interface computer run 'COMMAND' [--cwd DIR] [--wait S] [--timeout S] [--stdin FILE] [--background]
                                                one command: what it prints, and its exit code as this one's.
                                                Still going after --wait (25 s)? You hear when it ends
  beetle-interface computer jobs [ID] [--wait S]   your commands there, or one of them; computer stop ID ends one
  beetle-interface computer terminal open [NAME] [--cwd DIR] [--shell SHELL] [--run 'COMMAND']
                                                a terminal that stays open: over hours, and lost connections
  beetle-interface computer terminal send ID 'TEXT' [--wait S] [--until done|output|TEXT] [--no-enter] [--tell]
  beetle-interface computer terminal send ID --keys ctrl-c,up,enter
                                                types it (and Enter), then shows what came of it. --tell: end your
                                                turn, and hear when it is done or asks for something
  beetle-interface computer terminal read ID [--wait S] [--until done|output|TEXT] [--since N | --all] [--colours]
                                                what came since you last read. --until done: the command is over,
                                                or wants input. TEXT: once that is printed ("ready in")
  beetle-interface computer terminal watch ID [--for S]      as it comes, until it is done
  beetle-interface computer terminal ls | size ID 160x50 | close ID     (ID or its name)
  beetle-interface computer put FILE [PATH]     a file of yours to their computer; get PATH [FILE] the other way
  beetle-interface computer ls [DIR] [--all] | cat PATH | write PATH (FILE | - | --text T) [--append]
                                                these where "computer" lists Files for it (a PC). On a Mac, use run:
                                                run 'cat PATH', run 'cat > PATH' --stdin FILE
  beetle-interface computer screenshot [FILE] [--app APP]    saved as a picture for you to look at
  beetle-interface computer apps | windows [APP] | open (APP | URL) | focus APP | quit APP
  beetle-interface computer ui APP              what an app shows, each part with its number
  beetle-interface computer ui APP TARGET [--action press|type|set|focus|menu|scroll|select] [--text T]
  beetle-interface computer clipboard | copy TEXT
  beetle-interface computer shortcuts | shortcut NAME [--input T] | script (FILE | - | --text T) [--language L]
  All with --carbon c:ID and --device ID, for someone else's computer or one of several.
`;
const VALUES = ['cwd', 'shell', 'cols', 'rows', 'run', 'timeout', 'wait', 'since', 'until', 'keys', 'stdin', 'app', 'display', 'action', 'language', 'input', 'for'];

const PART = 4 << 20;                     // a big file goes in parts of 4 MB
const TURN = 240;                         // one request waits this long at most; longer waits ask again
const LABELS = { notify: 'Notifications', location: 'Location', wifi: 'Wi-Fi', triggers: 'Triggers', apps: 'Installed apps', terminal: 'Terminal', files: 'Files', control: 'Control apps', screen: 'Screen', clipboard: 'Clipboard', automation: 'Automation' };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const size = (n) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${(n / 1024).toFixed(1)} KB` : n < 1 << 30 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${(n / (1 << 30)).toFixed(2)} GB`);

async function run({ what, args, flags, login, fail, readContent, version }) {
  const say = (line) => process.stderr.write(`${line}\n`);
  const print = (text) => { if (text) process.stdout.write(text.endsWith('\n') ? text : `${text}\n`); };
  const selector = (flags.carbon ? ` --carbon ${flags.carbon}` : '') + (flags.device ? ` --device ${flags.device}` : '');
  const seconds = (v, fallback) => { if (v === undefined) return fallback; const m = /^(\d+(?:\.\d+)?)(s|m|h)?$/.exec(String(v)); if (!m) fail(`“${v}” is not a time.`, 'Seconds, or 5m, or 2h.'); return Math.round(Number(m[1]) * { s: 1, m: 60, h: 3600 }[m[2] || 's']); };

  // `again`: Beetle may be starting again (an update): a request that changes nothing is asked anew.
  async function request(method, route, body, { raw = false, again = method === 'GET' } = {}) {
    const params = new URLSearchParams();
    if (flags.carbon) params.set('carbon', flags.carbon);
    if (flags.device) params.set('device', flags.device);
    const url = `${login.url}/api/interface/v1/computer${route}${params.size ? (route.includes('?') ? '&' : '?') + params : ''}`;
    const until = Date.now() + 60000;
    for (;;) {
      let res;
      try {
        res = await fetch(url, { method, headers: { Authorization: `Bearer ${login.token}`, ...(raw ? { 'Content-Type': 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {}) }, body: raw ? body : body ? JSON.stringify(body) : undefined });
        if (again && [502, 503, 504].includes(res.status)) throw new Error(`Beetle answered ${res.status}`);
      } catch (e) {
        if (!again || Date.now() > until) return fail(`Can't reach Beetle at ${login.url}.`, 'Is the Beetle host running?', 3);
        await nap(1000);
        continue;
      }
      if (res.ok && res.headers.get('content-type') === 'application/octet-stream') return res;
      const text = await res.text();
      let data;
      try { data = JSON.parse(text); } catch { data = {}; }
      if (!res.ok) fail(data.error?.message || `Beetle answered ${res.status}.`, data.error?.hint);
      return data;
    }
  }
  const json = (d) => console.log(JSON.stringify(d));

  // ---------- commands and other jobs ----------

  const OVER = new Set(['done', 'failed', 'refused', 'stopped', 'expired', 'closed']);
  const jobId = (id) => (/^j_[0-9a-f]+$/.test(id || '') ? id : fail('Which one? Give its ID, j_….', `beetle-interface computer jobs${selector}`));
  // A job from asking for it until it is over or the wait is.
  async function job(kind, jobArgs, { wait = 25, ...more } = {}) {
    let left = wait;
    const turn = () => { const n = Math.min(left, TURN); left -= n; return n; };
    let d = await request('POST', '/jobs', { kind, args: jobArgs, why: flags.why, wait: turn(), ...more });
    while (!OVER.has(d.state) && left > 0) d = await request('GET', `/jobs/${d.id}?wait=${turn()}`);
    return d;
  }
  // How a job stands, where that is not simply done. Its exit code becomes this command's.
  function standing(d) {
    const exit = d.result?.exit ?? d.exit;
    if (d.state === 'done') return;
    if (OVER.has(d.state)) process.exitCode = Number.isInteger(exit) && exit > 0 && exit < 256 ? exit : 1;
    const why = d.result?.error ? ` ${d.result.error}` : '';
    say(d.state === 'failed' ? `[${d.id} failed${exit != null ? `, exit ${exit}` : ''}]${why}`
      : d.state === 'refused' ? `[${d.id}] They said no.${why}`
        : d.state === 'expired' ? `[${d.id}] ${d.computer.name} was out of reach, or nobody answered: it did not run.`
          : d.state === 'stopped' ? `[${d.id} was stopped]${why}`
            : `[${d.id} ${d.state === 'running' ? 'is running' : d.state === 'asking' ? 'waits for their tap' : 'waits for the computer'}] ${d.note || `You hear when it ends. Or: beetle-interface computer jobs ${d.id} --wait 300`}`);
  }
  function showJob(d) {
    if (flags.json) { standing(d); return json(d); }
    if (d.result?.missed) say(`[the first ${size(d.result.missed)} it printed are left out; beetle-interface computer jobs ${d.id} --since 0 reads from the start]`);
    print(d.result?.output);
    return standing(d);
  }
  // A job whose answer is a thing, not text: what it found, or null when it has not.
  async function found(kind, jobArgs, more) {
    const d = await job(kind, jobArgs, { wait: seconds(flags.wait, 60), ...more });
    if (flags.json) { standing(d); json(d); return null; }
    if (d.state !== 'done') { standing(d); return null; }
    return d.result || {};
  }

  // ---------- files ----------

  async function send(file, to) {
    let st;
    try { st = fs.statSync(file); } catch (e) { return fail(`Can't read ${file}: ${e.code || e.message}`); }
    if (!st.isFile()) return fail(`${file} is a folder.`, 'Pack it first (tar czf), then unpack it there with computer run.');
    const f = await request('POST', '/files', { name: path.basename(file), size: st.size });
    const fd = fs.openSync(file, 'r');
    try {
      for (let have = 0; have < st.size;) {
        const part = Buffer.alloc(Math.min(PART, st.size - have));
        const n = fs.readSync(fd, part, 0, part.length, have);
        if (!n) return fail(`${file} became shorter while it was sent.`);
        have = (await request('PUT', `/files/${f.id}?at=${have}`, part.subarray(0, n), { raw: true, again: true })).have;
        if (st.size > PART) say(`  ${size(have)} of ${size(st.size)}`);
      }
    } finally { fs.closeSync(fd); }
    return job('file.push', { path: to || `~/${path.basename(file)}`, file: f.id }, { wait: seconds(flags.wait, 600) });
  }
  // What the computer sent, into a file here. A download that breaks off goes on where it was.
  async function fetchTo(f, to) {
    const part = `${to}.part`;
    fs.mkdirSync(path.dirname(path.resolve(to)), { recursive: true });
    fs.rmSync(part, { force: true });
    fs.writeFileSync(part, '');
    for (let have = 0, tries = 0; have < f.size; tries += 1) {
      if (tries > 20) return fail('The file does not come whole.', 'Try again in a while.');
      const res = await request('GET', `/files/${f.id}?from=${have}`);
      try { for await (const c of res.body) { fs.appendFileSync(part, c); have += c.length; } } catch { await nap(500); }
    }
    fs.renameSync(part, to);
    return to;
  }

  // ---------- terminals ----------

  async function terminalId(given) {
    if (!given) return fail('Which terminal? Give its ID or its name.', `beetle-interface computer terminal ls${selector}`);
    if (/^t_[0-9a-f]+$/.test(given)) return given;
    const { terminals } = await request('GET', '/terminals');
    const named = terminals.filter((t) => t.name.toLowerCase() === given.toLowerCase());
    const open = named.filter((t) => !OVER.has(t.state));
    const t = open[0] || named[0];
    if (!t) return fail(`You have no terminal called “${given}”.`, `beetle-interface computer terminal ls${selector}`);
    if (open.length > 1) return fail(`You have ${open.length} terminals called “${given}”. Use the ID.`, open.map((x) => x.id).join('  '));
    return t.id;
  }
  const how = (t) => (OVER.has(t.state) ? (t.state === 'closed' ? `ended${t.exit != null ? `, exit ${t.exit}` : ''}` : t.state === 'refused' ? 'they said no' : t.state)
    : t.state !== 'open' ? (t.state === 'asking' ? 'waits for their tap' : 'waits for the computer')
      : t.held ? 'they use it themself right now: you can only read'
        : t.secret ? 'asks for a password, which only they can type, there'
          : t.busy === null ? 'going on' : t.waiting ? `${t.program || 'it'} waits for input` : t.busy ? `${t.program || 'a program'} is running` : 'ready for a command');
  function showTerminal(d, { quiet = false } = {}) {
    if (flags.json) return json(d);
    if (d.missed) say(`[${size(d.missed)} before this are no longer kept]`);
    print(d.output);
    if (quiet) return undefined;
    say(`[${d.name} ${d.id}: ${how(d)}${d.found === false ? '; that text did not come' : ''}${d.more ? '; there is more: read again' : ''}]${d.error ? ` ${d.error}` : ''}${d.note ? ` ${d.note}` : ''}`);
    return undefined;
  }
  // Reads on, waiting in turns, until what was asked for came or the time is up.
  async function read(id, { since, wait = 0, until }) {
    const end = Date.now() + wait * 1000;
    let output = '';
    for (let from = since; ;) {
      const left = Math.max(0, Math.round((end - Date.now()) / 1000));
      const d = await request('GET', `/terminals/${id}?since=${from}${flags.colours ? '' : '&plain=1'}${wait ? `&wait=${Math.min(left, TURN)}&until=${encodeURIComponent(until || 'output')}` : ''}`);
      output += d.output;
      from = d.seq;
      const enough = OVER.has(d.state) || d.secret || (until === 'done' ? d.busy === false || d.waiting : until && until !== 'output' ? d.found : d.output);
      if (enough || left <= TURN) return { ...d, output };
    }
  }

  async function terminal([act, given, ...rest]) {
    switch (act) {
      case undefined:
      case 'ls': {
        const d = await request('GET', '/terminals');
        if (flags.json) return json(d);
        if (!d.terminals.length) return console.log(`You have no terminals there. Open one: beetle-interface computer terminal open dev${selector} --cwd ~/project`);
        return console.log(d.terminals.map((t) => `${t.id}  ${t.name}, on ${t.computer.name} in ${t.cwd}: ${how(t)}${t.last ? `\n    ${t.last}` : ''}`).join('\n'));
      }
      case 'open': {
        const d = await request('POST', '/terminals', { name: [given, ...rest].filter(Boolean).join(' '), cwd: flags.cwd, shell: flags.shell, cols: flags.cols && Number(flags.cols), rows: flags.rows && Number(flags.rows), why: flags.why, wait: Math.min(seconds(flags.wait, 20), TURN) });
        if (d.state === 'open' && flags.run) return typeIn(d.id, { text: flags.run, keys: ['enter'] });
        if (flags.json) return json(d);
        if (d.state === 'closed') process.exitCode = 1;
        console.log(`${d.id}  ${d.name}, on ${d.computer.name} in ${d.cwd}: ${how(d)}.${d.error ? ` ${d.error}` : ''}${d.note ? ` ${d.note}` : ''}`);
        if (d.state !== 'open' && flags.run) say('Its first command was not typed: send it once the terminal is open.');
        return undefined;
      }
      case 'send': {
        const id = await terminalId(given);
        const text = rest.length ? rest.join(' ') : typeof flags.text === 'string' ? flags.text : '';
        const keys = flags.keys ? String(flags.keys).split(/[\s,]+/).filter(Boolean) : text && !flags['no-enter'] ? ['enter'] : [];
        return typeIn(id, { text, keys });
      }
      case 'read': {
        const id = await terminalId(given);
        const wait = seconds(flags.wait, 0);
        return showTerminal(await read(id, { since: flags.all ? 0 : flags.since ?? 'last', wait, until: flags.until }));
      }
      case 'watch': {
        const id = await terminalId(given);
        const end = Date.now() + seconds(flags.for, 600) * 1000;
        for (let since = 'last'; ;) {
          const d = await read(id, { since, wait: Math.max(1, Math.min(TURN, Math.round((end - Date.now()) / 1000))), until: 'output' });
          const over = OVER.has(d.state) || d.secret || (!d.more && (d.busy === false || d.waiting)) || Date.now() >= end;
          if (!over || d.output) showTerminal(d, { quiet: !over });
          if (over) return undefined;
          since = d.seq;
        }
      }
      case 'size': {
        const m = /^(\d+)x(\d+)$/i.exec(rest[0] || '') || fail('How big? As 160x50: columns, then rows.');
        const d = await request('PUT', `/terminals/${await terminalId(given)}/size`, { cols: Number(m[1]), rows: Number(m[2]) });
        return flags.json ? json(d) : console.log(`${d.name} is ${d.cols} by ${d.rows} now.`);
      }
      case 'close':
      case 'rm': {
        const d = await request('DELETE', `/terminals/${await terminalId(given)}`);
        return flags.json ? json(d) : console.log(`${d.name} ended${d.exit != null ? ` (exit ${d.exit})` : ''}, with everything it had started.`);
      }
      default: return fail(`There is no "computer terminal ${act}".`, 'open, send, read, watch, ls, size or close.');
    }
  }
  async function typeIn(id, body) {
    const wait = flags.tell ? 0 : seconds(flags.wait, 10);
    const d = await request('POST', `/terminals/${id}/input`, { ...body, tell: !!flags.tell, wait: 10 });
    if (!d.delivered) { if (flags.json) return json(d); return say(`[${d.name} ${d.id}] ${d.computer.name} has not taken it in yet. It is typed if the computer is back within ten minutes.`); }
    if (flags.tell) return flags.json ? json(d) : console.log('Typed. You hear when it is done, or asks for something: you can end your turn.');
    return showTerminal(await read(id, { since: d.since, wait, until: flags.until || 'done' }));
  }

  // ---------- what there is ----------

  switch (what) {
    case undefined:
    case 'devices':
    case 'access': {
      const d = await request('GET', '');
      if (flags.json) return json(d);
      if (!d.computers.length) return console.log(`${d.carbon} has no Mac or PC with Beetle on it. They get it at ${login.url}/get and sign in there.`);
      return console.log(d.computers.map((c) => {
        const many = d.computers.length > 1 || flags.carbon ? ` --carbon ${d.carbon} --device ${c.id}` : '';
        const lines = [`${c.id}  ${c.name} (${c.platform === 'macos' ? `macOS ${c.os}` : c.platform === 'windows' ? `Windows ${c.os}` : c.kind})${c.online === undefined ? '' : c.online ? ', awake' : ', out of reach (asleep, off or offline)'}`];
        for (const [part, a] of Object.entries(c.access || {})) {
          const l = c.levels?.[part];
          const far = !l || a.state !== 'allowed' ? '' : l.level === 'ask' ? '; each time waits for their tap' : l.level === 'folders' ? `; free in ${l.folders.join(', ')}, waits for their tap elsewhere` : '';
          const choice = chosen(a, l?.folders);
          lines.push(`  ${(LABELS[part] || part).padEnd(15)} ${choice ? `${choice}${a.state === 'allowed' && a.on_phone === false ? ' (still off in the system’s settings)' : ''}` : a.state === 'allowed' ? `allowed${far}${a.on_phone === false ? ' (still off in the system’s settings)' : ''}` : a.state === 'waiting' ? 'asked; they have not answered yet' : a.state === 'blocked' ? 'they said no (only they can change that)' : a.state === 'off' ? 'off for every silicon' : `not yet: beetle-interface computer request ${part}${many} --why "…"`}`);
        }
        const s = c.signals || {};
        const known = [s.battery != null && `battery ${Math.round(s.battery * 100)}%${s.charging ? ', charging' : ''}`, s.network && `on ${s.network}`, s.idle_s != null && (s.idle_s < 60 ? 'in use now' : `nobody at it for ${Math.round(s.idle_s / 60)} min`), s.tz].filter(Boolean);
        if (known.length) lines.push(`  ${known.join('; ')}`);
        if (s.apps) lines.push(`  Apps: ${s.apps.join(', ')}`);
        return lines.join('\n');
      }).join('\n'));
    }
    case 'request': {
      const d = await request('POST', '/requests', { caps: args.flatMap((a) => a.split(',')), why: flags.why });
      return flags.json ? json(d) : console.log(d.note);
    }
    case 'run': {
      // Words after "--" are one command's, each as it was given: quoted again for the shell there.
      const quote = (w) => (/^[\w@%+=:,./~-]+$/.test(w) ? w : `'${w.replace(/'/g, "'\\''")}'`);
      const command = flags.exact?.length > 1 ? flags.exact.map(quote).join(' ') : args.length ? args.join(' ') : flags.text;
      if (!command) return fail('Run what?', "beetle-interface computer run 'npm test' --cwd ~/project");
      let stdin;
      if (flags.stdin) { try { stdin = fs.readFileSync(flags.stdin === '-' ? 0 : flags.stdin, 'utf8'); } catch (e) { return fail(`Can't read ${flags.stdin}: ${e.code || e.message}`); } }
      const wait = seconds(flags.wait, flags.background ? 5 : 25);
      return showJob(await job('run', { command, cwd: flags.cwd, stdin }, { wait, background: !!flags.background, timeout: flags.timeout === undefined ? undefined : seconds(flags.timeout) }));
    }
    case 'jobs': {
      if (args[0] === 'stop') return showJob(await request('DELETE', `/jobs/${jobId(args[1])}`));
      if (args[0]) {
        let left = seconds(flags.wait, 0);
        let d;
        do { const n = Math.min(left, TURN); left -= n; d = await request('GET', `/jobs/${jobId(args[0])}?wait=${n}${flags.since !== undefined ? `&since=${flags.since}` : ''}`); } while (!OVER.has(d.state) && left > 0);
        return showJob(d);
      }
      const d = await request('GET', '/jobs');
      if (flags.json) return json(d);
      return console.log(d.jobs.map((j) => `${j.id}  ${j.state}${j.exit != null ? ` (exit ${j.exit})` : ''}  ${j.what.replace(/\s+/g, ' ').slice(0, 100)}`).join('\n') || 'You have run nothing there.');
    }
    case 'stop': return showJob(await request('DELETE', `/jobs/${jobId(args[0])}`));
    case 'terminal':
    case 'terminals': return terminal(args);

    case 'put': {
      if (!args[0]) return fail('Which file?', 'beetle-interface computer put ./app.zip ~/Downloads/app.zip');
      const d = await send(args[0], args[1]);
      if (flags.json) { standing(d); return json(d); }
      return d.state === 'done' ? console.log(`Saved on ${d.computer.name} as ${d.result?.data?.path || args[1]}.`) : standing(d);
    }
    case 'get': {
      if (!args[0]) return fail('Which file of theirs?', 'beetle-interface computer get ~/project/report.pdf');
      const d = await job('file.pull', { path: args[0] }, { wait: seconds(flags.wait, 600) });
      if (d.state !== 'done') { if (flags.json) json(d); return standing(d); }
      const f = d.result.file || { id: '', size: 0, name: path.win32.basename(args[0]) };
      let to = args[1] || f.name;
      if (fs.existsSync(to) && fs.statSync(to).isDirectory()) to = path.join(to, f.name);
      await fetchTo(f, to);
      return flags.json ? json({ ...d, saved: path.resolve(to) }) : console.log(`${path.resolve(to)}  (${size(f.size)})`);
    }
    case 'ls': {
      const r = await found('file.list', { path: args[0] || '~', all: !!flags.all });
      return r && console.log([r.data.path, ...r.data.entries.map((e) => `  ${e.folder ? `${e.name}/` : `${e.name}  ${size(e.size)}`}`)].join('\n'));
    }
    case 'cat': {
      if (!args[0]) return fail('Which file of theirs?');
      const r = await found('file.read', { path: args[0], from: flags.since === undefined ? 0 : Number(flags.since) });
      if (!r) return undefined;
      print(r.data.text);
      const to = r.data.from + Buffer.byteLength(r.data.text);
      return to < r.data.size ? say(`[${size(to)} of ${size(r.data.size)}; go on with --since ${to}, or take it whole: beetle-interface computer get ${args[0]}]`) : undefined;
    }
    case 'write': {
      if (!args[0]) return fail('Which file of theirs?', "beetle-interface computer write ~/notes.txt --text '…'");
      const r = await found('file.write', { path: args[0], text: readContent(flags, args[1]), append: !!flags.append });
      return r && console.log(`${r.data?.path || args[0]} is ${size(r.data?.size ?? 0)} now.`);
    }
    case 'screenshot': {
      const d = await job('screenshot', { app: flags.app, display: flags.display === undefined ? undefined : Number(flags.display) }, { wait: seconds(flags.wait, 60) });
      if (d.state !== 'done') { if (flags.json) json(d); return standing(d); }
      const to = args[0] || `screen-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.png`;
      await fetchTo(d.result.image, to);
      return flags.json ? json({ ...d, saved: path.resolve(to) }) : console.log(path.resolve(to));
    }
    case 'apps': { const r = await found('app.list', {}); return r && console.log(r.data.map((a) => `${a.name}${a.front ? '  (in front)' : ''}`).join('\n')); }
    case 'windows': { const r = await found('window.list', { app: args.join(' ') || undefined }); return r && console.log(r.data.map((w) => `${w.app}: ${w.title || '(no title)'}`).join('\n') || 'No windows are open.'); }
    case 'open': { const it = args.join(' '); const r = await found('open', /^(https?|mailto):/i.test(it) ? { url: it } : { app: it }); return r && console.log(`Opened ${it}.`); }
    case 'focus':
    case 'quit': { const r = await found(`app.${what}`, { app: args.join(' ') }); return r && console.log(what === 'quit' ? `${args.join(' ')} was quit.` : `${args.join(' ')} is in front.`); }
    case 'ui': {
      if (!args[0]) return fail('Which app?', 'beetle-interface computer ui Notes');
      if (args.length === 1) { const r = await found('ui.tree', { app: args[0] }); return r && print(r.output || JSON.stringify(r.data, null, 1)); }
      const r = await found('ui.act', { app: args[0], target: args.slice(1).join(' '), action: flags.action || (typeof flags.text === 'string' ? 'type' : 'press'), text: typeof flags.text === 'string' ? flags.text : undefined });
      return r && console.log(`Done. beetle-interface computer ui ${JSON.stringify(args[0])} shows how it is now.`);
    }
    case 'clipboard': { const r = await found('clipboard.read', {}); return r && print(r.data?.text || '(nothing, or something that is not text)'); }
    case 'copy': { const r = await found('clipboard.write', { text: args.length ? args.join(' ') : readContent(flags) }); return r && console.log('It is on their clipboard.'); }
    case 'shortcuts': { const r = await found('shortcut.list', {}); return r && console.log(r.data.join('\n') || 'They have no Shortcuts.'); }
    case 'shortcut': { const r = await found('shortcut.run', { name: args.join(' '), input: flags.input }); return r && print(r.output || r.data?.text || 'Done.'); }
    case 'script': { const r = await found('script.run', { language: flags.language, text: readContent(flags, args[0]) }); return r && print(r.output || r.data?.text || 'Done.'); }
    default: return fail(`There is no "computer ${what}".`, 'beetle-interface --help lists them.');
  }
}

module.exports = { HELP, VALUES, run };
