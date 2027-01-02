// What was done in the admin panel, what was opened there, and who signed in to it: data/records/admin/log-<year>-<month>.jsonl, one line each,
// only ever added to. No address of the panel changes or removes a line; a month of it goes after a year (trust-clean.js).
//
//   { id, at, type: 'change', by: { id, name, role }, action, title, home: { id, name }, target, reason, despite, kept }
//                                               `kept`: 'decision', 'report' or 'hold' when the reason is kept there instead, where not everybody reads it
//   { id, at, type: 'end', ok, how }            how the change with that id ended
//   { id, at, type: 'opened', by, title, home, target }       somebody looked at what not everybody may just look at, a report
//   { id, at, type: 'in' | 'out' | 'refused', by: { id, name, role } }
//
// A change's first line is written before it is done, and on the disk before it is done: one that can't be written down
// isn't done, and what is opened isn't shown before its line is there. A change without an end was cut off by Beetle stopping.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { Said } from './admin-safe.js';
import { id, now, readJsonl } from './util.js';

const dir = path.join(config.dataDir, 'records', 'admin');
const going = new Set();                   // the changes this run of Beetle is at

function write(line) {
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const fd = fs.openSync(path.join(dir, `log-${line.at.slice(0, 7)}.jsonl`), 'a', 0o600);
    try { fs.writeSync(fd, `${JSON.stringify(line)}\n`); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  } catch (e) {
    console.error(`[beetle] The admin log could not be written: ${e.code || e.message}`);
    throw new Said(503, 'log_unwritable', 'Nothing was done: it could not be written in the log.', 'The disk may be full. Look at Machine.');
  }
  return line;
}
const who = (by) => ({ id: by.id, name: by.name, ...(by.role ? { role: by.role } : {}) });

export function begin(by, { action, title, home, target = null, reason = '', kept = null, despite = false }) {
  const key = id(8);
  write({ id: key, at: now(), type: 'change', by: who(by), action, title, home, ...(target ? { target } : {}), reason, ...(kept ? { kept } : {}), ...(despite ? { despite: true } : {}) });
  going.add(key);
  return key;
}
export function end(key, ok, how = '') {
  going.delete(key);
  try { write({ id: key, at: now(), type: 'end', ok, how }); } catch { /* said on the console; the change is done by now */ }
}
// `title`: what was opened, by its number and never by its words. Throws when it can't be written: then it isn't shown.
export function opened(by, { title, home = null, target = null }) {
  write({ id: id(8), at: now(), type: 'opened', by: who(by), title, ...(home ? { home } : {}), ...(target ? { target } : {}) });
}
// Signing in is written down too. It isn't refused for a log that can't be written: somebody has to be able to look why.
export function note(type, by) { try { write({ id: id(8), at: now(), type, by: who(by) }); } catch { /* said on the console */ } }

const files = () => { try { return fs.readdirSync(dir).filter((f) => /^log-\d{4}-\d{2}\.jsonl$/.test(f)).sort().reverse(); } catch { return []; } };
const ABOUT = new Set(['change', 'opened']);
const shown = (e, end) => ({
  id: e.id, at: e.at, type: e.type, by: e.by, ...(ABOUT.has(e.type) ? { title: e.title, home: e.home || null, target: e.target || null } : {}), ...(e.type === 'change' ? { action: e.action, reason: e.reason, kept: e.kept || null, despite: !!e.despite } : {}),
  ...(e.type === 'change' ? { state: end ? (end.ok ? 'done' : 'failed') : going.has(e.id) ? 'going' : 'cut_off', how: end?.how || '', ended: end?.at || null } : {}),
});

// Newest first. `q`: words to find in who, whom, what and why. `home`: only what was about that Home. `before`: the id
// of the last one that was had. `all` false: without what was done about reports and accounts and who opened a report, for
// who may not read those (admin-settings.js, `reads`).
const ofReports = (e) => e.type === 'opened' || /^(report|trust)\./.test(e.action || '');
export function read({ all = true, q = '', home = '', type = '', before = '', limit = 50 } = {}) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  const out = [];
  const ends = new Map();
  let on = !before;
  for (const f of files()) {
    for (const e of readJsonl(path.join(dir, f), 20000).reverse()) {
      if (e.type === 'end') { ends.set(e.id, e); continue; }
      if (!on) { if (e.id === before) on = true; continue; }
      if (!all && ofReports(e)) continue;
      if (home && e.home?.id !== home) continue;
      if (type === 'changes' && e.type !== 'change') continue;
      if (type === 'opened' && e.type !== 'opened') continue;
      if (type === 'sign-ins' && ABOUT.has(e.type)) continue;
      if (words.length) {
        const text = [e.by?.id, e.by?.name, e.home?.id, e.home?.name, e.target, e.title, e.reason].join(' ').toLowerCase();
        if (!words.every((w) => text.includes(w))) continue;
      }
      if (out.length === limit) return { items: out, more: true };
      out.push(shown(e, ends.get(e.id)));
    }
  }
  return { items: out, more: false };
}
