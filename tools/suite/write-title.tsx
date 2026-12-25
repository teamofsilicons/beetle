// The document's title, in its place over the text: click and type, as in the text itself. It saves by itself;
// Enter goes on to the text.
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/react";
import { api, seg } from "@write/lib/client/api";
import { notifyError } from "@write/lib/notify";
import { keys } from "@write/lib/write/queries";
import type { Doc } from "@write/lib/write/types";
import styles from "@write/components/doc/doc.module.css";
import { host } from "./shims/host";

/** Whether a title typed here still has to be saved: the cloud in the bar counts it in. */
export const titleUnsaved = {
  on: false, listeners: new Set<() => void>(),
  get: () => titleUnsaved.on,
  set(on: boolean) { if (titleUnsaved.on === on) return; titleUnsaved.on = on; for (const fn of [...titleUnsaved.listeners]) fn(); },
  subscribe(fn: () => void) { titleUnsaved.listeners.add(fn); return () => { titleUnsaved.listeners.delete(fn); }; },
};
const NONE = "Untitled";
const toText = () => {
  const text = document.querySelector("#main .ProseMirror") as (HTMLElement & { editor?: Editor }) | null;
  text?.editor?.commands.focus("start");
  text?.focus();                                     // now, not a frame later: the next key is the text's already
};

export function DocHeading({ doc, canEdit }: { doc: Doc; canEdit: boolean }) {
  const client = useQueryClient();
  const box = useRef<HTMLTextAreaElement>(null);
  const saved = doc.title === NONE && canEdit ? "" : doc.title;
  const [text, setText] = useState(saved);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wanted = useRef<string | null>(null);        // typed, not saved yet
  const before = useRef(saved);

  // Renamed by someone else: shown, unless it is being typed in here.
  useEffect(() => { if (wanted.current === null && document.activeElement !== box.current) setText(saved); }, [saved]);
  useEffect(() => { host.title = text.trim() || NONE; }, [text]);
  // As tall as its words, where the browser can't do that by itself.
  useEffect(() => { const b = box.current; if (!b || CSS.supports("field-sizing", "content")) return; b.style.height = "auto"; b.style.height = `${b.scrollHeight}px`; }, [text]);
  // A document just made starts at its title.
  useEffect(() => { if (window.beetleSuite.fresh && canEdit) { window.beetleSuite.fresh = false; box.current?.focus(); } }, [canEdit]);

  const save = async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const title = wanted.current;
    if (title === null) return;
    try {
      const got = await api.patch<Doc>(`/v1/docs/${seg(doc.id)}`, { title: title || NONE });
      if (wanted.current !== title) return;          // typed on meanwhile: that save is on its way
      wanted.current = null;
      titleUnsaved.set(false);
      await client.cancelQueries({ queryKey: keys.doc(doc.id), exact: true });
      client.setQueryData(keys.doc(doc.id), got);
    } catch (error) {
      if (navigator.onLine) notifyError(error, "The title couldn't be saved");
      timer.current = setTimeout(() => void save(), 5000);
    }
  };
  const type = (value: string) => {
    const next = value.replace(/\s*\n\s*/g, " ").slice(0, 300);
    setText(next);
    wanted.current = next.replace(/\s+/g, " ").trim();
    titleUnsaved.set(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 600);
  };
  if (!canEdit || doc.kind !== "doc") return <div className={styles.docHeading}><h1 className={styles.readTitle}>{doc.title}</h1></div>;
  return (
    <div className={styles.docHeading}>
      <h1 className={styles.title}>
        <textarea ref={box} rows={1} value={text} placeholder={NONE} aria-label="Title" spellCheck enterKeyHint="next" onChange={event => type(event.target.value)}
          onFocus={() => { before.current = text; }} onBlur={() => void save()}
          onKeyDown={event => {
            const end = event.currentTarget.selectionStart === text.length && event.currentTarget.selectionEnd === text.length;
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter" || event.key === "Tab" && !event.shiftKey || event.key === "ArrowDown" && end) { event.preventDefault(); void save(); toText(); }
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (text !== before.current) type(before.current); event.currentTarget.blur(); }
          }} />
      </h1>
    </div>
  );
}
