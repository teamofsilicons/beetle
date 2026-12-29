// A stand-in for Beetle on a Mac: it signs in as one of the carbon's computers and does what silicons
// ask of it, for real, inside one folder that is its whole home. It keeps to what server/computer.js
// asks of a computer, so whoever writes the Mac or the Windows app can read it as an example, and
// whoever works on the web or the phones has something to look at.
//
//   node test/standins/computer.js --url http://127.0.0.1:4747 [--folder DIR] [--name NAME]
//        [--platform macos|windows] [--answer allow|deny|wait] [--allow scout[:always]] [--phone-asks]
//
// --allow gives a silicon every part, as its person would on the computer. --answer is what the
// person taps when a command waits (default allow; wait: nobody taps here, a phone may).
//
// In a test:  const mac = await createComputer({ url, folder, ask: async (what) => true });
//             await mac.allow('scout', { terminal: 'always' });  mac.drop();  mac.connect();  await mac.close();
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';

const PTY = path.join(path.dirname(fileURLToPath(import.meta.url)), 'real-terminal.py');
const KEEP = 2 << 20;
const PARTS = { terminal: true, files: true, screen: true, control: true, clipboard: true, automation: true, apps: true, notify: true };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A command runs in a group of its own, with one process beside it that waits on a pipe from here. The pipe
// ends when the command is over, or when this computer's app is gone, even killed: then the group is ended.
const LEASH = '( read -r _ <&3; kill -KILL -- -$$ ) </dev/null >/dev/null 2>&1 & exec 3<&-; exec /bin/bash -c "$1"';

