// Pushes through FCM, against a stand-in for Google: what goes, and that a key Google stops taking
// turns push off (so phones look for themselves) rather than leaving them waiting.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const google = { takes: true, tokens: 0, sends: [] };
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/token') {
      google.tokens += 1;
      if (!google.takes) { res.statusCode = 400; res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid JWT Signature.' })); return; }
      res.end(JSON.stringify({ access_token: `access-${google.tokens}`, expires_in: 3600 }));
      return;
    }
    google.sends.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body || '{}') });
    if (req.headers.authorization !== 'Bearer access-1' || !google.takes) { res.statusCode = 401; res.end(JSON.stringify({ error: { status: 'UNAUTHENTICATED', message: 'Request had invalid authentication credentials.' } })); return; }
    res.end(JSON.stringify({ name: 'projects/beetle-test/messages/1' }));
  });
});

let push;
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beetle-push-'));
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const file = path.join(dir, 'key.json');
  fs.writeFileSync(file, JSON.stringify({ type: 'service_account', project_id: 'beetle-test', client_email: 'push@beetle-test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }));
  process.env.BEETLE_FCM_KEY_FILE = file;
  process.env.BEETLE_FCM_TEST_URL = `http://127.0.0.1:${server.address().port}`;
  push = await import('../server/push.js');
});
test.after(() => server.close());

test('a key Google takes: push is on, and a message goes as data only', async () => {
  assert.equal(push.configured(), true);
  assert.equal(await push.send('token-aaaaaaaaaaaaaaaaaaaaaaaa', { type: 'message', key: 's:scout', at: 1 }), 'sent');
  assert.equal(push.enabled(), true);
  const sent = google.sends.at(-1);
  assert.equal(sent.url, '/v1/projects/beetle-test/messages:send');
  assert.equal(sent.auth, 'Bearer access-1');
  assert.deepEqual(sent.body.message.data, { type: 'message', key: 's:scout', at: '1' });
  assert.equal(sent.body.message.android.priority, 'HIGH');
  assert.equal(sent.body.message.notification, undefined);
});

test('a key Google stops taking turns push off, and Beetle stops asking for ten minutes', async () => {
  google.takes = false;
  // The token in hand is refused, then a new one is.
  assert.equal(await push.send('token-aaaaaaaaaaaaaaaaaaaaaaaa', { type: 'message' }), 'failed');
  assert.equal(await push.send('token-aaaaaaaaaaaaaaaaaaaaaaaa', { type: 'message' }), 'failed');
  assert.equal(push.enabled(), false);
  assert.equal(push.configured(), true);
  const asked = google.tokens;
  const tried = google.sends.length;
  assert.equal(await push.send('token-aaaaaaaaaaaaaaaaaaaaaaaa', { type: 'message' }), 'off');
  assert.equal(push.enabled(), false);
  assert.equal(google.tokens, asked);
  assert.equal(google.sends.length, tried);
});
