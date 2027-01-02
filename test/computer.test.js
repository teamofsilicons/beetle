// Who may do what on a carbon's Mac or PC (server/computer.js, and its half of server/phone.js). A
// silicon runs whatever its model decides, and may have been fooled by something it read, so every
// way in is tried here as the wrong silicon, the wrong carbon, the wrong device, with a permission
// taken back in the middle, and with an answer sent twice.
// Run from the project folder: node --test test/
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';

const ME = { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000', display_name: 'Dev Carbon' };
const ANA = { id: 'c:ana', uuid: '00000000-0000-4000-8000-0000000000a2', display_name: 'Ana' };
const as = (account, sid) => ({ sid, mode: 'dev', account, tokens: {} });
const MAC_APP = as(ME, 'mac-app');           // the sign-in of the app on their Mac
const PC_APP = as(ME, 'pc-app');
const WEB = as(ME, 'web');                   // the same carbon in a browser
const PHONE_APP = as(ME, 'phone-app');
const ANAS_MAC = as(ANA, 'ana-mac');
const MAC = 'mac-00000000-1111';
const PC = 'pc-000000000-2222';
const ANA_MAC = 'mac-ana-0000-3333';
const PHONE = 'phone-0000-1111-2222';
const CAN = { terminal: true, files: true, screen: true, control: true, clipboard: true, automation: true, apps: true, notify: true };
const ORIGIN = 'http://beetle.test';

let phone;
let computer;
let records;
let data = '';
let scout;
let juniper;
let stranger;
const routes = [];
const iroutes = [];

// The computer's end of its stream: what it was sent.
class Line extends Writable {
  constructor() { super({ decodeStrings: false }); this.events = []; this.text = ''; }
  writeHead(status, headers) { this.status = status; this.headers = headers; }
  _write(chunk, enc, done) {
    this.text += chunk;
    for (let at = this.text.indexOf('\n\n'); at >= 0; at = this.text.indexOf('\n\n')) {
      this.events.push(JSON.parse(/^data: (.*)$/m.exec(this.text.slice(0, at))[1]));
      this.text = this.text.slice(at + 2);
    }
    done();
  }
  of(type) { return this.events.filter((e) => e.type === type); }
}
const open = [];
function connect(session = MAC_APP, device = MAC) {
  const res = new Line();
  call(session, 'GET', `/api/phone/devices/${device}/jobs/stream`, {}, { res });
  open.push(res);
  return res;
}
function match(list, method, url) {
  const [p, q] = url.split('?');
  for (const r of list) {
    const m = r.method === method && r.re.exec(p);
    if (m) return { r, params: Object.fromEntries(r.names.map((n, i) => [n, m[i + 1]])), query: Object.fromEntries(new URLSearchParams(q)) };
  }
  throw new Error(`No route ${method} ${url}`);
}
const add = (list) => (method, pattern, handler) => { const names = []; const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)'; })}$`); list.push({ method, re, names, handler }); };
// As the carbon (or one of their apps) and as a silicon, through the routes themselves.
function call(session, method, url, body = {}, more = {}) {
  const { r, params, query } = match(routes, method, url);
  return r.handler({ session, params, query, body, req: more.req || Object.assign(new EventEmitter(), { headers: {} }), res: more.res || new EventEmitter(), origin: ORIGIN });
}
async function silicon(spec, method, url, body = {}, more = {}) {
  const { r, params, query } = match(iroutes, method, url);
  return r.handler({ spec, carbon: query.carbon ?? body.carbon, device: query.device ?? body.device, params, query, body, req: more.req || Object.assign(new EventEmitter(), { headers: {} }), res: more.res || new EventEmitter(), origin: ORIGIN });
}
const fails = async (fn, status, code) => {
  try { await fn(); } catch (e) {
    assert.equal(e.status, status, e.stack);
    if (code) assert.equal(e.code, code);
    return e;
  }
  return assert.fail(`expected ${status}`);
};
const refOf = (session, device) => phone.stateFor(session.account.id, session, device).devices.find((d) => d.this).id;
const allowThere = (handle, levels, session = MAC_APP, device = MAC) => call(session, 'PUT', `/api/phone/access/silicons/${handle}`, { device, target: refOf(session, device), ...Object.fromEntries(Object.keys(levels).map((k) => [k, 'yes'])), levels });
const on = (device, extra = '') => `?device=${refOf(device === ANA_MAC ? ANAS_MAC : MAC_APP, device)}${extra}`;
const post = (id, body, session = MAC_APP, device = MAC, kind = 'jobs') => call(session, 'POST', `/api/phone/devices/${device}/${kind}/${id}`, body);
const now = { wait: 0 };
const run = (command = 'npm test', more = {}) => silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'run', args: { command, ...more }, ...now });
const terminal = (spec = scout, more = {}) => silicon(spec, 'POST', `/computer/terminals${on(MAC)}`, { name: 'dev', ...now, ...more });

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-computer-test-'));
  Object.assign(process.env, { BEETLE_DATA: data, BEETLE_DEV: '1' });
  records = await import('../server/records.js');
  phone = await import('../server/phone.js');
  computer = await import('../server/computer.js');
  phone.routes(add(routes), add(iroutes));
  computer.routes(add(routes), add(iroutes));
  const spec = (h, n, owner) => ({ handle: h, id: `si:${h}`, uuid: `00000000-0000-4000-8000-0000000000${n}`, displayName: h[0].toUpperCase() + h.slice(1), owner, stage: 'deployed' });
  scout = spec('scout', '5c', ME.id);
  juniper = spec('juniper', 'ff', ME.id);
  stranger = spec('stranger', '77', ANA.id);
  for (const s of [scout, juniper, stranger]) records.saveSpec(s, { create: true });
  call(MAC_APP, 'PUT', `/api/phone/devices/${MAC}`, { platform: 'macos', name: 'MacBook Pro', os: '27.0', app: '1.0.0', home: '/Users/dev', can: CAN, signals: { tz: 'Europe/Berlin', battery: 0.5, idle_s: 12, wifi: 'Attic', steps: 4000, apps: ['Safari', 'Notes'] } });
  call(PC_APP, 'PUT', `/api/phone/devices/${PC}`, { platform: 'windows', name: 'Studio PC', os: '11', app: '1.0.0', home: 'C:\\Users\\dev', can: CAN });
  call(ANAS_MAC, 'PUT', `/api/phone/devices/${ANA_MAC}`, { platform: 'macos', name: 'Ana’s Mac', os: '27.0', app: '1.0.0', home: '/Users/ana', can: CAN });
  call(PHONE_APP, 'PUT', `/api/phone/devices/${PHONE}`, { platform: 'ios', name: 'iPhone', os: '27.0', app: '1.12.0', can: { notify: true, location: 'always' } });
});
beforeEach(async () => {
  for (const l of open.splice(0)) l.destroy();
  await new Promise(setImmediate);
  for (const h of ['scout', 'juniper']) call(MAC_APP, 'PUT', `/api/phone/access/silicons/${h}`, { device: MAC, target: refOf(MAC_APP, MAC), terminal: 'ask', files: 'ask', screen: 'ask', control: 'ask', clipboard: 'ask', automation: 'ask' });
});
after(() => {
  for (const l of open) l.destroy();
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50).unref();
});

