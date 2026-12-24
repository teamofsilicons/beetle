// App Store Connect API, signed with the team key. Usage: node asc.mjs METHOD PATH [json body]
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname);
const dir = path.join(os.homedir(), '.appstoreconnect', 'private_keys');
const file = fs.readdirSync(dir).find((f) => /^AuthKey_.+\.p8$/.test(f));
const kid = /AuthKey_(.+)\.p8/.exec(file)[1];
const iss = fs.readFileSync(path.join(here, '..', 'secrets', 'asc-issuer'), 'utf8').trim();
const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const at = Math.floor(Date.now() / 1000);
const unsigned = `${part({ alg: 'ES256', kid, typ: 'JWT' })}.${part({ iss, iat: at, exp: at + 600, aud: 'appstoreconnect-v1' })}`;
const sig = crypto.sign('sha256', Buffer.from(unsigned), { key: fs.readFileSync(path.join(dir, file), 'utf8'), dsaEncoding: 'ieee-p1363' }).toString('base64url');
const [method, route, body] = process.argv.slice(2);
const res = await fetch(`https://api.appstoreconnect.apple.com${route}`, { method, headers: { Authorization: `Bearer ${unsigned}.${sig}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body });
const text = await res.text();
console.log(res.status);
console.log(text);
