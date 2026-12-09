import type { ReactNode } from "react";
import { ShellLayout } from "../_shell/shell-layout";

export default function AppLayout({ children }: { children: ReactNode }) {
  return <ShellLayout>{children}</ShellLayout>;
}
