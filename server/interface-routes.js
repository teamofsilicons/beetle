// The interface part of what a silicon asks with its own token (the beetle-interface app), and of
// what people's Beetles read. Who may change what: interface-whose.js. Versions: interface-history.js.
import path from 'node:path';
import * as components from './interface-components.js';
import { config } from './config.js';
import * as custom from './custom.js';
import * as history from './interface-history.js';
import * as live from './interface-live.js';
import * as shot from './interface-shot.js';
import * as standard from './interface-standard.js';
import * as sup from './supervisor.js';
import * as whose from './interface-whose.js';
import { HttpError, bad, decoded, readText } from './util.js';

const { edit } = custom;
const yes = (v) => v === true || v === '1' || v === 'true';
const said = (list) => list.map(({ what, how }) => ({ what, how }));

// ---------- two texts, line by line ----------

export function lines(a, b, around = 2) {
  const [x, y] = [a, b].map((t) => (t ? String(t).split('\n') : []));
  let head = 0;
  while (head < x.length && head < y.length && x[head] === y[head]) head += 1;
  let tail = 0;
  while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail += 1;
  const [p, q] = [x.slice(head, x.length - tail), y.slice(head, y.length - tail)];
  const out = x.slice(0, head).map((t) => [' ', t]);
  if (p.length * q.length > 4e6) out.push(...p.map((t) => ['-', t]), ...q.map((t) => ['+', t]));
  else {
    const w = q.length + 1;
    const long = new Uint32Array((p.length + 1) * w);
    for (let i = p.length - 1; i >= 0; i -= 1) for (let j = q.length - 1; j >= 0; j -= 1) long[i * w + j] = p[i] === q[j] ? long[(i + 1) * w + j + 1] + 1 : Math.max(long[(i + 1) * w + j], long[i * w + j + 1]);
    let [i, j] = [0, 0];
    while (i < p.length || j < q.length) {
      if (i < p.length && j < q.length && p[i] === q[j]) { out.push([' ', p[i]]); i += 1; j += 1; } else if (i < p.length && (j >= q.length || long[(i + 1) * w + j] >= long[i * w + j + 1])) { out.push(['-', p[i]]); i += 1; } else { out.push(['+', q[j]]); j += 1; }
    }
  }
  out.push(...x.slice(x.length - tail).map((t) => [' ', t]));
  // Only what changed, with a little around it.
  const near = out.map(() => false);
  out.forEach(([m], k) => { if (m !== ' ') for (let n = Math.max(0, k - around); n <= Math.min(out.length - 1, k + around); n += 1) near[n] = true; });
  const shown = [];
  out.forEach(([m, t], k) => { if (near[k]) shown.push(`${m} ${t.length > 240 ? `${t.slice(0, 239)}…` : t}`); else if (near[k - 1]) shown.push('  …'); });
  return shown.length > 400 ? [...shown.slice(0, 400), `  … ${shown.length - 400} more lines`] : shown;
}
const textOf = (v) => (v === undefined || v === null || v === true ? '' : typeof v === 'string' ? v : v.html !== undefined ? v.html : JSON.stringify(v, null, 2));

// ---------- the silicon's commands ----------

const notes = (at, r) => {
  const out = [];
  if (r.draft) {
    out.push('You also have a draft here. This went live without it.');
  }
  // Said while nothing at all is there for the other apps, and only for what they can't show.
  if (r.reach?.web && !r.reach.mobile && standard.isEmpty(r.live.standard) && r.changes.some((c) => c.how !== 'removed')) out.push('Only the web shows this. The Mac, Windows and phone apps show what you add with beetle-interface panel and action.');
  return out;
};
const suggest = (reach) => (reach.desktop && !reach.mobile ? 'Phones don’t show this yet. If it is useful there too, add it for them: beetle-interface docs mobile. Only a suggestion.' : null);