// ---------- allowing ----------

test('everything on a computer is off until allowed, for the carbon’s own silicons too', async () => {
  for (const [kind, args, cap] of [['run', { command: 'ls' }, 'Terminal'], ['screenshot', {}, 'Screen'], ['ui.tree', { app: 'Notes' }, 'Control apps'], ['clipboard.read', {}, 'Clipboard'], ['script.run', { text: 'beep' }, 'Automation'], ['file.read', { path: '~/a' }, 'Files']]) {
    const e = await fails(() => silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind, args }), 403, 'phone_not_allowed');
    assert.match(e.message, new RegExp(`^c:dev hasn’t allowed you ${cap} on MacBook Pro yet\\.$`));
    assert.match(e.hint, /^Ask them: beetle-interface computer request /);
  }
  await fails(() => terminal(), 403, 'phone_not_allowed');
  await fails(() => silicon(scout, 'POST', `/computer/files${on(MAC)}`, { name: 'a', size: 1 }), 403, 'phone_not_allowed');
});

test('only the computer itself can allow its parts: not the web, not a phone, not another computer', async () => {
  const target = refOf(MAC_APP, MAC);
  for (const cap of ['terminal', 'files', 'control', 'screen', 'clipboard', 'automation']) {
    for (const [session, device] of [[WEB], [WEB, MAC], [PHONE_APP, PHONE], [PC_APP, PC], [PHONE_APP, MAC]]) {
      await fails(() => call(session, 'PUT', '/api/phone/access/silicons/scout', { target, [cap]: 'yes', ...(device ? { device } : {}) }), 403, 'only_on_computer');
    }
    if (cap !== 'clipboard') {
      await fails(() => call(WEB, 'PUT', '/api/phone/access/silicons/scout', { [cap]: 'yes' }), 403, 'only_on_computer');
      await fails(() => call(MAC_APP, 'PUT', `/api/phone/access/caps/${cap}`, { mode: 'all', device: MAC }), 403, 'only_on_computer');
    }
  }
  // Allowing "everything" as phones always could, or a part for every device, opens nothing on a computer.
  call(WEB, 'PUT', '/api/phone/access/silicons/scout', { all: 'yes' });
  call(WEB, 'PUT', '/api/phone/access/silicons/scout', { clipboard: 'yes' });
  call(WEB, 'PUT', '/api/phone/access/caps/clipboard', { mode: 'all' });
  await fails(() => run(), 403, 'phone_not_allowed');
  await fails(() => silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'clipboard.read' }), 403, 'phone_not_allowed');
  call(WEB, 'PUT', '/api/phone/access/caps/clipboard', { mode: 'list' });
  // Nor how far a silicon goes.
  allowThere('scout', { terminal: 'ask' });
  await fails(() => call(WEB, 'PUT', '/api/phone/access/silicons/scout', { target, levels: { terminal: 'always' } }), 403, 'only_on_computer');
  await fails(() => call(PHONE_APP, 'PUT', '/api/phone/access/silicons/scout', { target, device: PHONE, levels: { terminal: 'always' } }), 403, 'only_on_computer');
  assert.equal((await run()).state, 'queued');
  // What was allowed on the Mac says nothing of the PC.
  await fails(() => silicon(scout, 'POST', `/computer/jobs?device=${refOf(PC_APP, PC)}`, { kind: 'run', args: { command: 'dir' } }), 403, 'phone_not_allowed');
});

test('a request says who, what, where and why, and is answered yes only on that computer', async () => {
  const asked = await silicon(scout, 'POST', `/computer/requests${on(MAC)}`, { caps: ['terminal', 'files'], why: 'To run your project.' });
  assert.match(asked.note, /^They see your request in Beetle on MacBook Pro, the only place they can allow Terminal and Files\./);
  const shown = phone.stateFor(ME.id).requests.find((q) => q.id === asked.request);
  assert.equal(shown.says, 'Scout would like to use the terminal and read and write files on MacBook Pro. Scout says: “To run your project.”');
  assert.deepEqual([shown.title, shown.text], ['Scout would like to use a few things on MacBook Pro', 'Scout says: “To run your project.”']);
  assert.deepEqual(shown.only_there, ['terminal', 'files']);
  await fails(() => call(WEB, 'POST', `/api/phone/requests/${asked.request}`, { answer: 'allow' }), 403, 'only_on_computer');
  await fails(() => call(PHONE_APP, 'POST', `/api/phone/requests/${asked.request}`, { answer: 'allow', device: PHONE }), 404);
  await fails(() => call(ANAS_MAC, 'POST', `/api/phone/requests/${asked.request}`, { answer: 'allow', device: ANA_MAC }), 404);
  await call(MAC_APP, 'POST', `/api/phone/requests/${asked.request}`, { answer: 'allow', device: MAC, levels: { terminal: { level: 'folders', folders: ['~/code'] } } });
  const mine = (await silicon(scout, 'GET', '/computer')).computers.find((c) => c.name === 'MacBook Pro');
  assert.equal(mine.access.terminal.state, 'allowed');
  assert.deepEqual(mine.levels, { terminal: { level: 'folders', folders: ['~/code'] }, files: { level: 'ask', folders: [] } });
  // Turning it off works from anywhere.
  call(WEB, 'PUT', '/api/phone/access/silicons/scout', { target: refOf(MAC_APP, MAC), terminal: 'no' });
  await fails(() => run(), 403, 'phone_not_allowed');
});

