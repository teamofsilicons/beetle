// What Beetle's bar over a document and over a sheet share: a tool, a row of tools that keeps to one line, and how
// it is saved.
import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";
import { CloudArrowUp, CloudCheck, CloudSlash, DotsThreeVertical, WarningCircle } from "@phosphor-icons/react";
import { host } from "./shims/host";
import styles from "./bar.module.css";

export { styles };
export const mac = /Mac|iPhone|iPad/.test(navigator.platform);
export const mod = mac ? "⌘" : "Ctrl+";
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/** A button of the bar. The press leaves the caret where it is, so the tool acts on what is selected. */
export function Tool({ label, keys, active, className, children, ref, ...rest }: { label: string; keys?: string; active?: boolean; children: ReactNode; ref?: Ref<HTMLButtonElement> } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label">) {
  return (
    <button {...rest} ref={ref} type="button" className={cx(styles.tool, className)} aria-label={label} title={keys ? `${label} (${keys})` : label} aria-pressed={active} data-active={active ? "" : undefined}
      onMouseDown={event => { event.preventDefault(); rest.onMouseDown?.(event); }}>
      {children}
    </button>
  );
}

/** Tools on one line. Those that don't fit show under it when the button at the end is pressed. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const node = row.current!;
    const measure = () => {
      const kids = [...node.children] as HTMLElement[];
      const first = Math.min(...kids.map(kid => kid.offsetTop));
      let any = false;
      for (const kid of kids) { const off = kid.offsetTop > first + 12; any ||= off; if (kid.hasAttribute("data-off") !== off) kid.toggleAttribute("data-off", off); }
      setOver(any);
      if (!any) setOpen(false);
    };
    const size = new ResizeObserver(measure);
    const kids = new MutationObserver(measure);
    size.observe(node);
    kids.observe(node, { childList: true, subtree: true, characterData: true });
    measure();
    return () => { size.disconnect(); kids.disconnect(); };
  }, []);
  useEffect(() => {
    if (!open) return;
    const out = (event: PointerEvent) => { const at = event.target as Element; if (!box.current?.contains(at) && !at.closest?.("[data-radix-popper-content-wrapper]")) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", out, true);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div ref={box} className={styles.rowBox} data-open={open ? "" : undefined}>
      <div ref={row} className={styles.row} role="toolbar" aria-label={label} data-open={open ? "" : undefined}>{children}</div>
      {over ? <Tool label={open ? "Fewer tools" : "More tools"} className={styles.rowMore} active={open} aria-expanded={open} onClick={() => setOpen(!open)}><DotsThreeVertical size={18} weight="bold" /></Tool> : null}
    </div>
  );
}

export type Saving = "saved" | "saving" | "connecting" | "offline" | "failed";
/** Whether the browser has a connection at all: known at once, long before a dead socket is noticed. */
export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", on); };
  }, []);
  return online;
}
/** The cloud at the end of the bar. `unsaved`: closing it now would lose something, so Beetle asks first. */
export function SaveState({ state, unsaved, detail }: { state: Saving; unsaved: boolean; detail?: string | null }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (state !== "saving" && state !== "connecting") return;
    const t = setTimeout(() => setSlow(true), 2500);
    return () => clearTimeout(t);
  }, [state]);
  useEffect(() => { host.unsaved(unsaved); }, [unsaved]);
  useEffect(() => () => host.unsaved(false), []);
  const [tone, word, said, icon] = state === "failed" ? ["bad", "Not saved", detail || "That change wasn’t saved. Your text is still here.", <WarningCircle key="i" size={16} />]
    : state === "offline" ? ["warn", "Offline", unsaved ? "What you change is kept here and saved when you’re back online." : "You’re offline. What you change is saved when you’re back.", <CloudSlash key="i" size={16} />]
      : state === "saved" ? ["ok", "", "Everything is saved", <CloudCheck key="i" size={17} />]
        : ["busy", slow ? (state === "saving" ? "Saving…" : "Connecting…") : "", state === "saving" ? "Saving…" : "Connecting…", <CloudArrowUp key="i" size={17} />];
  return <span className={styles.save} role="status" data-tone={tone as string} data-state={state} title={said as string} aria-label={said as string}>{icon}{word ? <span>{word}</span> : null}</span>;
}
