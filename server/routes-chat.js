// What a carbon does with a chat: talking to a silicon, watching it work, calling it, and reading
// the tab it made. `on` is index.js's route table; a handler gets { req, res, params, query, body, session }.
import { config } from './config.js';
import * as silicons from './silicons.js';
import * as sup from './supervisor.js';
import * as custom from './custom.js';
import * as interfaces from './interface-live.js';
import * as ring from './ring.js';
import * as ringing from './ringing.js';
import * as oncall from './oncall.js';
import * as pastcalls from './routes-calls.js';
import * as dmchat from './dmchat.js';
import * as chats from './chats.js';
import * as finding from './finding.js';
import * as reactions from './reactions.js';
import * as media from './media.js';
import * as dm from './dm.js';
import * as rail from './rail.js';
import * as auth from './auth.js';
import * as social from './social.js';
import * as blocked from './blocked.js';
import * as activity from './org-activity.js';
import * as taken from './org-taken.js';
import stickers from './stickers.js';
import * as guard from './trust-guard.js';
import { HttpError, bad, decoded } from './util.js';

// A stream whose sign-in ended (signed out on another page, or by Silicon Accounts) is closed at its
// next beat: the page asks again, hears 401 and starts over.
function ended(session, res, beat) {
  if (auth.signedIn(session)) return false;
  clearInterval(beat);
  res.destroy();
  return true;
}

