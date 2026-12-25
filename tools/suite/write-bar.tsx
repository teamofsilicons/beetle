// Write's bar in Beetle: one line with the tools, then how it is saved, who else is here, comments, Share and the
// rest. It stands where Write's own top bar and formatting bar are two (build.mjs: PER_FILE). What it does is
// what those do, through the same calls.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useEditorState, type Editor } from "@tiptap/react";
import { ArrowSquareOut, ArrowUUpLeft, ArrowUUpRight, CaretDown, ChatCircle, ChatCircleText, ClockCounterClockwise, Code, Copy, DotsThree, DownloadSimple, Eye, FileArrowUp, FolderSimple, Highlighter, Image as Picture, LinkSimple, ListBullets, ListChecks, ListDashes, ListNumbers, MagnifyingGlass, Minus, PaperPlaneTilt, PencilSimpleLine, Plus, Sigma, Table, TextAUnderline, TextB, TextItalic, TextStrikethrough, TextSuperscript, TextUnderline, Trash, UserPlus } from "@phosphor-icons/react";
import { AvatarGroup } from "@write/components/silicon-ui/avatar-group/avatar-group";
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@write/components/silicon-ui/dropdown-menu/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@write/components/silicon-ui/popover/popover";
import { MoveDialog } from "@write/components/library/move-dialog";
import { ShareDialog } from "@write/components/share/share-dialog";
import { BeautifulPdfDialog } from "@write/components/doc/beautiful-pdf-dialog";
import type { TopBarProps } from "@write/components/doc/top-bar";
import { suggestionsIn } from "@write/components/editor/suggestions";
import { api, seg } from "@write/lib/client/api";
import { notify, notifyError } from "@write/lib/notify";
import { currentTheme, type Theme } from "@write/lib/theme";
import type { LiveDoc } from "@write/lib/write/live";
import type { Doc } from "@write/lib/write/types";
import doc_ from "@write/components/doc/doc.module.css";
import { API, host } from "./shims/host";
import { cx, mac, mod, Row, SaveState, styles, Tool, useOnline, type Saving } from "./parts";
import { titleUnsaved } from "./write-title";

// Write's own list, in its order (components/doc/top-bar.tsx).
const FORMATS = [["docx", "Word (.docx)"], ["pdf", "PDF (.pdf)"], ["md", "Markdown (.md)"], ["odt", "OpenDocument (.odt)"], ["rtf", "Rich text (.rtf)"], ["html", "Web page (.html)"], ["txt", "Plain text (.txt)"], ["doc", "Word 97–2003 (.doc)"]];

function usePeople(live: LiveDoc | null) {
  const [people, setPeople] = useState<{ name: string; src?: string }[]>([]);
  useEffect(() => {
    if (!live) return;
    const awareness = live.provider.awareness;
    const update = () => {
      const seen = new Map<string, { name: string; src?: string }>();
      awareness.getStates().forEach((state, client) => {
        const user = (state as { user?: { id?: string; name?: string; pfp_url?: string } }).user;
        if (client === awareness.clientID || !user) return;
        const key = user.id || `anon-${client}`;
        if (!seen.has(key)) seen.set(key, { name: user.name || user.id || "Someone", src: user.pfp_url || undefined });
      });
      setPeople([...seen.values()]);
    };
    awareness.on("change", update);
    update();
    return () => awareness.off("change", update);
  }, [live]);
  return people;
}

/** What Write's own status says (components/doc/status-bar.tsx), and whether anything still has to reach it. */
function useSaving(live: LiveDoc | null, error: string | null): { state: Saving; unsaved: boolean } {
  const online = useOnline();
  const subscribe = useCallback((changed: () => void) => {
    const title = titleUnsaved.subscribe(changed);
    if (!live) return title;
    live.provider.on("status", changed);
    live.provider.on("sync", changed);
    live.ydoc.on("update", changed);
    const off = live.on(event => { if (event.type === "saved" || event.type === "rejected") changed(); });
    return () => { title(); live.provider.off("status", changed); live.provider.off("sync", changed); live.ydoc.off("update", changed); off(); };
  }, [live]);
  const at = useSyncExternalStore(subscribe, () => {
    const unsaved = !!live?.hasPendingChanges() || titleUnsaved.get();
    const state: Saving = live?.rejectionReason ? "failed" : !online ? "offline" : error ? "failed" : !live || (!live.provider.wsconnected && !live.hasLoaded) ? "connecting" : !live.provider.wsconnected ? "offline" : unsaved ? "saving" : "saved";
    return `${state}|${unsaved ? 1 : ""}`;
  });
  const [state, unsaved] = at.split("|");
  return { state: state as Saving, unsaved: !!unsaved };
}

