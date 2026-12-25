// A stand-in for Silicon Present's service (docs/architecture.md there), for try.mjs: decks as Yjs documents with the
// service's own model of a deck (packages/deck), edited live over the same stream, with comments, versions, sharing
// and presentations kept in memory. Nothing is checked: everyone is the owner.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const id = () => crypto.randomBytes(8).toString("base64url").replace(/[-_]/g, "x");
const b64 = bytes => Buffer.from(bytes).toString("base64");
const from64 = text => new Uint8Array(Buffer.from(String(text).replace(/-/g, "+").replace(/_/g, "/").replace(/ /g, "+"), "base64"));
const now = () => new Date().toISOString();

export async function start({ need, src }) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "present-standin-")), "deck.mjs");
  await need("esbuild").build({ entryPoints: [path.join(src, "silicon-present/packages/deck/src/index.ts")], outfile: file, bundle: true, format: "esm", platform: "node", nodePaths: [path.dirname(path.dirname(need.resolve("yjs/package.json")))], logLevel: "error" });
  const deck = await import(pathToFileURL(file).href);
  const Y = deck.Y;
  const me = { uuid: "00000000-0000-4000-8000-000000000000", id: "c:dev", kind: "carbon", display_name: "Dev Carbon", pfp_url: null };
  const other = { uuid: "11111111-0000-4000-8000-000000000000", id: "si:scout", kind: "silicon", display_name: "Scout", pfp_url: null };

  const decks = new Map();
  const add = (title, json, deckId = id()) => {
    const doc = deck.jsonToDoc(json);
    const d = { id: deckId, title, doc, version: 1, public: "off", requireEmail: false, created: now(), streams: new Set(), threads: [], members: [{ account: other, role: "editor" }], versions: [{ version: 1, author: me, ended_at: now(), started_at: now(), summary: "Made the deck", name: null, state: Y.encodeStateAsUpdate(doc) }] };
    decks.set(d.id, d);
    return d;
  };
  const contract = path.join(src, "silicon-present/fixtures/contract");
  const read = name => JSON.parse(fs.readFileSync(path.join(contract, name), "utf8"));
  add("Every element", read("every-element.json"), "deckEvery001");
  add("Charts", read("charts.json"), "deckCharts01");
  add("Asks for an email", read("charts.json"), "deckEmail001");
  const presentations = new Map();
  const assets = new Map();
  const say = (set, event, data) => { for (const res of set) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  const about = d => ({ id: d.id, title: d.title, owner: me, creator: me, folder: null, public: d.public, require_email: d.requireEmail, role: "owner", trashed_at: null, created_at: d.created, updated_at: d.versions.at(-1).ended_at, version: d.version, slide_count: deck.docToJson(d.doc).slides.length });
  const access = d => ({ owner: me, members: [{ account: me, role: "owner" }, ...d.members], public: d.public, require_email: d.requireEmail, role: "owner" });
  const changed = (d, update, author, summary = "Edited the deck") => {
    d.version += 1;
    const last = d.versions.at(-1);
    const state = Y.encodeStateAsUpdate(d.doc);
    if (last.version > 1 && !last.name && Date.now() - Date.parse(last.ended_at) < 60000) Object.assign(last, { version: d.version, ended_at: now(), state });
    else d.versions.push({ version: d.version, author, started_at: now(), ended_at: now(), summary, name: null, state });
    say(d.streams, "update", { update: b64(update), author, version: d.version, touched: [] });
  };
  const jsonAt = (d, version) => { const doc = new Y.Doc(); Y.applyUpdate(doc, (d.versions.find(v => v.version === version) ?? d.versions.at(-1)).state); return deck.docToJson(doc, { id: d.id, title: d.title, version }); };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const body = (() => { try { return JSON.parse(raw.toString("utf8") || "{}"); } catch { return {}; } })();
    const answer = (value, status = 200, type = "application/json", more = {}) => { res.writeHead(status, { "Content-Type": type, ...more }); res.end(type === "application/json" ? JSON.stringify(value) : value); };
    const no = (status, code) => answer({ error: { code, message: `${code}: ${req.method} ${url.pathname}`, hint: null } }, status);
    const stream = set => { res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" }); set.add(res); const beat = setInterval(() => res.write("event: ping\ndata: {}\n\n"), 15000); res.on("close", () => { clearInterval(beat); set.delete(res); }); };
    const [, kind, key, part, more, last] = parts;
    const is = (method, ...rest) => req.method === method && rest.length === parts.length - 1 && rest.every((r, i) => r === "*" || r === parts[i + 1]);

    if (is("GET", "me")) return answer({ account: me });
    if (is("GET", "accounts", "resolve")) return answer({ accounts: [other, me].filter(a => a.id.includes(url.searchParams.get("q") ?? "") || !url.searchParams.get("q")) });
    if (is("GET", "themes")) return answer({ themes: [] });
    if (is("GET", "imports")) return answer({ imports: [] });
    if (is("GET", "decks")) return answer({ decks: [...decks.values()].map(about), folders: [] });
    if (kind === "assets" && req.method === "GET") { const a = assets.get(key); return a ? answer(a.bytes, 200, a.type) : no(404, "not_found"); }
    if (kind === "presentations") {
      const p = presentations.get(key);
      if (!p) return no(404, "not_found");
      const shape = { id: p.id, deck: p.deck, slide: p.slide, step: p.step, presenter: me, ended_at: p.ended };
      if (part === "live") { stream(p.streams); say(new Set([res]), "state", shape); say(new Set([res]), "presentation", shape); return undefined; }
      if (req.method === "GET") return answer(shape);
      if (req.method === "DELETE") { p.ended = now(); say(p.streams, "ended", { ...shape, ended_at: p.ended }); return answer({ ok: true }); }
      Object.assign(p, { slide: body.slide ?? p.slide, step: body.step ?? p.step });
      const next = { ...shape, slide: p.slide, step: p.step };
      say(p.streams, "state", next); say(p.streams, "slide", next);
      return answer(next);
    }
    if (kind === "threads" || kind === "comments") {
      for (const d of decks.values()) for (const t of d.threads) {
        const c = t.comments.find(x => x.id === key);
        if (kind === "threads" ? t.id !== key : !c) continue;
        if (part === "replies") t.comments.push({ id: id(), author: me, body: body.body, created_at: now(), reactions: {} });
        else if (part === "resolve" || part === "reopen") Object.assign(t, part === "resolve" ? { state: "resolved", resolved_by: me, resolved_at: now() } : { state: "open", resolved_by: null, resolved_at: null });
        else if (part === "reactions") { if (req.method === "PUT") c.reactions[more] = [me]; else delete c.reactions[more]; }
        else if (req.method === "PATCH") Object.assign(c, { body: body.body, edited_at: now() });
        else if (req.method === "DELETE") Object.assign(c, { deleted: true, body: "" });
        say(d.streams, "comments", { thread: t });
        return answer(t);
      }
      return no(404, "not_found");
    }
    const d = kind === "decks" ? decks.get(key) : null;
    if (!d) return no(404, "not_found");
    if (key === "deckEmail001" && !req.headers["x-present-viewer-email"]) return no(403, "email_required");
    if (is("GET", "decks", "*")) return answer(about(d));
    if (is("PATCH", "decks", "*")) { d.title = body.title ?? d.title; say(d.streams, "deck", { title: d.title }); return answer(about(d)); }
    if (is("GET", "decks", "*", "content")) return answer(url.searchParams.get("version") ? jsonAt(d, Number(url.searchParams.get("version"))) : deck.docToJson(d.doc, { id: d.id, title: d.title, version: d.version }));
    if (part === "live") {
      stream(d.streams);
      const sv = url.searchParams.get("sv");
      say(new Set([res]), "sync", { update: b64(Y.encodeStateAsUpdate(d.doc, sv ? from64(sv) : undefined)), sv: b64(Y.encodeStateVector(d.doc)), version: d.version });
      return undefined;
    }
    if (part === "updates") { const update = from64(body.update); Y.applyUpdate(d.doc, update); changed(d, update, me); return answer({ version: d.version }); }
    if (part === "presence") { say(d.streams, "presence", { ...body, account: me, color: "#3b6e8f" }); return answer({ ok: true }); }
    if (part === "threads") {
      if (req.method === "GET") return answer({ threads: d.threads });
      const t = { id: id(), anchor: body.anchor, snapshot: body.anchor?.snapshot, state: "open", created_at: now(), comments: [{ id: id(), author: me, body: body.body, created_at: now(), reactions: {} }] };
      d.threads.push(t);
      say(d.streams, "comments", { thread: t });
      return answer(t, 201);
    }
    if (part === "access") {
      if (req.method === "POST" || req.method === "PUT") d.members.push({ account: { ...other, id: String(body.account ?? body.id ?? body.member ?? "c:ana"), uuid: id(), display_name: "" }, role: body.role ?? "viewer" });
      if (req.method === "DELETE") d.members = d.members.filter(m => m.account.uuid !== more && m.account.id !== more);
      return answer(access(d));
    }
    if (part === "public") { d.public = body.mode ?? body.public ?? "off"; d.requireEmail = body.require_email ?? d.requireEmail; say(d.streams, "deck", { public: d.public }); return answer(access(d)); }
    if (part === "viewers") return answer({ viewers: [] });
    if (part === "versions" && !more) return answer({ versions: d.versions.map(({ state, ...v }) => v), events: [] });
    if (part === "versions" && last === "name") { const v = d.versions.find(x => x.version === Number(more)); Object.assign(v, { name: body.name || null, named_by: me }); const { state, ...plain } = v; return answer(plain); }
    if (part === "compare") { const a = jsonAt(d, Number(url.searchParams.get("from"))), b = jsonAt(d, Number(url.searchParams.get("to"))); return answer({ slides: b.slides.map((s, i) => ({ slide: s.id, change: JSON.stringify(a.slides.find(x => x.id === s.id)) === JSON.stringify(s) ? "unchanged" : a.slides.some(x => x.id === s.id) ? "changed" : "added", toNumber: i + 1, fromNumber: a.slides.findIndex(x => x.id === s.id) + 1 || null, by: [me] })) }); }
    if (part === "restore") { const before = Y.encodeStateVector(d.doc); deck.applyJsonToDoc(d.doc, jsonAt(d, Number(body.version))); changed(d, Y.encodeStateAsUpdate(d.doc, before), me, `Restored version ${body.version}`); return answer({ version: d.version }); }
    if (part === "presentations") { const p = { id: id(), deck: d.id, slide: body.slide ?? deck.docToJson(d.doc).slides[0]?.id, step: body.step ?? 0, ended: null, streams: new Set() }; presentations.set(p.id, p); return answer({ id: p.id, deck: d.id, slide: p.slide, step: p.step, presenter: me, follow_url: `https://present.teamofsilicons.com/p/${p.id}` }, 201); }
    if (part === "assets") { const a = { id: id(), type: req.headers["content-type"] || "application/octet-stream", bytes: raw }; assets.set(a.id, a); return answer({ id: a.id, asset: a.id, src: `asset:${a.id}`, content_type: a.type, size: raw.length }, 201); }
    if (part === "export") return answer(Buffer.from("deck"), 200, "application/octet-stream", { "Content-Disposition": `attachment; filename="${d.title}.${url.searchParams.get("format")}"` });
    return no(404, "not_found");
  });
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  return `http://127.0.0.1:${server.address().port}`;
}