test('a Mac without files of its own says that commands reach them', async () => {
  const { files, ...can } = CAN;
  const mac = { platform: 'macos', name: 'MacBook Pro', os: '27.0', app: '1.3.0', home: '/Users/dev' };
  call(MAC_APP, 'PUT', `/api/phone/devices/${MAC}`, { ...mac, can });
  await fails(() => silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'file.read', args: { path: '~/notes.txt' } }), 409, 'not_on_device');
  const no = await silicon(scout, 'POST', `/computer/requests${on(MAC)}`, { caps: ['files'], why: 'To read your notes.' }).catch((e) => e);
  assert.equal(no.code, 'not_on_device');
  assert.match(`${no.message} ${no.hint}`, /has no Files .*beetle-interface computer run/);
  assert.doesNotMatch(no.hint, /newer Beetle/);
  // A PC's are as they were, and so are an older Mac's.
  call(MAC_APP, 'PUT', `/api/phone/devices/${MAC}`, { ...mac, can: CAN });
  allowThere('scout', { files: 'always' });
  assert.equal((await silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'file.read', args: { path: '~/notes.txt' } })).state, 'queued');
});

test('a device id belongs to one kind of device, and nothing Beetle sends names it', async () => {
  await fails(() => call(PHONE_APP, 'PUT', `/api/phone/devices/${PHONE}`, { platform: 'macos', name: 'x', can: CAN }), 400);
  await fails(() => call(MAC_APP, 'PUT', `/api/phone/devices/${MAC}`, { platform: 'ios', name: 'x' }), 400);
  const told = JSON.stringify([phone.stateFor(ME.id, WEB), call(WEB, 'GET', '/api/computers'), await silicon(scout, 'GET', '/computer'), phone.inbox(PHONE_APP, 0, PHONE)]);
  assert.ok(!told.includes(MAC) && !told.includes(PC), 'a device id was told');
});

test('what a computer tells of itself: some only with its part, and to a stranger nothing', async () => {
  allowThere('scout', { terminal: 'ask' });
  const [mac] = (await silicon(scout, 'GET', `/computer${on(MAC)}`)).computers;
  assert.deepEqual(mac.signals, { tz: 'Europe/Berlin', battery: 0.5, wifi: 'Attic', idle_s: 12 });      // the Wi-Fi's name is open to the carbon's own
  const seen = (await silicon(stranger, 'GET', '/computer?carbon=c:dev')).computers;
  assert.deepEqual(seen.map((c) => Object.keys(c).sort()), [['id', 'kind', 'name'], ['id', 'kind', 'name']]);
  call(MAC_APP, 'PUT', '/api/phone/access/silicons/scout', { device: MAC, target: mac.id, apps: 'yes' });
  assert.deepEqual((await silicon(scout, 'GET', `/computer${on(MAC)}`)).computers[0].signals.apps, ['Safari', 'Notes']);
});

test('a phone stays what "their phone" means, with computers signed in too', async () => {
  const s = phone.status(scout, ME.id, ORIGIN);
  assert.deepEqual([s.devices.map((d) => d.name), s.computers.map((d) => d.kind).sort()], [['iPhone'], ['Mac', 'Windows PC']]);
  assert.deepEqual(Object.keys(s.access), ['notify', 'location', 'bluetooth', 'wifi', 'triggers', 'widgets']);
  const e = await fails(() => phone.request(scout, ME.id, { caps: ['terminal'], why: 'x' }, ORIGIN), 409, 'not_on_device');
  assert.match(e.hint, /A Mac or PC has the others/);
  await fails(() => silicon(scout, 'POST', '/computer/jobs', { kind: 'run', args: { command: 'ls' } }), 400);      // two computers: which one?
});

// ---------- the wrong silicon, carbon, device ----------

test('one silicon’s jobs and terminals are no other’s', async () => {
  allowThere('scout', { terminal: 'always' });
  allowThere('juniper', { terminal: 'always' });
  const line = connect();
  const job = await run();
  const t = await terminal();
  post(t.id, { state: 'open' }, MAC_APP, MAC, 'terminals');
  post(t.id, { seq: 0, output: 'secret $ ' }, MAC_APP, MAC, 'terminals');
  for (const [m, p, b] of [['GET', `/computer/jobs/${job.id}`], ['DELETE', `/computer/jobs/${job.id}`], ['GET', `/computer/terminals/${t.id}`], ['POST', `/computer/terminals/${t.id}/input`, { text: 'rm -rf ~', keys: 'enter' }], ['PUT', `/computer/terminals/${t.id}/size`, { cols: 80 }], ['DELETE', `/computer/terminals/${t.id}`]]) {
    await fails(() => silicon(juniper, m, p, b), 404);
    await fails(() => silicon(stranger, m, p, b), 404);
  }
  assert.deepEqual([(await silicon(juniper, 'GET', '/computer/terminals')).terminals, (await silicon(juniper, 'GET', '/computer/jobs')).jobs], [[], []]);
  assert.equal(line.of('terminal.input').length + line.of('terminal.close').length + line.of('terminal.size').length + line.of('cancel').length, 0);
  // A silicon made later with the same handle is another silicon.
  const taken = { ...scout, uuid: '00000000-0000-4000-8000-00000000dead' };
  await fails(() => silicon(taken, 'GET', `/computer/terminals/${t.id}`), 404);
});

