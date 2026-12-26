// One of an app's pages, read in the browser the way its server reads it before the first paint.
import { useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { host } from "./host";
import { usePathname, useSearchParams } from "./next";

export const seg = (value: string | number) => encodeURIComponent(String(value));

/** What `load` answers for each address (null: there is nothing to draw, the viewer was told why). A newer address wins over a slower old one.
 *  `ready`: drawn as soon as it is loaded; else the page says itself when it is (host.ready). */
export function usePage<T>(load: (path: string, query: URLSearchParams) => Promise<T | null>, keys: string[], ready = true): { key: string; data: T } | null {
  const path = usePathname();
  const query = useSearchParams();
  const key = [path, ...keys.map(k => query.get(k) ?? "")].join("|");
  const [page, setPage] = useState<{ key: string; data: T } | null>(null);
  useEffect(() => {
    let old = false;
    void load(path, query).then(data => { if (!old && data) { setPage({ key, data }); if (ready) host.ready(); } });
    return () => { old = true; };
    // The address is the whole input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return page?.key === key ? page : null;
}

/** While the first answer is on its way the viewer shows its own waiting state around this frame. */
export function start(tree: ReactNode) {
  // Plain links in the app's pages: its own pages open here, the rest goes by the viewer's rules (a phone opens it in the app).
  document.addEventListener("click", event => {
    const a = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || event.defaultPrevented || event.button !== 0 || a.hasAttribute("download") || a.closest('[contenteditable="true"]')) return;
    const href = a.getAttribute("href")!;
    if (href.startsWith("#") || !/^https?:$/.test(a.protocol)) return;
    if (a.href.startsWith(`${host.api}/`) || (a.origin === window.location.origin && /^\/(open|vendor)\//.test(a.pathname))) return;
    event.preventDefault();
    if (a.target === "_blank" || event.metaKey || event.ctrlKey) host.open(href);
    else host.go(href);
  });
  window.addEventListener("popstate", () => host.changed());
  createRoot(document.getElementById("root")!).render(tree);
}

export const session = () => { const me = host.me(); return { signedIn: !!me, account: me, expiresAt: null }; };
