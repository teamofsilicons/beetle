// Silicon Calc's sheet editor (silicon-calc/web, app/s/[sheet]), for Beetle's viewer.
// Its bar and its face are Beetle's (calc-bar.tsx, tokens.css, css/).
import "@calc/components/silicon-ui/foundation.css";
import "@calc/styles/fonts.css";
import "@calc/styles/tokens.css";
import "@calc/styles/squircle.css";
import "@calc/styles/base.css";
import "./beetle.css";
import "./tokens.css";
import "./calc.css";
import { Providers } from "@calc/components/foundation/providers";
import { ImportProgress } from "@calc/components/import/import-progress";
import { SheetPage } from "@calc/components/sheet/sheet-page";
import { api } from "@calc/lib/client/api";
import { ApiError } from "@calc/lib/errors";
import { host } from "./shims/host";
import { seg, session, start, usePage } from "./shims/page";

// lib/server/calc.ts loadLine(), through Beetle: the sheet, its copies, its tabs at the version asked
// for, and the first block of the first tab, so the grid shows cells at once.
const FIRST_BLOCK = "A1:AF128";
const digits = (value: string | null) => (value && /^\d+$/.test(value) ? Number(value) : null);
/* eslint-disable @typescript-eslint/no-explicit-any */
async function loadLine(path: string, query: URLSearchParams): Promise<any> {
  const [, , sheetId, , copyId = null] = path.split("/");
  const atVersion = digits(query.get("version"));
  const wanted = digits(query.get("tab"));
  const gated = (failure: unknown) => { if (ApiError.from(failure).code === "email_required") throw failure; };
  try {
    const base = `/v1/sheets/${seg(sheetId)}${copyId ? `/copies/${seg(copyId)}` : ""}`;
    const at = atVersion !== null ? `${base}/versions/${atVersion}` : base;
    // The tabs of the sheet as it is now come with the sheet; when the tab is known, its cells are asked for alongside.
    const early = wanted !== null ? api.get<any>(`${at}/tabs/${wanted}/cells?range=${FIRST_BLOCK}`).catch(() => null) : null;
    const [sheet, listed] = await Promise.all([api.get<any>(`/v1/sheets/${seg(sheetId)}`), api.get<any>(`/v1/sheets/${seg(sheetId)}/copies?status=all`).catch(e => { gated(e); return null; })]);
    const copies = listed?.copies ?? [];
    const copy = copyId ? copies.find((entry: any) => entry.id === copyId) ?? null : null;
    if (copyId && !copy) { host.failed({ status: 404 }); return null; }
    const answer = atVersion === null && !copyId && sheet.tabs ? sheet : await api.get<any>(`${at}/tabs`);
    const tabs = [...answer.tabs].sort((a: any, b: any) => a.index - b.index);
    const first = tabs.find((tab: any) => tab.id === wanted) ?? tabs[0] ?? null;
    const initialCells = !first ? null : (first.id === wanted ? await early : null) ?? await api.get<any>(`${at}/tabs/${seg(first.id)}/cells?range=${FIRST_BLOCK}`).catch(e => { gated(e); return null; });
    return { kind: "ok", sheet, copy, copies, tabs, version: answer.version, atVersion, me: host.me(), initialCells, sheetId, copyId };
  } catch (failure) {
    const error = ApiError.from(failure);
    if (error.code === "email_required") { host.ready(); return { kind: "email_required", sheetId, copyId }; }
    if (error.status === 401) host.signIn();
    else host.failed(error);
    return null;
  }
}

function Sheet() {
  const page = usePage(loadLine, ["version"], false);
  return page ? <SheetPage key={page.key} loaded={page.data} sheetId={page.data.sheetId} copyId={page.data.copyId} /> : null;
}
start(<><Providers session={session()}><Sheet /></Providers><ImportProgress /></>);