export function TopBar({ doc, account, live, editor, mode, onMode, canEdit, canComment, panel, onPanel, onFind, openThreads, liveError }: TopBarProps) {
  const people = usePeople(live);
  const saving = useSaving(live, liveError);
  const suggestions = useEditorState({ editor, selector: ({ editor: e }) => (e ? suggestionsIn(e.state.doc).length : 0) }) ?? 0;
  const [moreSharing, setMoreSharing] = useState(false);
  const [moving, setMoving] = useState(false);
  const [pdf, setPdf] = useState<Theme | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const isDoc = doc.kind === "doc";
  const inUse = isDoc && !doc.deleted_at;
  const waiting = openThreads + suggestions;

  // On screen: the text is in it. What the viewer drew in its place goes.
  const there = !isDoc || !!doc.deleted_at || !!liveError || !!(editor && live?.hasLoaded);
  useEffect(() => { if (there) requestAnimationFrame(() => requestAnimationFrame(() => host.ready())); }, [there]);

  useEffect(() => {
    // The sheet Beetle shares with is one for everything (web/open/open.js); what only Write has is behind its "More".
    window.beetleSuite.more = () => setMoreSharing(true);
    window.beetleSuite.flush = () => void live?.flush();
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const k = event.key.toLowerCase();
      if (k === "s" && !event.shiftKey) { event.preventDefault(); void live?.flush(); }
      if (k === "p" && !event.shiftKey && isDoc && editor && !window.beetleSuite.bare) { event.preventDefault(); setPdf(currentTheme()); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [live, isDoc, editor]);

  const download = (format: string) => { const a = document.createElement("a"); a.href = `${API("write")}/v1/docs/${seg(doc.id)}/export?format=${format}`; a.download = ""; a.click(); };
  const copy = () => api.post<Doc>(`/v1/docs/${seg(doc.id)}/copy`, {}).then(made => host.open(`/d/${made.id}`), error => notifyError(error, "The copy couldn't be made"));
  const trash = () => api.delete(`/v1/docs/${seg(doc.id)}`).then(() => host.leave("trashed"), error => notifyError(error, "It couldn't be moved to the trash"));
  const restore = () => api.post(`/v1/docs/${seg(doc.id)}/restore`).then(() => host.reload(), error => notifyError(error, "It couldn't be restored"));
  const importFile = async (chosen: File) => {
    const form = new FormData();
    form.append("file", chosen, chosen.name);
    const toast = notify.loading("Opening the file", chosen.name);
    try {
      await api.post(`/v1/docs/${seg(doc.id)}/import`, undefined, { raw: form });
      notify.update(toast, { type: "success", title: "Its text is in the document now", description: "What was there before is in the history." });
    } catch (error) { notify.dismiss(toast); notifyError(error, "The file couldn't be opened"); }
  };

  const modes = canEdit ? [["editing", "Editing"], ["suggesting", "Suggesting"], ["viewing", "Reading"]] : [["suggesting", "Suggesting"], ["viewing", "Reading"]];
  const now = canEdit ? mode : canComment && mode === "suggesting" ? "suggesting" : "viewing";
  const nowWord = modes.find(m => m[0] === now)?.[1] ?? "Reading";
  const modeItems = <DropdownMenuRadioGroup value={now} onValueChange={value => onMode(value as TopBarProps["mode"])}>{modes.map(([value, label]) => <DropdownMenuRadioItem key={value} value={value}>{label}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>;

  return (
    <header className={styles.bar}>
      <div className={styles.tools} id="beetle-tools">
        {doc.deleted_at ? <div className={styles.left}><span className={styles.said}><Trash size={16} />In the trash</span>{doc.role === "owner" ? <button type="button" className={styles.link} onClick={() => void restore()}>Restore</button> : null}</div>
          : !canEdit && !canComment ? <div className={styles.left}><span className={styles.said}><Eye size={16} />View only</span>{account && !window.beetleSuite.bare ? <button type="button" className={styles.link} onClick={() => host.ask("edit")}>Ask to edit</button> : null}</div> : null}
      </div>
      <div className={styles.end}>
        {inUse && (canEdit || canComment) ? <SaveState {...saving} detail={live?.rejectionReason ?? liveError} /> : null}
        {people.length ? <div className={styles.people}><AvatarGroup members={people.map(p => ({ ...p, status: "online" as const }))} max={window.innerWidth < 480 ? 1 : 3} size="sm" label="Here now" tooltipSide="bottom" /></div> : null}
        {inUse && (canEdit || canComment) && now !== "editing" ? (
          <DropdownMenuRoot>
            <DropdownMenuTrigger asChild><button type="button" className={cx(styles.tool, styles.word)} aria-label={`${nowWord}. Change it`}>{now === "viewing" ? <Eye size={16} /> : <PencilSimpleLine size={16} />}<span className={styles.shareWord}>{nowWord}</span><CaretDown size={11} /></button></DropdownMenuTrigger>
            <DropdownMenuContent>{modeItems}{canEdit || window.beetleSuite.bare ? null : <><DropdownMenuSeparator /><DropdownMenuItem icon={<PencilSimpleLine size={16} />} onSelect={() => host.ask("edit")}>Ask to edit</DropdownMenuItem></>}</DropdownMenuContent>
          </DropdownMenuRoot>
        ) : null}
        {canComment ? <Tool label={waiting ? `Comments, ${waiting} open` : "Comments"} active={panel === "comments"} onClick={() => onPanel(panel === "comments" ? null : "comments")}><ChatCircle size={18} />{waiting ? <span className={styles.count}>{waiting}</span> : null}</Tool> : null}
        {account && !doc.deleted_at ? <button type="button" className={styles.share} aria-label="Share" onClick={() => host.share()}><UserPlus size={16} /><span className={styles.shareWord}>Share</span></button> : null}
        <DropdownMenuRoot>
          <DropdownMenuTrigger asChild><button type="button" className={styles.tool} aria-label="More" title="More"><DotsThree size={20} weight="bold" /></button></DropdownMenuTrigger>
          <DropdownMenuContent onCloseAutoFocus={event => { event.preventDefault(); const on = document.activeElement; if (editor && (!on || on === document.body || on.closest("[data-radix-popper-content-wrapper], header"))) editor.commands.focus(); }}>
            {isDoc ? <DropdownMenuItem icon={<MagnifyingGlass size={16} />} shortcut={`${mod}F`} onSelect={onFind}>{canEdit ? "Find and replace" : "Find"}</DropdownMenuItem> : null}
            {canEdit && isDoc ? <DropdownMenuItem icon={<ClockCounterClockwise size={16} />} onSelect={() => onPanel("versions")}>Version history</DropdownMenuItem> : null}
            {inUse && (canEdit || canComment) ? <DropdownMenuSub><DropdownMenuSubTrigger icon={<PencilSimpleLine size={16} />}>{nowWord}</DropdownMenuSubTrigger><DropdownMenuSubContent>{modeItems}</DropdownMenuSubContent></DropdownMenuSub> : null}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger icon={<DownloadSimple size={16} />}>Download</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {isDoc && !window.beetleSuite.bare ? <><DropdownMenuItem disabled={!editor} shortcut={`${mod}P`} onSelect={() => setPdf(currentTheme())}>Beautiful PDF…</DropdownMenuItem><DropdownMenuSeparator /></> : null}
                {FORMATS.map(([format, label]) => <DropdownMenuItem key={format} onSelect={() => download(format)}>{label}</DropdownMenuItem>)}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            {account && !window.beetleSuite.bare ? <DropdownMenuItem icon={<PaperPlaneTilt size={16} />} onSelect={() => host.send()}>Send in a chat</DropdownMenuItem> : null}
            {account ? <DropdownMenuItem icon={<Copy size={16} />} onSelect={() => void copy()}>Make a copy</DropdownMenuItem> : null}
            {canEdit ? <DropdownMenuItem icon={<FolderSimple size={16} />} onSelect={() => setMoving(true)}>Move to a folder</DropdownMenuItem> : null}
            {canEdit && isDoc ? <DropdownMenuItem icon={<FileArrowUp size={16} />} onSelect={() => file.current?.click()}>Open a file into this</DropdownMenuItem> : null}
            {account ? <DropdownMenuItem icon={<LinkSimple size={16} />} onSelect={() => onPanel("links")}>Linked from</DropdownMenuItem> : null}
            {window.beetleSuite.bare ? null : <DropdownMenuItem icon={<ArrowSquareOut size={16} />} onSelect={() => host.external()}>Open in Write</DropdownMenuItem>}
            {doc.role === "owner" && !doc.deleted_at ? <><DropdownMenuSeparator /><DropdownMenuItem icon={<Trash size={16} />} destructive onSelect={() => void trash()}>Move to the trash</DropdownMenuItem></> : null}
          </DropdownMenuContent>
        </DropdownMenuRoot>
      </div>
      {moreSharing ? <ShareDialog kind="docs" id={doc.id} title={doc.title} open onOpenChange={setMoreSharing} /> : null}
      {pdf ? <BeautifulPdfDialog id={doc.id} title={doc.title} initialTheme={pdf} live={live} onClose={() => setPdf(null)} /> : null}
      {moving ? <MoveDialog open onOpenChange={setMoving} title={`Move “${doc.title}”`} owner={doc.owner.uuid} current={doc.folder_id} onMove={async folder => { await api.patch(`/v1/docs/${seg(doc.id)}`, { folder_id: folder }); setMoving(false); }} /> : null}
      <input ref={file} type="file" hidden accept=".md,.markdown,.txt,.docx,.doc,.odt,.rtf,.html,.htm" onChange={event => { const chosen = event.target.files?.[0]; event.target.value = ""; if (chosen) void importFile(chosen); }} />
    </header>
  );
}

const COLOURS = ["#1b1b1b", "#737373", "#c4321f", "#aa4700", "#9c6300", "#087c54", "#074db7", "#5528ce"];
const HIGHLIGHTS = ["#fdf2db", "#feefe2", "#fde9e7", "#def6ee", "#e1ecfd", "#ede7ff"];
const LEVELS = [1, 2, 3] as const;

/** The tools. Most used first: what has no room waits at the end of the line. */
export function Toolbar({ editor, canEdit, suggesting, onComment, onImage }: { editor: Editor; canEdit: boolean; suggesting: boolean; onComment?: () => void; onImage: () => void }) {
  const at = useEditorState({ editor, selector: ({ editor: e }) => ({
    bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"), strike: e.isActive("strike"), code: e.isActive("code"), link: e.isActive("link"),
    bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"), task: e.isActive("taskList"), table: e.isActive("table"),
    style: LEVELS.some(level => e.isActive("heading", { level })) ? `Heading ${LEVELS.find(level => e.isActive("heading", { level }))}` : e.isActive("blockquote") ? "Quote" : e.isActive("codeBlock") ? "Code" : "Text",
    href: (e.getAttributes("link").href as string | undefined) ?? "", colour: (e.getAttributes("textStyle").color as string | undefined) ?? "", mark: (e.getAttributes("highlight").color as string | undefined) ?? "",
    undo: e.can().undo?.() ?? true, redo: e.can().redo?.() ?? true,
  }) });
  const [linking, setLinking] = useState(false);
  const [href, setHref] = useState("");
  const slot = document.getElementById("beetle-tools");
  const chain = () => editor.chain().focus();
  // A menu gives the keyboard back to the text, not to its own button.
  const back = (event: Event) => { event.preventDefault(); const on = document.activeElement; if (!on || on === document.body || on.closest('[role="toolbar"], [data-radix-popper-content-wrapper]')) editor.commands.focus(); };
  const openLink = () => { setHref(editor.getAttributes("link").href ?? ""); setLinking(true); };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!editor.view.hasFocus() || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      const k = event.key.toLowerCase();
      if (k === "k") { event.preventDefault(); event.stopPropagation(); openLink(); }
      if (k === "\\") { event.preventDefault(); editor.chain().focus().unsetAllMarks().run(); }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  // The editor is the only input.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);
  if (!slot || !(canEdit || suggesting)) return null;
  const alt = mac ? "⌥" : "Alt+";
  const colours = (label: string, icon: ReactNode, now: string, list: string[], set: (c: string) => void, clear: () => void, none: string) => (
    <Popover>
      <PopoverTrigger asChild><button type="button" className={cx(styles.tool, styles.swatchTool)} aria-label={label} title={label} onMouseDown={e => e.preventDefault()} style={{ "--swatch": now || "transparent" } as React.CSSProperties}>{icon}</button></PopoverTrigger>
      <PopoverContent className={doc_.palette} onCloseAutoFocus={back}>
        {list.map(c => <button key={c} type="button" className={doc_.swatch} style={{ background: c }} aria-label={`${label} ${c}`} data-on={c === now ? "" : undefined} onClick={() => set(c)} />)}
        <button type="button" className={doc_.swatchClear} onClick={clear}>{none}</button>
      </PopoverContent>
    </Popover>
  );
  return createPortal(
    <Row label="Formatting">
      <Tool label="Undo" keys={`${mod}Z`} className={styles.soon} disabled={!at.undo} onClick={() => chain().undo().run()}><ArrowUUpLeft size={17} /></Tool>
      <Tool label="Redo" keys={`${mod}⇧Z`} className={styles.late} disabled={!at.redo} onClick={() => chain().redo().run()}><ArrowUUpRight size={17} /></Tool>
      <DropdownMenuRoot>
        <DropdownMenuTrigger asChild><button type="button" className={cx(styles.tool, styles.pick, styles.gap, styles.soon)} aria-label={`Style: ${at.style}`} onMouseDown={e => e.preventDefault()}><span>{at.style}</span><CaretDown size={11} /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="start" onCloseAutoFocus={back} className={doc_.styleMenu}>
          <DropdownMenuItem shortcut={`${mod}${alt}0`} onSelect={() => chain().setParagraph().run()}>Text</DropdownMenuItem>
          {LEVELS.map(level => <DropdownMenuItem key={level} shortcut={`${mod}${alt}${level}`} onSelect={() => chain().setHeading({ level }).run()}><span data-level={level}>Heading {level}</span></DropdownMenuItem>)}
          <DropdownMenuItem shortcut={`${mod}⇧B`} onSelect={() => chain().toggleBlockquote().run()}>Quote</DropdownMenuItem>
          <DropdownMenuItem shortcut={`${mod}${alt}C`} onSelect={() => chain().toggleCodeBlock().run()}><span data-level="code">Code</span></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenuRoot>
      <Tool label="Bold" keys={`${mod}B`} className={styles.gap} active={at.bold} onClick={() => chain().toggleBold().run()}><TextB size={17} /></Tool>
      <Tool label="Italic" keys={`${mod}I`} active={at.italic} onClick={() => chain().toggleItalic().run()}><TextItalic size={17} /></Tool>
      <Tool label="Underline" keys={`${mod}U`} active={at.underline} onClick={() => chain().toggleUnderline().run()}><TextUnderline size={17} /></Tool>
      <DropdownMenuRoot>
        <DropdownMenuTrigger asChild><button type="button" className={cx(styles.tool, styles.gap, styles.soon)} aria-label="Insert" title="Insert" onMouseDown={e => e.preventDefault()}><Plus size={17} /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="start" onCloseAutoFocus={back}>
          <DropdownMenuItem icon={<Picture size={16} />} onSelect={onImage}>Picture</DropdownMenuItem>
          <DropdownMenuItem icon={<Table size={16} />} onSelect={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>Table</DropdownMenuItem>
          <DropdownMenuItem icon={<LinkSimple size={16} />} shortcut={`${mod}K`} onSelect={() => setTimeout(openLink, 0)}>Link</DropdownMenuItem>
          <DropdownMenuItem icon={<Minus size={16} />} onSelect={() => chain().setHorizontalRule().run()}>Line</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem icon={<TextSuperscript size={16} />} onSelect={() => chain().insertFootnote("").run()}>Footnote</DropdownMenuItem>
          <DropdownMenuItem icon={<ListDashes size={16} />} onSelect={() => chain().insertContent({ type: "tableOfContents" }).run()}>Table of contents</DropdownMenuItem>
          <DropdownMenuItem icon={<Sigma size={16} />} onSelect={() => chain().insertContent({ type: "inlineMath", attrs: { latex: "x^2" } }).run()}>Maths</DropdownMenuItem>
          <DropdownMenuItem icon={<Sigma size={16} />} onSelect={() => chain().insertContent({ type: "blockMath", attrs: { latex: "E = mc^2" } }).run()}>Maths, on its own line</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenuRoot>
      {at.table ? (
        <DropdownMenuRoot>
          <DropdownMenuTrigger asChild><button type="button" className={cx(styles.tool, styles.word)} onMouseDown={e => e.preventDefault()}><Table size={16} />Table<CaretDown size={11} /></button></DropdownMenuTrigger>
          <DropdownMenuContent align="start" onCloseAutoFocus={back}>
            <DropdownMenuItem onSelect={() => chain().addRowBefore().run()}>Row above</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => chain().addRowAfter().run()}>Row below</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => chain().addColumnBefore().run()}>Column to the left</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => chain().addColumnAfter().run()}>Column to the right</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => chain().mergeOrSplit().run()}>Merge or split cells</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => chain().toggleHeaderRow().run()}>Header row</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => chain().deleteRow().run()}>Delete row</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => chain().deleteColumn().run()}>Delete column</DropdownMenuItem>
            <DropdownMenuItem destructive onSelect={() => chain().deleteTable().run()}>Delete table</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuRoot>
      ) : null}
      <Popover open={linking} onOpenChange={open => (open ? openLink() : setLinking(false))}>
        <PopoverTrigger asChild><button type="button" className={cx(styles.tool, styles.gap)} aria-label="Link" title={`Link (${mod}K)`} data-active={at.link ? "" : undefined} onMouseDown={e => e.preventDefault()}><LinkSimple size={17} /></button></PopoverTrigger>
        <PopoverContent className={doc_.linkPopover} align="start" onCloseAutoFocus={back}>
          <form onSubmit={event => {
            event.preventDefault();
            const value = href.trim();
            const to = /^[a-z]+:/i.test(value) || value.startsWith("/") ? value : value.includes("@") && !value.includes("/") ? `mailto:${value}` : `https://${value}`;
            if (!value) chain().extendMarkRange("link").unsetLink().run();
            // Nothing picked and not in a link: the address itself goes in as the link's words.
            else if (editor.state.selection.empty && !at.link) chain().insertContent({ type: "text", text: value, marks: [{ type: "link", attrs: { href: to } }] }).run();
            else chain().extendMarkRange("link").setLink({ href: to }).run();
            setLinking(false);
          }}>
            <input className={doc_.linkInput} value={href} onChange={event => setHref(event.target.value)} placeholder="Paste or type a link" aria-label="Link address" inputMode="url" autoCapitalize="off" spellCheck={false} autoFocus />
            <div className={doc_.linkActions}>
              {at.link ? <button type="button" className={doc_.textButton} onClick={() => { chain().extendMarkRange("link").unsetLink().run(); setLinking(false); }}>Remove</button> : null}
              <button type="submit" className={doc_.textButtonStrong}>Apply</button>
            </div>
          </form>
        </PopoverContent>
      </Popover>
      {onComment ? <Tool label="Comment" keys={`${mod}${alt}M`} onClick={onComment}><ChatCircleText size={17} /></Tool> : null}
      <Tool label="Bulleted list" keys={`${mod}⇧8`} className={styles.gap} active={at.bullet} onClick={() => chain().toggleBulletList().run()}><ListBullets size={17} /></Tool>
      <Tool label="Numbered list" keys={`${mod}⇧7`} active={at.ordered} onClick={() => chain().toggleOrderedList().run()}><ListNumbers size={17} /></Tool>
      <Tool label="Checklist" keys={`${mod}⇧9`} active={at.task} onClick={() => chain().toggleTaskList().run()}><ListChecks size={17} /></Tool>
      {colours("Text colour", <TextAUnderline size={17} />, at.colour, COLOURS, c => chain().setColor(c).run(), () => chain().unsetColor().run(), "Default")}
      {colours("Highlight", <Highlighter size={17} />, at.mark, HIGHLIGHTS, c => chain().setHighlight({ color: c }).run(), () => chain().unsetHighlight().run(), "None")}
      <Tool label="Strikethrough" keys={`${mod}⇧S`} active={at.strike} onClick={() => chain().toggleStrike().run()}><TextStrikethrough size={17} /></Tool>
      <Tool label="Code" keys={`${mod}E`} active={at.code} onClick={() => chain().toggleCode().run()}><Code size={17} /></Tool>
    </Row>, slot);
}
