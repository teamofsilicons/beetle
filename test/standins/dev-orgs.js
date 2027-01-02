// npm run dev:orgs: Beetle with organizations on this machine, in front of stand-ins. Everything starts anew each time, nobody is
// real, and nothing leaves this machine. BEETLE_PORT is Beetle's (4848), and the stand-ins are on the next one.
import { createWorld } from './orgs-world.js';

const port = Number(process.env.BEETLE_PORT || 4848);
const w = await createWorld({ port, standinPort: port + 1 }).catch((e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} or ${port + 1} is taken. Choose another one: BEETLE_PORT=4900 npm run dev:orgs` : e.stack || e); process.exit(1); });
const as = (list, to = '') => `${w.url}/api/dev/accounts?as=${list}${to}`;
console.log(`
Beetle with organizations: ${w.url}        the stand-ins: ${w.base}

Sign in the real way from there (the page to choose an account is the stand-in’s), or open one of these:

  ${as('c:dev.acme,c:dev,c:dev.globex')}        one person: owner of Acme, individual, member of Globex
  ${as('c:ana.acme')}        an admin of Acme
  ${as('c:ines.acme')}        looks after the team Support
  ${as('c:mila.acme')}        may see Acme’s Home and make silicons
  ${as('c:bochen.acme')}        in the team Design
  ${as('c:theo.acme')}        a member, may only ask for silicons
  ${as('c:sam')}        an individual, guest of Acme’s Quill
  ${as('c:noor')}        somebody new

A link that lets people in, as Noor: ${as('c:noor', `&to=${encodeURIComponent(`/#/org/join/${(await w.ok('c:dev.acme', 'GET', '/api/org/invites')).links.find((l) => l.state === 'on' && !l.ask).url.split('/').pop()}`)}`)}

An app on a phone’s emulator reaches both ports with: adb reverse tcp:${port} tcp:${port} && adb reverse tcp:${port + 1} tcp:${port + 1}
Ctrl-C ends it and forgets everything.
`);
let ending = false;
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { if (ending) return; ending = true; await w.close(); process.exit(0); });