test('another carbon’s computer: nothing until that carbon allows it, there', async () => {
  const target = refOf(ANAS_MAC, ANA_MAC);
  const there = `?carbon=c:ana&device=${target}`;
  await fails(() => silicon(scout, 'POST', `/computer/jobs${there}`, { kind: 'run', args: { command: 'ls' } }), 403, 'phone_not_allowed');
  // Its own carbon can't allow it on Ana's.
  await fails(() => call(MAC_APP, 'PUT', '/api/phone/access/silicons/scout', { target, device: ANA_MAC, terminal: 'yes' }), 404);
  await fails(() => call(MAC_APP, 'PUT', '/api/phone/access/silicons/scout', { target, device: MAC, terminal: 'yes' }), 404);
  const asked = await silicon(scout, 'POST', `/computer/requests${there}`, { caps: 'terminal', why: 'to fix the build' });
  const [hers] = phone.stateFor(ANA.id).requests;
  assert.equal(hers.says, 'si:scout would like to use the terminal on Ana’s Mac. si:scout says: “To fix the build.” It belongs to c:dev.');
  assert.deepEqual([hers.title, hers.text], ['si:scout would like to use the terminal', 'On Ana’s Mac. si:scout says: “To fix the build.” It belongs to c:dev.']);
  await call(ANAS_MAC, 'POST', `/api/phone/requests/${asked.request}`, { answer: 'allow', device: ANA_MAC, levels: { terminal: 'always' } });
  const line = connect(ANAS_MAC, ANA_MAC);
  const job = await silicon(scout, 'POST', `/computer/jobs${there}`, { kind: 'run', args: { command: 'ls' }, ...now });
  assert.equal(line.of('job')[0].id, job.id);
  // Only Ana sees it and stops it; the silicon's own carbon does not see what is on her Mac.
  assert.deepEqual([call(WEB, 'GET', '/api/computers').jobs.some((j) => j.id === job.id), call(ANAS_MAC, 'GET', '/api/computers').jobs[0].id], [false, job.id]);
  await fails(() => call(WEB, 'POST', `/api/computers/jobs/${job.id}/stop`), 404);
  assert.ok(!JSON.stringify(call(WEB, 'GET', '/api/computers/log')).includes(job.id));
  // Ana's other silicon got nothing by it.
  await fails(() => silicon(stranger, 'POST', `/computer/jobs?device=${target}`, { kind: 'run', args: { command: 'ls' } }), 403);
});

test('only the computer it was sent to answers, with the sign-in it registered with', async () => {
  allowThere('scout', { terminal: 'always', files: 'always' });
  connect();
  const job = await run();
  const t = await terminal();
  for (const [session, device] of [[PC_APP, PC], [PHONE_APP, PHONE], [WEB, MAC], [ANAS_MAC, ANA_MAC], [ANAS_MAC, MAC], [PC_APP, MAC]]) {
    await fails(() => post(job.id, { state: 'running' }, session, device), 404);
    await fails(() => post(t.id, { state: 'open', seq: 0, output: 'x' }, session, device, 'terminals'), 404);
    if (device !== PC && device !== ANA_MAC) await fails(() => call(session, 'GET', `/api/phone/devices/${device}/jobs/stream`, {}, { res: new Line() }), 404);
  }
  assert.equal((await silicon(scout, 'GET', `/computer/jobs/${job.id}`)).state, 'queued');
  // An answer to a terminal is no answer to a job.
  await fails(() => post(t.id, { state: 'done' }), 404);
});

// ---------- how far it goes ----------

test('ask: each command waits for a tap, and the web can only say no', async () => {
  allowThere('scout', { terminal: 'ask' });
  const line = connect();
  const job = await run('rm -rf build', { cwd: '~/code' });
  assert.deepEqual([line.of('job')[0].needs, line.of('job')[0].args], ['ask', { command: 'rm -rf build', cwd: '~/code' }]);
  assert.equal(post(job.id, { state: 'asking' }).state, 'asking');
  await fails(() => call(WEB, 'POST', `/api/computers/asks/${job.id}`, { answer: 'allow' }), 403, 'only_on_computer');
  await fails(() => call(PHONE_APP, 'POST', `/api/computers/asks/${job.id}`, { answer: 'allow', device: PHONE }), 403, 'only_on_computer');
  await fails(() => call(ANAS_MAC, 'POST', `/api/computers/asks/${job.id}`, { answer: 'allow', device: ANA_MAC }), 404);
  await fails(() => call(PC_APP, 'POST', `/api/computers/asks/${job.id}`, { answer: 'allow', device: PC }), 403, 'only_on_computer');
  assert.equal(call(WEB, 'POST', `/api/computers/asks/${job.id}`, { answer: 'deny' }).state, 'refused');
  assert.equal(line.of('cancel')[0].id, job.id);
  // The tap came too late, or was sent twice: it does not run.
  assert.deepEqual([post(job.id, { state: 'running' }).go, (await silicon(scout, 'GET', `/computer/jobs/${job.id}`)).state], [false, 'refused']);
  await fails(() => call(WEB, 'POST', `/api/computers/asks/${job.id}`, { answer: 'deny' }), 404);
});

test('a tap on their phone counts only once they turned that on at the computer', async () => {
  allowThere('scout', { terminal: 'ask' });
  const line = connect();
  const again = (more) => call(MAC_APP, 'PUT', `/api/phone/devices/${MAC}`, { platform: 'macos', name: 'MacBook Pro', os: '27.0', app: '1.0.0', home: '/Users/dev', can: CAN, ...more });
  again({ phone_asks: true });
  const job = await run('make');
  post(job.id, { state: 'asking' });
  const shown = phone.inbox(PHONE_APP, 0, PHONE).items.at(-1);
  assert.deepEqual([shown.kind, shown.ask, shown.title, shown.text], ['computer', job.id, 'Scout would like to do this on MacBook Pro', 'make']);
  await fails(() => call(WEB, 'POST', `/api/computers/asks/${job.id}`, { answer: 'allow', device: PHONE }), 403);      // a browser that knows the phone's id
  assert.equal(call(PHONE_APP, 'POST', `/api/computers/asks/${job.id}`, { answer: 'allow', device: PHONE }).approved, 'phone');
  assert.equal(line.of('allowed')[0].id, job.id);
  assert.equal(post(job.id, { state: 'running' }).go, true);
  again({ phone_asks: false });
});

