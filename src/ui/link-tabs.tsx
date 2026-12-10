import Link from "next/link";
import { cx } from "@/lib/cx";

export type LinkTabItem = {
  href: string;
  label: string;
  /** המסך הנוכחי. לחלופין מעבירים `current` לרכיב, והפריט שה-href שלו שווה מסומן. */
  active?: boolean;
};

type LinkTabsProps = {
  /** שם הניווט לקורא מסך: "מסכי הרכש". */
  label: string;
  items: readonly LinkTabItem[];
  current?: string;
  className?: string;
};

/**
 * ניווט משנה בין מסכים של אותו מודול. נראה כמו Tabs, אבל כל פריט הוא קישור:
 * לכל מסך כתובת משלו, והוא נטען בשרת. Tabs מחליף תוכן באותו עמוד; כאן מנווטים.
 * בטלפון הריווח צפוף יותר, כדי שארבע לשוניות ייכנסו ברוחב 380 בלי גלילה; אם בכל זאת
 * אין מקום, השורה נגללת עד קצה המסך. בהדפסה היא מוסתרת.
 */
export function LinkTabs({ label, items, current, className }: LinkTabsProps) {
  if (items.length < 2) return null;
  return (
    <nav
      aria-label={label}
      className={cx(
        "-mx-4 flex gap-0.5 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] md:mx-0 md:gap-1 md:px-0 print:hidden",
        className,
      )}
    >
      {items.map((item) => {
        const active = item.active ?? item.href === current;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "-mb-px inline-flex min-h-touch shrink-0 items-center whitespace-nowrap border-b-2 px-2.5 text-sm transition-colors md:px-3 duration-(--duration-fast)",
              "focus-visible:-outline-offset-2",
              active ? "border-ink font-bold text-ink" : "border-transparent font-medium text-ink-muted hover:text-ink",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
