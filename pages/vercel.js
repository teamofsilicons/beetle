// Beetle's pages on Vercel: what isn't a plain file of web/ is answered here (build.mjs puts it together). The
// addresses come from the project's environment variables, read as it runs (web/endpoints.js names them).
import fs from 'node:fs';
import { read } from '../server/endpoints.js';
import { pages } from './serve.js';

const { build } = JSON.parse(fs.readFileSync(new URL('./build.json', import.meta.url), 'utf8'));
export default pages({ ...read({ env: process.env }), build: () => build });
