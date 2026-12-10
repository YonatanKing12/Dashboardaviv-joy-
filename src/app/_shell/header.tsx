"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { moduleForPath } from "@/lib/auth/permissions";
import { cx } from "@/lib/cx";
import type { FreshnessNote } from "@/lib/data-gaps";

/**
 * כותרת המסך: שם המסך (ממפת ההרשאות, לפי הנתיב), "מעודכן עד", ותפריט המשתמש.
 * "מעודכן עד" הוא המקום האחד, בכל מסך, שבו רואים עד מתי הנתונים מגיעים והאם הטעינה
 * האחרונה נכשלה.
 * שם המסך הוא ה-h1 של העמוד; עמודים לא מוסיפים h1 משלהם.
 */
export function Header({
  freshness,
  note = null,
  noteHref = null,
  userMenu,
  pathOverride,
}: {
  freshness: string | null;
  /** כשהטעינה האחרונה נכשלה, חלקית או בפיגור: משפט קצר ליד התאריך. בלי זה הכותרת שקטה. */
  note?: FreshnessNote | null;
  /** לאן הולכים כדי לראות מה קרה, למי שרשאי. */
  noteHref?: string | null;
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
            {note ? (
              <>
                {" · "}
                {noteHref ? (
                  <Link
                    href={noteHref}
                    className={cx("font-medium underline underline-offset-2", note.tone === "danger" ? "text-danger" : "text-warning")}
                  >
                    {note.text}
                  </Link>
                ) : (
                  <span className={cx("font-medium", note.tone === "danger" ? "text-danger" : "text-warning")}>{note.text}</span>
                )}
              </>
            ) : null}
          </p>
        </div>
        {userMenu}
      </div>
    </header>
  );
}
