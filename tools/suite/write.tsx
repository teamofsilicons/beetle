// Silicon Write's front end (silicon-write/web: one doc, edited live, with comments, suggestions, versions and
// sharing), for Beetle's viewer. The loader is the one its server page runs (app/d/[id]/page.tsx), through Beetle.
import "@write/components/silicon-ui/foundation.css";
import "@write/styles/fonts.css";
import "@write/styles/tokens.css";
import "@write/styles/squircle.css";
import "@write/styles/base.css";
import "./write.css";
import { useEffect, type ReactNode } from "react";
import { EmailGate } from "@write/components/doc/email-gate";
import { ThemeSync } from "@write/components/foundation/theme/theme-menu";
import { Problem } from "./shims/problem";
import { Providers } from "@write/components/foundation/providers";
import { WorkspaceDocPage } from "@write/components/workspace/workspace-doc-page";
import { api } from "@write/lib/client/api";
import { ApiError } from "@write/lib/errors";
import type { Account, Doc, LiveTicket } from "@write/lib/write/types";
import { host } from "./shims/host";
import { seg, session, start, usePage } from "./shims/page";

async function load(path: string): Promise<ReactNode> {
  const id = decodeURIComponent(path.split("/")[2] ?? "");
  // Both at once, as its own page does: the live connection is ready when the doc's name is.
  const ticket = api.post<LiveTicket>(`/v1/docs/${seg(id)}/live`).catch(() => null);
  try {
    const doc = await api.get<Doc>(`/v1/docs/${seg(id)}`);
    return <View key={id} doc={doc} ticket={doc.kind === "doc" && !doc.deleted_at ? await ticket : null} />;
  } catch (error) {
    const e = ApiError.from(error);
    if (e.code === "email_required") return <EmailGate docId={id} />;
    if (e.status === 401) { host.signIn(); return null; }
    if (e.status === 404 || e.status === 403) return <Problem title={e.status === 404 ? "There is no doc at this address" : "You can't open this doc"}>Check the link, or ask its owner to share it with you.</Problem>;
    return <Problem title="This doc could not be opened" retry>{`${e.message} ${e.hint ?? ""}`}</Problem>;
  }
}

function View({ doc, ticket }: { doc: Doc; ticket: LiveTicket | null }) {
  const me = host.me();
  const account: Account | null = me ? { uuid: me.uuid, id: me.id, kind: me.kind, display_name: me.display_name, pfp_url: me.pfp_url ?? "" } : null;
  // Its own page names the tab from the server; here the heading does, and follows a rename.
  useEffect(() => {
    host.title = doc.title;
    const watch = new MutationObserver(() => { const h = document.querySelector("#main h1")?.textContent?.trim(); if (h && h !== document.title) host.title = h; });
    watch.observe(document.getElementById("root")!, { subtree: true, childList: true, characterData: true });
    return () => watch.disconnect();
  }, [doc]);
  return <WorkspaceDocPage initialDoc={doc} account={account} initialLiveTicket={ticket} />;
}

function Docs() {
  const page = usePage(load, []);
  return page ? <div key={page.key}>{page.data}</div> : null;
}
start(<Providers session={session()}><ThemeSync /><Docs /></Providers>);
