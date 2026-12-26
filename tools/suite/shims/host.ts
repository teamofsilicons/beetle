// The page around a front end: Beetle's viewer (web/open/open.js), which shows it in a frame of its
// own. Where the app would go somewhere else (its list of documents, its sign-in, another site),
// this decides what that means in Beetle.
export interface Account { uuid: string; id: string; kind: "carbon" | "silicon"; display_name: string; pfp_url: string | null; custodian: null }

declare global {
  interface Window { beetleSuite: { app: string; site: string; api: string; me: Account | null; theme: "light" | "dark"; bare: boolean; fresh: boolean; alone: boolean; more?: () => void; rename?: (title: string) => void; flush?: () => void; save(href: string): void; tell(type: string, more?: Record<string, unknown>): void } }
}
const at = () => window.beetleSuite;
let row: { row: number; first: number; at: number } | null = null;
const told = { ready: false, unsaved: false };

/** The app's API, through Beetle's server. */
export const API = () => at().api;
/** Paths each front end draws here; the rest of its site opens on its site. */
const INSIDE: Record<string, RegExp> = {
  calc: /^\/s\/[\w-]+(\/c\/[\w-]+)?$/,
  write: /^\/d\/[\w-]+$/,
};

export const host = {
  listeners: new Set<() => void>(),
  site: () => at().site,
  get api() { return at().api; },
  me: () => at().me,
  inside: (href: string) => { const u = new URL(href, at().site); return u.origin === at().site && INSIDE[at().app].test(u.pathname); },
  /** The frame's address for one of the app's own pages, or the page's real address. */
  address(href: string): string {
    const u = new URL(href, at().site);
    if (!host.inside(href)) return u.href;
    const q = new URLSearchParams({ path: u.pathname });
    u.searchParams.forEach((v, k) => q.set(k, v));
    return `/open/suite/${at().app}.html?${q}`;
  },
  /** Goes to a page of the app: here when it is drawn here, else where it lives. */
  go(href: string, { replace = false }: { replace?: boolean } = {}) {
    const u = new URL(href, at().site);
    if (!host.inside(href)) {
      // "Back to your sheets": out of the document, which in Beetle is out of the viewer.
      if (u.origin === at().site && /^\/(sheets|library|recent|shared)?\/?$/.test(u.pathname)) at().tell("leave");
      else host.open(u.href);
      return;
    }
    // Another document: beside this one, which stays where it was read.
    const doc = (path: string | null) => (path ?? "").split("/").slice(0, 3).join("/");
    if (!replace && doc(u.pathname) !== doc(new URLSearchParams(window.location.search).get("path"))) { host.open(u.href); return; }
    window.history[replace ? "replaceState" : "pushState"](null, "", host.address(href));
    host.changed();
  },
  changed() { for (const fn of [...host.listeners]) fn(); at().tell("at", { path: new URLSearchParams(window.location.search).get("path") }); },
  /** Another place: the viewer decides whether it opens in Beetle or in the browser. */
  open(href: string): Window | null {
    at().tell("link", { href: new URL(href, at().site).href });
    return null;
  },
  set title(value: string) { document.title = value; at().tell("title", { title: value }); },
  reload: () => window.location.reload(),
  /** It is on screen, text and all: the viewer takes away what it drew in its place. */
  ready() { if (!told.ready) { told.ready = true; at().tell("ready"); } },
  /** It can't be shown: why is the viewer's to say, the same way for everything it opens. */
  failed(why: { status?: number; message?: string; hint?: string | null }) { at().tell("failed", { status: why.status ?? 0, message: why.message ?? "", hint: why.hint ?? "" }); },
  /** Beetle's own sheets and chats: who can open it, sending it, its own site, asking whoever shares it. */
  share: () => at().tell("share"),
  send: () => at().tell("send"),
  external: () => at().tell("external"),
  ask: (what: "open" | "edit") => at().tell("ask", { what }),
  leave: (why = "") => at().tell("leave", { why }),
  /** Whether the name can be changed from around it (web/dock.js), and asking for that. */
  named: (rename: boolean) => at().tell("name", { rename }),
  rename: () => at().tell("rename"),
  /** Whether closing it now would lose what was typed. */
  unsaved(on: boolean) { if (told.unsaved !== on) { told.unsaved = on; at().tell("unsaved", { on }); } },
  /** Where Tab and Enter lead while a sheet is filled in row by row. */
  entry<T extends { row: number; col: number }>(from: T, next: T, dir: string): T {
    const going = row !== null && row.row === from.row && row.at === from.col ? row : null;
    row = dir === "right" ? { row: from.row, first: going?.first ?? from.col, at: next.col } : null;
    return dir === "down" && going ? { ...next, col: going.first } : next;
  },
  /** Sends a change to a sheet. With no connection it waits for one, and what was typed stays in its cells. One that
      may have been lost on the way is sent again only when twice is the same as once. */
  async sent<T>(edits: { type: string }[], send: () => Promise<T>): Promise<T> {
    const again = edits.every(edit => /^(set|values|style|clear|merge|unmerge|names|rename_tab|tab_props|col_width|row_height|(hide|show)_(rows|cols))$/.test(edit.type));
    for (let tries = 0; ; tries++) {
      if (!navigator.onLine) await new Promise(ok => window.addEventListener("online", ok, { once: true }));
      try { return await send(); } catch (error) {
        const { status, code } = error as { status?: number; code?: string };
        if (!again || tries > 7 || !(code === "network_error" || [502, 503, 504].includes(status ?? 0))) throw error;
        await new Promise(ok => setTimeout(ok, Math.min(1000 * 2 ** tries, 15000)));
      }
    }
  },
  /** A download the app starts itself. */
  save(href: string) {
    if (at().bare) at().tell("save", { href });
    else at().save(href);
  },
  signIn: () => at().tell("signin"),
  /** Write's "Beautiful PDF", printed by this browser (web/open/write-pdf.js). A phone's web view has no printing: it says so. */
  async prettyPdf(id: string, title: string, theme: "light" | "dark", signal: AbortSignal): Promise<boolean> {
    if (at().bare) throw new Error("A phone can't make this one. Choose PDF (.pdf) in Download as, or open Beetle on a computer.");
    const answer = await fetch(`${API()}/v1/docs/${encodeURIComponent(id)}/export?format=html`, { credentials: "include", signal });
    if (!answer.ok) throw new Error((await answer.json().catch(() => null))?.error?.message ?? "The PDF couldn't be created.");
    const html = await answer.text();
    // @ts-expect-error A page of Beetle's, not part of this bundle.
    const { printed } = await import("/open/write-pdf.js");
    await printed(html, theme, title);
    return true;
  },
};
// The app's code asks for these by the names below (see build.mjs: SWAPS).
Object.assign(globalThis, { __suite: host });
