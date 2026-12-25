// What the front ends use of Next.js, for a page that is not a Next.js site: the frame's own address
// (/open/suite/calc.html?path=/s/…&tab=2) stands for the address the app would have.
import { useSyncExternalStore, type AnchorHTMLAttributes, type ImgHTMLAttributes, type MouseEvent, type Ref } from "react";
import { host } from "./host";

const subscribe = (fn: () => void) => { host.listeners.add(fn); return () => { host.listeners.delete(fn); }; };
const address = () => window.location.search;

/** The app's own path and query, from the frame's address. */
export function here(): { path: string; query: URLSearchParams } {
  const query = new URLSearchParams(window.location.search);
  const path = query.get("path") ?? "/";
  query.delete("path");
  return { path, query };
}

export const usePathname = () => { useSyncExternalStore(subscribe, address, address); return here().path; };
export const useSearchParams = () => { useSyncExternalStore(subscribe, address, address); return here().query; };

const router = {
  push: (href: string) => host.go(href),
  replace: (href: string) => host.go(href, { replace: true }),
  refresh: () => host.reload(),
  back: () => window.history.back(),
  forward: () => window.history.forward(),
  prefetch: () => undefined,
};
export const useRouter = () => router;
export const notFound = (): never => { throw new Error("That isn't here."); };
export const redirect = (href: string): never => { host.go(href); throw new Error("Moved."); };

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string; replace?: boolean; scroll?: boolean; prefetch?: boolean; ref?: Ref<HTMLAnchorElement> };
export function Link({ href, replace, scroll: _scroll, prefetch: _prefetch, onClick, ...rest }: LinkProps) {
  const click = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0) return;
    event.preventDefault();
    if (event.metaKey || event.ctrlKey || event.shiftKey) host.open(href);
    else host.go(href, { replace });
  };
  return <a {...rest} href={host.address(href)} onClick={click} />;
}

export function Image({ priority: _priority, fill: _fill, unoptimized: _unoptimized, quality: _quality, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean; fill?: boolean; unoptimized?: boolean; quality?: number }) {
  return <img {...rest} />;
}
export default Link;