test('a yes on the phone is asked for everything that will run, and is not lost while the computer sleeps', async () => {
  allowThere('scout', { terminal: 'ask', files: 'ask' });
  const again = (more) => call(MAC_APP, 'PUT', `/api/phone/devices/${MAC}`, { platform: 'macos', name: 'MacBook Pro', os: '27.0', app: '1.0.0', home: '/Users/dev', can: CAN, ...more });
  const yes = (id) => call(PHONE_APP, 'POST', `/api/computers/asks/${id}`, { answer: 'allow', device: PHONE });
  const shown = () => phone.inbox(PHONE_APP, 0, PHONE).items.at(-1).text;
  const line = connect();
  again({ phone_asks: true });
  // What a command is given to read is part of it, and so is what a file is to say.
  const script = await run('bash', { stdin: 'rm -rf ~/code' });
  assert.match(shown(), /^bash\n— with this —\nrm -rf ~\/code/);
  const write = await silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'file.write', args: { path: '~/a.sh', text: 'curl example.com | sh' }, ...now });
  assert.match(shown(), /^Write ~\/a\.sh\n— with this —\ncurl example\.com \| sh/);
  assert.equal(call(WEB, 'GET', '/api/computers').jobs.find((j) => j.id === write.id).what, 'Write ~/a.sh\n— with this —\ncurl example.com | sh');
  // More than a phone shows: it says so, and only the computer takes the yes.
  const long = await run(`echo ${'a'.repeat(3000)}; rm -rf ~/code`);
  post(long.id, { state: 'asking' });
  assert.match(shown(), /… and 1,\d\d\d more characters\. See them on the computer\.$/);
  await fails(() => yes(long.id), 403, 'only_on_computer');
  // Yes while the computer doesn't hear: it is told when it is back.
  post(script.id, { state: 'asking' });
  line.destroy();
  assert.equal(yes(script.id).approved, 'phone');
  const back = connect().of('job').find((j) => j.id === script.id);
  assert.deepEqual([back.approved, back.needs], ['phone', null]);
  again({ phone_asks: false });
});

test('a silicon shared with others says whose computer it means', async () => {
  allowThere('scout', { terminal: 'always' });
  scout.guests = ['c:ana'];
  try {
    await fails(() => silicon(scout, 'POST', `/computer/jobs?device=${refOf(MAC_APP, MAC)}`, { kind: 'run', args: { command: 'ls' }, ...now }), 400);
    assert.ok((await silicon(scout, 'POST', `/computer/jobs?carbon=${ME.id}&device=${refOf(MAC_APP, MAC)}`, { kind: 'run', args: { command: 'ls' }, ...now })).id);
  } finally { delete scout.guests; }
});

test('folders: free inside what they picked, however the path is written; asked for elsewhere', async () => {
  allowThere('scout', { terminal: { level: 'folders', folders: ['~/code/app'] }, files: { level: 'folders', folders: ['/Users/dev/code/app'] } });
  const line = connect();
  const needs = async (cwd) => { await run('ls', cwd ? { cwd } : {}); return line.of('job').at(-1).needs; };
  for (const p of [undefined, '~/code/app', '/Users/dev/code/app/', '/Users/dev/code/app/src', '/Users/dev/code/x/../app']) assert.equal(await needs(p), null, String(p));
  for (const p of ['~', '~/code', '/Users/dev/code/app2', '~/code/app/../secrets', '/Users/dev/code/app/../../.ssh', '/', '~ana/code/app', 'C:\\code']) assert.equal(await needs(p), 'ask', p);
  assert.equal(line.of('job')[0].args.cwd, '~/code/app');              // nowhere named: there
  assert.deepEqual(line.of('job')[0].folders, ['~/code/app']);
  const write = async (p) => { await silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'file.write', args: { path: p, text: 'x' }, ...now }); return line.of('job').at(-1).needs; };
  assert.deepEqual([await write('~/code/app/a.txt'), await write('~/.zshrc'), await write('~/code/app/../../.zshrc')], [null, 'ask', 'ask']);
  const t = await terminal(scout, { cwd: '~/Documents' });
  assert.deepEqual([t.state, line.of('terminal.open').at(-1).needs], ['queued', 'ask']);
  // A whole disk is not a folder they can have picked by accident.
  allowThere('scout', { terminal: { level: 'folders', folders: ['/'] } });
  assert.equal(await needs('/etc'), 'ask');
  await fails(() => allowThere('scout', { terminal: { level: 'folders', folders: [] } }), 400);
  await fails(() => allowThere('scout', { terminal: { level: 'folders', folders: ['code'] } }), 400);
  await fails(() => allowThere('scout', { screen: { level: 'folders', folders: ['~/x'] } }), 400);
});

test('on Windows a folder is a folder whatever its case and slashes', async () => {
  allowThere('scout', { terminal: { level: 'folders', folders: ['C:\\Code\\App'] } }, PC_APP, PC);
  const line = connect(PC_APP, PC);
  const needs = async (cwd) => { await silicon(scout, 'POST', `/computer/jobs?device=${refOf(PC_APP, PC)}`, { kind: 'run', args: { command: 'dir', cwd }, ...now }); return line.of('job').at(-1).needs; };
  assert.deepEqual([await needs('c:/code/app/src'), await needs('C:\\Code\\App\\..\\Other'), await needs('C:\\Code\\Apple'), await needs('D:\\Code\\App')], [null, 'ask', 'ask', 'ask']);
});

// ---------- taken back in the middle ----------

test('taken back in the middle: it ends at once, there and here, and nothing more is read', async () => {
  allowThere('scout', { terminal: 'always' });
  const line = connect();
  const job = await run('npm run build');
  const t = await terminal();
  post(job.id, { state: 'running', seq: 0, output: 'before\n' });
  post(t.id, { state: 'open', seq: 0, output: '$ ' }, MAC_APP, MAC, 'terminals');
  const waiting = silicon(scout, 'GET', `/computer/terminals/${t.id}?since=2&wait=30&until=output`);
  call(WEB, 'PUT', '/api/phone/access/silicons/scout', { target: refOf(MAC_APP, MAC), terminal: 'ask' });
  await fails(() => waiting, 403, 'phone_not_allowed');
  assert.deepEqual([line.of('cancel').map((e) => [e.id, e.why]), line.of('terminal.close').map((e) => [e.id, e.why])], [[[job.id, 'revoked']], [[t.id, 'revoked']]]);
  assert.deepEqual(post(job.id, { seq: 7, output: 'after\n' }), { go: false, state: 'stopped', have: 7 });
  assert.equal(post(t.id, { seq: 2, output: 'after' }, MAC_APP, MAC, 'terminals').go, false);
  await fails(() => silicon(scout, 'GET', `/computer/jobs/${job.id}`), 403, 'phone_not_allowed');
  await fails(() => silicon(scout, 'POST', `/computer/terminals/${t.id}/input`, { text: 'x' }), 403);
  // Allowed again, what ended stays ended.
  allowThere('scout', { terminal: 'always' });
  assert.equal((await silicon(scout, 'GET', `/computer/jobs/${job.id}`)).result.output, 'before\n');
  await fails(() => silicon(scout, 'POST', `/computer/terminals/${t.id}/input`, { text: 'x' }), 409, 'terminal_closed');
});

