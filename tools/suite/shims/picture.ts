// Pictures in a doc live at the app's own site (https://write…/assets/a_…), where a browser on that site is signed
// in. In Beetle they are asked for through Beetle, and only while they are drawn: the doc, what is copied from it and
// what is saved keep the real address.
import type { Node } from "@tiptap/core";
import { host } from "./host";

export const drawn = (src: unknown): string => {
  try {
    const u = new URL(String(src ?? ""), host.site());
    const at = /^\/assets\/(a_[A-Za-z0-9]+)$/.exec(u.pathname);
    return at && u.origin === host.site() ? `/api/open/suite/write/v1/assets/${at[1]}` : u.href;
  } catch { return ""; }
};

/* eslint-disable @typescript-eslint/no-explicit-any */
export const pictures = <T extends Node<any, any>>(image: T): T => image.extend({
  // When the editor closes, it draws the doc once more without these views, off the page: a lazy picture off the page is never fetched.
  addOptions() { const o = (this as any).parent?.() ?? {}; return { ...o, HTMLAttributes: { ...o.HTMLAttributes, loading: "lazy" } }; },
  addNodeView() {
    return ({ node, HTMLAttributes }: any) => {
      const img = document.createElement("img");
      const inline = node.type.name === "inlineImage";
      const set = (n: any) => {
        for (const [k, v] of Object.entries(HTMLAttributes)) if (k !== "src" && k !== "loading" && v != null) img.setAttribute(k, String(v));
        for (const k of ["alt", "title", "width", "height"]) if (n.attrs[k] == null) img.removeAttribute(k); else img.setAttribute(k, String(n.attrs[k]));
        const src = drawn(n.attrs.src);
        if (img.getAttribute("src") !== src) img.setAttribute("src", src);
        if (inline) img.setAttribute("data-inline-image", "");
      };
      set(node);
      let dom: HTMLElement = img;
      if (inline && node.attrs.link && /^(https?|mailto|tel):/i.test(new URL(node.attrs.link, host.site()).href)) {
        const a = document.createElement("a");
        a.href = node.attrs.link; a.rel = "noopener noreferrer";
        if (node.attrs.linkTitle) a.title = node.attrs.linkTitle;
        a.append(img); dom = a;
      }
      return { dom, update: (next: any) => { if (next.type !== node.type || next.attrs.link !== node.attrs.link) return false; node = next; set(next); return true; }, ignoreMutation: () => true };
    };
  },
}) as unknown as T;
