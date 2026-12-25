// One picture by a real browser (left out where there is none): what a silicon wrote is drawn, and
// from inside it nothing outside can be reached. Everything else about pictures: interface-shot.test.js.
//   node --test test/interface-picture.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as shot from '../server/interface-shot.js';
import { create } from './standins/interfaces.js';

const skip = shot.browser() ? false : 'no browser on this machine';
let t;
before(async () => { if (!skip) t = await create({ silicons: ['scout'], env: { BEETLE_BROWSER: shot.browser(), BEETLE_SHOT_LIMIT_MS: '60000' } }); });
after(async () => { await t?.close(); });

// Says what it finds as errors, which the app prints.
const PROBE = `<sx-card id="c" heading="Goa"><sx-button>Go</sx-button></sx-card><script>
const say = (k, v) => console.error('probe ' + k + '=' + v);
const tried = (k, fn) => { try { const v = fn(); say(k, 'REACHED ' + v); } catch (e) { say(k, 'closed'); } };
tried('parent', () => parent.document.title); tried('top', () => top.document.title); tried('cookie', () => document.cookie); tried('kept', () => localStorage.length);
fetch('${'$'}URL/api/me').then(() => say('beetle', 'REACHED'), () => say('beetle', 'closed'));
fetch('https://example.com/').then(() => say('web', 'REACHED'), () => say('web', 'closed'));
setTimeout(() => { const r = document.querySelector('#c').getBoundingClientRect(); say('card', r.width > 100 && r.height > 40 ? 'drawn' : 'missing'); say('chat', /Good morning/.test(document.body.innerText) ? 'drawn' : 'missing'); }, 700);
</script>`;

test('it is drawn, at its size, and shut in', { skip, timeout: 70000 }, async () => {
  const html = path.join(t.data, 'probe.html');
  fs.writeFileSync(html, PROBE.replace('$URL', t.host.url));
  await t.ok('scout', 'block', 'put', 'probe', '--slot', 'banner', html, '--draft');
  const file = path.join(t.data, 'shot.png');
  const said = await t.ok('scout', 'screenshot', '--draft', '-o', file, '--json');
  const { errors } = JSON.parse(said);
  assert.deepEqual(Object.fromEntries(errors.filter((e) => e.startsWith('probe ')).map((e) => e.slice(6).split('='))),
    { parent: 'closed', top: 'closed', cookie: 'closed', kept: 'closed', beetle: 'closed', web: 'closed', card: 'drawn', chat: 'drawn' });
  const b = fs.readFileSync(file);
  assert.deepEqual([b.subarray(1, 4).toString(), b.readUInt32BE(16), b.readUInt32BE(20)], ['PNG', 2240, 1560]);
});
