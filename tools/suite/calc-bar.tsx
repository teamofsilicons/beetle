// Calc's bar in Beetle: one line with the tools, then how it is saved, who else is here, comments, Share and the
// rest. It stands where Calc's own header and toolbar are two (build.mjs: PER_FILE, SWAPS). What it does is what
// those do, through the same calls.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlignBottomSimple, AlignCenterVerticalSimple, AlignTopSimple, ArrowSquareOut, ArrowUUpLeft, ArrowUUpRight, ArrowsInLineHorizontal, BracketsCurly, CaretDown, ChartBar, ChatCircle, ChatCircleText, CheckSquare, ClockCounterClockwise, Copy, DotsThree, DownloadSimple, Eraser, Eye, File as FileIcon, FileArrowUp, GitBranch, GridFour, Info, ListChecks, PaintBucket, PaperPlaneTilt, PencilSimpleLine, Plus, Rows, Snowflake, Star, TextAUnderline, TextAlignCenter, TextAlignLeft, TextAlignRight, TextB, TextItalic, TextStrikethrough, TextUnderline, Trash, User, UserPlus } from "@phosphor-icons/react";
import { AvatarGroup } from "@calc/components/silicon-ui/avatar-group/avatar-group";
import { Button } from "@calc/components/silicon-ui/button/button";
import { ColorPicker } from "@calc/components/silicon-ui/color-picker/color-picker";
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@calc/components/silicon-ui/dropdown-menu/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@calc/components/silicon-ui/popover/popover";
import { useEditor } from "@calc/components/sheet/editor-context";
import { ConditionalDialog } from "@calc/components/sheet/conditional-dialog";
import { FormatDialog, type FormatDialogKind } from "@calc/components/sheet/format-dialog";
import { TEXT_COLORS } from "@calc/components/sheet/toolbar";
import * as calc from "@calc/lib/calc/api";
import type { BorderStyle, DownloadFormat, HAlign, VAlign } from "@calc/lib/calc/types";
import { notifyError } from "@calc/lib/notify";
import { cellKey, cellName, colName } from "@calc/lib/sheet/address";
import { DOWNLOAD_FORMATS, EXTRA_DOWNLOAD_FORMATS } from "@calc/lib/sheet/downloads";
import { adjustDecimals, NUMBER_FORMATS, presetOf } from "@calc/lib/sheet/number-formats";
import type { PendingSet } from "@calc/lib/sheet/session";
import { useControllerRevision, useSessionRevision } from "@calc/lib/sheet/react";
import { host } from "./shims/host";
import { Row, SaveState, Tool, cx, mac, mod, styles, useOnline, type Saving } from "./parts";
import own from "./calc-bar.module.css";

const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 24, 36];
const FONTS = ["Paper Mono", "Arial", "Helvetica", "Verdana", "Trebuchet MS", "Georgia", "Times New Roman", "Courier New"];
const LINES = [["thin", "Thin"], ["medium", "Medium"], ["thick", "Thick"], ["dashed", "Dashed"], ["dotted", "Dotted"], ["double", "Double"]] as const;
const TURNS = [[0, "Level"], [45, "Tilted up"], [-45, "Tilted down"], [255, "Stacked"], [90, "Turned up"], [-90, "Turned down"]] as const;

interface Props { onChart: () => void; onImport: () => void; onDownload: (format: DownloadFormat) => void; onTitle: (title: string) => Promise<void>; onMore: () => void }

