// A stand-in for the browser that takes pictures of interfaces (server/interface-shot.js): it speaks
// just enough of Chrome's remote control over descriptors 3 and 4, draws nothing, and starts a process
// of its own that ignores being asked to stop, as Chrome's do when a page never ends.
// What it was asked goes to the file named by --log, a line of JSON each.
//
//   a page with stand-in:loop in it     never answers again
//   a page with stand-in:crash in it    is gone at once, and leaves its process behind
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const log = (o) => fs.appendFileSync(arg('log'), `${JSON.stringify({ pid: process.pid, ...o })}\n`);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const earlier = (() => { try { return fs.readFileSync(arg('log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.kind === 'start'); } catch { return []; } })();
const helper = spawn('/bin/sh', ['-c', "trap '' TERM HUP INT; while :; do sleep 1; done"], { stdio: 'ignore' });
log({ kind: 'start', helper: helper.pid, dir: arg('user-data-dir'), beside: earlier.flatMap((l) => [l.pid, l.helper]).filter(alive).length, at: Date.now() });

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const out = fs.createWriteStream(null, { fd: 4 });
let stuck = false;
let rest = '';
fs.createReadStream(null, { fd: 3, encoding: 'utf8' }).on('data', (d) => {
  const parts = (rest + d).split('\0');
  rest = parts.pop();
  for (const p of parts) heard(JSON.parse(p));
}).on('end', () => { if (!stuck) process.exit(0); });
function heard({ id, method, params, sessionId }) {
  if (stuck) return;
  const say = (result) => out.write(`${JSON.stringify({ id, result, ...(sessionId ? { sessionId } : {}) })}\0`);
  if (method === 'Target.getTargets') return say({ targetInfos: [{ type: 'page', targetId: 'one' }] });
  if (method === 'Target.attachToTarget') return say({ sessionId: 's' });
  if (method === 'Emulation.setDeviceMetricsOverride') log({ kind: 'size', ...params });
  if (method === 'Page.captureScreenshot') return say({ data: PNG });
  if (method === 'Runtime.evaluate' && params.expression.startsWith('document.open')) {
    log({ kind: 'page', page: params.expression });
    if (params.expression.includes('stand-in:crash')) process.exit(1);
    if (params.expression.includes('stand-in:loop')) { stuck = true; return; }
  }
  if (method === 'Runtime.evaluate' && params.expression.includes('window.shot')) return say({ result: { value: JSON.stringify({ ready: true, files: 9 }) } });
  say({ result: {} });
}
