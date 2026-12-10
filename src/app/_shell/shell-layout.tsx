import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth";
import { getDataFreshness } from "@/lib/data-freshness";
import { signOut } from "../(auth)/login/actions";
import { AppShell } from "./app-shell";

/**
 * ה-layout המשותף של (app) ושל portal: דורש משתמש מורשה ועוטף במעטפת.
 * זה שומר ברמת ה-layout בלבד. כל עמוד עדיין קורא ל-requireModule בעצמו,
 * כי layout לא רץ מחדש בכל ניווט.
 */
export async function ShellLayout({ children }: { children: ReactNode }) {
  const [user, freshness] = await Promise.all([requireUser(), getDataFreshness()]);

  return (
    <AppShell
      user={{ name: user.name, email: user.email, role: user.role }}
      dataAsOf={freshness.asOf}
      lastRunStatus={freshness.lastRunStatus}
      signOutAction={signOut}
    >
      {children}
    </AppShell>
  );
}
