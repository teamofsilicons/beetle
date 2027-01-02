#!/usr/bin/env node
// Before going back to a Beetle from before organizations, by hand, while Beetle is stopped:
//
//   sudo node deploy/links-aside.js /var/lib/beetle            puts a silicon's links aside that the older Beetle would get wrong
//   sudo node deploy/links-aside.js /var/lib/beetle --back     puts them in again, with the newer Beetle in place
//   … --dry-run                                                say what would be done, write nothing
//
// A link to a silicon can end, be for so many people, ask first or be switched off since organizations. An older Beetle knows
// none of that: to it every link in <data>/invites.json lets in whoever has it, for good. So those links wait in
// <data>/invites-aside.json meanwhile, with who is waiting to be let in, and work for nobody. Links without limits stay.
// Everything else an older Beetle leaves alone: it skips the silicons of organizations and the files it doesn't know.
//
// Run twice, it does nothing the second time. Each file is written whole and then renamed into place, for the same owner.
import fs from 'node:fs';
import path from 'node:path';

const [dir, ...flags] = process.argv.slice(2);
if (!dir || flags.some((f) => !['--back', '--dry-run'].includes(f))) { console.error('Say where Beetle keeps its data: node deploy/links-aside.js /var/lib/beetle [--back] [--dry-run]'); process.exit(2); }
const file = path.join(dir, 'invites.json');
const aside = path.join(dir, 'invites-aside.json');
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const put = (f, v) => {
  const { uid, gid } = fs.statSync(fs.existsSync(f) ? f : dir);
  fs.writeFileSync(`${f}.new`, JSON.stringify(v, null, 2), { mode: 0o600 });
  fs.chownSync(`${f}.new`, uid, gid);
  fs.renameSync(`${f}.new`, f);
};
const limited = (i) => i.kind === 'link' && !!(i.ends_at || i.max || i.ask || i.off);
const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;

const now = read(file) || { version: 1, invites: [], guests: {} };
const kept = read(aside) || { version: 1, invites: [], asked: [] };
const back = flags.includes('--back');
const from = back ? kept : now;
const moving = (from.invites || []).filter((i) => back || limited(i));
const asked = from.asked || [];
if (!moving.length && !asked.length) { console.log(back ? 'Nothing waits there.' : 'No link has a limit. Nothing to do.'); process.exit(0); }

const joined = (a, b, key) => [...a, ...b.filter((x) => !a.some((y) => y[key] === x[key]))];
if (!flags.includes('--dry-run')) {
  // Where they go first, so that nothing is lost when it stops halfway.
  if (back) {
    // A link made meanwhile for the same silicon stays the one it has.
    const fresh = moving.filter((i) => !(now.invites || []).some((x) => x.kind === 'link' && x.handle === i.handle));
    put(file, { ...now, invites: joined(now.invites || [], fresh, 'id'), asked: joined(now.asked || [], asked, 'id') });
    fs.rmSync(aside);
  } else {
    put(aside, { version: 1, invites: joined(kept.invites || [], moving, 'id'), asked: joined(kept.asked || [], asked, 'id') });
    put(file, { ...now, invites: now.invites.filter((i) => !limited(i)), asked: [] });
  }
}
console.log(`${flags.includes('--dry-run') ? 'Would be' : 'Now'} ${back ? 'back in' : 'put aside'}: ${count(moving.length, 'link')}, ${count(asked.length, 'person')} waiting.`.replace('persons', 'people'));
