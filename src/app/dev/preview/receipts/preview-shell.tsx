import type { ReactNode } from "react";
import { isRole } from "@/lib/auth/roles";
import { AppShell } from "../../../_shell/app-shell";

async function noop() {
  "use server";
}

/** המעטפת של התצוגה המקדימה: כמו המסך האמיתי, בלי מסד ובלי כניסה. */
export function PreviewShell({ role, children }: { role?: string; children: ReactNode }) {
  return (
    <AppShell
      user={{ name: "משתמש לדוגמה", email: "user@example.com", role: isRole(role) ? role : "owner" }}
      dataAsOf={new Date()}
      signOutAction={noop}
      pathOverride="/receipts"
    >
      {children}
    </AppShell>
  );
}

/** פעולה לדוגמה: תמיד מצליחה ולא כותבת לשום מקום. */
export async function previewOk() {
  "use server";
  return { ok: true as const };
}
