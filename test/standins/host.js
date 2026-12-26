// A whole Beetle of its own for a test: its server as a process on a port of its own, its data in a
// temporary folder, dev mode (one carbon, c:dev), stand-in models, and silicons whose
// beetle-interface app works.
//
//   const host = await createHost({ silicons: ['scout'], port: 4830 });
//   host.url  host.page (where its pages are said to be: the Origin a browser sends)  host.data  host.token('scout')  await host.cli('scout', ['computer'])  -> { code, stdout, stderr }
//   await host.stop();  await host.start();     the same Beetle again, as after an update
//   await host.close();
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(root, 'apps', 'beetle-interface', 'src', 'beetle-interface.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

export async function createHost({ silicons = ['scout'], port, data, env = {} } = {}) {
  const dir = data || fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-host-'));
  const at = port || await freePort();
  const url = `http://127.0.0.1:${at}`;
  const page = env.SILICON_BEETLE_URL || 'http://pages.localhost';
  const put = (file, v) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(v), { mode: 0o600 }); };
  const loginOf = (h) => path.join(dir, 'logins', `${h}.json`);
  silicons.forEach((h, i) => {
    const folder = path.join(dir, 'records', 'silicons', h);
    if (fs.existsSync(path.join(folder, 'spec.json'))) return;
    const token = `bif_${String(i + 1).padStart(2, '0').repeat(24)}`;
    const login = { silicon: `si:${h}`, handle: h, carbon: 'c:dev', url, token };
    put(path.join(folder, 'spec.json'), { handle: h, id: `si:${h}`, uuid: `00000000-0000-4000-8000-0000000001${String(i + 10)}`, displayName: h[0].toUpperCase() + h.slice(1), owner: 'c:dev', stage: 'deployed', dir: path.join('homes', 'c_dev', h), models: [] });
    put(path.join(folder, 'interface.json'), login);
    put(loginOf(h), login);
  });
  let child = null;
  let out = '';
  // Beetle ends with whoever started it, also when that is cut off and closes nothing (a test that
  // took too long): its standard input is a pipe from here, which then ends.
  const ends = "data:text/javascript,process.stdin.on('end',()=>{process.emit('SIGTERM');setTimeout(()=>process.exit(1),4000)}).on('error',()=>{}).resume()";
  async function start() {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('BEETLE_')));
    child = spawn(process.execPath, ['--import', ends, path.join(root, 'server', 'index.js')], { env: { ...clean, BEETLE_PORT: String(at), BEETLE_DATA: dir, BEETLE_DEV: '1', BEETLE_FAKE_OMNI: '1', SILICON_BEETLE_URL: page, SILICON_BEETLE_BACKEND_URL: url, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out = (out + d).slice(-20000); });
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error(`Beetle did not start:\n${out}`);
      if (await fetch(`${url}/api/me`).then((r) => r.ok, () => false)) return;
      await wait(100);
    }
    throw new Error(`Beetle did not answer:\n${out}`);
  }
  // `how`: SIGKILL is Beetle dying with no time to do anything.
  async function stop(how = 'SIGTERM') {
    if (!child || child.exitCode !== null || child.signalCode) return;
    const gone = new Promise((r) => { child.once('exit', r); });
    child.kill(how);
    const late = setTimeout(() => child.kill('SIGKILL'), 5000);
    await gone;
    clearTimeout(late);
  }
  await start();
  return {
    url, page, data: dir, start, stop, get pid() { return child.pid; }, get output() { return out; },
    token: (h) => JSON.parse(fs.readFileSync(loginOf(h), 'utf8')).token,
    cli: (h, args, { input, cwd } = {}) => new Promise((resolve) => {
      const c = spawn(process.execPath, [CLI, ...args], { cwd: cwd || dir, env: { PATH: process.env.PATH, HOME: dir, BEETLE_INTERFACE_LOGIN: loginOf(h) }, stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      c.stdout.on('data', (d) => { stdout += d; });
      c.stderr.on('data', (d) => { stderr += d; });
      c.on('close', (code) => resolve({ code, stdout, stderr }));
      c.stdin.on('error', () => {});
      c.stdin.end(input ?? '');
    }),
    async close() { await stop(); if (!data) fs.rmSync(dir, { recursive: true, force: true }); },
  };
}
