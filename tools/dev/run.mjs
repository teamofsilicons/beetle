// Beetle on this computer, both halves: the server on BEETLE_PORT (4747) and its pages on the port after it.
// `npm run dev` and `npm run dev:models` start this. Options, such as --dm-backend-url, go to both.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const halves = ['server/index.js', 'pages/index.js'].map((file) => spawn(process.execPath, [path.join(root, file), ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, BEETLE_DEV: '1' } }));
const stop = () => { for (const h of halves) h.kill('SIGTERM'); };
for (const h of halves) h.on('exit', (code) => { process.exitCode ||= code || 0; stop(); });      // one without the other is no Beetle
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, stop);
