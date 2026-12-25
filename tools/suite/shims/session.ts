// The front ends' lib/client/session.ts, for Beetle: Beetle's server holds the sign-in and renews it,
// so nothing is kept or refreshed here. An answer of 401 means Beetle can't use the app any more.
import { useSyncExternalStore } from "react";
import { host } from "./host";

export interface SessionView { signedIn: boolean; account: ReturnType<typeof host.me>; expiresAt: number | null }
const SIGNED_OUT: SessionView = { signedIn: false, account: null, expiresAt: null };
let state: SessionView = SIGNED_OUT;
let onEnd: () => void = () => host.signIn();
const listeners = new Set<() => void>();
const set = (next: SessionView) => { state = next; for (const fn of [...listeners]) fn(); };

export const startSessionKeeper = (initial: SessionView) => { set(initial); };
export const useSessionView = () => useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => state, () => SIGNED_OUT);
export const currentSession = () => state;
export const ensureFreshSession = async () => undefined;
export const refreshSessionNow = async () => state;
export const setSignedOutHandler = (handler: () => void) => { onEnd = handler; };
export const markSignedOut = () => { if (state.signedIn) { set(SIGNED_OUT); onEnd(); } };
export const beginSignIn = () => host.signIn();
export const sendToSignIn = () => host.signIn();
export const sameSitePath = (value: string | null | undefined) => (value && /^\/(?!\/)/.test(value) ? value : null);
export const useSignOut = () => ({ signOut: async () => undefined, pending: false });
