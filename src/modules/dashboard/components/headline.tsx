import { formatNumber, formatShekel } from "@/lib/format";
import { dayOfMonth, monthLabel, monthName, type DayKey, type MonthKey } from "../domain/dates";
import type { MonthForecast } from "../domain/forecast";

type HeadlineProps = {
  month: MonthKey;
  asOf: DayKey;
  forecast: Exclude<MonthForecast, { status: "no_data" }>;
};

/**
 * התשובה שבראש המסך: כמה נמכר החודש, ולאן זה הולך.
 * הפס מראה את אותו דבר בעין: החלק המלא הוא מה שכבר נמכר, והקצה הוא הצפי.
 */
export function Headline({ month, asOf, forecast }: HeadlineProps) {
  if (forecast.status === "complete") {
    return (
      <dl>
        <dt className="text-ink-muted">מכירות {monthLabel(month)}, חודש שהסתיים</dt>
        <dd className="num mt-1 text-stat font-medium tracking-tight text-ink">
          <bdi>{formatShekel(forecast.revenue)}</bdi>
        </dd>
      </dl>
    );
  }

  const share = Math.min(Math.max(forecast.daysElapsed / forecast.daysInMonth, 0), 1);
  const oneDay = forecast.daysElapsed === 1;

  return (
    <div className="flex flex-col gap-3">
      <dl>
        <dt className="text-ink-muted">
          מכירות עד ה-{formatNumber(dayOfMonth(asOf))} ב{monthName(month)}
        </dt>
        <dd className="num mt-1 text-stat font-medium tracking-tight text-ink">
          <bdi>{formatShekel(forecast.revenue)}</bdi>
        </dd>
      </dl>

      <div className="h-2 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
        <div className="h-full rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
      </div>

      <dl className="flex items-end justify-between gap-4">
        <div className="text-sm text-ink-muted">
          <dt className="sr-only">כמה מהחודש עבר</dt>
          <dd>
            <bdi className="num">{formatNumber(forecast.daysElapsed)}</bdi> מתוך{" "}
            <bdi className="num">{formatNumber(forecast.daysInMonth)}</bdi> ימים
          </dd>
        </div>
        <div className="text-end">
          <dt className="text-sm text-ink-muted">צפי לסוף החודש</dt>
          <dd className="num text-2xl font-medium tracking-tight text-ink">
            <bdi>{formatShekel(forecast.forecast)}</bdi>
          </dd>
        </div>
      </dl>

      {forecast.basedOnFewDays ? (
        <p className="text-sm text-ink-muted">
          {oneDay ? "הצפי נשען על יום אחד בלבד." : `הצפי נשען על ${formatNumber(forecast.daysElapsed)} ימים בלבד.`} עוד
          מוקדם לסמוך עליו.
        </p>
      ) : null}
    </div>
  );
}
