// A mention is written "@<id>" and shown by the name the reader knows them by (one they saved, one of
// their silicons, their own), else the id: in the chat list too. Saved names: finds.test.js.
// Run from the project folder: node --test test/
//
// No network and nothing written to data/: the signing key is made in a folder of its own.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SESSION = { sid: 'dev', mode: 'dev', account: { id: 'c:dev', uuid: '00000000-0000-4000-8000-000000000000' }, tokens: {} };
const ANA = { id: 'c:ana', display_name: 'Ana Ruiz', type: 'carbon' };
const BO = { id: 'c:bo', display_name: 'Bo Chen', type: 'carbon' };
const NOVA = { id: 'si:nova', display_name: 'Nova', type: 'silicon' };
const ME = { id: 'c:dev', display_name: 'Dev Carbon', type: 'carbon' };

let social;
let data = '';
before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-mentions-test-'));
  process.env.BEETLE_DATA = data;
  social = await import('../server/social.js');
});
after(() => { fs.rmSync(data, { recursive: true, force: true }); });

test('the chat list shows a mention as the name the carbon knows, else the id', () => {
  const people = [ME, ANA, BO, NOVA];
  const last = (message, sender = ANA) => social.lastOf({ message, sender, created_at: '2026-12-08T10:00:00Z' }, SESSION, people).text;
  assert.equal(last('@c:bo can you check?'), '@c:bo can you check?');
  assert.equal(last('thanks (@si:nova) and @c:dev, see @c:zed.'), 'thanks (@si:nova) and @Dev Carbon, see @c:zed.');
  assert.equal(last('**Done**, @c:ana', NOVA), 'Done, @c:ana');
  assert.equal(last('mail ana@c:ana.dev or @C:ANA'), 'mail ana@c:ana.dev or @C:ANA');       // not mentions
  assert.equal(social.lastOf({ message: '@c:bo hi', sender: ANA }, SESSION).text, '@c:bo hi');
});

test('a whole chat read from DM shows it the same in its last line', () => {
  const c = { id: 'g:launch', group: { name: 'Launch' }, participants: [ME, ANA, BO], last_message: { message: 'ping @c:bo', sender: ANA, created_at: '2026-12-08T10:00:00Z' } };
  assert.equal(social.chatOf(c, SESSION).last.text, 'ping @c:bo');
});