export function routes(on, iface) {
  // A change: to what is live, at once, or to the silicon's draft with ?draft=1.
  const change = (method, pattern, fn) => iface(method, pattern, (ctx) => {
    const { spec, at, query, body } = ctx;
    const how = { by: spec.id, base: query.base };
    const make = (c) => fn(c, ctx);
    const about = { ok: true, whose: whose.words(at), ...(at.group ? { group: at.group } : { carbon: at.carbon }) };
    if (yes(query.draft)) {
      const d = history.changeDraft(at, how, make);
      return { ...about, draft: true, base: d.base, version: d.live, seen: history.seen(at), changes: said(d.changes) };
    }
    const r = history.change(at, how, make);
    if (!r.same) live.changed(at, r.version);
    return { ...about, version: r.version, seen: history.seen(at), changes: said(r.changes), ...(r.same ? { same: true } : {}), notes: notes(at, r) };
  });
  const by = ({ spec }) => spec.id;
  const groupBy = ({ spec, at }) => (at.group ? spec.id : undefined);

  iface('GET', '/whoami', async ({ spec }) => {
    const { groups, quiet } = await whose.groupsOf(spec);
    const people = whose.carbonsOf(spec);
    return {
      silicon: spec.id, name: spec.displayName, carbons: people.map((p) => p.id), people,
      groups: groups.map((g) => ({ id: g.id, name: g.name, members: g.members.map(({ id, name }) => ({ id, name })) })), ...(quiet ? { groups_missing: true } : {}),
      slots: custom.SLOTS, hideable: custom.SHOWN_HIDEABLE, standard: { hide: standard.HIDE, theme: standard.THEME, places: { action: standard.ACTION_PLACES, panel: standard.PANEL_PLACES } },
    };
  });
  iface('GET', '/docs', ({ query }) => {
    if (query.topic === 'standard') return { text: readText(path.join(config.root, 'docs', 'standard-interface.md')) };
    const guide = readText(path.join(config.root, 'apps', 'beetle-interface', 'GUIDE.md'));
    if (query.topic === undefined || query.topic === '') return { text: guide };
    const part = { mobile: 'On phones' }[query.topic];
    if (!part) throw new HttpError(404, 'not_found', `There is no guide about “${query.topic}”.`, 'beetle-interface docs, docs standard or docs mobile.');
    const from = guide.indexOf(`\n## ${part}\n`) + 1;
    return { text: guide.slice(from, guide.indexOf('\n## ', from + 3) + 1) };
  });

  iface('GET', '/custom', ({ spec, at, query }) => {
    const log = history.log(at, spec.id);
    const which = query.version || (yes(query.draft) ? 'draft' : 'live');
    // All that was made, someone's who left too: this is what changes are made on.
    const c = custom.outward(custom.read(at));
    const { authors, ...shown } = which === 'live' ? c : { ...c, ...history.pick(at, which, spec.id).content };
    return { ...shown, scope: at.group ? 'group' : 'carbon', whose: whose.words(at), showing: which, live: log.live, latest: log.latest, seen: history.seen(at), draft: log.draft };
  });
  change('PUT', '/custom/:part', (c, ctx) => edit.part(c, ctx.params.part, ctx.body.content, ctx.body.mode, groupBy(ctx)));
  change('PUT', '/blocks/:id', (c, ctx) => edit.block(c, ctx.params.id, ctx.body, groupBy(ctx)));
  change('DELETE', '/blocks/:id', (c, { params }) => edit.unblock(c, params.id));
  change('PUT', '/hidden', (c, { body }) => edit.hidden(c, body));
  change('PUT', '/theme', (c, { body }) => edit.theme(c, body.values, body.replace));
  change('PUT', '/title', (c, { body }) => edit.title(c, body.title));
  change('DELETE', '/custom', () => edit.reset());
  change('PUT', '/standard', (c, ctx) => edit.standard(c, ctx.body.standard, by(ctx)));
  change('PUT', '/standard/theme', (c, { body }) => edit.standardTheme(c, body.values, body.replace));
  change('PUT', '/standard/hidden', (c, { body }) => edit.standardHidden(c, body));
  for (const kind of ['actions', 'panels']) {
    change('PUT', `/${kind}/:id`, (c, ctx) => edit.item(c, kind, decoded(ctx.params.id), ctx.body.item, by(ctx)));
    change('DELETE', `/${kind}/:id`, (c, { params }) => edit.unitem(c, kind, decoded(params.id)));
  }

  // Versions.
  iface('GET', '/versions', ({ spec, at }) => ({ whose: whose.words(at), seen: history.seen(at), ...history.log(at, spec.id) }));
  iface('POST', '/versions', ({ spec, at, body }) => {
    const r = history.commit(at, { by: spec.id, message: body.message });
    return { ok: true, whose: whose.words(at), version: r.version, live: r.live, seen: history.seen(at), changes: said(r.changes) };
  });
  iface('PUT', '/live', ({ spec, at, body, query }) => {
    const n = Number(String(body.version ?? '').replace(/^v/i, ''));
    if (!Number.isInteger(n) || n < 0 || body.version === '' || body.version === undefined) throw bad('Which version? Give its number.', 'See them with: beetle-interface log');
    const r = history.live(at, { by: spec.id, n, base: query.base, parity: body.parity });
    if (!r.same) live.changed(at, r.version);
    return { ok: true, whose: whose.words(at), version: r.version, was: r.was, seen: history.seen(at), changes: said(r.changes), ...(r.same ? { same: true } : {}), parity: r.parity || null, suggestion: r.reach ? suggest(r.reach) : null };
  });
  iface('GET', '/diff', ({ spec, at, query }) => {
    const d = history.diff(at, query.from, query.to, spec.id);
    return { whose: whose.words(at), from: d.from, to: d.to, version: d.live, latest: d.latest, seen: history.seen(at), changes: d.changes.map((c) => ({ what: c.what, how: c.how, lines: c.key === 'order' ? [] : lines(textOf(c.from), textOf(c.to)) })) };
  });
  iface('POST', '/draft', ({ spec, at, body }) => {
    const n = body.version === undefined || body.version === 'live' ? history.open(at).ix.live : Number(String(body.version).replace(/^v/i, ''));
    if (!Number.isInteger(n)) throw bad('Which version? Give its number.', 'See them with: beetle-interface log');
    const r = history.checkout(at, { by: spec.id, n, force: yes(body.force) });
    return { ok: true, whose: whose.words(at), from: r.from, base: r.base, changes: said(r.changes) };
  });
  iface('POST', '/draft/update', ({ spec, at }) => {
    const r = history.update(at, spec.id);
    return { ok: true, whose: whose.words(at), base: r.base, from: r.from, both: r.both, seen: history.seen(at), changes: said(r.changes) };
  });
  iface('DELETE', '/draft', ({ spec, at }) => ({ ok: true, whose: whose.words(at), dropped: history.discard(at, spec.id) }));

  // What it keeps: shared by everyone who sees that interface, and in no version.
  iface('GET', '/storage', ({ at }) => ({ whose: whose.words(at), storage: custom.read(at).storage }));
  iface('PUT', '/storage/:key', ({ at, params, body }) => {
    const { storage } = live.store(at, decoded(params.key), body.value);
    return { ok: true, whose: whose.words(at), storage };
  });

  iface('POST', '/say', ({ spec, at, body }) => {
    if (!String(body.text || '').trim()) throw bad('Say what? Send the text.');
    // Beetle's own chat is only between a silicon and those it was made for or shared with.
    if (at.group || (at.carbon !== spec.owner && !(spec.guests || []).includes(at.carbon))) throw new HttpError(409, 'use_dm', `Write to ${whose.words(at)} on Silicon DM.`, `dm messages send ${whose.cidOf(at) || at.carbon} --text '…'`);
    return { ok: true, whose: whose.words(at), id: sup.fromSilicon(spec.handle, at.carbon, body.text).id };
  });
  iface('POST', '/toast', ({ at, body }) => {
    live.tell(at, { type: 'toast', text: String(body.text || '').slice(0, 300), tone: body.tone || 'info' });
    return { ok: true, whose: whose.words(at) };
  });

  // Ready-made parts, and how it looks.
  iface('GET', '/components', () => components.list());
  iface('GET', '/components/:name', ({ params }) => components.one(decoded(params.name)));
  iface('GET', '/screenshot', ({ spec, at, query, res }) => shot.take(spec, at, query, () => res.destroyed));

  // ---------- people's Beetles (docs/standard-interface.md) ----------

  const none = (scope) => ({ version: 0, updatedAt: null, ...custom.blank(), storage: {}, readAt: 0, scope });
  const place = async (session, params, within) => whose.seen(session, decoded(params.cid), within === undefined ? {} : { within });
  on('GET', '/api/chats/:cid/custom', async ({ params, session, query }) => {
    // Most groups have none: nothing is asked of Silicon DM for those.
    const cid = decoded(params.cid);
    const at = whose.isGroup(cid) && !custom.has({ group: cid }) ? null : await place(session, params);
    return at ? custom.shown(at, undefined, query.on) : none(whose.isGroup(decoded(params.cid)) ? 'group' : 'carbon');
  });
  on('PUT', '/api/chats/:cid/custom/storage/:key', async ({ params, session, body }) => {
    const at = await place(session, params);
    if (!at) throw new HttpError(404, 'not_found', 'This chat has no interface to keep that in.');
    live.mayWrite(at, session.account.id);
    return live.store(at, decoded(params.key), body.value, Number.isFinite(body.since) && body.since >= 0 ? body.since : null, /^[\w-]{1,40}$/.test(body.from) ? body.from : null);
  });
  on('POST', '/api/chats/:cid/custom/tap', async ({ params, session, body }) => live.tap(session, await place(session, params), body));
  // Back to a plain chat. In a group for everyone, and it says who did; any version can be live again.
  on('DELETE', '/api/chats/:cid/custom', async ({ params, session }) => {
    const at = await place(session, params, 0);
    if (!at) throw new HttpError(404, 'not_found', 'This chat has no interface to clear.');
    const r = history.change(at, { by: session.account.id, message: 'Cleared' }, edit.reset);
    if (!r.same) live.changed(at, r.version);
    return custom.shown(at);
  });
}
