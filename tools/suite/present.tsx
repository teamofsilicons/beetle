// Silicon Present's front end (silicon-present/web: the deck, its history, present mode, the presenter's view and
// following a presentation), for Beetle's viewer. The loaders are the ones its server pages run (lib/editor/server.ts,
// lib/present/server.ts, lib/present/load-public.ts), through Beetle.
import "@present/components/arc/foundation.css";
import "@present/styles/fonts.css";
import "@present/styles/tokens.css";
import "@present/styles/squircle.css";
import "@present/styles/base.css";
import "./beetle.css";
import "./present.css";
import type { ReactNode } from "react";
import { EditorApp } from "@present/components/editor/editor-app";
import { ErrorAlert } from "@present/components/foundation/feedback/error-alert";
import { Problem } from "@present/components/foundation/feedback/problem";
import { Page, PageHeader } from "@present/components/foundation/layout/layout";
import { Providers } from "@present/components/foundation/providers";
import { HistoryView } from "@present/components/history/history-view";
import { FollowView } from "@present/components/present/follow-view";
import { PresentMode } from "@present/components/present/present-mode";
import { PresenterView } from "@present/components/present/presenter-view";
import { ViewerEmailGate } from "@present/components/share/viewer-email-gate";
import { api } from "@present/lib/client/api";
import { readDeckMeta } from "@present/lib/editor/normalize-api";
import { ApiError } from "@present/lib/errors";
import { toDeck, toPresentation, toVersions } from "@present/lib/present/normalize";
import { can } from "@present/lib/present/types";
import { host } from "./shims/host";
import { seg, session, start, usePage } from "./shims/page";

const problem = (error: unknown, title: string): ReactNode => {
  const e = ApiError.from(error);
  if (e.code === "email_required") return <ViewerEmailGate />;
  if (e.status === 401) { host.signIn(); return null; }
  if (e.status === 403) return <Problem title="You can't open this deck">{`${e.message} ${e.hint ?? ""}`}</Problem>;
  if (e.status === 404) return <Problem title={title}>Check the link, or ask its owner to share it with you.</Problem>;
  return <Page width="narrow"><ErrorAlert error={e.toJSON()} title="This deck could not be opened" /></Page>;
};
const empty = <Page width="narrow"><ErrorAlert error={{ status: 0, message: "This deck has no slides yet, so there is nothing to present.", hint: "Add a slide in the editor first." }} title="Nothing to present" /></Page>;

/* eslint-disable @typescript-eslint/no-explicit-any */
async function deckWithContent(id: string) {
  const [meta, content] = await Promise.all([api.get<any>(`/v1/decks/${seg(id)}`), api.get<any>(`/v1/decks/${seg(id)}/content`, { query: { format: "json" } })]);
  const deck = toDeck(meta);
  return { deck, content: { ...content, title: content.title ?? deck.title }, title: deck.title || "Untitled deck" };
}

async function load(path: string, query: URLSearchParams): Promise<ReactNode> {
  const [, area, id, part = ""] = path.split("/").map(decodeURIComponent);
  const me = host.me();
  if (area === "p") {
    try {
      const presentation = toPresentation(await api.get(`/v1/presentations/${seg(id)}`));
      const d = await deckWithContent(presentation.deck);
      host.title = d.title;
      return <main id="main" tabIndex={-1}><FollowView presentation={presentation} deck={d.content} title={d.title} /></main>;
    } catch (error) { return problem(error, "This presentation is not running"); }
  }
  try {
    if (part === "present" || part === "presenter") {
      const d = await deckWithContent(id);
      host.title = d.title;
      if (!d.content.slides.length) return empty;
      return <main id="main" tabIndex={-1}>{part === "present"
        ? <PresentMode deckId={id} title={d.title} deck={d.content} signedIn={!!me} initialSlide={query.get("slide")} />
        : <PresenterView deckId={id} title={d.title} deck={d.content} />}</main>;
    }
    if (part === "history") {
      const [deck, versions] = await Promise.all([api.get(`/v1/decks/${seg(id)}`).then(toDeck), api.get(`/v1/decks/${seg(id)}/versions`).then(data => ({ data: toVersions(data), error: null }), error => ({ data: null, error: ApiError.from(error).toJSON() }))]);
      const role = deck.owner && deck.owner.uuid === me?.uuid ? "owner" : deck.role;
      host.title = `History of ${deck.title || "Untitled deck"}`;
      return <div className="beetle-page"><Page>{versions.data
        ? <HistoryView deck={deck} initial={versions.data} canEdit={can.edit(role)} />
        : <><PageHeader title="History" back={{ href: `/decks/${seg(id)}`, label: "Back to the deck" }} /><ErrorAlert error={versions.error!} title={can.edit(role) ? "The history could not be loaded" : "Only people who can edit see the history"} /></>}</Page></div>;
    }
    const meta = readDeckMeta(await api.get(`/v1/decks/${seg(id)}`), id);
    return <EditorApp key={id} deckId={id} meta={meta} me={me ? { uuid: me.uuid, id: me.id, kind: me.kind, display_name: me.display_name, pfp_url: me.pfp_url } : null} initialSlide={query.get("slide")} initialThread={query.get("thread")} />;
  } catch (error) { return problem(error, "There is no deck at this address"); }
}

function Deck() {
  const page = usePage(load, []);
  return page ? <div key={page.key} className="beetle-view">{page.data}</div> : null;
}
start(<Providers session={session()}><Deck /></Providers>);