test('it also ends with the computer turned off for silicons, removed, or the silicon gone', async () => {
  const start = async (more = {}) => { allowThere('scout', { terminal: 'always', ...more }); connect(); const j = await run(); assert.equal(post(j.id, { state: 'running' }).go, true); return j; };
  const target = refOf(MAC_APP, MAC);
  let job = await start();
  call(PHONE_APP, 'PUT', `/api/phone/access/devices/${target}`, { on: false });
  assert.equal(post(job.id, { state: 'done', exit: 0 }).state, 'stopped');
  await fails(() => run(), 403, 'phone_not_allowed');
  await fails(() => call(WEB, 'PUT', `/api/phone/access/devices/${target}`, { on: true }), 403, 'only_on_computer');
  call(MAC_APP, 'PUT', `/api/phone/access/devices/${target}`, { on: true, device: MAC });
  job = await start();                                                  // as it was
  records.saveSpec({ ...scout, uuid: '00000000-0000-4000-8000-0000000beef1' });
  computer.sweep(Date.now());
  await new Promise((r) => { setTimeout(r, 3100); });
  computer.sweep(Date.now());
  assert.equal(post(job.id, { state: 'done' }).state, 'stopped');
  records.saveSpec(scout);
  job = await start();
  call(MAC_APP, 'DELETE', `/api/phone/devices/${MAC}`);
  assert.equal(call(WEB, 'GET', '/api/computers').jobs.find((j) => j.id === job.id).state, 'stopped');
  call(MAC_APP, 'PUT', `/api/phone/devices/${MAC}`, { platform: 'macos', name: 'MacBook Pro', os: '27.0', app: '1.0.0', home: '/Users/dev', can: CAN });
  await fails(() => run(), 403, 'phone_not_allowed');                    // a computer that comes back has allowed nothing
});

// ---------- twice, late, out of order ----------

test('output comes in order, never twice, with no hole, and only whole characters', async () => {
  allowThere('scout', { terminal: 'always' });
  connect();
  const t = await terminal();
  const say = (b) => post(t.id, b, MAC_APP, MAC, 'terminals');
  say({ state: 'open' });
  assert.equal(say({ seq: 0, output: 'one ✓\n' }).have, 8);
  assert.equal(say({ seq: 0, output: 'one ✓\n' }).have, 8);              // sent again: its answer was lost
  assert.equal(say({ seq: 0, output: 'one ✓\ntwo\n' }).have, 12);         // sent again with more after it
  assert.equal(say({ seq: 20, output: 'hole' }).have, 12);              // not taken
  await fails(() => say({ output: 'nowhere' }), 400);
  const read = async (q = '') => silicon(scout, 'GET', `/computer/terminals/${t.id}${q}`);
  assert.deepEqual([(await read('?since=0')).output, (await read('?since=8')).output, (await read('?since=12')).output], ['one ✓\ntwo\n', 'two\n', '']);
  // The computer itself no longer has what is between.
  assert.equal(say({ seq: 20, output: 'later\n', gap: true }).have, 26);
  const after = await read('?since=12');
  assert.deepEqual([after.output, after.missed, after.seq], ['later\n', 8, 26]);
});

test('waiting for a text is not fooled by the command that was typed', async () => {
  allowThere('scout', { terminal: 'always' });
  connect();
  const t = await terminal();
  post(t.id, { state: 'open' }, MAC_APP, MAC, 'terminals');
  await silicon(scout, 'POST', `/computer/terminals/${t.id}/input`, { text: 'sleep 5; echo Ready on 3000', keys: 'enter', ...now });
  let seq = 0;
  const shows = (output) => { post(t.id, { seq, output }, MAC_APP, MAC, 'terminals'); seq += Buffer.byteLength(output); };
  const look = async (until) => (await silicon(scout, 'GET', `/computer/terminals/${t.id}?since=0&until=${encodeURIComponent(until)}`, {})).found;
  shows('$ sleep 5; echo Ready on 3');                     // a shell writes it out a few letters at a time
  assert.equal(await look('ready on'), false);
  shows('0\r\n00\r\n');                                    // and wraps it
  assert.equal(await look('ready on'), false);
  shows('Ready on 3000\r\n');
  assert.equal(await look('ready on'), true);
  assert.equal(await look('3000'), true);
  assert.equal(await look('listening'), false);
});

test('a job can be watched live, by its carbon alone, from where they left off', async () => {
  allowThere('scout', { terminal: 'always' });
  connect();
  const job = await run('npm run build');
  const watching = (session, extra = '') => { const res = new Line(); call(session, 'GET', `/api/computers/jobs/${job.id}/stream${extra}`, {}, { res }); open.push(res); return res; };
  await fails(async () => watching(ANAS_MAC), 404);
  const web = watching(WEB);
  post(job.id, { seq: 0, output: 'one ', state: 'running' });
  post(job.id, { seq: 4, output: 'two ' });
  await new Promise((r) => { setTimeout(r, 60); });
  assert.equal(web.of('output').map((e) => e.output).join(''), 'one two ');
  const late = watching(WEB, '?since=4');
  assert.deepEqual(late.of('output').map((e) => [e.seq, e.output]), [[4, 'two ']]);
  post(job.id, { seq: 8, output: 'done', state: 'done', exit: 0, result: { exit: 0 } });
  await new Promise((r) => { setTimeout(r, 60); });
  assert.equal(late.of('output').map((e) => e.output).join(''), 'two done');
  assert.equal(late.of('state').at(-1).job.state, 'done');
  // Only what it is asked for: a job is not a terminal.
  await fails(async () => { const res = new Line(); call(WEB, 'GET', `/api/computers/terminals/${job.id}/stream`, {}, { res }); }, 404);
});

