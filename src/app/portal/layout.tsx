import type { ReactNode } from "react";
import { ShellLayout } from "../_shell/shell-layout";

/** פורטל הסוכנים: אותה מעטפת, בלי ניווט (לסוכן יש יעד אחד). */
export default function PortalLayout({ children }: { children: ReactNode }) {
  return <ShellLayout>{children}</ShellLayout>;
}
