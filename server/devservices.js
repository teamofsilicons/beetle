// Dev mode only: stand-ins for Briefcase, Write, Calc and Present. A developer's Beetle has no
// sign-in, so it has no tokens for them, and their real addresses are not where a test should go.
// <data>/dev-services.json may say where stand-ins listen and lend the dev carbon tokens for them:
//
//   { "env": { "BRIEFCASE_API_URL": "http://127.0.0.1:4790", "WRITE_API_URL": "…" },
//     "tokens": { "briefcase": "dev", "write": "dev" } }
//
// Outside dev mode this file does nothing. It is imported before the clients read their addresses.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

if (config.dev) {
  try {
    const given = JSON.parse(fs.readFileSync(path.join(config.dataDir, 'dev-services.json'), 'utf8'));
    for (const [k, v] of Object.entries(given.env || {})) {
      if (/^(BRIEFCASE|WRITE|CALC|PRESENT)_(API|WEB)?_?URL$/.test(k) && !process.env[k]) process.env[k] = String(v);
    }
    for (const [k, v] of Object.entries(given.tokens || {})) if (!config.devAppTokens[k]) config.devAppTokens[k] = String(v);
  } catch { /* no stand-ins: the real addresses, and no tokens */ }
}
