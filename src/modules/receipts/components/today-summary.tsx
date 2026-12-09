import { formatDate, formatNumber, formatShekel } from "@/lib/format";
import { Stat, StatGroup } from "@/ui";
import { CheckIcon } from "@/ui/icons";
import { daysLeftText, linesCountText, summarizeToday, type ReceiptLine } from "../domain/receipt-status";

type Props = {
  needsDecision: ReceiptLine[];
  watchingCount: number;
  nextWatching: ReceiptLine | null;
  salesThrough: string | null;
};

/** התשובה שבראש המסך: על מה צריך להחליט היום. */
export function TodaySummary({ needsDecision, watchingCount, nextWatching, salesThrough }: Props) {
  const summary = summarizeToday(needsDecision);
  const freshness = salesThrough ? (
    <p className="text-xs text-ink-faint">
      המכירות נספרו עד <span className="num">{formatDate(salesThrough)}</span>
    </p>
  ) : null;

  if (summary.count === 0) {
    return (
      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-3 text-2xl font-bold text-ink">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink">
            <CheckIcon className="size-5" />
          </span>
          אין היום מה להחליט
        </h2>
        <p className="max-w-prose text-ink-muted">
          {watchingCount === 0 ? (
            "אין כרגע סחורה יקרה שחלון ההחזרה שלה פתוח ושלא נמכרה."
          ) : (
            <>
              {watchingCount === 1 ? "שורה אחת במעקב" : <><span className="num">{formatNumber(watchingCount)}</span> שורות במעקב</>}
              {nextWatching?.alertFrom ? (
                <>
                  . הראשונה תגיע להחלטה ב-<span className="num">{formatDate(nextWatching.alertFrom)}</span>, אם לא תימכר עד אז.
                </>
              ) : (
                "."
              )}
            </>
          )}
        </p>
        {freshness}
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-2xl font-bold text-ink">
          {summary.count === 1 ? "שורה אחת מחכה להחלטה" : `${linesCountText(summary.count)} מחכות להחלטה`}
        </h2>
        <p className="text-ink-muted">
          {summary.count === 1 ? "" : "לקרובה ביותר: "}
          {daysLeftText(summary.nearestDaysLeft)}.
        </p>
      </div>
      <StatGroup className="grid-cols-2 md:max-w-md">
        <Stat label="כסף תקוע בהן" value={formatShekel(summary.stuckValue)} />
        <Stat label="במעקב, עוד לא דחוף" value={formatNumber(watchingCount)} hint={watchingCount === 1 ? "שורה" : "שורות"} />
      </StatGroup>
      {freshness}
    </section>
  );
}
