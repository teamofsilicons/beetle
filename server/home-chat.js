// Test conversations belong to one Beetle sign-in. Only opaque, short-lived handles leave here.
// Nothing is added to a silicon, its chat history, the rail or the browser snapshot.
import { config } from './config.js';
import * as home from './home.js';
import * as omni from './omni.js';
import { targets } from './home-routing.js';
import { bad, id, HttpError } from './util.js';

const chats = new Map();
const ttl = 10 * 60000;

function find(session, key) {
  const chat = chats.get(key);
  if (!chat || chat.sid !== session.sid || chat.carbon !== session.account.id) {
    throw new HttpError(410, 'test_expired', 'This test chat has ended. Start a new one.');
  }
  return chat;
}

function touch(chat) {
  clearTimeout(chat.timer);
  chat.timer = setTimeout(() => dispose(chat).catch(() => {}), ttl).unref();
}

async function dispose(chat) {
  if (!chats.delete(chat.key)) return;
  clearTimeout(chat.timer);
  if (chat.opening) await chat.opening.catch(() => {});
  if (!chat.handle) return;
  try { await omni.closeTest(chat.dir, chat.handle, chat.busy); }
  catch {
    // A cancelled turn may take a moment to release its session.
    setTimeout(() => omni.closeTest(chat.dir, chat.handle).catch(() => {}), 5000).unref();
  }
}

export async function start(session, { address, account }) {
  const carbon = session.account.id;
  const model = (await targets(carbon)).find((m) => m.account === account && m.address === address);
  if (!model) throw bad('Choose a model on a connected account in your Home.');
  if ([...chats.values()].filter((c) => c.carbon === carbon).length >= 4) {
    throw new HttpError(429, 'too_many_chats', 'Close another test chat first.');
  }
  const key = id();
  const chat = { key, carbon, sid: session.sid, dir: home.omniHome(carbon), model, busy: false };
  chats.set(key, chat);
  try {
    if (!config.fakeOmni) {
      chat.opening = omni.openTest(chat.dir, key, address);
      chat.handle = await chat.opening;
      if (!chats.has(key)) throw new Error('Sign-in ended during startup.');
    }
    touch(chat);
    return { key };
  } catch {
    await dispose(chat);
    throw new HttpError(502, 'test_unavailable', 'Omni couldn’t start a chat on this model. Check the account or try a different model.');
  }
}

export async function send(session, key, { text }) {
  const chat = find(session, key);
  if (typeof text !== 'string' || !text.trim() || text.length > 8000) throw bad('Send between 1 and 8,000 characters.');
  if (chat.busy) throw new HttpError(409, 'test_busy', 'Wait for the current reply.');
  const board = await home.view(chat.carbon);
  if (!board.connected.some((a) => a.id === chat.model.account && a.provider === chat.model.provider)) {
    await dispose(chat);
    throw new HttpError(409, 'test_signed_out', 'This account is no longer connected.');
  }
  find(session, key);
  if (chat.busy) throw new HttpError(409, 'test_busy', 'Wait for the current reply.');
  chat.busy = true;
  touch(chat);
  const started = Date.now();
  try {
    if (config.fakeOmni) return { text: chat.model.label + ' (stand-in) received “' + text.trim() + '”', ms: 0 };
    const result = await omni.promptTest(chat.dir, chat.handle, text.trim());
    if (!result?.text?.trim()) throw new Error('Empty reply');
    return { text: result.text, ms: Date.now() - started };
  } catch {
    await dispose(chat);
    throw new HttpError(502, 'test_failed', 'The provider didn’t return a reply. Check the account and try again.');
  } finally {
    chat.busy = false;
    if (chats.has(key)) touch(chat);
  }
}

export const close = (session, key) => dispose(find(session, key));
export const closeAll = (sid) => Promise.all([...chats.values()].filter((c) => !sid || c.sid === sid).map(dispose));
