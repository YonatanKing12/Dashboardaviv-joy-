import Link from "next/link";
import type { ReactNode } from "react";
import type { Role } from "@/lib/auth/roles";
import { cx } from "@/lib/cx";
import { AppShell } from "../../../_shell/app-shell";

async function noop() {
  "use server";
}

export type PreviewLink = { label: string; href: string; active: boolean };

/** המעטפת האמיתית סביב תצוגה מקדימה, עם שורת קישורים למצבים השונים. */
export function PreviewShell({ role, path, links, children }: { role: Role; path: string; links: PreviewLink[]; children: ReactNode }) {
  return (
    <AppShell
      user={{ name: "משתמש לדוגמה", email: "user@example.com", role }}
      dataAsOf={new Date("2026-12-09T06:30:00+02:00")}
      signOutAction={noop}
      pathOverride={path}
    >
      {children}
      <nav aria-label="מצבי התצוגה המקדימה" className="mx-auto flex w-full max-w-content flex-wrap gap-2 border-t border-line px-4 py-6 md:px-10">
        <span className="w-full text-xs text-ink-muted">תצוגה מקדימה עם נתוני דוגמה. מצבים נוספים:</span>
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className={cx(
              "inline-flex min-h-touch items-center rounded-full px-4 text-sm",
              link.active ? "bg-ink text-bg" : "bg-sunken text-ink-muted",
            )}
          >
            {link.label}
          </Link>
        ))}
      </nav>
    </AppShell>
  );
}