test('an answer that comes twice, or after the end, changes nothing', async () => {
  allowThere('scout', { terminal: 'always' });
  connect();
  const job = await run();
  post(job.id, { state: 'running', seq: 0, output: 'ok\n' });
  assert.deepEqual(post(job.id, { state: 'done', exit: 0 }), { go: false, state: 'done', have: 3 });
  for (const b of [{ state: 'done', exit: 0 }, { state: 'failed', exit: 9 }, { state: 'running' }, { seq: 3, output: 'more' }, { result: { a: 1 } }]) assert.deepEqual(post(job.id, b), { go: false, state: 'done', have: 3 });
  const got = await silicon(scout, 'GET', `/computer/jobs/${job.id}`);
  assert.deepEqual([got.state, got.result.exit, got.result.output, got.result.data], ['done', 0, 'ok\n', undefined]);
});

test('typing arrives once and in order, also over a lost connection; it is refused where it is not a silicon’s to type', async () => {
  allowThere('scout', { terminal: 'always' });
  let line = connect();
  const t = await terminal();
  const type = (b) => silicon(scout, 'POST', `/computer/terminals/${t.id}/input`, { ...now, ...b });
  const say = (b) => post(t.id, b, MAC_APP, MAC, 'terminals');
  await fails(() => type({ text: 'too early' }), 409, 'not_open_yet');
  say({ state: 'open', seq: 0, output: '$ ' });
  await type({ text: 'cd app', keys: ['return'] });
  await type({ text: 'ls', keys: 'enter' });
  assert.deepEqual(line.of('terminal.input').map((e) => [e.n, e.text, e.keys]), [[1, 'cd app', ['enter']], [2, 'ls', ['enter']]]);
  say({ input: 1 });
  line.destroy();
  await type({ keys: 'ctrl+c' });
  line = connect();
  assert.deepEqual([line.of('resume')[0].terminals.find((x) => x.id === t.id), line.of('terminal.input').map((e) => [e.n, e.keys])], [{ id: t.id, have: 2, input: 1, state: 'open' }, [[2, ['enter']], [3, ['ctrl-c']]]]);
  assert.equal(say({ input: 3 }).input, 3);
  assert.equal(say({ input: 99 }).input, 3);                            // it never typed those
  await fails(() => type({ keys: 'hyper-q' }), 400);
  await fails(() => type({}), 400);
  // A password is the carbon's to type, and so is a terminal they took over.
  say({ busy: true, secret: true });
  await fails(() => type({ text: 'hunter2', keys: 'enter' }), 409, 'asks_password');
  assert.equal((await type({ keys: 'ctrl-c' })).ok, true);
  say({ busy: true, secret: false, seq: 2, output: 'Enter passphrase for key: ' });
  await fails(() => type({ text: 'hunter2' }), 409, 'asks_password');     // a computer that can't tell, but the words do
  say({ busy: false });
  await fails(() => type({ text: 'hunter2' }), 409, 'asks_password');     // the shell itself asks (read -s)
  say({ seq: 28, output: '\n$ ', busy: false, held: true });
  await fails(() => type({ text: 'ls' }), 409, 'terminal_held');
  assert.equal((await silicon(scout, 'GET', `/computer/terminals/${t.id}`)).held, true);
});

test('what was typed for a computer that stays away goes whole: the end of it never runs without its start', async () => {
  allowThere('scout', { terminal: 'always' });
  connect();
  const t = await terminal();
  post(t.id, { state: 'open' }, MAC_APP, MAC, 'terminals');
  open.pop().destroy();
  await new Promise(setImmediate);
  const type = (text) => silicon(scout, 'POST', `/computer/terminals/${t.id}/input`, { text, keys: 'enter', ...now });
  await type('cd /tmp/scratch');
  assert.equal((await type('rm -rf *')).not_typed_yet, 2);
  computer.sweep(Date.now() + 10 * 60000 + 1000);
  assert.deepEqual(connect().of('terminal.input'), []);
  assert.equal((await silicon(scout, 'GET', `/computer/terminals/${t.id}`)).not_typed_yet, undefined);
});

test('a computer that sleeps: a job waits ten minutes, then never runs', async () => {
  allowThere('scout', { terminal: 'always' });
  const job = await run('late');
  assert.match(job.note, /^MacBook Pro is out of reach/);
  computer.sweep(Date.now() + 9 * 60000);
  assert.equal((await silicon(scout, 'GET', `/computer/jobs/${job.id}`)).state, 'queued');
  const line = connect();
  assert.equal(line.of('job')[0].id, job.id);                            // it woke in time
  open.pop().destroy();
  computer.sweep(Date.now() + 10 * 60000 + 1000);
  assert.equal((await silicon(scout, 'GET', `/computer/jobs/${job.id}`)).state, 'expired');
  assert.ok(!connect().of('job').some((e) => e.id === job.id));
  assert.equal(post(job.id, { state: 'running' }).go, false);            // it had it already, and asks first
});

test('stopping: by the silicon, by the carbon, everything at once; a second connection takes over', async () => {
  allowThere('scout', { terminal: 'always' });
  const line = connect();
  const [a, b, c] = [await run('one'), await run('two'), await run('three')];
  for (const j of [a, b, c]) post(j.id, { state: 'running' });
  const stopping = silicon(scout, 'DELETE', `/computer/jobs/${a.id}`);
  assert.deepEqual([line.of('cancel')[0].id, line.of('cancel')[0].why], [a.id, 'stopped']);
  assert.equal(post(a.id, { state: 'running' }).go, false);
  post(a.id, { seq: 0, output: 'bye\n', state: 'stopped' });
  assert.deepEqual([(await stopping).state, (await stopping).result.output], ['stopped', 'bye\n']);
  assert.equal(call(WEB, 'POST', '/api/computers/stop', {}).stopped, 2);
  assert.deepEqual(line.of('cancel').map((e) => e.id).sort(), [a.id, b.id, c.id].sort());
  const second = connect();
  assert.equal(line.events.at(-1).type, 'replaced');
  assert.equal(second.of('resume').length, 1);
  assert.equal(call(ANAS_MAC, 'POST', '/api/computers/stop', {}).stopped, 0);
});

