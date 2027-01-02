// The admin panel on this machine, with made-up people in trouble, and stand-ins of Silicon Accounts, Silicon Organizations
// and PostHog (test/standins/admin.js). The door is the real one: on the stand-in of Silicon Accounts you choose who you are.
//
//   npm run dev:admin                      prints where to open it; Ctrl+C ends it and removes what it made
//   npm run dev:admin -- --port 4880       on another port
//   npm run dev:admin -- --more 300        with that many people more
//   npm run dev:admin -- --day 2027-10-29  on another day, for what is celebrated then
//   npm run dev:admin -- --posthog empty   on (the numbers are made up), empty, refused, away, busy, or off (no key)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHost } from '../../test/standins/host.js';
import { createWorld, envFor, seed, seedTrust } from '../../test/standins/admin.js';

const given = (name, or) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : or; };
const port = Number(given('port', 4870));
const posthog = given('posthog', 'on');
const world = await createWorld({ pretty: true });
if (posthog !== 'off') world.posthog = posthog;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-admin-dev-'));
let host = null;
let ending = false;
async function end() {
  if (ending) return;
  ending = true;
  await host?.close();
  await world.close();
  fs.rmSync(data, { recursive: true, force: true });
  process.exit(0);
}
process.on('SIGINT', end);
process.on('SIGTERM', end);
try {
  seed(data, { more: Number(given('more', 0)) });
  seedTrust(data);
  const admin = `http://admin.localhost:${port}`;
  host = await createHost({ silicons: [], data, port, env: { ...envFor(world, { data, admin }), ...(given('day') ? { BEETLE_DAY: given('day'), BEETLE_STANDIN: '1' } : {}), ...(posthog === 'off' ? { BEETLE_POSTHOG_READ_KEY: '' } : {}) } });
  console.log(`The admin panel: ${admin}\nWho answers, and what PostHog says: ${world.url}/world?down=organizations  ${world.url}/world?down=  ${world.url}/world?posthog=empty\nEverybody in it is made up. Ctrl+C ends it.`);
} catch (e) { console.error(e.message); process.exitCode = 1; await end(); }
