import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { formatNumber, formatPercent, formatShekel } from "@/lib/format";
import type { CompassView } from "../domain/compass";
import { dayOfMonth, monthName, weekdayLabel } from "../domain/dates";
import { Num } from "@/ui";

type Tone = "default" | "positive" | "danger" | "missing";

const TONES: Record<Tone, string> = {
  default: "text-ink",
  positive: "text-accent",
  danger: "text-danger",
  missing: "text-ink-muted",
};

/**
 * מספר תומך. בטלפון שורה: התווית וההסבר מימין, המספר משמאל. במחשב עמודה.
 * כשהנתון חסר כתוב "אין נתון" בגודל רגיל ולא כמספר, כדי שלא ייקרא כאפס.
 */
function Support({ label, value, hint, tone = "default" }: { label: string; value: string; hint: ReactNode; tone?: Tone }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-0.5 py-3.5 md:flex md:flex-col md:items-stretch md:gap-1 md:py-0">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd
        className={cx(
          "text-end font-medium md:order-none md:text-start",
          tone === "missing" ? "text-base" : "num text-xl tracking-tight",
          TONES[tone],
        )}
      >
        <bdi>{value}</bdi>
      </dd>
      <dd className="col-span-2 text-xs text-ink-muted">{hint}</dd>
    </div>
  );
}

function ProfitStat({ view }: { view: CompassView }) {
  const { profit } = view;
  if (profit.status === "none") {
    return (
      <Support
        label="רווח גולמי"
        value="אין נתון"
        tone="missing"
        hint="הרווח לחודש הזה עוד לא נטען. זה לא אומר שהוא אפס."
      />
    );
  }
  const value = profit.margin === null ? formatShekel(profit.grossProfit) : formatPercent(profit.margin);
  return (
    <Support
      label="רווח גולמי"
      value={value}
      hint={
        profit.status === "partial" ? (
          <>
            נתון חלקי: מחושב על <Num>{formatPercent(profit.coverage, { digits: 0 })}</Num> מהמכירות. לשאר אין עלות ידועה.
          </>
        ) : (
          <>
            <Num>{formatShekel(profit.grossProfit)}</Num> {view.forecast.status === "complete" ? "בחודש כולו" : "מתחילת החודש"}
          </>
        )
      }
    />
  );
}

function ComparisonStat({ view }: { view: CompassView }) {
  const { comparison, forecast, previousMonth } = view;
  const previousName = monthName(previousMonth);
  const running = forecast.status === "in_progress";
  const label = running ? `מול אותם ימים ב${previousName}` : `מול ${previousName}`;

  if (!comparison || comparison.previous === null || comparison.change === null) {
    return <Support label={label} value="אין נתון" tone="missing" hint={`אין מכירות רשומות ל${previousName} להשוות אליהן.`} />;
  }
  return (
    <Support
      label={label}
      value={formatPercent(comparison.change, { signed: true })}
      tone={comparison.change > 0 ? "positive" : comparison.change < 0 ? "danger" : "default"}
      hint={
        running ? (
          <>
            <Num>{formatShekel(comparison.previous)}</Num> עד ה-{formatNumber(comparison.dayCount)} ב{previousName}
          </>
        ) : (
          <>
            <Num>{formatShekel(comparison.previous)}</Num> ב{previousName} כולו
          </>
        )
      }
    />
  );
}

function lastDayHint(change: number | null, hasAverage: boolean): ReactNode {
  if (!hasAverage) return "היום הראשון בחודש, עוד אין למה להשוות.";
  if (change === null) return "אין ממוצע להשוות אליו.";
  if (Math.abs(change) < 0.005) return "כמו יום ממוצע החודש.";
  return (
    <>
      <Num>{formatPercent(Math.abs(change), { digits: 0 })}</Num> {change > 0 ? "מעל יום ממוצע החודש" : "מתחת ליום ממוצע החודש"}
    </>
  );
}

function ThirdStat({ view }: { view: CompassView }) {
  const { lastDay, forecast } = view;
  if (forecast.status === "complete") {
    return <Support label="ממוצע ליום" value={formatShekel(forecast.dailyPace)} hint={<>לפי {formatNumber(forecast.daysInMonth)} ימי החודש</>} />;
  }
  if (!lastDay) return null;
  const label = `${weekdayLabel(lastDay.date)}, ה-${formatNumber(dayOfMonth(lastDay.date))} בחודש`;
  if (lastDay.revenue === null) {
    return (
      <Support
        label={label}
        value="אין נתון"
        tone="missing"
        hint={view.scope.kind === "network" ? "ליום האחרון לא נטענו מכירות." : "אין מכירות רשומות ליום האחרון."}
      />
    );
  }
  return (
    <Support
      label={label}
      value={formatShekel(lastDay.revenue)}
      hint={lastDayHint(lastDay.change, lastDay.averageBefore !== null)}
    />
  );
}

/** שלושת המספרים התומכים. שלושה ולא יותר. */
export function SupportStats({ view }: { view: CompassView }) {
  return (
    <dl className="divide-y divide-line border-y border-line md:grid md:grid-cols-3 md:gap-x-8 md:divide-y-0 md:border-y-0">
      <ProfitStat view={view} />
      <ComparisonStat view={view} />
      <ThirdStat view={view} />
    </dl>
  );
}
