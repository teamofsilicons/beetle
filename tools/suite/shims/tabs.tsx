// Write's strip of open documents: the viewer shows one document, and Beetle keeps its own list.
import type { ReactNode } from "react";
const actions = { registerDoc: () => undefined, openDocs: () => undefined, consumeEditorFocus: () => false };
export const useWorkspaceTabs = () => actions;
export const WorkspaceTabsProvider = ({ children }: { account: string | null; children: ReactNode }) => <>{children}</>;