function Colours({ label, icon, now, none, onPick }: { label: string; icon: ReactNode; now: string | null; none: string; onPick: (colour: string | null) => void }) {
  const { controller } = useEditor();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState<string | null>(null);
  const pick = (colour: string | null) => { onPick(colour); setOpen(false); };
  return (
    <Popover open={open} onOpenChange={next => { setOpen(next); setCustom(null); }}>
      <PopoverTrigger asChild><button type="button" className={cx(styles.tool, styles.swatchTool)} aria-label={label} title={label} onMouseDown={e => e.preventDefault()} style={{ "--swatch": now ?? "transparent" } as React.CSSProperties}>{icon}<span /></button></PopoverTrigger>
      <PopoverContent className={own.colours} aria-label={label} align="start" onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => { e.preventDefault(); controller.focusGrid?.(); }}>
        {custom === null ? <>
          <div className={own.palette}>{TEXT_COLORS.map(c => <button key={c} type="button" className={own.swatch} style={{ background: c }} aria-label={`${label} ${c}`} data-on={now?.toUpperCase() === c ? "" : undefined} onClick={() => pick(c)} />)}</div>
          <div className={own.colourEnd}><button type="button" className={own.plain} onClick={() => pick(null)}>{none}</button><button type="button" className={own.plain} onClick={() => setCustom(now ?? "#3460F0")}>Custom…</button></div>
        </> : <>
          <ColorPicker label="Custom" value={custom} onValueChange={hex => setCustom(hex.slice(0, 7))} background="#FFFFFF" />
          <Button size="sm" onClick={() => pick(custom.toUpperCase())}>Use this colour</Button>
        </>}
      </PopoverContent>
    </Popover>
  );
}

/** The sheet's name, where nothing around it shows it: in a window of its own, and while it is being changed. */
function Name({ title, canEdit, onTitle, renaming, onDone }: { title: string; canEdit: boolean; onTitle: Props["onTitle"]; renaming: boolean; onDone: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (renaming) { field.current?.focus(); field.current?.select(); } }, [renaming]);
  if (!canEdit) return <span className={own.name} title={title}>{title}</span>;
  const keep = (value: string) => { const next = value.trim(); if (next && next !== title) void onTitle(next); else if (field.current) field.current.value = title; };
  return <input ref={field} key={title} className={cx(own.name, renaming && own.renaming)} defaultValue={title} aria-label="Name of the sheet" maxLength={200} spellCheck={false}
    onBlur={e => { keep(e.target.value); onDone(); }}
    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.preventDefault(); e.currentTarget.value = title; e.currentTarget.blur(); } }} />;
}

