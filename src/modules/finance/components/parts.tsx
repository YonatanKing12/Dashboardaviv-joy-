import Link from "next/link";
import { cx } from "@/lib/cx";
import { formatDate, formatNumber } from "@/lib/format";
import { LinkTabs } from "@/ui";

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

export type FinanceTab = "checks" | "flow";

const TABS: Array<{ id: FinanceTab; label: string; path: string }> = [
  { id: "checks", label: "שיקים", path: "/checks" },
  { id: "flow", label: "תזרים", path: "/flow" },
];

/** הניווט הפנימי של כספים: שיקים ותזרים. */
export function FinanceNav({ base, current }: { base: string; current: FinanceTab }) {
  return (
    <LinkTabs
      label="מסכי כספים"
      items={TABS.map((tab) => ({ href: `${base}${tab.path}`, label: tab.label, active: tab.id === current }))}
    />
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
