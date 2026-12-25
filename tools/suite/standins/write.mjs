// A stand-in for Silicon Write's service (docs/api.md there), for try.mjs: docs as Yjs documents edited live over the
// same socket (y-websocket's messages 0 and 1, and Write's own 100), with comments, suggestions' list, versions, sharing
// and exports kept in memory. Nothing is checked: everyone is the owner, except of the docs that say otherwise.
import crypto from "node:crypto";
import http from "node:http";
import { fromMarkdown, pageOf } from "../../../test/standins/write-doc.js";
import { png } from "../../../test/standins/services.js";
import { toMarkdown } from "../../../web/open/write-md.js";

const now = () => new Date().toISOString();
const id = letter => letter + crypto.randomBytes(9).toString("hex");
const SITE = "https://write.teamofsilicons.com";

export async function start({ need, publicPort }) {
  const Y = need("yjs");
  const enc = need("lib0/encoding"), dec = need("lib0/decoding");
  const sync = need("y-protocols/sync"), aware = need("y-protocols/awareness");
  const who = (uuid, name, display) => ({ uuid, id: name, kind: name.startsWith("si:") ? "silicon" : "carbon", display_name: display, pfp_url: "" });
  const me = who("00000000-0000-4000-8000-000000000000", "c:dev", "Dev Carbon");
  const scout = who("11111111-0000-4000-8000-000000000000", "si:scout", "Scout");

  // The editor's own shape (y-prosemirror): an element per node, text with its marks as formats.
  const put = (into, nodes) => {
    const made = [];
    for (const n of nodes ?? []) {
      if (n.type === "text") {
        let t = made.at(-1);
        if (!(t instanceof Y.XmlText)) { t = new Y.XmlText(); made.push(t); t.parts = []; }
        t.parts.push([n.text, Object.fromEntries((n.marks ?? []).map(m => [m.type, m.attrs ?? {}]))]);
      } else {
        const e = new Y.XmlElement(n.type);
        for (const [k, v] of Object.entries(n.attrs ?? {})) if (v !== null && v !== undefined) e.setAttribute(k, v);
        e.kids = n.content; made.push(e);
      }
    }
    into.insert(into.length, made);
    for (const m of made) if (m instanceof Y.XmlText) m.applyDelta(m.parts.map(([insert, attributes]) => ({ insert, attributes }))); else put(m, m.kids);
  };
  const take = node => {
    if (node instanceof Y.XmlText) return node.toDelta().filter(d => typeof d.insert === "string").map(d => ({ type: "text", text: d.insert, ...(d.attributes ? { marks: Object.entries(d.attributes).filter(([, v]) => v).map(([type, attrs]) => ({ type: type.split("--")[0], ...(Object.keys(attrs).length ? { attrs } : {}) })) } : {}) }));
    return [{ type: node.nodeName, attrs: node.getAttributes(), content: node.toArray().flatMap(take) }];
  };
  const json = ydoc => ({ type: "doc", content: ydoc.getXmlFragment("default").toArray().flatMap(take) });
  const at = (d, seq) => { const v = d.versions.find(x => x.seq >= seq) ?? d.versions.at(-1); const y = new Y.Doc(); Y.applyUpdate(y, v.state); return json(y); };

  const docs = new Map(), assets = new Map(), tickets = new Map();
  const add = (docId, title, markdown, more = {}) => {
    const ydoc = new Y.Doc();
    put(ydoc.getXmlFragment("default"), fromMarkdown(markdown).content);
    const d = { id: docId, title, role: "owner", kind: "doc", public_access: "none", require_email: false, seq: 1, created: now(), updated: now(), deleted: null, ydoc, awareness: new aware.Awareness(ydoc), sockets: new Set(), clients: {}, threads: [], members: [], grants: new Set(), ...more };
    d.awareness.setLocalState(null);
    d.versions = [{ seq: 1, from_seq: 1, authors: [scout], summary: "si:scout wrote the doc", name: null, origin: "api", created_at: now(), state: Y.encodeStateAsUpdate(ydoc) }];
    ydoc.on("update", (update, origin) => {
      d.seq += 1; d.updated = now();
      const last = d.versions.at(-1), state = Y.encodeStateAsUpdate(ydoc);
      if (last.seq > 1 && !last.name && Date.now() - Date.parse(last.created_at) < 60000) Object.assign(last, { seq: d.seq, state, created_at: now() });
      else d.versions.push({ seq: d.seq, from_seq: d.seq, authors: [me], summary: "c:dev edited the doc", name: null, origin: "editor", created_at: now(), state });
      const e = enc.createEncoder(); enc.writeVarUint(e, 0); sync.writeUpdate(e, update);
      for (const s of d.sockets) if (s !== origin) s.send(enc.toUint8Array(e));
    });
    d.awareness.on("update", ({ added, updated, removed }, origin) => {
      const e = enc.createEncoder(); enc.writeVarUint(e, 1); enc.writeVarUint8Array(e, aware.encodeAwarenessUpdate(d.awareness, [...added, ...updated, ...removed]));
      for (const s of d.sockets) if (s !== origin) s.send(enc.toUint8Array(e));
    });
    docs.set(docId, d);
    return d;
  };
  assets.set("a_picture01", { type: "image/png", bytes: png(480, 240, [70, 110, 200]) });
  const long = Array.from({ length: 30 }, (_, i) => `## Week ${i + 1}\n\nWhat ships in week ${i + 1}: the **viewer**, the _phone sheet_ and everything between them. ${"The harbour opens before the boats arrive. ".repeat(6)}\n`).join("\n");
  add("d_plan2026", "Launch plan", `What ships, and **when**. See [the site](https://example.com/plan) or [[Meeting notes]].\n\n- [x] Viewer\n- [ ] Phone sheet\n\n| Week | Goal |\n| --- | --- |\n| 1 | Cards |\n| 2 | Side window |\n\n![The harbour](${SITE}/assets/a_picture01)\n\n\`\`\`js\nconst ready = true;\n\`\`\`\n\n$$\ne = mc^2\n$$\n\n${long}`);
  add("d_notes2026", "Meeting notes", "Who came, and what they said. Back to [[Launch plan]].\n");
  add("d_reader01", "Read only", "You can read this one.\n\n- Not more\n", { role: "viewer" });
  add("d_suggest01", "Suggest here", "You can suggest changes to this one.\n", { role: "commenter" });
  add("d_email01", "Asks for an email", "Behind an email.\n", { role: "viewer", require_email: true, public_access: "view" });
  // Scout's hands: a comment and an edit, so there is something to answer and something to undo.
  const plan = docs.get("d_plan2026");
  const comment = (author, body, voice = null) => ({ id: id("cm_"), author, body, created_at: now(), edited_at: null, deleted: false, reactions: [], voice });
  const first = plan.ydoc.getXmlFragment("default").get(0).get(0);
  const spot = n => Buffer.from(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(first, n))).toString("base64");
  const thread = (anchor, author, body) => ({ id: id("t_"), anchor, quote: anchor.quote ?? "", current_quote: anchor.quote ?? "", orphaned: false, block_index: 0, status: "open", created_by: author, created_at: now(), resolved_by: null, resolved_at: null, activity_version: 1, unread: author !== me, comments: [comment(author, body)] });
  plan.threads.push(thread({ kind: "text", start: spot(0), end: spot(10), quote: "What ships" }, scout, "Is this the final list, @c:dev?"));

  const about = d => ({ id: d.id, title: d.title, kind: d.kind, owner: me, created_by: me, folder_id: null, path: [], role: d.role, public_access: d.public_access, require_email: d.require_email, seq: d.seq, created_at: d.created, updated_at: d.updated, deleted_at: d.deleted, url: `${SITE}/d/${d.id}` });
  const event = (d, value) => { const e = enc.createEncoder(); enc.writeVarUint(e, 100); enc.writeVarUint8Array(e, new TextEncoder().encode(JSON.stringify(value))); const m = enc.toUint8Array(e); for (const s of d.sockets) s.send(m); };
  const words = node => (node.text ?? "") + (node.content ?? []).map(words).join("");
  const blocks = doc => (doc.content ?? []).map(b => toMarkdown({ type: "doc", content: [b] }).trim());

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const body = (() => { try { return JSON.parse(raw.toString("utf8") || "{}"); } catch { return {}; } })();
    const answer = (value, status = 200, type = "application/json", more = {}) => { res.writeHead(status, { "Content-Type": type, ...more }); res.end(type === "application/json" ? JSON.stringify(value) : value); };
    const none = () => { res.writeHead(204); res.end(); };
    const no = (status, code, message) => answer({ error: { code, message: message ?? `${code}: ${req.method} ${url.pathname}`, hint: null } }, status);
    const form = async () => { const f = await new Response(raw, { headers: { "Content-Type": req.headers["content-type"] } }).formData(); const file = f.get("file") ?? f.get("audio"); return { type: file.type, name: file.name, bytes: Buffer.from(await file.arrayBuffer()) }; };
    const [, kind, key, part, more, last] = parts;
    const is = (method, ...at) => req.method === method && at.length === parts.length - 3 && at.every((x, i) => x === "*" || x === parts[i + 3]);

    if (kind === "me") return answer({ account: me });
    if (kind === "assets") { const a = assets.get(key); return a ? answer(a.bytes, 200, a.type) : no(404, "not_found"); }
    if (kind === "recordings") { const a = assets.get(key); if (part === "transcribe") return answer({ transcript: "Said out loud." }); return a ? answer(a.bytes, 200, a.type) : no(404, "not_found"); }
    if (kind === "library") return answer({ folder: null, folders: [], docs: [...docs.values()].map(about) });
    if (kind === "folders") return answer({ folders: [] });
    if (kind === "transfers") return answer({ incoming: [], outgoing: [] });
    if (kind === "links") { const hit = [...docs.values()].find(d => d.title.toLowerCase() === String(url.searchParams.get("title")).toLowerCase()); return answer({ doc: hit ? about(hit) : null }); }
    if (kind === "search") { const q = String(url.searchParams.get("q")).toLowerCase(); return answer({ results: [...docs.values()].filter(d => d.title.toLowerCase().includes(q)).map(d => ({ doc: about(d), snippet: "" })) }); }
    if (kind === "threads" || kind === "comments") {
      const d = [...docs.values()].find(x => x.threads.some(t => t.id === key || t.comments.some(c => c.id === key)));
      const t = d?.threads.find(x => x.id === key || x.comments.some(c => c.id === key));
      if (!t) return no(404, "not_found");
      const c = t.comments.find(x => x.id === key);
      const said = value => { t.activity_version += 1; event(d, { type: "threads" }); return answer(value); };
      if (kind === "threads" && part === "comments") { const made = comment(me, body.body, assets.get(body.recording_id)?.voice ?? null); t.comments.push(made); return said(made); }
      if (part === "read") { t.unread = false; return answer({ activity_version: t.activity_version, read_version: body.activity_version, unread: false }); }
      if (part === "resolve") { Object.assign(t, { status: "resolved", resolved_by: me, resolved_at: now() }); return said(t); }
      if (part === "reopen") { Object.assign(t, { status: "open", resolved_by: null, resolved_at: null }); return said(t); }
      if (part === "reactions") { const r = c.reactions.find(x => x.emoji === body.emoji); if (r) c.reactions = c.reactions.filter(x => x !== r); else c.reactions.push({ emoji: body.emoji, accounts: [me] }); return said(c); }
      if (req.method === "PATCH") { Object.assign(c, { body: body.body, edited_at: now() }); return said(c); }
      if (req.method === "DELETE") { Object.assign(c, { body: "", deleted: true }); return said(c); }
      return no(404, "not_found");
    }
    if (kind !== "docs") return no(404, "not_found");
    if (parts.length === 2 && req.method === "GET") return answer({ docs: [...docs.values()].map(about) });
    if (parts.length === 2 && req.method === "POST") return answer(about(add(id("d_"), body.title || "Untitled", body.markdown || "")), 201);
    const d = docs.get(key);
    if (!d) return no(404, "not_found");
    if (is("POST", "visits")) { const grant = `grant_${crypto.randomBytes(16).toString("hex")}`; d.grants.add(grant); return answer({ ok: true, view_grant: grant }); }
    if (d.require_email && !String(req.headers["x-write-view-grants"] || "").split(",").some(g => d.grants.has(g))) return no(403, "email_required", "This file asks for your email first.");
    const saved = (more = {}) => { event(d, { type: "meta" }); return answer({ ...about(d), ...more }); };
    if (is("GET")) return answer(about(d));
    if (is("PATCH")) { if (typeof body.title === "string") d.title = body.title; d.updated = now(); return saved(); }
    if (is("DELETE")) { d.deleted = now(); return none(); }
    if (is("POST", "restore")) { d.deleted = null; return saved(); }
    if (is("POST", "live")) { const t = id("tk_"); tickets.set(t, d); return answer({ url: `ws://127.0.0.1:${publicPort}/v1/live/${d.id}`, ticket: t, expires_at: new Date(Date.now() + 600000).toISOString(), role: d.role, account: me }); }
    if (is("POST", "copy")) return answer(about(add(id("d_"), body.title || `Copy of ${d.title}`, toMarkdown(body.seq ? at(d, body.seq) : json(d.ydoc)))), 201);
    if (is("GET", "markdown")) return answer({ seq: d.seq, markdown: toMarkdown(json(d.ydoc)), title: d.title });
    if (is("GET", "prosemirror")) return answer({ seq: d.seq, doc: url.searchParams.has("seq") ? at(d, Number(url.searchParams.get("seq"))) : json(d.ydoc) });
    if (is("GET", "export")) {
      const format = url.searchParams.get("format") || "md", text = toMarkdown(json(d.ydoc));
      const picture = src => { const a = assets.get(String(src).split("/assets/")[1]); return a ? `data:${a.type};base64,${a.bytes.toString("base64")}` : null; };
      return answer(format === "html" ? pageOf(d.title, text, picture) : text, 200, format === "html" ? "text/html; charset=utf-8" : "application/octet-stream", { "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${d.title}.${format}`)}` });
    }
    if (is("POST", "import")) { const f = await form(); const whole = d.ydoc.getXmlFragment("default"); d.ydoc.transact(() => { whole.delete(0, whole.length); put(whole, fromMarkdown(f.bytes.toString("utf8")).content); }); return answer({ seq: d.seq }); }
    if (is("POST", "assets")) { const f = await form(); const a = id("a_"); assets.set(a, f); return answer({ id: a, url: `${SITE}/assets/${a}` }, 201); }
    if (is("POST", "recordings")) { const f = await form(); const a = id("r_"); const voice = { id: a, duration_ms: 1500, transcript: null }; assets.set(a, { ...f, voice }); return answer(voice, 201); }
    if (is("GET", "backlinks")) return answer({ docs: [...docs.values()].filter(x => x !== d && toMarkdown(json(x.ydoc)).includes(`[[${d.title}]]`)).map(about) });
    if (is("GET", "threads")) { const status = url.searchParams.get("status") || "open"; return answer({ threads: d.threads.filter(t => status === "all" || t.status === status) }); }
    if (is("POST", "threads")) { const t = thread(body.anchor, me, body.body); t.unread = false; t.comments[0].voice = assets.get(body.recording_id)?.voice ?? null; d.threads.push(t); event(d, { type: "threads" }); return answer(t, 201); }
    if (is("GET", "suggestions")) return answer({ suggestions: [] });
    if (is("GET", "sharing")) return answer({ owner: me, public_access: d.public_access, require_email: d.require_email, members: d.members, role: d.role });
    if (is("POST", "sharing")) { const mail = /@/.test(body.to); const m = { id: id("m_"), account: mail ? null : who(crypto.randomUUID(), body.to, body.to.split(":")[1]), email: mail ? body.to : null, role: body.role, via: "doc", pending: mail, invited_by: me, created_at: now() }; d.members.push(m); return answer(m, 201); }
    if (part === "sharing" && more) { const m = d.members.find(x => x.id === more); if (!m) return no(404, "not_found"); if (req.method === "PATCH") { m.role = body.role; return answer(m); } d.members = d.members.filter(x => x !== m); return none(); }
    if (is("PUT", "public")) { d.public_access = body.access; if (typeof body.require_email === "boolean") d.require_email = body.require_email; return saved(); }
    if (is("GET", "viewers")) return answer({ viewers: [], total: 0, next_offset: null });
    if (is("GET", "activity")) return answer({ events: [] });
    if (is("GET", "versions")) return answer({ versions: [...d.versions].reverse().map(({ state: _state, ...v }) => v) });
    if (is("PUT", "versions", "*", "name")) { const v = d.versions.find(x => x.seq === Number(more)); v.name = body.name; return answer({ seq: v.seq, name: v.name }); }
    if (is("DELETE", "versions", "*", "name")) { d.versions.find(x => x.seq === Number(more)).name = null; return none(); }
    if (is("GET", "versions", "*", "markdown")) return answer({ seq: Number(more), markdown: toMarkdown(at(d, Number(more))) });
    if (is("GET", "compare")) {
      const from = Number(url.searchParams.get("from")) || 1, to = Number(url.searchParams.get("to")) || d.seq;
      const a = blocks(at(d, from)), b = blocks(at(d, to)), out = [];
      let i = 0, j = 0;
      while (i < a.length || j < b.length) {
        if (a[i] === b[j]) { out.push({ change: "same", before: a[i], after: b[j], before_index: i++, after_index: j++, by: [] }); continue; }
        const later = b.indexOf(a[i], j), gone = a.indexOf(b[j], i);
        if (i < a.length && j < b.length && later < 0 && gone < 0) out.push({ change: "changed", before: a[i], after: b[j], before_index: i++, after_index: j++, by: [me] });
        else if (j < b.length && (gone < 0 || i >= a.length)) out.push({ change: "added", after: b[j], after_index: j++, by: [me] });
        else out.push({ change: "removed", before: a[i], before_index: i++, by: [me] });
      }
      return answer({ from, to, blocks: out });
    }
    if (is("POST", "restore-version")) { const old = at(d, body.seq); const whole = d.ydoc.getXmlFragment("default"); d.ydoc.transact(() => { if (!body.blocks) whole.delete(0, whole.length); put(whole, body.blocks ? old.content.slice(body.blocks[0], body.blocks[1] + 1) : old.content); }); return answer({ seq: d.seq }); }
    if (is("GET", "authorship")) return answer({ blocks: json(d.ydoc).content.map((b, index) => ({ index, authors: words(b) ? [index % 2 ? me : scout] : [] })) });
    if (is("POST", "undo")) return answer({ seq: d.seq });
    return no(404, "not_found");
  });

  // A WebSocket, by hand: this folder has no library for the server side of one.
  server.on("upgrade", (req, socket) => {
    const url = new URL(req.url, "http://x");
    const d = tickets.get(url.searchParams.get("ticket"));
    if (!d) { socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n"); return; }
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64")}\r\n\r\n`);
    const frame = (op, bytes) => { const n = bytes.length; const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x80 | op, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; })()]); if (!socket.destroyed) socket.write(Buffer.concat([head, bytes])); };
    const s = { send: bytes => frame(2, Buffer.from(bytes)), clients: new Set() };
    const heard = bytes => {
      const from = dec.createDecoder(new Uint8Array(bytes)), type = dec.readVarUint(from), e = enc.createEncoder();
      if (type === 0) {
        enc.writeVarUint(e, 0);
        const step = dec.peekVarUint(from);
        if (step !== 0 && d.role !== "owner" && d.role !== "commenter") { dec.readVarUint(from); return; }
        sync.readSyncMessage(from, e, d.ydoc, s);
        if (enc.length(e) > 1) s.send(enc.toUint8Array(e));
      } else if (type === 1) {
        const update = dec.readVarUint8Array(from);
        const look = dec.createDecoder(update); for (let n = dec.readVarUint(look); n > 0; n--) { const c = dec.readVarUint(look); dec.readVarUint(look); dec.readVarString(look); if (!s.clients.has(c)) { s.clients.add(c); d.clients[c] = me; event(d, { type: "authors", clients: d.clients }); } }
        aware.applyAwarenessUpdate(d.awareness, update, s);
      }
    };
    let held = Buffer.alloc(0), whole = [];
    socket.on("data", chunk => {
      held = Buffer.concat([held, chunk]);
      for (;;) {
        if (held.length < 2) return;
        let n = held[1] & 127, at = 2;
        if (n === 126) { if (held.length < 4) return; n = held.readUInt16BE(2); at = 4; } else if (n === 127) { if (held.length < 10) return; n = Number(held.readBigUInt64BE(2)); at = 10; }
        if (held.length < at + 4 + n) return;
        const mask = held.subarray(at, at + 4), data = Buffer.from(held.subarray(at + 4, at + 4 + n));
        for (let i = 0; i < n; i++) data[i] ^= mask[i & 3];
        const op = held[0] & 15, end = held[0] & 128;
        held = held.subarray(at + 4 + n);
        if (op === 8) { frame(8, data.subarray(0, 2)); socket.end(); return; }
        if (op === 9) frame(10, data);
        else if (op < 3) { whole.push(data); if (end) { const all = Buffer.concat(whole); whole = []; try { heard(all); } catch (error) { console.log("write live:", error.message); } } }
      }
    });
    const gone = () => { if (d.sockets.delete(s)) aware.removeAwarenessStates(d.awareness, [...s.clients], null); };
    socket.on("close", gone); socket.on("error", gone);
    d.sockets.add(s);
    event(d, { type: "hello", role: d.role, account: me, seq: d.seq });
    const e = enc.createEncoder(); enc.writeVarUint(e, 0); sync.writeSyncStep1(e, d.ydoc); s.send(enc.toUint8Array(e));
  });
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  return `http://127.0.0.1:${server.address().port}`;
}
