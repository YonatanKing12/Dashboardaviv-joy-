import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { formatDate, formatNumber, formatShekel } from "@/lib/format";
import { ButtonLink } from "@/ui";

/** סכום בשקלים, בגופן המספרים, עם סדר נכון בתוך טקסט מימין לשמאל. */
export function Money({ value, agorot = false, className }: { value: number | null; agorot?: boolean; className?: string }) {
  return <bdi className={cx("num whitespace-nowrap", className)}>{formatShekel(value, { agorot })}</bdi>;
}

/** "שיק אחד" או "4 שיקים". */
export function checksLabel(count: number): string {
  return count === 1 ? "שיק אחד" : `${formatNumber(count)} שיקים`;
}

const WEEKDAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

/** "יום רביעי". התאריך הוא YYYY-MM-DD, בלי אזור זמן. */
export function weekdayName(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return `יום ${WEEKDAYS[day] ?? ""}`;
}

export function DateRange({ from, to }: { from: string; to: string }) {
  return (
    <span className="num">
      {formatDate(from)} עד {formatDate(to)}
    </span>
  );
}

export type FinanceTab = "overview" | "checks" | "flow";

const TABS: Array<{ id: FinanceTab; label: string; path: string }> = [
  { id: "overview", label: "ספקים", path: "" },
  { id: "checks", label: "שיקים", path: "/checks" },
  { id: "flow", label: "תזרים", path: "/flow" },
];

/** הניווט הפנימי של כספים. שלושה מסכים, לא יותר. */
export function FinanceNav({ base, current }: { base: string; current: FinanceTab }) {
  return (
    <nav aria-label="מסכי כספים" className="-mb-2 flex gap-1 border-b border-line">
      {TABS.map((tab) => (
        <Link
          key={tab.id}
          href={`${base}${tab.path}`}
          aria-current={tab.id === current ? "page" : undefined}
          className={cx(
            "-mb-px inline-flex min-h-touch items-center border-b-2 px-3 text-sm",
            tab.id === current ? "border-ink font-bold text-ink" : "border-transparent font-medium text-ink-muted hover:text-ink",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** בחירה בין תצוגות של אותו מסך, כקישורים: המצב נשמר בכתובת. */
export function ViewLinks({ label, items }: { label: string; items: Array<{ href: string; label: string; active: boolean }> }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cx(
            "inline-flex min-h-touch items-center rounded-full px-4 text-sm font-medium md:min-h-9",
            item.active ? "bg-ink text-bg" : "bg-sunken text-ink-muted hover:text-ink",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export function Pager({ page, pageCount, hrefFor }: { page: number; pageCount: number; hrefFor: (page: number) => string }) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="דפדוף" className="flex items-center justify-between gap-4 pt-2">
      {page > 1 ? (
        <ButtonLink href={hrefFor(page - 1)} size="sm">
          הקודם
        </ButtonLink>
      ) : (
        <span />
      )}
      <span className="text-sm text-ink-muted">
        עמוד <span className="num">{page}</span> מתוך <span className="num">{pageCount}</span>
      </span>
      {page < pageCount ? (
        <ButtonLink href={hrefFor(page + 1)} size="sm">
          הבא
        </ButtonLink>
      ) : (
        <span />
      )}
    </nav>
  );
}

/** שורה ברשימה: כותרת ושורת משנה מימין, סכום משמאל. בלי מסגרת; קו דק בין שורות. */
export function Row({ title, sub, end, className }: { title: ReactNode; sub?: ReactNode; end: ReactNode; className?: string }) {
  return (
    <div className={cx("flex min-h-touch items-center justify-between gap-4 py-3", className)}>
      <div className="min-w-0">
        <div className="break-words font-medium text-ink">{title}</div>
        {sub ? <div className="mt-0.5 text-sm text-ink-muted">{sub}</div> : null}
      </div>
      <div className="shrink-0 text-end">{end}</div>
    </div>
  );
}

/** הודעה שקטה בתוך המסך: משהו שכדאי לדעת, לא שגיאה. */
export function Notice({ tone = "warning", children }: { tone?: "warning" | "danger" | "neutral"; children: ReactNode }) {
  return (
    <div
      className={cx(
        "rounded-md px-4 py-3 text-sm",
        tone === "warning" && "bg-warning-soft text-warning",
        tone === "danger" && "bg-danger-soft text-danger",
        tone === "neutral" && "bg-sunken text-ink-muted",
      )}
    >
      {children}
    </div>
  );
}
