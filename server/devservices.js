// Dev mode only: tokens for stand-ins of Briefcase, Write and Calc. A developer's Beetle has no sign-in, so it
// has none of its own. <data>/dev-services.json lends the dev carbon some, and <data>/addresses.json says where
// the stand-ins listen (endpoints.js):
//
//   dev-services.json   { "tokens": { "briefcase": "dev", "write": "dev" } }
//   addresses.json      { "briefcase-backend-url": "http://127.0.0.1:4790", "write-backend-url": "…" }
//
// Outside dev mode this file does nothing.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

if (config.dev) {
  try {
    const given = JSON.parse(fs.readFileSync(path.join(config.dataDir, 'dev-services.json'), 'utf8'));
    for (const [k, v] of Object.entries(given.tokens || {})) if (!config.devAppTokens[k]) config.devAppTokens[k] = String(v);
  } catch { /* no stand-ins, and no tokens */ }
}
