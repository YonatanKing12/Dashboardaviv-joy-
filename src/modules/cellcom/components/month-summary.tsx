import Link from "next/link";
import { formatNumber, formatShekel } from "@/lib/format";
import { Stat, StatGroup } from "@/ui";
import type { MonthSummary as Summary } from "../domain/commission";

type Props = {
  summary: Summary;
  /** "דצמבר 2026" */
  monthLabel: string;
  isCurrentMonth: boolean;
  /** קישור למסך התעריפים, לבעלים. */
  ratesHref?: string;
};

/** התשובה שבראש המסך: כמה נמכר החודש, ולבעלים גם כמה עמלה צפויה. */
export function MonthSummary({ summary, monthLabel, isCurrentMonth, ratesHref }: Props) {
  const { commissionState: state } = summary;
  return (
    <StatGroup className="grid-cols-2 md:grid-cols-3">
      <Stat
        size="lead"
        className="col-span-2 md:col-span-1"
        label={isCurrentMonth ? `מכירות ב${monthLabel}, עד עכשיו` : `מכירות ב${monthLabel}`}
        value={formatNumber(summary.units)}
        hint={
          summary.units === 0
            ? "עוד לא נרשמו מכירות בחודש הזה"
            : `ב-${formatNumber(summary.activeDays)} ימי מכירה`
        }
      />
      <Stat label="סכום המכירות" value={formatShekel(summary.amount)} hint="מה שהלקוחות שילמו, לא הרווח" />
      {state === "hidden" ? null : state === "no_rate" ? (
        <div className="flex min-w-0 flex-col">
          <dt className="text-sm text-ink-muted">עמלה צפויה</dt>
          <dd className="mt-1 text-lg font-medium text-warning">לא הוגדר תעריף</dd>
          <dd className="mt-1 text-xs text-ink-muted">
            בלי תעריף אי אפשר לחשב את הרווח.{" "}
            {ratesHref ? (
              <Link href={ratesHref} className="font-medium text-ink underline underline-offset-4">
                הגדרת תעריף
              </Link>
            ) : null}
          </dd>
        </div>
      ) : (
        <Stat
          label="עמלה צפויה"
          tone="positive"
          value={formatShekel(summary.commission)}
          hint={
            state === "partial"
              ? `חלקי: ל-${formatNumber(summary.unitsWithoutRate)} מכירות אין תעריף שחל עליהן`
              : "הרווח של העסק מהמכירות האלה"
          }
        />
      )}
    </StatGroup>
  );
}
