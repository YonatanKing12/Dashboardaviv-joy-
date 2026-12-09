import type { ReactNode } from "react";
import { ThemeToggle } from "@/ui/theme";
import { Brand } from "../_shell/brand";

/** מסכי הכניסה: עמודה צרה אחת, בלי ניווט. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[26rem] flex-col px-5 pt-8 pb-6 md:justify-center md:pt-6">
      <header className="flex items-center justify-between">
        <Brand />
        <ThemeToggle />
      </header>
      <main className="flex flex-col pt-14 pb-10 md:pt-12">{children}</main>
    </div>
  );
}