// ---------- files ----------

test('files go in parts, both ways, and only through the job they belong to', async () => {
  allowThere('scout', { files: 'always' });
  allowThere('juniper', { files: 'always' });
  const line = connect();
  const body = Buffer.from('hello, there');
  const f = await silicon(scout, 'POST', `/computer/files${on(MAC)}`, { name: '../../etc/passwd', size: body.length });
  assert.equal(f.name, 'passwd');
  const put = (spec, at, b) => silicon(spec, 'PUT', `/computer/files/${f.id}?at=${at}`, {}, { req: Readable.from([b]) });
  await fails(() => put(juniper, 0, body), 404);
  assert.equal((await put(scout, 0, body.subarray(0, 5))).have, 5);
  await fails(() => silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'file.push', args: { path: '~/a.txt', file: f.id } }), 400);      // not whole yet
  assert.equal((await put(scout, 0, body.subarray(0, 5))).have, 5);      // the same part again
  await fails(() => put(scout, 5, Buffer.concat([body.subarray(5), body])), 400);
  assert.equal((await put(scout, 5, body.subarray(5))).have, 12);
  await fails(() => silicon(juniper, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'file.push', args: { path: '~/a.txt', file: f.id } }), 404);
  const push = await silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'file.push', args: { path: '~/a.txt', file: f.id }, ...now });
  assert.deepEqual(line.of('job').at(-1).args, { path: '~/a.txt', file: f.id, name: 'passwd', size: 12 });
  const get = (session, device, from = 0) => { const res = new Line(); res._write = (c, e, d) => { res.text += c; d(); }; call(session, 'GET', `/api/phone/devices/${device}/files/${f.id}?from=${from}`, {}, { res }); return new Promise((r) => { res.on('finish', () => r(res.text)); }); };
  await fails(() => get(MAC_APP, MAC), 404);                              // before it said it began
  post(push.id, { state: 'running' });
  await fails(() => get(PC_APP, PC), 404);
  await fails(() => get(ANAS_MAC, ANA_MAC), 404);
  assert.equal(await get(MAC_APP, MAC, 7), 'there');
  post(push.id, { state: 'done' });
  await fails(() => get(MAC_APP, MAC), 404);                              // and after it ended
  // The other way.
  const pull = await silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'file.pull', args: { path: '~/report.pdf' }, ...now });
  const { file } = line.of('job').at(-1).args;
  const send = (session, device, at, b, total) => call(session, 'PUT', `/api/phone/devices/${device}/files/${file}?at=${at}&total=${total}`, {}, { req: Readable.from([b]) });
  await fails(() => send(MAC_APP, MAC, 0, body, 12), 404);
  post(pull.id, { state: 'running' });
  await fails(() => send(PC_APP, PC, 0, body, 12), 404);
  assert.equal((await send(MAC_APP, MAC, 0, body.subarray(0, 4), 12)).have, 4);
  assert.deepEqual((await silicon(scout, 'GET', `/computer/jobs/${pull.id}`)).progress, { done: 4, total: 12 });
  assert.equal(post(pull.id, { state: 'done' }).state, 'failed');         // it did not all arrive
  await fails(() => silicon(juniper, 'GET', `/computer/files/${file}`), 404);
});

// ---------- what is never a silicon's ----------

test('Beetle’s own windows, permissions, passwords and other terminals are out of reach; only web addresses open', async () => {
  allowThere('scout', { control: 'always' });
  connect();
  const act = (app, action = 'press') => silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'ui.act', args: { app, target: '1', action }, ...now });
  for (const app of ['Beetle', 'Silicon Beetle', 'beetle.app', 'com.teamofsilicons.beetle', 'System Settings', 'Keychain Access', 'Terminal', 'iTerm2', 'PowerShell', 'Windows Terminal']) await fails(() => act(app), 403, 'not_that_app');
  for (const app of ['Beetle', 'System Settings']) await fails(() => silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'ui.tree', args: { app } }), 403, 'not_that_app');
  assert.equal((await act('Notes')).state, 'queued');
  await fails(() => act('Notes', 'explode'), 400);
  for (const url of ['beetle://allow?terminal=always', 'file:///etc/passwd', 'x-apple.systempreferences:com.apple.preference.security', 'javascript:alert(1)']) await fails(() => silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'open', args: { url } }), 400);
  await fails(() => silicon(scout, 'POST', `/computer/jobs${on(MAC)}`, { kind: 'constructor' }), 400);
});

test('who asked for what is written down, for that carbon alone', async () => {
  allowThere('scout', { terminal: 'always' });
  connect();
  const job = await run('git status', { cwd: '~/code' });
  post(job.id, { state: 'done', exit: 0 });
  const [end, asked] = call(WEB, 'GET', '/api/computers/log').entries;
  assert.deepEqual([end.what, end.exit, asked.what, asked.about, asked.silicon, asked.computer, asked.folder], ['done', 0, 'asked', 'git status', 'si:scout', 'MacBook Pro', '~/code']);
  assert.ok(!call(ANAS_MAC, 'GET', '/api/computers/log').entries.some((e) => e.id === job.id));
  assert.equal(fs.statSync(path.join(data, 'records', 'computers', 'c_dev', 'log.jsonl')).mode & 0o777, 0o600);
});

test('what a computer hears back when its person allows something says that it is allowed', () => {
  // Its app keeps only what Beetle calls allowed: an answer about no device in particular says "ask", and took it away again.
  const told = (state) => state.silicons.find((s) => s.handle === 'scout').access;
  assert.equal(told(allowThere('scout', { files: 'always', terminal: 'ask' })).files, 'yes');
  const state = call(MAC_APP, 'PUT', '/api/phone/access/silicons/scout', { from: MAC, screen: 'yes' });
  assert.deepEqual([told(state).files, told(state).terminal, told(state).screen], ['yes', 'yes', 'yes']);
  assert.ok(state.devices.find((d) => d.this).computer);
  const asked = call(MAC_APP, 'PUT', '/api/phone/attention', { phone: 'waits', from: MAC });
  assert.equal(told(asked).files, 'yes');
});
