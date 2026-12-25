// What Write's server shows as a page of its site when a doc can't be opened.
import type { ReactNode } from "react";
import { Button } from "@write/components/silicon-ui/button/button";
import { host } from "./host";

export function Problem({ title, retry, children }: { title: string; retry?: boolean; children: ReactNode }) {
  return <main className="beetle-problem" role="alert"><h1>{title}</h1><p>{children}</p>{retry ? <Button variant="secondary" size="md" onClick={() => host.reload()}>Try again</Button> : null}</main>;
}