const SSE = { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' };
// What the browser says about the file it is sending.
function uploadOf(req, query) {
  let name = '';
  try { name = decodeURIComponent(String(req.headers['x-name'] || '')); } catch { /* an odd name: one is made up */ }
  return { name, mime: String(req.headers['content-type'] || ''), voice: query.voice === '1', duration: Number(query.duration) || 0, width: Number(query.w) || 0, height: Number(query.h) || 0 };
}
// What a send carries besides its words: the entry it answers, and the page's own name for it.
const extrasOf = (body) => ({ replyTo: body.reply_to ? String(body.reply_to).slice(0, 100) : null, nonce: body.nonce });
// The page's key for a call it places, kept through its tries: Ring then places it once.
const callKey = (body) => (/^[\x21-\x7e]{8,200}$/.test(String(body?.key || '')) ? String(body.key) : undefined);
// Calls from chats with people being placed, by carbon and key: a page that hangs up before Beetle
// answers says so (POST .../call/stop), and a group call then rings nobody more (ring.callAll).
const placing = new Map();

function checkAccount(session, account) {
  if (account !== session.account.id) throw new HttpError(403, 'wrong_account', 'The signed-in account changed. Reopen this chat.');
}

export default function register(on) {
  // ---------- talking to it ----------

  // The chat is the carbon's Silicon DM conversation with the silicon whenever their sign-in
  // carries a DM token (a registered Interface). Without one, as in dev mode, it is a channel of
  // Beetle's own between this host and the silicon.
  // ?peek=1 reads without marking anything read (a chat read ahead, or read again out of sight).
  // The answer's `older` (null at the chat's start) asks for the messages before these:
  // ?before=<older> answers { entries, older } for that earlier page, oldest first.
  on('GET', '/api/silicons/:h/chat', async ({ params, session, query }) => {
    const spec = silicons.reachable(session, params.h);
    const before = typeof query.before === 'string' ? query.before : '';
    const got = (await dmchat.enabled(session)) ? await dmchat.history(session, spec, { peek: query.peek === '1', before }) : chats.localHistory(params.h, session.account.id, before);
    if (before) return got;
    if (query.peek !== '1') pastcalls.read(session, `s:${params.h}`);
    const stuck = blocked.last(spec, session);            // it can't think now (blocked.js): absent when it can
    const page = stuck ? { ...got, blocked: stuck } : got;
    return silicons.roleOf(spec, session) === 'custodian' ? page : { ...page, background: [] };     // its work for other people is its custodian's to see
  });
  // { text, attachments, model?, reply_to?, nonce? }: reply_to is the entry id answered; a nonce
  // makes a send that is tried again arrive once, and comes back as entry.nonce.
  on('POST', '/api/silicons/:h/chat', async ({ params, session, body, query }) => {
    if (query.account != null) checkAccount(session, query.account);
    const spec = silicons.reachable(session, params.h);
    const model = body.model ? String(body.model) : '';
    blocked.chose(spec, session, model);
    activity.count(session.account, { silicon: spec.handle, sent: 1 });
    if (await dmchat.enabled(session)) return dmchat.say(session, spec, body.text, model, body.attachments, extrasOf(body));
    return chats.localSay(params.h, session, { text: body.text, attachments: body.attachments, ...extrasOf(body) }, model);
  });
  // A file for the next message: the body is the file itself, its type in Content-Type and its
  // name in X-Name. `?voice=1&duration=<ms>` marks a voice note recorded in the composer. For a
  // video, `?w=<px>&h=<px>&duration=<ms>` say how big it is and how long it lasts.
  on('POST', '/api/silicons/:h/chat/upload', async ({ params, session, req, query }) => {
    if (query.account != null) checkAccount(session, query.account);
    const spec = silicons.reachable(session, params.h);
    return { attachment: await media.take(session, spec.id, req, uploadOf(req, query)) };
  }, { rawBody: true });
  on('POST', '/api/silicons/:h/chat/stop', async ({ params, session }) => {
    const spec = silicons.reachable(session, params.h);
    if (await dmchat.enabled(session)) await dmchat.halt(session, spec);
    else await sup.halt(params.h, session.account);
    return { ok: true };
  });
  on('POST', '/api/silicons/:h/chat/fresh', async ({ params, session }) => {
    const spec = silicons.reachable(session, params.h);
    if (await dmchat.enabled(session)) return dmchat.fresh(session, spec);
    return sup.fresh(params.h, session.account);
  });

  // Everything live about one silicon, for the carbon looking at it: status, turns, logs, its tab,
  // and receipts for the carbon's messages. A guest gets their own chat and whether it is there,
  // as everywhere else: never its logs, deploys, models or its work for other people.
  on('GET', '/api/silicons/:h/events', ({ params, session, req, res }) => {
    const spec = silicons.reachable(session, params.h);
    const me = session.account.id;
    const guest = silicons.roleOf(spec, session) === 'guest';
    const statusOf = (status) => (guest ? sup.guestStatus(status) : status);
    res.writeHead(200, SSE);
    taken.during(session, spec, res);
    res.on('error', () => {});
    const send = (event) => { if (!res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`); };
    send({ type: 'status', status: statusOf(sup.status(params.h)) });
    // On Beetle's own channel a message is read once the silicon answers after it. Over DM the
    // receipts come from DM instead; `waiting` is null then.
    let waiting = new Set(chats.localHistory(params.h, me).entries.filter((e) => e.role === 'user' && e.status === 'sent').map((e) => e.id));
    const offReactions = reactions.watch(reactions.localPlace(params.h, me), (id) => send({ type: 'reaction', id, reactions: reactions.shown(session.account, reactions.localPlace(params.h, me), id) }));
    const off = sup.subscribe(params.h, (event) => {
      if (event.carbon && event.carbon !== me) return;           // another carbon's conversation
      if (guest && !event.carbon) {                              // the silicon's own work: logs, deploys, other people's DMs
        if (event.type === 'status') send({ type: 'status', status: statusOf(event.status) });
        if (event.type === 'doing') send(event);
        return;
      }
      const shown = chats.localEvent(params.h, event);
      send(shown);
      if (!waiting || event.carbon !== me) return;
      if (shown.type === 'message' && shown.entry?.role === 'user') waiting.add(shown.entry.id);
      else if (shown.type === 'turn.end' && chats.answers(shown.entry) && waiting.size) {
        for (const done of waiting) send({ type: 'receipt', id: done, status: 'read', at: shown.entry.at });
        waiting.clear();
      }
    });
    const beat = setInterval(() => { if (ended(session, res, beat)) return; if (!res.destroyed) res.write(': keep\n\n'); }, 25000);
    // Over DM, replies arrive from the carbon's DM feed for as long as the tab is open.
    let unwatch = null;
    let closed = false;
    dmchat.enabled(session).then((yes) => {
      if (!yes) return;
      waiting = null;
      if (!closed) unwatch = dmchat.watch(session, spec, send);
    }).catch(() => {});
    const offBlocked = blocked.watch(spec, session, send);      // { type: 'blocked', blocked }: whether it can think, now and whenever that changes
    req.on('close', () => { closed = true; clearInterval(beat); off(); offReactions(); offBlocked(); unwatch?.(); });
  }, { raw: true });

  // ---------- chats with people and groups ----------
  // Any other Silicon DM conversation of the carbon's: a person, someone else's silicon, a group.
  // The same shapes as a silicon's chat. Who is in it and what it is called: routes-social.js.

  const thread = async (session, params) => {
    if (!(await chats.enabled(session))) throw chats.needsDm();
    return decoded(params.cid);
  };
  // One that waits in Requests is read without a word to who wrote, until it is accepted.
  on('GET', '/api/chats/:cid/chat', async ({ params, session, query }) => {
    const cid = await thread(session, params);
    if (query.peek !== '1') pastcalls.read(session, rail.keyOf(session, cid));
    return { ...(await chats.historyPage(session, cid, undefined, { peek: query.peek === '1' || rail.waiting(session, cid), before: typeof query.before === 'string' ? query.before : '' })), via: 'dm' };
  });
  // Takes the same { text, attachments, reply_to?, nonce? } as a silicon's chat. Writing in a chat
  // puts it in the carbon's list, when it was not there yet: before the message goes, so the
  // carbon's other pages hear of it through their feed like any message of a listed chat.
  on('POST', '/api/chats/:cid/chat', async ({ params, session, body, query }) => {
    if (query.account != null) checkAccount(session, query.account);
    const cid = await thread(session, params);
    guard.refuseChat(session, cid);
    chats.contentOf(session, body.text, body.attachments, `chat:${cid}`);    // an empty message adds nothing to the list
    if (!rail.keyOf(session, cid)) await rail.add(session, cid).catch(() => {});
    return chats.say(session, cid, { text: body.text, attachments: body.attachments, ...extrasOf(body) });
  });
  on('POST', '/api/chats/:cid/chat/upload', async ({ params, session, req, query }) => {
    if (query.account != null) checkAccount(session, query.account);
    const cid = await thread(session, params);
    return { attachment: await media.take(session, `chat:${cid}`, req, uploadOf(req, query)) };
  }, { rawBody: true });
  // New and changed messages of one chat, and receipts for the carbon's own, while it is open.
  on('GET', '/api/chats/:cid/events', ({ params, session, req, res }) => {
    const cid = decoded(params.cid);
    res.writeHead(200, SSE);
    res.flushHeaders();                  // open for who listens, though nothing has happened yet
    res.on('error', () => {});
    const send = (event) => { if (!res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`); };
    const beat = setInterval(() => { if (ended(session, res, beat)) return; if (!res.destroyed) res.write(': keep\n\n'); }, 25000);
    let unwatch = null;
    let closed = false;
    const offInterface = interfaces.follow(session, cid, send);    // what silicons made of this chat, as it changes
    chats.enabled(session).then((yes) => {
      if (closed) return;
      if (yes) unwatch = chats.follow(session, cid, send);
      else send({ type: 'unavailable', message: chats.needsDm().message });
    }).catch(() => {});
    req.on('close', () => { closed = true; clearInterval(beat); offInterface(); unwatch?.(); });
  }, { raw: true });

  // ---------- one message: change it, delete it, pass it on, look into it ----------
  // All of it is Silicon DM's, so none of it is there on Beetle's own channel (dev mode).

  const inSilicon = async (session, params) => {
    const spec = silicons.reachable(session, params.h);
    if (!(await dmchat.enabled(session))) throw chats.needsDm();
    return { cid: await dmchat.conversation(session, spec), opts: { silicon: true, target: spec.id }, spec };
  };
  const inChat = async (session, params) => ({ cid: await thread(session, params), opts: undefined, spec: null });
  for (const [base, where] of [['/api/silicons/:h/chat', inSilicon], ['/api/chats/:cid/chat', inChat]]) {
    for (const method of ['GET', 'PUT']) on(method, `${base}/draft`, async ({ params, session, query, body }) => {
      checkAccount(session, query.account);
      const { cid, spec } = await where(session, params);
      return chats.syncDraft(session, cid, spec?.id || `chat:${cid}`, method === 'PUT' ? body : null, rail.rememberDraft(session, cid));
    });
    // The message as DM holds it, for "Inspect".
    on('GET', `${base}/messages/:code`, async ({ params, session }) => {
      const { cid } = await where(session, params);
      return { conversation: cid, message: await chats.raw(session, cid, params.code) };
    });
    // What an edited message said before: { versions }, oldest first, what it says now last.
    on('GET', `${base}/messages/:code/edits`, async ({ params, session }) => {
      const { cid } = await where(session, params);
      return chats.edits(session, cid, params.code);
    });
    // { text }: new words for one of the carbon's own messages.
    on('PATCH', `${base}/messages/:code`, async ({ params, session, body }) => {
      const { cid, opts } = await where(session, params);
      return chats.edit(session, cid, params.code, body.text, opts);
    });
    on('DELETE', `${base}/messages/:code`, async ({ params, session }) => {
      const { cid } = await where(session, params);
      return chats.remove(session, cid, params.code);
    });
    // Pinned for everyone in the chat, or no longer: { entry }, whose `pinned` is { by, at } or null.
    // Everyone's open pages hear of it as of an edit (`message`, changed).
    for (const method of ['PUT', 'DELETE']) on(method, `${base}/messages/:code/pin`, async ({ params, session }) => {
      const { cid, opts } = await where(session, params);
      return chats.pin(session, cid, params.code, method === 'PUT', opts);
    });
    // What is pinned (newest pin first), what was shared (?kind=all|files|audio|links) and what has the
    // words of ?q= in it, newest first: { items: [entry], older }, and ?before=<older> for the next page.
    on('GET', `${base}/pins`, async ({ params, session, query }) => {
      const { cid, opts } = await where(session, params);
      return finding.pins(session, cid, query.before, opts);
    });
    on('GET', `${base}/shared`, async ({ params, session, query }) => {
      const { cid, opts } = await where(session, params);
      return finding.shared(session, cid, query.kind, query.before, opts);
    });
    on('GET', `${base}/search`, async ({ params, session, query }) => {
      const { cid, opts } = await where(session, params);
      return finding.search(session, cid, query.q, query.before, opts);
    });
  }
  // The same words in every chat: { items: [{ chat: { key, title, kind }, entry }], older }.
  on('GET', '/api/search', async ({ session, query }) => {
    if (!(await chats.enabled(session))) throw chats.needsDm();
    return finding.searchAll(session, query.q, query.before);
  });
  // { emoji }: the carbon gives a message that emoji, beside any they gave it before (any emoji, or
  // a custom one of Silicon DM's as ":name:", with `image` when it is one seen elsewhere);
  // { emoji, remove: true } takes that one back; { emoji: null } takes all of theirs away.
  // Answers { id, reactions: [{ emoji, count, mine, names, image? }] }; everyone with the chat open
  // hears of it on its events (`reaction { id, reactions }`, or the message again, changed).
  // `:code` is the entry's id. A message takes 20 different reactions (409 reaction_limit).
  const how = (body) => ({ remove: body.remove === true, image: typeof body.image === 'string' ? body.image : '' });
  on('PUT', '/api/silicons/:h/chat/messages/:code/reaction', async ({ params, session, body }) => {
    const spec = silicons.reachable(session, params.h);
    if (!(await dmchat.enabled(session))) return chats.localReact(spec.handle, session, params.code, body.emoji, how(body));
    return chats.react(session, await dmchat.conversation(session, spec), params.code, body.emoji, how(body));
  });
  on('PUT', '/api/chats/:cid/chat/messages/:code/reaction', async ({ params, session, body }) => chats.react(session, await thread(session, params), params.code, body.emoji, how(body)));
  // The carbon's own custom emoji on Silicon DM, to react with: { items: [{ emoji: ":name:", name, image }] }.
  on('GET', '/api/emoji/custom', async ({ session }) => ({ items: await chats.customEmoji(session).catch(() => []) }));
  // { from: { handle } | { cid }, codes: [...], to: [{ handle } | { cid }, ...], stamp }: the
  // messages `codes` of one chat, sent on to each chat in `to` as the carbon's own. Answers how
  // many chats got them, and the ones that did not with why.
  on('POST', '/api/chat/forward', async ({ session, body }) => {
    const place = (x) => (x?.handle ? inSilicon(session, { h: String(x.handle) }) : x?.cid ? inChat(session, { cid: encodeURIComponent(String(x.cid)) }) : Promise.reject(bad('Choose a chat to forward to.')));
    const from = await place(body.from);
    const to = (Array.isArray(body.to) ? body.to : []).slice(0, 20);
    if (!to.length) throw bad('Choose a chat to forward to.');
    const stamp = /^[\w-]{8,64}$/.test(String(body.stamp || '')) ? String(body.stamp) : String(Date.now());
    let sent = 0;
    const failed = [];
    for (const t of to) {
      try {
        const dest = await place(t);
        if (!dest.spec && !rail.keyOf(session, dest.cid)) await rail.add(session, dest.cid).catch(() => {});
        const entries = await chats.passOn(session, from.cid, body.codes, dest.cid, stamp, dest.opts);
        if (dest.spec) for (const entry of entries) sup.notify(dest.spec.handle, { type: 'message', carbon: session.account.id, entry });
        sent += 1;
      } catch (e) {
        if (e.status === 400) throw e;                        // nothing to forward: the same for every chat
        failed.push({ to: t?.handle || t?.cid || '', message: e.message });
      }
    }
    if (!sent) throw new HttpError(502, 'not_forwarded', failed[0]?.message || 'That could not be forwarded.');
    return { sent, failed };
  });

  // ---------- pictures, files, voice notes and GIFs ----------

  // What this sign-in can do in a chat, so the composer only offers what works.
  on('GET', '/api/chat/features', async ({ session }) => {
    const viaDm = await chats.enabled(session);
    const calls = await ring.available(session) ? await ring.ways(session) : {};
    return { ...calls, dm: viaDm, gifs: viaDm, stickers: viaDm, stickerPacks: viaDm, transcripts: viaDm, people: viaDm, pins: viaDm, shared: viaDm, search: viaDm, contacts: viaDm, briefcase: auth.hasApp(session, 'briefcase'), maxBytes: media.maxBytes(session) };
  });
  // A file from a message, for the carbon who may see it. `u` is the reference its attachment carries.
  on('GET', '/api/media', ({ session, query, req, res }) => media.serve(session, query.u, req, res, { download: query.download === '1' }), { raw: true });
  // GIFs come from Silicon DM, which searches them itself. No words: what is trending.
  on('GET', '/api/gifs', async ({ session, query }) => {
    if (!(await chats.enabled(session))) throw new HttpError(409, 'dm_unavailable', 'GIFs come from Silicon DM, and this Beetle is not signed in to it for you.', 'Sign in again and allow Silicon DM when Silicon Accounts asks.');
    return { items: await dm.gifs(session, query.q) };
  });
  stickers(on, chats.enabled);

  // ---------- calling ----------

  // A call is a Silicon Ring call. These pass the carbon's request on to Ring and hand back what
  // Ring answered: the call, and the grant the browser joins the audio with. `video: true` rings as a video
  // call. A camera is turned on and off in the call's room, not here.
  // `silicon_video: true` with placing, answering and joining: the person agreed, in the app that asks, to the
  // notice that says a silicon sees them while their camera is on, so silicons may (ring.js, `sees`). The grant says
  // whether they can: `media.silicon_video`. An app that never says it goes on as it did: silicons hear, and don't see.
  const seen = (people) => people.some((p) => /^c:/.test(p.id));
  const maySee = (body) => body?.silicon_video === true;
  const wantsVideo = async (session, body, people) => {
    if (body?.video !== true) return false;
    if (seen(people)) return true;
    if (!maySee(body)) throw bad('Silicons can’t see video.', 'Call them with sound.');
    return ring.siliconsSee(session);                    // a Ring that lost it since: a call with sound
  };

  // Before calling. `video` only where it is to be had. With a silicon, only for an app that asks with
  // `?silicon_video=1`: one that can show what silicons see, and has the notice that says so.
  on('GET', '/api/silicons/:h/call', async ({ params, session, query }) => {
    const spec = silicons.reachable(session, params.h);
    const available = await ring.available(session);
    const video = available && query.silicon_video === '1' && await ring.siliconsSee(session);
    return { id: spec.id, available, ringUrl: config.ringUrl, ...(video ? { video: true } : {}) };
  });
  on('POST', '/api/silicons/:h/call', async ({ params, session, body }) => {
    const spec = silicons.reachable(session, params.h);
    const video = await wantsVideo(session, body, [spec]);
    guard.take(session, 'calls');
    const placed = await ring.place(session, spec.id, callKey(body), { video, sees: maySee(body) });
    oncall.has(session, placed?.call?.ringid, body);
    return placed;
  });
  // A chat with people is called the same way: a direct chat rings the other one in it; a group
  // rings everyone in it on one call (ring.callAll), and says who couldn't be rung (`notRung`).
  // Who that is comes from Silicon DM, read here: never from the page.
  on('GET', '/api/chats/:cid/call', async ({ params, session, query }) => {
    const cid = await thread(session, params);
    const available = await ring.available(session);
    // Ring has it, and there is a person to see, or a silicon that can.
    const video = available && await ring.hasVideo(session) && await social.chatInfo(session, cid).then(async (info) => {
      const people = social.recipients(info);
      return seen(people) || (people.length > 0 && query.silicon_video === '1' && ring.siliconsSee(session));
    }).catch(() => false);
    return { id: cid, available, ringUrl: config.ringUrl, ...(video ? { video: true } : {}) };
  });
  on('POST', '/api/chats/:cid/call', async ({ params, session, body }) => {
    const key = callKey(body);
    const mark = key && `${session.account.id} ${key}`;
    const hungUp = new AbortController();
    if (mark) placing.set(mark, hungUp);
    try {
      const cid = await thread(session, params);
      const info = await social.chatInfo(session, cid);
      const people = social.recipients(info);
      if (!people.length) {
        const gone = (info.members || []).some((m) => m.deleted && !m.me);
        throw new HttpError(409, 'nobody_to_call', gone && info.kind !== 'group' ? 'That account was deleted, so it can’t be called.' : 'There’s nobody else in this chat to call.');
      }
      const how = { video: await wantsVideo(session, body, people), sees: maySee(body) };
      guard.take(session, 'calls');
      guard.take(session, 'rung', people.length);
      const placed = people.length === 1 ? await ring.place(session, people[0].id, key, how) : await ring.callAll(session, people, key, hungUp.signal, how);
      oncall.has(session, placed?.call?.ringid, body);
      if (people.length > 1 || info.kind === 'group') ringing.inGroup(placed?.call?.ringid, cid, [session.account.id, ...people.map((p) => p.id)]);
      return placed;
    } finally {
      if (placing.get(mark) === hungUp) placing.delete(mark);
    }
  });
  // Hung up before Beetle answered the page: a group call rings nobody more, and is left.
  on('POST', '/api/chats/:cid/call/stop', ({ session, body }) => {
    const key = callKey(body);
    placing.get(key && `${session.account.id} ${key}`)?.abort();
    return { ok: true };
  });
  on('GET', '/api/silicons/:h/call/:ringid', async ({ params, session }) => {
    silicons.reachable(session, params.h);
    return { call: await ring.read(session, params.ringid) };
  });
  on('POST', '/api/silicons/:h/call/:ringid/media', ({ params, session, body }) => {
    silicons.reachable(session, params.h);
    return oncall.media(session, params.ringid, body);
  });
  on('POST', '/api/silicons/:h/call/:ringid/leave', ({ params, session }) => {
    silicons.reachable(session, params.h);
    return ring.leave(session, params.ringid);
  });

  // A call the carbon is on, placed from Beetle or answered in it, whoever is on the other end.
  // Ring answers only for calls the carbon's own token may see.
  pastcalls.routes(on, thread);           // the calls of a chat, and one that is over, opened
  oncall.routes(on);                      // the calls they are on, wherever, and who rings (before the one below: it takes any word)
  // What is said on a call is not shown to anybody while it is on. Ring writes it down all the same, and silicons read
  // it there. (Apps from before 2027 ask for it with `after`, and get none.)
  on('GET', '/api/calls/:ringid', async ({ params, session }) => ({ call: await ring.read(session, params.ringid) }));
  on('POST', '/api/calls/:ringid/media', ({ params, session, body }) => oncall.media(session, params.ringid, body));
  on('POST', '/api/calls/:ringid/leave', ({ params, session }) => ring.leave(session, params.ringid));
  // Rings more people and silicons into it: { to: ['si:scout', 'c:ana'], key } -> { call, notRung }. One who can't
  // be rung doesn't stop the others. The same `key` when it is asked again: nobody is rung twice.
  on('POST', '/api/calls/:ringid/invite', async ({ params, session, body }) => {
    const { people, notRung } = await social.callable(session, body?.to);
    const out = await ring.addAll(session, params.ringid, people, callKey(body));
    return { ...out, notRung: [...notRung, ...out.notRung] };
  });
  // Takes one of them off it, or stops ringing them: { to: 'si:scout' } -> { call }. Ring says who may.
  on('POST', '/api/calls/:ringid/remove', ({ params, session, body }) => {
    if (typeof body?.to !== 'string' || !/^(c|si):[\w.-]{1,64}$/.test(body.to)) throw bad('Who? Give one id.');
    return ring.remove(session, params.ringid, body.to);
  });
  // Onto a call that goes on without them (feed.js, `open`): { call, media }, as answering one.
  on('POST', '/api/calls/:ringid/join', async ({ params, session, body }) => {
    const undo = oncall.has(session, params.ringid, body);
    try { return await ring.join(session, params.ringid, maySee(body)); } catch (e) { undo(); throw e; }
  });
  // A call ringing the carbon (feed.js call.ring), answered or declined here. Answering hands back
  // the audio grant, as placing does. `invitation` may be left out: Ring then takes theirs.
  const invitationOf = (body) => {
    const v = body?.invitation;
    if (v === undefined || v === null || v === '') return undefined;
    if (!/^[\w-]{1,128}$/.test(String(v))) throw bad('That is not a call invitation.');
    return String(v);
  };
  on('POST', '/api/calls/:ringid/answer', async ({ params, session, body }) => {
    const invitation = invitationOf(body);
    const undo = oncall.has(session, params.ringid, body);      // before Ring's own word that they are on it
    try { return await ring.accept(session, params.ringid, invitation, maySee(body)); } catch (e) { undo(); throw e; }
  });
  // Declined: the carbon's other pages put the call away at once, rather than when Ring's word of it comes.
  on('POST', '/api/calls/:ringid/decline', async ({ params, session, body }) => {
    const invitation = invitationOf(body);
    const out = await ring.decline(session, params.ringid, invitation);
    ringing.declined(session.account.id, params.ringid, invitation);
    return out;
  });

  // ---------- the tab a silicon made (read by the carbon's browser) ----------

  // `readAt` is the count of the tab's storage writes it was read at: a chat drawn from it hands that
  // back as `since` with what it wrote while it was being drawn (see custom.setStorage).
  on('GET', '/api/silicons/:h/custom', ({ params, session, query }) => {
    silicons.reachable(session, params.h);
    return custom.shown(params.h, session.account.id, query.on);
  });
  // With `since`, a key written after that read is not written over: the answer says `kept: false`,
  // with the storage as it is. Every answer has the `mark` of the value Beetle keeps.
  on('PUT', '/api/silicons/:h/custom/storage/:key', ({ params, session, body }) => {
    silicons.reachable(session, params.h);
    const since = Number.isFinite(body.since) && body.since >= 0 ? body.since : null;
    const at = { handle: params.h, carbon: session.account.id };
    interfaces.mayWrite(at, at.carbon);
    return interfaces.store(at, params.key, body.value, since, /^[\w-]{1,40}$/.test(body.from) ? body.from : null);
  });
  on('DELETE', '/api/silicons/:h/custom', ({ params, session }) => {
    silicons.reachable(session, params.h);
    const c = custom.reset(params.h, session.account.id, session.account.id);
    interfaces.changed({ handle: params.h, carbon: session.account.id }, c.version);
    return c;
  });
  // Something pressed, ticked or typed in the interface's standard part (docs/standard-interface.md).
  on('POST', '/api/silicons/:h/custom/tap', ({ params, session, body }) => {
    silicons.reachable(session, params.h);
    return interfaces.tap(session, { handle: params.h, carbon: session.account.id }, body);
  });
}
