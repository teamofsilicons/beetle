// Silicon Write's front end (silicon-write/web: one doc, edited live, with comments, suggestions, versions and
// sharing), for Beetle's viewer. The loader is the one its server page runs (app/d/[id]/page.tsx), through Beetle.
// Its bar, its title and its face are Beetle's (write-bar.tsx, write-title.tsx, tokens.css, css/).
import "@write/components/silicon-ui/foundation.css";
import "@write/styles/tokens.css";
import "@write/styles/squircle.css";
import "@write/styles/base.css";
import "./tokens.css";
import "./write.css";
import { useEffect, type ReactNode } from "react";
import { DocPage } from "@write/components/doc/doc-page";
import { EmailGate } from "@write/components/doc/email-gate";
import { Providers } from "@write/components/foundation/providers";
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
    if (e.code === "email_required") { host.ready(); return <EmailGate docId={id} />; }
    if (e.status === 401) host.signIn();
    else host.failed(e);
    return null;
  }
}

function View({ doc, ticket }: { doc: Doc; ticket: LiveTicket | null }) {
  const me = host.me();
  const account: Account | null = me ? { uuid: me.uuid, id: me.id, kind: me.kind, display_name: me.display_name, pfp_url: me.pfp_url ?? "" } : null;
  // The bar says when the text is there (write-bar.tsx). Should that take long, what the page says meanwhile is shown.
  useEffect(() => { host.title = doc.title; const t = setTimeout(() => host.ready(), 8000); return () => clearTimeout(t); }, [doc]);
  return <DocPage initialDoc={doc} account={account} initialLiveTicket={ticket} />;
}

function Docs() {
  const page = usePage(load, [], false);
  return page ? <div key={page.key}>{page.data}</div> : null;
}
start(<Providers session={session()}><Docs /></Providers>);
