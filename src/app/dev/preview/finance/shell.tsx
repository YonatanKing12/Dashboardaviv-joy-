import type { ReactNode } from "react";
import { AppShell } from "../../../_shell/app-shell";

async function noop() {
  "use server";
}

/** המעטפת של התצוגה המקדימה: כמו המערכת האמיתית, בתפקיד בעלים, בלי מסד ובלי כניסה. */
export function PreviewShell({ children }: { children: ReactNode }) {
  return (
    <AppShell user={{ name: "משתמש לדוגמה", email: "user@example.com", role: "owner" }} dataAsOf={new Date()} signOutAction={noop} pathOverride="/finance">
      {children}
    </AppShell>
  );
}

export const PREVIEW_BASE = "/dev/preview/finance";
