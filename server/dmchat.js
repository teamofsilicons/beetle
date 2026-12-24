// Beetle's chat on top of Silicon DM, used whenever the carbon's sign-in carries a DM token.
// The thread is the carbon's DM conversation with the silicon. What the silicon is doing while
// it answers still comes from the runner on this host, matched by the conversation.

import crypto from 'node:crypto';
import * as dm from './dm.js';
import * as chats from './chats.js';
import * as sup from './supervisor.js';
import { id, now } from './util.js';

const conversations = new Map();          // "<carbon uuid>|<silicon id>" -> conversation id
const models = new Map();                 // conversation id -> the model last asked for
const SILICON = { silicon: true };

export const enabled = (session) => dm.available(session);

const keyOf = (session, spec) => `${session.account.uuid || session.account.id}|${spec.id}`;

// The conversation with this silicon, when it was opened since this host started; else null.
export const known = (session, spec) => conversations.get(keyOf(session, spec)) || null;

async function conversationOf(session, spec) {
  const key = keyOf(session, spec);
  let conversation = conversations.get(key);
  if (!conversation) {
    const opened = await dm.open(session, spec.id, `beetle-open-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 32)}`);
    conversation = opened.id;
    conversations.set(key, conversation);
  }
  sup.bindDm(spec.handle, conversation, session.account.id);
  return conversation;
}

// The carbon's DM conversation with this silicon, opened if it never was.
export const conversation = (session, spec) => conversationOf(session, spec);

// `before`: the page before the one whose `older` it is (only its entries and the next `older`).
export async function history(session, spec, { peek = false, before = '' } = {}) {
  const conversation = await conversationOf(session, spec);
  const { entries, older } = await chats.historyPage(session, conversation, SILICON, { peek, before });
  if (before) return { entries, older, via: 'dm' };
  const local = sup.history(spec.handle, session.account.id, 0);
  return { entries, older, live: local.live, background: local.background, via: 'dm' };
}

// `replyTo` and `nonce` are as chats.say takes them: the entry answered, and the page's name for this send.
export async function say(session, spec, text, model, attachments, { replyTo, nonce } = {}) {
  chats.contentOf(session, text, attachments, spec.id);              // refuse an empty or oversized message before anything is sent
  const conversation = await conversationOf(session, spec);
  // A silicon keeps one model per DM chat and changes it when told to with a /model line.
  if (model && models.get(conversation) !== model) {
    await dm.send(session, conversation, `/model ${model}`, `beetle-${id(12)}`);
    models.set(conversation, model);
  }
  const entry = await chats.say(session, conversation, { text, attachments, replyTo, nonce }, { ...SILICON, target: spec.id });
  sup.notify(spec.handle, { type: 'message', carbon: session.account.id, entry });
  return entry;
}

export async function halt(session, spec) {
  return sup.haltSession(spec.handle, session.account, await conversationOf(session, spec));
}

export async function fresh(session, spec) {
  await sup.freshSession(spec.handle, session.account, await conversationOf(session, spec));
  const entry = { id: id(8), role: 'divider', text: 'New session', at: now() };
  sup.notify(spec.handle, { type: 'message', carbon: session.account.id, entry });
  return entry;
}

// Follows the carbon's DM feed while they have the silicon's tab open, and hands over each new
// or changed message of this conversation and the receipts of theirs. It rides the carbon's one
// shared sync loop (dm.listen) rather than a loop of its own. Returns the function that stops it.
export function watch(session, spec, send) {
  return chats.follow(session, () => conversationOf(session, spec), send, SILICON);
}
