import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { formatPercent, formatShekel } from "@/lib/format";
import { Badge, Notice } from "@/ui";
import { ADJUSTMENT_LABELS, type PayrollBreakdown } from "../domain/payroll";
import { formatMetric } from "./display";
import { TierLadder } from "./goal-bar";

function Line({
  label,
  explain,
  amount,
  tone,
  children,
}: {
  label: ReactNode;
  explain?: ReactNode;
  amount: string;
  tone?: "muted" | "negative" | "strong";
  children?: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-2 py-3.5">
      <div className="flex items-baseline justify-between gap-4">
        <span className={cx("min-w-0 text-ink", tone === "strong" && "font-bold")}>{label}</span>
        <span
          className={cx(
            "num shrink-0",
            tone === "muted" && "text-ink-muted",
            tone === "negative" && "text-danger",
            tone === "strong" && "text-xl font-medium",
          )}
        >
          <bdi>{amount}</bdi>
        </span>
      </div>
      {explain ? <p className="max-w-prose text-sm text-ink-muted">{explain}</p> : null}
      {children}
    </li>
  );
}

/**
 * פירוט השכר של עובד אחד, שורה לכל רכיב עם הסבר איך חושב.
 * אותו רכיב משמש את מסך הבעלים, את מסך המנהל (לעצמו) ואת הפורטל,
 * ומציג את מה ש-computePayroll החזיר בלי לחשב דבר.
 */
export function Breakdown({
  result,
  showForecast,
  audience,
  ladders = true,
}: {
  result: PayrollBreakdown;
  showForecast: boolean;
  /** owner רואה גם את יחס השכר לרווח; העובד עצמו לא. */
  audience: "owner" | "self";
  /** סולם המדרגות מתחת לכל רכיב. מכבים כשהסולמות כבר מוצגים באותו מסך. */
  ladders?: boolean;
}) {
  const agorot = !Number.isInteger(result.total);
  // התוספות הידניות בתוך התקרה, ולכן מוצגות לפניה; הקנסות יורדים אחריה.
  // תוצאה שהוקפאה לפני 9.12.2026 (בלי cap.checked) חושבה עם תוספות אחרי התקרה, ומוצגת כך.
  const capIncludesAdditions = result.cap.checked !== undefined;
  const adjustmentLine = (a: PayrollBreakdown["adjustments"][number], index: number) => (
    <Line
      key={`${a.kind}-${index}`}
      label={ADJUSTMENT_LABELS[a.kind]}
      explain={a.note ?? undefined}
      amount={formatShekel(a.kind === "fine" ? -a.amount : a.amount, { agorot: !Number.isInteger(a.amount) })}
      tone={a.kind === "fine" ? "negative" : undefined}
    />
  );
  const additionLines = result.adjustments.map((a, i) => (a.kind === "fine" ? null : adjustmentLine(a, i)));
  const fineLines = result.adjustments.map((a, i) => (a.kind === "fine" ? adjustmentLine(a, i) : null));
  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-line border-y border-line">
        <Line label="בסיס" explain={result.base.explain} amount={formatShekel(result.base.amount)} />

        {result.components.map((c) => (
          <Line
            key={c.categoryKey}
            label={
              <span className="flex flex-wrap items-center gap-2">
                {c.label}
                {c.value === null ? <Badge tone="warning">אין נתון</Badge> : null}
                {c.blockedByGate ? <Badge tone="warning">תנאי רווחיות לא הושג</Badge> : null}
              </span>
            }
            explain={
              <>
                {c.explain}
                {c.next && c.value !== null ? (
                  <>
                    {" "}
                    חסרים {formatMetric(c.next.gap, c.unit)} למדרגה הבאה
                    {c.next.extraBonus > 0 ? <>, ששווה עוד {formatShekel(c.next.extraBonus)}</> : null}.
                  </>
                ) : null}
              </>
            }
            amount={formatShekel(c.amount)}
            tone={c.amount === 0 ? "muted" : undefined}
          >
            {ladders && c.value !== null && c.tiers.length > 0 ? <TierLadder component={c} /> : null}
          </Line>
        ))}

        {result.directBonus > 0 ? (
          <Line label="בונוס ישיר" explain="בונוסים על מכירות מסוימות, כפי שהועלו לתקופה." amount={formatShekel(result.directBonus)} />
        ) : null}

        {capIncludesAdditions ? additionLines : null}

        {result.cap.applied && result.cap.amount !== null ? (
          <Line
            label="תקרת שכר"
            explain={
              capIncludesAdditions
                ? `בסיס, בונוסים ותוספות יחד הגיעו ל-${formatShekel(result.cap.checked ?? result.subtotal, { agorot: !Number.isInteger(result.cap.checked ?? result.subtotal) })}. התקרה לתקופה היא ${formatShekel(result.cap.amount)}, ושום דבר לא עולה עליה. קנסות יורדים אחריה.`
                : `בסיס ובונוסים יחד הגיעו ל-${formatShekel(result.subtotal)}. התקרה לתקופה היא ${formatShekel(result.cap.amount)}.`
            }
            amount={formatShekel(-result.cap.reducedBy, { agorot: !Number.isInteger(result.cap.reducedBy) })}
            tone="negative"
          />
        ) : null}

        {capIncludesAdditions ? null : additionLines}
        {fineLines}

        <Line label="סך הכול" amount={formatShekel(result.total, { agorot })} tone="strong" />
      </ul>

      {showForecast && result.forecast.total !== result.total ? (
        <p className="text-sm text-ink-muted">
          בקצב הזה, עד סוף החודש:{" "}
          <span className="num font-medium text-ink">
            <bdi>{formatShekel(result.forecast.total)}</bdi>
          </span>
          {result.forecast.capApplied ? " (אחרי תקרה)" : ""}. הצפי אינו סכום לתשלום.
        </p>
      ) : null}

      {audience === "owner" && result.profitRatio ? (
        <p className="text-sm text-ink-muted">
          צפי השכר הוא {formatPercent(result.profitRatio.ratio)} מצפי הרווח{" "}
          {result.profitRatio.level === "alert" ? (
            <Badge tone="danger">מעל הסף</Badge>
          ) : result.profitRatio.level === "warn" ? (
            <Badge tone="warning">קרוב לסף</Badge>
          ) : null}
        </p>
      ) : null}

      {result.warnings.map((warning) => (
        <Notice key={warning}>
          {warning}
        </Notice>
      ))}
    </div>
  );
}