const KEYS = { enter: '\r', tab: '\t', 'shift-tab': '\x1b[Z', esc: '\x1b', backspace: '\x7f', delete: '\x1b[3~', insert: '\x1b[2~', space: ' ', up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', home: '\x1b[H', end: '\x1b[F', 'page-up': '\x1b[5~', 'page-down': '\x1b[6~', 'ctrl-space': '\0' };
['P', 'Q', 'R', 'S'].forEach((c, i) => { KEYS[`f${i + 1}`] = `\x1bO${c}`; });
[15, 17, 18, 19, 20, 21, 23, 24].forEach((n, i) => { KEYS[`f${i + 5}`] = `\x1b[${n}~`; });
export const bytesOf = (key) => KEYS[key] ?? (key.startsWith('ctrl-') ? String.fromCharCode(key.charCodeAt(5) & 31) : key.startsWith('alt-') ? `\x1b${key.slice(4)}` : '');

// What something printed, as it is sent to Beetle: from the byte Beetle has, in order, one request at
// a time, again after a lost connection. Only whole characters go in.
class Output {
  constructor() { this.store = Buffer.alloc(0); this.used = 0; this.base = 0; this.decoder = new StringDecoder('utf8'); }
  get buf() { return this.store.subarray(0, this.used); }
  get end() { return this.base + this.used; }
  add(chunk) {
    const text = Buffer.from(this.decoder.write(chunk), 'utf8');
    // It grows to twice what is kept, and only then is the end of it moved to the front: a terminal prints
    // in small pieces, and moving all of it for each one takes longer than the printing.
    if (this.used + text.length > this.store.length) {
      // Old output goes as new comes; it leaves at a character, never inside one.
      let cut = Math.max(0, this.used - KEEP);
      while (cut < this.used && (this.store[cut] & 0xc0) === 0x80) cut += 1;
      const kept = this.store.subarray(cut, this.used);
      const need = kept.length + text.length;
      const room = need > this.store.length || !cut ? Buffer.allocUnsafe(Math.max(need, Math.min(2 * KEEP, 2 * this.store.length), 65536)) : this.store;
      kept.copy(room);
      Object.assign(this, { store: room, used: kept.length, base: this.base + cut });
    }
    text.copy(this.store, this.used);
    this.used += text.length;
  }
  from(have, max = 65536) {
    const gap = have < this.base;
    const seq = Math.max(have, this.base);
    let end = Math.min(this.buf.length, seq - this.base + max);
    while (end < this.buf.length && (this.buf[end] & 0xc0) === 0x80) end -= 1;
    return { seq, output: this.buf.subarray(seq - this.base, end).toString('utf8'), ...(gap ? { gap: true } : {}) };
  }
}

export async function createComputer({ url, folder, name = 'MacBook Pro', platform = 'macos', device = crypto.randomUUID(), cookie = '', ask = async () => true, phoneAsks = false, parts = PARTS, apps = ['Safari', 'Xcode', 'Notes'], log = () => {} } = {}) {
  const home = fs.realpathSync(folder || fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-mac-')));
  const env = { PATH: process.env.PATH, HOME: home, USER: 'ana', LOGNAME: 'ana', LANG: 'en_US.UTF-8', TERM: 'xterm-256color', PS1: '$ ', BASH_SILENCE_DEPRECATION_WARNING: '1', GIT_CONFIG_NOSYSTEM: '1' };
  const running = new Map();             // id -> what is going on here
  const seen = [];                       // every event that came, for a test to look at
  let link = null;
  let closed = false;
  let clipboard = '';

  async function api(method, route, body, raw) {
    const res = await fetch(`${url}${route}`, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(raw ? { 'Content-Type': 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined), ...(raw ? { duplex: 'half' } : {}) });
    if (raw === null || res.headers.get('content-type') === 'application/octet-stream') return res;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error?.message || String(res.status)), { status: res.status, code: data.error?.code });
    return data;
  }
  const mine = `/api/phone/devices/${device}`;
  const register = (more = {}) => api('PUT', mine, { platform, name, os: platform === 'macos' ? '27.0' : '11', model: name, app: '1.0.0', app_code: 1, home, phone_asks: phoneAsks, can: parts, signals: { tz: Intl.DateTimeFormat().resolvedOptions().timeZone, locale: 'en-US', battery: 0.8, charging: true, network: 'wifi', idle_s: 0, dark: false, apps }, ...more });

  // A path a silicon named, inside this computer's one folder: nothing else is its to touch.
  function place(p) {
    const s = String(p || '~');
    let full = /^~(?=$|[\\/])/.test(s) ? path.join(home, s.slice(1)) : path.resolve(home, s);
    let real = full;
    const rest = [];
    while (!fs.existsSync(real)) { rest.unshift(path.basename(real)); real = path.dirname(real); }      // where links lead counts, not what they are called
    full = path.join(fs.realpathSync(real), ...rest);
    if (full !== home && !full.startsWith(home + path.sep)) throw new Error('That is outside the folder this computer lets silicons use.');
    return full;
  }

  // Tells Beetle how something goes: what is new since its last answer, and the state. One request at a
  // time, tried again until it arrives.
  function report(x, more = {}) {
    Object.assign(x.news, more);
    if (x.sending || x.dropped) return x.sending;
    x.sending = (async () => {
      await null;                        // with nothing to say it is over at once: not before `sending` is set, or that stays
      while (!x.dropped && !closed) {
        const news = x.news;
        x.news = {};
        const out = x.go ? x.out.from(x.have) : {};
        const last = x.over && x.out.end <= x.have + Buffer.byteLength(out.output || '');
        if (!Object.keys(news).length && !out.output && !last) break;
        try {
          const got = await api('POST', `${mine}/${x.type}s/${x.id}`, { ...news, ...(out.output ? out : {}), ...(last ? x.over : {}) });
          x.have = got.have;
          if (!got.go) { x.dropped = true; if (!x.over) x.kill?.(); running.delete(x.id); break; }
        } catch (e) {
          x.news = { ...news, ...x.news };
          if (e.status === 404 || e.status === 403) { x.dropped = true; x.kill?.(); running.delete(x.id); break; }
          await wait(200);
          continue;
        }
        if (!link) await wait(100);
      }
      x.sending = null;
    })();
    return x.sending;
  }
  // Says it is about to begin, and begins only when Beetle says it still may.
  async function begin(x, state) {
    for (;;) {
      if (closed || x.dropped) return false;
      try {
        const got = await api('POST', `${mine}/${x.type}s/${x.id}`, { state });
        x.have = got.have;
        x.go = got.go;
        if (!got.go) running.delete(x.id);
        return got.go;
      } catch (e) { if (e.status === 404 || e.status === 403) { running.delete(x.id); return false; } await wait(200); }
    }
  }
  const end = (x, over) => { if (x.over) return undefined; x.over = over; return report(x); };

  // The person's tap, given here or on their phone.
  async function tapped(x, what) {
    if (!what.needs) return true;
    await report(x, { state: 'asking' });
    const yes = await Promise.race([ask(what), new Promise((r) => { x.tap = r; })]);
    if (!yes && !x.dropped) { x.over = { state: 'refused' }; await report(x); running.delete(x.id); }
    return yes && !x.dropped;
  }

  async function terminal(t) {
    if (running.has(t.id)) return;
    const x = { id: t.id, type: 'terminal', out: new Output(), have: t.have, news: {}, typed: 0, queue: [] };
    running.set(t.id, x);
    if (!await tapped(x, t)) return;
    let cwd;
    try { cwd = place(t.cwd); if (!fs.statSync(cwd).isDirectory()) throw new Error('That is not a folder.'); } catch (e) { if (await begin(x, 'open')) end(x, { state: 'closed', error: e.message, exit: null }); return; }
    if (!await begin(x, 'open')) return;
    log(`opened “${t.name}” for ${t.silicon.id} in ${cwd}`);
    const child = spawn('python3', ['-I', PTY, String(t.cols), String(t.rows), t.shell || '/bin/bash', ...(t.shell ? [] : ['--noprofile', '--norc'])], { cwd, env, stdio: ['pipe', 'pipe', 'inherit', 'pipe'] });
    x.child = child;
    child.stdin.on('error', () => {});                 // it may be gone when it is told something; 'close' says so
    x.kill = () => { child.stdin.write('{"close":true}\n'); };
    child.stdout.on('data', (d) => { x.out.add(d); report(x); });
    let said = '';
    let exit = null;
    child.stdio[3].on('data', (d) => {
      said += d;
      for (let nl = said.indexOf('\n'); nl >= 0; nl = said.indexOf('\n')) {
        const s = JSON.parse(said.slice(0, nl));
        said = said.slice(nl + 1);
        if ('exit' in s) exit = s.exit;
        else if (s.after >= x.sent) { const { after, ...state } = s; report(x, state); }      // said after what was typed last
      }
    });
    child.on('close', () => { end(x, { state: 'closed', exit }); running.delete(x.id); });
    x.sent = 0;
    x.write = (n, text, keys) => {
      if (n <= x.typed) return;
      x.typed = n;
      const raw = Buffer.from(text + keys.map(bytesOf).join(''));
      x.sent += raw.length;
      child.stdin.write(`${JSON.stringify({ type: raw.toString('base64') })}\n`);
      for (const k of ['busy', 'waiting', 'secret', 'program']) delete x.news[k];
      report(x, { input: n });
    };
    for (const i of x.queue.splice(0)) x.write(i.n, i.text, i.keys);
  }

  const JOBS = {
    async run(x, a, j) {
      const child = spawn('/bin/bash', ['-c', LEASH, 'bash', a.command], { cwd: place(a.cwd), env, detached: true, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
      child.stdio[3].on('error', () => {});
      child.on('exit', () => child.stdio[3].destroy());  // what it left behind ends with it
      x.kill = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone already */ } };
      const timer = j.timeout ? setTimeout(() => { x.late = true; x.kill(); }, j.timeout * 1000) : null;
      child.stdin.on('error', () => {});
      child.stdin.end(a.stdin || '');
      for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { x.out.add(d); report(x); });
      const [code, signal] = await new Promise((r) => { child.on('close', (c, s) => r([c, s])); child.on('error', (e) => { x.out.add(Buffer.from(`${e.message}\n`)); r([127, null]); }); });
      clearTimeout(timer);
      if (x.late) return { state: 'failed', exit: null, error: `It ran longer than the ${j.timeout} seconds it was given.` };
      return signal ? { state: 'stopped', exit: null } : { state: code ? 'failed' : 'done', exit: code };
    },
    async screenshot(x, a) { await api('PUT', `${mine}/files/${a.file}?at=0&total=${PNG.length}`, null, PNG); return { state: 'done' }; },
    async open(x, a) { return { state: 'done', result: { opened: a.url || a.app } }; },
    async 'app.list'() { return { state: 'done', result: apps.map((n, i) => ({ name: n, front: i === 0 })) }; },
    async 'app.focus'(x, a) { return { state: 'done', result: { app: a.app } }; },
    async 'app.quit'(x, a) { return { state: 'done', result: { app: a.app } }; },
    async 'window.list'() { return { state: 'done', result: [{ app: 'Safari', title: 'Beetle' }] }; },
    async 'ui.tree'(x, a) { x.out.add(Buffer.from(`window "${a.app}"\n  1 button "New Note"\n  2 text area "Body"\n`)); return { state: 'done' }; },
    async 'ui.act'(x, a) { return { state: 'done', result: a }; },
    async 'clipboard.read'() { return { state: 'done', result: { text: clipboard } }; },
    async 'clipboard.write'(x, a) { clipboard = a.text; return { state: 'done' }; },
    async 'shortcut.list'() { return { state: 'done', result: ['Morning'] }; },
    async 'shortcut.run'(x, a) { return { state: 'done', result: { ran: a.name } }; },
    async 'script.run'() { return { state: 'done', result: { text: '' } }; },
    async 'file.list'(x, a) {
      const dir = place(a.path);
      return { state: 'done', result: { path: dir, entries: fs.readdirSync(dir, { withFileTypes: true }).filter((e) => a.all || !e.name.startsWith('.')).map((e) => { const st = fs.lstatSync(path.join(dir, e.name)); return { name: e.name, folder: e.isDirectory(), size: st.size, at: st.mtime.toISOString() }; }) } };
    },
    async 'file.read'(x, a) {
      const buf = fs.readFileSync(place(a.path));
      return { state: 'done', result: { path: place(a.path), size: buf.length, from: a.from, text: buf.subarray(a.from, a.from + a.length).toString('utf8') } };
    },
    async 'file.write'(x, a) {
      const p = place(a.path);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, a.text, { flag: a.append ? 'a' : 'w' });
      return { state: 'done', result: { path: p, size: fs.statSync(p).size } };
    },
    async 'file.push'(x, a) {
      let p = place(a.path);
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = place(path.join(p, a.name));
      fs.mkdirSync(path.dirname(p), { recursive: true });
      const part = `${p}.part`;
      fs.rmSync(part, { force: true });
      for (let have = 0; have < a.size || !fs.existsSync(part);) {
        const res = await api('GET', `${mine}/files/${a.file}?from=${have}`);
        if (!res.body) { fs.appendFileSync(part, ''); break; }
        for await (const c of res.body) { fs.appendFileSync(part, c); have += c.length; report(x, { progress: { done: have, total: a.size } }); }
        if (!a.size) { fs.appendFileSync(part, ''); break; }
      }
      fs.renameSync(part, p);
      return { state: 'done', result: { path: p, size: a.size } };
    },
    async 'file.pull'(x, a) {
      const p = place(a.path);
      const total = fs.statSync(p).size;
      if (fs.statSync(p).isDirectory()) throw new Error('That is a folder. Pack it first: tar czf …');
      let have = 0;
      do {
        const part = Buffer.alloc(Math.min(1 << 20, total - have));
        const f = fs.openSync(p, 'r');
        fs.readSync(f, part, 0, part.length, have);
        fs.closeSync(f);
        const got = await api('PUT', `${mine}/files/${a.file}?at=${have}&total=${total}`, null, part);
        have = got.have;
      } while (have < total);
      return { state: 'done', result: { path: p, size: total } };
    },
  };
  async function job(j) {
    if (running.has(j.id)) return;
    const x = { id: j.id, type: 'job', out: new Output(), have: j.have, news: {} };
    running.set(j.id, x);
    if (!await tapped(x, j)) return;
    if (!await begin(x, 'running')) return;
    log(`${j.kind} for ${j.silicon.id}: ${j.args.command || j.args.path || j.args.app || ''}`);
    try { await end(x, await JOBS[j.kind](x, j.args, j)); } catch (e) { await end(x, { state: 'failed', error: e.message }); }
    running.delete(j.id);
  }

  function on(type, d) {
    seen.push({ type, ...d });
    const x = d.id && running.get(d.id);
    if (type === 'resume') {
      const known = new Map([...d.jobs, ...d.terminals].map((i) => [i.id, i]));
      for (const [k, r] of running) if (r.go && !known.has(k)) { r.dropped = true; r.kill?.(); running.delete(k); }
      for (const i of [...d.jobs.map((i) => ['job', i]), ...d.terminals.map((i) => ['terminal', i])]) {
        const r = running.get(i[1].id);
        if (r) { r.have = i[1].have; report(r); } else if (i[1].state !== 'asking') api('POST', `${mine}/${i[0]}s/${i[1].id}`, { state: 'stopped', error: 'Beetle was started again on that computer.' }).catch(() => {});
      }
    } else if (type === 'job') job(d);
    else if (type === 'terminal.open') terminal(d);
    else if (type === 'allowed') x?.tap?.(true);
    else if (type === 'terminal.input') { if (x?.write) x.write(d.n, d.text, d.keys); else x?.queue.push(d); }
    else if (type === 'terminal.size') { if (x?.child) { x.child.stdin.write(`${JSON.stringify({ size: [d.cols, d.rows] })}\n`); report(x, { cols: d.cols, rows: d.rows }); } }
    else if (type === 'cancel' || type === 'terminal.close') {
      if (!x) return;
      if (x.tap && !x.go) { x.dropped = true; x.tap(false); running.delete(d.id); } else x.kill?.();
    } else if (type === 'replaced') closed = true;
  }

  async function connect() {
    if (closed) return;
    const stop = new AbortController();
    const here = link = { stop, ready: null };
    here.ready = (async () => {
      const res = await fetch(`${url}${mine}/jobs/stream`, { headers: cookie ? { Cookie: cookie } : {}, signal: stop.signal });
      if (!res.ok) throw new Error(`The stream answered ${res.status}`);
      (async () => {
        let text = '';
        const decoder = new TextDecoder();
        try {
          for await (const chunk of res.body) {
            text += decoder.decode(chunk, { stream: true });
            for (let at = text.indexOf('\n\n'); at >= 0; at = text.indexOf('\n\n')) {
              const data = /^data: (.*)$/m.exec(text.slice(0, at))?.[1];
              text = text.slice(at + 2);
              if (data && link === here) { const d = JSON.parse(data); on(d.type, d); }
            }
          }
        } catch { /* lost */ }
        if (link === here) { link = null; if (!closed && !here.dropped) { await wait(300); connect().catch(() => {}); } }
      })();
    })();
    try { await here.ready; } catch (e) { if (link === here) link = null; if (closed) throw e; await wait(400); return connect(); }
    return undefined;
  }

  await register();
  const ref = (await api('GET', `/api/phone?device=${device}`)).devices.find((d) => d.this).id;
  await connect();
  return {
    device, home, ref, seen, running, api, register, connect,
    get clipboard() { return clipboard; },
    // What the person allows a silicon here: { terminal: 'always', files: { level: 'folders', folders } }.
    allow: (handle, levels) => api('PUT', `/api/phone/access/silicons/${handle}`, { device, target: ref, ...Object.fromEntries(Object.keys(levels).map((k) => [k, 'yes'])), levels }),
    deny: (handle, ...caps) => api('PUT', `/api/phone/access/silicons/${handle}`, { device, target: ref, ...Object.fromEntries(caps.map((k) => [k, 'ask'])) }),
    held: (id, held) => report(running.get(id), { held }),
    // The network is gone until connect().
    drop() { const l = link; link = null; if (l) { l.dropped = true; l.stop.abort(); } },
    // Everything it started ends with it.
    async close() { closed = true; const l = link; link = null; l?.stop.abort(); const all = [...running.values()]; for (const x of all) x.kill?.(); await Promise.all(all.map((x) => x.child && x.child.exitCode === null && new Promise((r) => { x.child.on('close', r); setTimeout(r, 3000); }))); },
  };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
  const answer = opt('answer', 'allow');
  const mac = await createComputer({
    url: opt('url', 'http://127.0.0.1:4747').replace(/\/$/, ''), folder: opt('folder'), name: opt('name'), platform: opt('platform'), device: opt('device'), phoneAsks: args.includes('--phone-asks'), log: (l) => console.log(l),
    ask: (w) => { console.log(`${w.silicon.id} asks: ${w.args?.command || w.name || w.kind} (${w.why || 'no reason given'})`); return answer === 'wait' ? new Promise(() => {}) : Promise.resolve(answer === 'allow'); },
  });
  const who = opt('allow');
  if (who) {
    const [handle, level = 'ask'] = who.split(':');
    await mac.allow(handle, Object.fromEntries(['terminal', 'files', 'control', 'screen', 'clipboard', 'automation'].map((c) => [c, level])));
  }
  console.log(`A computer: ${mac.ref}, its home ${mac.home}`);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => mac.close().then(() => process.exit(0)));
}
