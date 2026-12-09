"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { moduleForPath } from "@/lib/auth/permissions";

/**
 * כותרת המסך: שם המסך (ממפת ההרשאות, לפי הנתיב), "מעודכן עד", ותפריט המשתמש.
 * שם המסך הוא ה-h1 של העמוד; עמודים לא מוסיפים h1 משלהם.
 */
export function Header({
  freshness,
  userMenu,
  pathOverride,
}: {
  freshness: string | null;
  userMenu: ReactNode;
  pathOverride?: string;
}) {
  const pathname = usePathname();
  const title = moduleForPath(pathOverride ?? pathname)?.label ?? "Compass";

  return (
    <header className="sticky top-0 z-20 bg-bg/90 backdrop-blur-md">
      <div className="mx-auto flex min-h-16 w-full max-w-content items-center justify-between gap-4 px-4 py-2 md:min-h-20 md:px-10">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold tracking-tight text-ink md:text-2xl">{title}</h1>
          <p className="truncate text-xs text-ink-muted">
            {freshness ? (
              <>
                מעודכן עד <span className="num">{freshness}</span>
              </>
            ) : (
              "עדיין לא נטענו נתונים"
            )}
          </p>
        </div>
        {userMenu}
      </div>
    </header>
  );
}