export function Toolbar({ onChart, onImport, onDownload, onTitle, onMore }: Props) {
  const { session, controller, line, sheet, copy, me, canEdit, canComment, isOwner, atVersion, panel, openPanel, threads, startComment } = useEditor();
  useControllerRevision(controller);
  useSessionRevision(session);
  const online = useOnline();
  const [dialog, setDialog] = useState<FormatDialogKind | "conditional" | "alternating" | null>(null);
  const [borderStyle, setBorderStyle] = useState<Exclude<BorderStyle, "none">>("thin");
  const [borderColour, setBorderColour] = useState<string>("#000000");
  const [renaming, setRenaming] = useState(false);
  // Beside a chat its name is over it, and is changed there (web/dock.js).
  const { alone, bare } = window.beetleSuite;

  // On screen: the cells are drawn. What the viewer drew in their place goes.
  useEffect(() => { requestAnimationFrame(() => requestAnimationFrame(() => host.ready())); }, []);
  const calls = useRef({ onMore, onTitle });
  calls.current = { onMore, onTitle };
  useEffect(() => {
    window.beetleSuite.more = () => calls.current.onMore();
    window.beetleSuite.rename = canEdit && !copy ? (title: string) => void calls.current.onTitle(title) : undefined;
    window.beetleSuite.flush = () => { if (controller.editor.open) controller.commit("none"); };
    host.named(canEdit && !copy);
  }, [controller, canEdit, copy]);
  // The first cell of a sheet may be a merged one: it is selected whole.
  useEffect(() => {
    const at = controller.selection, whole = controller.data?.mergeAt(at.active.row, at.active.col);
    if (whole && at.range.r1 === at.range.r2 && at.range.c1 === at.range.c2) controller.setSelection({ ...at, range: whole }, false);
  });
  useEffect(() => {
    // It saves itself: ⌘S is not the browser's "Save page" here.
    const key = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s") { event.preventDefault(); if (controller.editor.open) controller.commit("none"); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [controller]);

  // A change that couldn't be saved stays in its cells, and it says so: sent again, or put back, as they choose.
  const [failed, setFailed] = useState<{ why: string; cells: PendingSet[] } | null>(null);
  const LOST = -1;
  useEffect(() => session.observe({ onEditError: (error, cells) => {
    if (!cells.length) { notifyError(error, "That wasn't saved"); return; }
    for (const p of cells) session.tab(p.tab)?.pending.set(cellKey(p.row, p.col), { input: p.input, edit: LOST });
    session.notify();
    setFailed(before => ({ why: error.message, cells: [...(before?.cells ?? []).filter(b => !cells.some(p => p.tab === b.tab && p.row === b.row && p.col === b.col)), ...cells] }));
  } }), [session]);
  const settle = (again: boolean) => {
    const cells = (failed?.cells ?? []).filter(p => session.tab(p.tab)?.pending.get(cellKey(p.row, p.col))?.edit === LOST);
    setFailed(null);
    for (const p of cells) session.tab(p.tab)?.pending.delete(cellKey(p.row, p.col));
    session.notify();
    if (again) for (const tab of new Set(cells.map(p => p.tab))) { const mine = cells.filter(p => p.tab === tab); void session.edit([{ type: "set", tab, cells: mine.map(p => ({ a: cellName(p.row, p.col), input: p.input })) }], mine); }
  };

  const typing = controller.editor.open && controller.editor.text !== controller.activeInput();
  const unsaved = session.pendingEdits > 0 || typing || !!failed;
  const state: Saving = failed ? "failed" : !online || (session.live === "reconnecting" && !session.pendingEdits) ? "offline" : session.pendingEdits ? "saving" : session.live === "connecting" ? "connecting" : "saved";
  const people = useMemo(() => [...new Map(session.viewers.map(v => [v.account.uuid, v.account])).values()].filter(a => a.uuid !== me?.uuid && a.id !== me?.id), [session.viewers, me]);
  const waiting = threads.filter(t => t.status === "open").length;

  const style = controller.activeStyle();
  const data = controller.data;
  const { active, range } = controller.selection;
  const preset = presetOf(style.num_fmt);
  const kind = preset?.id === "percent" ? "%" : preset?.id.startsWith("currency") ? "$" : preset?.id === "euro" ? "€" : preset?.id === "rupee" ? "₹" : "123";
  const shown = data?.get(active.row, active.col)?.t;
  const merged = (data?.merges ?? []).some(m => m.r1 <= range.r2 && m.r2 >= range.r1 && m.c1 <= range.c2 && m.c2 >= range.c1);
  const across: HAlign = style.h_align ?? "general";
  const AlignIcon = across === "center" ? TextAlignCenter : across === "right" ? TextAlignRight : TextAlignLeft;
  const frozenRows = data?.frozenRows ?? 0, frozenCols = data?.frozenCols ?? 0;
  const border = { style: borderStyle, color: borderColour };
  // A menu gives the keyboard back to the cells, not to its own button.
  const back = (event: Event) => { event.preventDefault(); const on = document.activeElement; if (!on || on === document.body || on.closest('[role="toolbar"], [data-radix-popper-content-wrapper]')) controller.focusGrid?.(); };
  const menu = (label: string, icon: ReactNode, children: ReactNode, { cls = "", active: on = false, wide = "" } = {}) => (
    <DropdownMenuRoot modal={false}>
      <DropdownMenuTrigger asChild><button type="button" className={cx(styles.tool, wide, cls)} aria-label={label} title={label.split(":")[0]} data-active={on ? "" : undefined} onMouseDown={e => e.preventDefault()}>{icon}<CaretDown size={11} /></button></DropdownMenuTrigger>
      <DropdownMenuContent align="start" onCloseAutoFocus={back}>{children}</DropdownMenuContent>
    </DropdownMenuRoot>
  );
  const makeCopy = () => calc.newSheetFromVersion(line, atVersion ?? session.version, `Copy of ${sheet.title}`).then(made => host.open(`/s/${made.id}`), error => notifyError(error, "The copy couldn't be made"));
  const trash = () => calc.trashSheet(sheet.id).then(() => host.leave("trashed"), error => notifyError(error, "It couldn't be moved to the trash"));

  return (
    <header className={styles.bar}>
      {alone || renaming ? <Name title={sheet.title} canEdit={canEdit && !copy} onTitle={onTitle} renaming={renaming} onDone={() => setRenaming(false)} /> : null}
      <div className={styles.tools} hidden={renaming}>
        {!canEdit ? (
          <div className={styles.left}>
            <span className={styles.said}><Eye size={16} />{atVersion !== null ? `Version ${atVersion}` : canComment ? "View and comment" : "View only"}</span>
            {me && atVersion === null && !copy && !bare ? <button type="button" className={styles.link} onClick={() => host.ask("edit")}>Ask to edit</button> : null}
          </div>
        ) : (
          <Row label="Formatting">
            <Tool label="Undo" keys={`${mod}Z`} className={styles.soon} onClick={() => void session.undo()}><ArrowUUpLeft size={17} /></Tool>
            <Tool label="Redo" keys={mac ? "⌘⇧Z" : "Ctrl+Y"} className={styles.late} onClick={() => void session.redo()}><ArrowUUpRight size={17} /></Tool>
            {menu(`Number format: ${preset?.label ?? style.num_fmt ?? "Automatic"}`, <span>{kind}</span>, <>
              <DropdownMenuRadioGroup value={preset?.id ?? "custom"} onValueChange={id => controller.setNumberFormat(NUMBER_FORMATS.find(p => p.id === id)?.code ?? null)}>
                {NUMBER_FORMATS.map(f => <DropdownMenuRadioItem key={f.id} value={f.id}><span className={own.format}>{f.label}<span>{f.example}</span></span></DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setDialog("currency")}>Another currency…</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog("date")}>Another date or time…</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog("number")}>Your own format…</DropdownMenuItem>
            </>, { cls: cx(styles.gap, styles.soon) })}
            <Tool label="Bold" keys={`${mod}B`} className={cx(styles.gap, styles.soon)} active={!!style.bold} onClick={() => controller.toggle("bold")}><TextB size={17} /></Tool>
            <Tool label="Italic" keys={`${mod}I`} active={!!style.italic} onClick={() => controller.toggle("italic")}><TextItalic size={17} /></Tool>
            <Colours label="Text colour" icon={<TextAUnderline size={16} />} now={style.color ?? null} none="Automatic" onPick={color => controller.style({ color })} />
            <Colours label="Fill colour" icon={<PaintBucket size={16} />} now={style.fill ?? null} none="No fill" onPick={fill => controller.style({ fill })} />
            {menu("Insert", <Plus size={17} />, <>
              <DropdownMenuItem icon={<ChartBar size={16} />} onSelect={onChart}>Chart</DropdownMenuItem>
              <DropdownMenuItem icon={<ChatCircleText size={16} />} shortcut={mac ? "⌘⌥M" : "Ctrl+Alt+M"} onSelect={startComment}>Comment</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem icon={<CheckSquare size={16} />} onSelect={() => void controller.setCellControl({ kind: "checkbox" })}>Checkbox</DropdownMenuItem>
              <DropdownMenuItem icon={<ListChecks size={16} />} onSelect={() => setDialog("dropdown")}>Dropdown…</DropdownMenuItem>
              <DropdownMenuItem icon={<User size={16} />} onSelect={() => setDialog("person")}>Person…</DropdownMenuItem>
              <DropdownMenuItem icon={<FileIcon size={16} />} onSelect={() => setDialog("file")}>File…</DropdownMenuItem>
              <DropdownMenuItem icon={<Star size={16} />} onSelect={() => void controller.setCellControl({ kind: "rating" })}>Rating</DropdownMenuItem>
              {style.control ? <><DropdownMenuSeparator />{style.control.kind === "checkbox" ? <DropdownMenuItem onSelect={() => setDialog("checkbox")}>What the checkbox says…</DropdownMenuItem> : null}<DropdownMenuItem onSelect={() => void controller.setCellControl(null)}>Remove it from the cell</DropdownMenuItem></> : null}
            </>, { cls: styles.gap })}
            {menu("Align", <AlignIcon size={17} />, <>
              <DropdownMenuRadioGroup value={across} onValueChange={v => controller.style({ h_align: v as HAlign })}>
                <DropdownMenuRadioItem value="general">Automatic</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="left" icon={<TextAlignLeft size={16} />}>Left</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="center" icon={<TextAlignCenter size={16} />}>Centre</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="right" icon={<TextAlignRight size={16} />}>Right</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuRadioGroup value={style.v_align ?? "bottom"} onValueChange={v => controller.style({ v_align: v as VAlign })}>
                <DropdownMenuRadioItem value="top" icon={<AlignTopSimple size={16} />}>Top</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="middle" icon={<AlignCenterVerticalSimple size={16} />}>Middle</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="bottom" icon={<AlignBottomSimple size={16} />}>Bottom</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Long text</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={style.wrap ? "wrap" : style.clip ? "clip" : "overflow"} onValueChange={v => controller.style({ wrap: v === "wrap", clip: v === "clip" })}>
                <DropdownMenuRadioItem value="overflow">Runs over</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="wrap">Wraps</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="clip">Is cut</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuSub><DropdownMenuSubTrigger>Turn the text</DropdownMenuSubTrigger><DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={String(style.rotation ?? 0)} onValueChange={v => controller.style({ rotation: Number(v) })}>{TURNS.map(([value, label]) => <DropdownMenuRadioItem key={value} value={String(value)}>{label}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>
              </DropdownMenuSubContent></DropdownMenuSub>
            </>, { cls: styles.gap })}
            {menu("Borders", <GridFour size={17} />, <>
              {([["all", "All"], ["outer", "Around"], ["inner", "Inside"], ["top", "Top"], ["bottom", "Bottom"], ["left", "Left"], ["right", "Right"]] as const).map(([where, label]) => <DropdownMenuItem key={where} onSelect={() => controller.borders(where, border)}>{label}</DropdownMenuItem>)}
              <DropdownMenuItem onSelect={() => controller.borders("none")}>None</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuSub><DropdownMenuSubTrigger>Line</DropdownMenuSubTrigger><DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={borderStyle} onValueChange={v => setBorderStyle(v as Exclude<BorderStyle, "none">)}>{LINES.map(([value, label]) => <DropdownMenuRadioItem key={value} value={value}>{label}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>
              </DropdownMenuSubContent></DropdownMenuSub>
              <DropdownMenuSub><DropdownMenuSubTrigger icon={<span className={own.dot} style={{ background: borderColour }} />}>Colour</DropdownMenuSubTrigger><DropdownMenuSubContent>
                <div className={own.palette}>{TEXT_COLORS.map(c => <DropdownMenuItem key={c} className={own.swatch} style={{ background: c }} aria-label={`Border colour ${c}`} data-on={borderColour.toUpperCase() === c ? "" : undefined} onSelect={e => { e.preventDefault(); setBorderColour(c); }}>{""}</DropdownMenuItem>)}</div>
              </DropdownMenuSubContent></DropdownMenuSub>
            </>)}
            {menu(merged ? "Merged cells" : "Merge cells", <ArrowsInLineHorizontal size={17} />, <>
              <DropdownMenuItem onSelect={() => controller.merge()}>{merged ? "Unmerge" : "Merge all"}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => controller.mergeBy("rows")}>Merge across</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => controller.mergeBy("cols")}>Merge down</DropdownMenuItem>
            </>, { active: merged })}
            {menu(`Text size: ${style.font_size ?? 10}`, <span>{style.font_size ?? 10}</span>, <DropdownMenuRadioGroup value={String(style.font_size ?? 10)} onValueChange={v => controller.style({ font_size: Number(v) === 10 ? null : Number(v) })}>{SIZES.map(s => <DropdownMenuRadioItem key={s} value={String(s)}>{s}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>, { cls: styles.gap })}
            {menu(`Font: ${style.font ?? "Paper Mono"}`, <span>{style.font ?? "Paper Mono"}</span>, <>
              <DropdownMenuRadioGroup value={style.font ?? "Paper Mono"} onValueChange={font => controller.style({ font: font === "Paper Mono" ? null : font })}>{FONTS.map(font => <DropdownMenuRadioItem key={font} value={font}><span style={{ fontFamily: `"${font}"` }}>{font}</span></DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setDialog("text")}>More about the text…</DropdownMenuItem>
            </>)}
            <Tool label="Underline" keys={`${mod}U`} className={styles.gap} active={!!style.underline} onClick={() => controller.toggle("underline")}><TextUnderline size={17} /></Tool>
            <Tool label="Strikethrough" active={!!style.strike} onClick={() => controller.toggle("strike")}><TextStrikethrough size={17} /></Tool>
            <Tool label="Fewer decimal places" className={cx(styles.gap, own.places)} onClick={() => controller.setNumberFormat(adjustDecimals(style.num_fmt, -1, shown))}>.0</Tool>
            <Tool label="More decimal places" className={own.places} onClick={() => controller.setNumberFormat(adjustDecimals(style.num_fmt, 1, shown))}>.00</Tool>
            {menu(`Freeze: ${frozenRows} rows, ${frozenCols} columns`, <Snowflake size={17} />, <>
              <DropdownMenuLabel>Rows that stay</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={String(frozenRows)} onValueChange={v => controller.freeze(Number(v), null)}>
                {[...new Set([0, 1, 2, frozenRows, active.row + 1])].sort((a, b) => a - b).map(n => <DropdownMenuRadioItem key={n} value={String(n)}>{n === 0 ? "None" : n === 1 ? "The first" : `Up to ${n}`}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Columns that stay</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={String(frozenCols)} onValueChange={v => controller.freeze(null, Number(v))}>
                {[...new Set([0, 1, 2, frozenCols, active.col + 1])].sort((a, b) => a - b).map(n => <DropdownMenuRadioItem key={n} value={String(n)}>{n === 0 ? "None" : n === 1 ? "The first" : `Up to ${colName(n - 1)}`}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </>, { cls: styles.gap, active: frozenRows + frozenCols > 0 })}
            {menu("Colour by rule", <Rows size={17} />, <>
              <DropdownMenuItem onSelect={() => setDialog("conditional")}>Colour cells by their value…</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog("alternating")}>Colour every other row…</DropdownMenuItem>
            </>)}
            <Tool label="Clear formatting" keys={`${mod}\\`} onClick={() => controller.clearSelection("formats")}><Eraser size={17} /></Tool>
          </Row>
        )}
      </div>
      <div className={styles.end}>
        {canEdit ? failed ? (
          <DropdownMenuRoot modal={false}>
            <DropdownMenuTrigger asChild><button type="button" className={own.failed}><SaveState state="failed" unsaved detail={`${failed.why} What you typed is still in its cells.`} /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={back}><DropdownMenuLabel><span className={own.why}>{failed.why}</span></DropdownMenuLabel><DropdownMenuItem onSelect={() => settle(true)}>Try again</DropdownMenuItem><DropdownMenuItem onSelect={() => settle(false)}>Put back what was there</DropdownMenuItem></DropdownMenuContent>
          </DropdownMenuRoot>
        ) : <SaveState state={state} unsaved={unsaved} /> : null}
        {people.length ? <div className={styles.people}><AvatarGroup label="Here now" size="sm" max={3} members={people.map(a => ({ name: a.display_name, src: a.pfp_url ?? undefined, status: "online" as const }))} /></div> : null}
        {canComment || waiting ? <Tool label={waiting ? `Comments, ${waiting} open` : "Comments"} active={panel === "comments"} onClick={() => openPanel(panel === "comments" ? null : "comments")}><ChatCircle size={18} />{waiting ? <span className={styles.count}>{waiting}</span> : null}</Tool> : null}
        {me ? <button type="button" className={styles.share} aria-label="Share" onClick={() => host.share()}><UserPlus size={16} /><span className={styles.shareWord}>Share</span></button> : null}
        <DropdownMenuRoot modal={false}>
          <DropdownMenuTrigger asChild><button type="button" className={styles.tool} aria-label="More" title="More"><DotsThree size={20} weight="bold" /></button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" onCloseAutoFocus={back}>
            {canEdit && !copy ? <DropdownMenuItem icon={<PencilSimpleLine size={16} />} onSelect={() => (alone || bare ? setTimeout(() => setRenaming(true), 0) : host.rename())}>Rename</DropdownMenuItem> : null}
            <DropdownMenuItem icon={<ClockCounterClockwise size={16} />} onSelect={() => openPanel("history")}>Version history</DropdownMenuItem>
            <DropdownMenuItem icon={<GitBranch size={16} />} onSelect={() => openPanel("copies")}>Side copies</DropdownMenuItem>
            <DropdownMenuItem icon={<BracketsCurly size={16} />} onSelect={() => openPanel("code")}>Code</DropdownMenuItem>
            <DropdownMenuItem icon={<Info size={16} />} onSelect={() => openPanel("cell")}>About this cell</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger icon={<DownloadSimple size={16} />}>Download</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {DOWNLOAD_FORMATS.map(({ format, label }) => <DropdownMenuItem key={format} onSelect={() => onDownload(format)}>{label}</DropdownMenuItem>)}
                <DropdownMenuSeparator />
                <DropdownMenuSub><DropdownMenuSubTrigger>More formats</DropdownMenuSubTrigger><DropdownMenuSubContent>{EXTRA_DOWNLOAD_FORMATS.map(({ format, label }) => <DropdownMenuItem key={format} onSelect={() => onDownload(format)}>{label}</DropdownMenuItem>)}</DropdownMenuSubContent></DropdownMenuSub>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {canEdit ? <DropdownMenuItem icon={<FileArrowUp size={16} />} onSelect={onImport}>Add a file as tabs</DropdownMenuItem> : null}
            {me && !bare ? <DropdownMenuItem icon={<PaperPlaneTilt size={16} />} onSelect={() => host.send()}>Send in a chat</DropdownMenuItem> : null}
            {me ? <DropdownMenuItem icon={<Copy size={16} />} onSelect={() => void makeCopy()}>Make a copy</DropdownMenuItem> : null}
            {bare ? null : <DropdownMenuItem icon={<ArrowSquareOut size={16} />} onSelect={() => host.external()}>Open in Calc</DropdownMenuItem>}
            {isOwner && !copy && atVersion === null ? <><DropdownMenuSeparator /><DropdownMenuItem icon={<Trash size={16} />} destructive onSelect={() => void trash()}>Move to the trash</DropdownMenuItem></> : null}
          </DropdownMenuContent>
        </DropdownMenuRoot>
      </div>
      {dialog === "conditional" || dialog === "alternating" ? <ConditionalDialog key={dialog} kind={dialog} onClose={() => setDialog(null)} /> : dialog ? <FormatDialog key={dialog} kind={dialog} onClose={() => setDialog(null)} /> : null}
    </header>
  );
}
