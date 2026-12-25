// The page around a front end: Beetle's viewer (web/open/open.js), which shows it in a frame of its
// own. Where the app would go somewhere else (its list of documents, its sign-in, another site),
// this decides what that means in Beetle.
export interface Account { uuid: string; id: string; kind: "carbon" | "silicon"; display_name: string; pfp_url: string | null; custodian: null }

declare global {
  interface Window { beetleSuite: { app: string; site: string; me: Account | null; theme: "light" | "dark"; bare: boolean; tell(type: string, more?: Record<string, unknown>): void } }
}
const at = () => window.beetleSuite;

export const API = (app: string) => `/api/open/suite/${app}`;
/** Paths each front end draws here; the rest of its site opens on its site. */
const INSIDE: Record<string, RegExp> = {
  calc: /^\/s\/[\w-]+(\/c\/[\w-]+)?$/,
  write: /^\/d\/[\w-]+$/,
  present: /^(\/decks\/[\w-]+(\/(present|presenter|history))?|\/p\/[\w-]+)$/,
};

export const host = {
  listeners: new Set<() => void>(),
  site: () => at().site,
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
      if (u.origin === at().site && /^\/(sheets|decks|library|recent|shared)?\/?$/.test(u.pathname)) at().tell("leave");
      else host.open(u.href);
      return;
    }
    window.history[replace ? "replaceState" : "pushState"](null, "", host.address(href));
    host.changed();
  },
  changed() { for (const fn of [...host.listeners]) fn(); at().tell("at", { path: new URLSearchParams(window.location.search).get("path") }); },
  /** Another place: the presenter's window is one of Beetle's, everything else goes by the viewer's rules. */
  open(href: string, name?: string, features?: string): Window | null {
    const u = new URL(href, at().site);
    if (features?.startsWith("popup") && host.inside(u.href)) return window.open(host.address(u.href), name, features);
    at().tell("link", { href: u.href });
    return null;
  },
  set title(value: string) { document.title = value; at().tell("title", { title: value }); },
  reload: () => window.location.reload(),
  /** A download the app starts itself. */
  save(href: string) {
    if (at().bare) at().tell("save", { href });
    else window.location.assign(href);
  },
  signIn: () => at().tell("signin"),
  /** Write's "Beautiful PDF", printed by this browser (web/open/write-pdf.js). A phone's web view has no printing: it says so. */
  async prettyPdf(id: string, title: string, theme: "light" | "dark", signal: AbortSignal): Promise<boolean> {
    if (at().bare) throw new Error("A phone can't make this one. Choose PDF (.pdf) in Download as, or open Beetle on a computer.");
    const answer = await fetch(`${API(at().app)}/v1/docs/${encodeURIComponent(id)}/export?format=html`, { credentials: "same-origin", signal });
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
