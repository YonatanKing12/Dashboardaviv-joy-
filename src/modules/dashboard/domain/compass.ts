/**
 * הרכבת תמונת המצב של המצפן מהשורות היומיות. פונקציה אחת, buildCompass,
 * שהמסך האמיתי והתצוגה המקדימה קוראים לה שניהם, כך שאותם כללים חלים בשניהם.
 *
 * הכללים, ומאיפה הם באו (החישובים עצמם בקבצים שלידו):
 * 1. הצפי לפי ימי לוח, עד התאריך האחרון שיש לו נתונים (forecast.ts).
 * 2. השוואה לחודש הקודם לפי אותם ימים בפועל; חודש שהסתיים מושווה לחודש הקודם כולו
 *    (compare.ts).
 * 3. רווח ריק אינו אפס, וכיסוי חלקי נאמר במפורש (profit.ts).
 * 4. רק נקודות מכירה מופיעות כסניפים. מעבדה, אונליין ומחסני סלקום אינם סניפים;
 *    הסיווג מגיע מהמסד (core.stores.is_sales_point), לא מרשימה בקוד.
 *    (07_docs_knowledge כללים 3 עד 8.) המכירות שלהם כן חלק מסך הרשת, ולכן הן
 *    מוצגות כשורת השלמה אחת מתחת לרשימה, כדי שהרשימה לא תיראה כאילו חסר בה כסף.
 * 5. מכירות סלקום לא עוברות בקופה ולא נמצאות בסיכומי המכירות (07_docs_knowledge
 *    כלל 34; DATA_MODEL: app.cellcom_sales נפרד מ-mart.sales_*). המצפן מציג אותן
 *    כשורה נפרדת ולא מחבר אותן למספר הראשי ולצפי. זו בחירה; ראו הדיווח.
 * 6. אילת בלי מע"מ: שום סכום לא מוכפל ולא מחולק.
 *
 * בתצוגת סניף אחד (מנהל, או בעלים שנכנס לסניף) "יום בלי מכירות" אינו חריג
 * כשלעצמו, כי סניף יכול להיות סגור. מתריעים רק כשאין מכירות רשומות ביומיים
 * האחרונים ברצף או יותר. הסף הזה הוא בחירה שלי.
 */
import {
  findAnomalies,
  findMissingDays,
  MAX_ANOMALIES,
  type Anomaly as NetworkAnomaly,
} from "./anomalies";
import { compareLastDay, compareSameDays, type LastDayComparison, type PeriodComparison } from "./compare";
import {
  addMonths,
  dayKey,
  daysInMonth,
  monthOf,
  type DayKey,
  type MonthKey,
} from "./dates";
import { daysElapsedInMonth, forecastMonthEnd, type MonthForecast } from "./forecast";
import { summarizeProfit, type ProfitSummary } from "./profit";

export type SalesDay = {
  date: DayKey;
  revenue: number;
  grossProfit: number | null;
  costedRevenue: number;
};

export type StoreSales = {
  storeId: number;
  name: string;
  isSalesPoint: boolean;
  days: SalesDay[];
  previousDays: SalesDay[];
};

export type CellcomSummary = { units: number; amount: number };

export type CompassScope = { kind: "network" } | { kind: "branch"; storeId: number; name: string };

export type CompassInput = {
  scope: CompassScope;
  month: MonthKey;
  /** התאריך האחרון שיש לו נתוני מכירות במערכת. */
  dataThrough: DayKey | null;
  /** השורות היומיות של מה שמוצג (הרשת או הסניף), בחודש הנבחר. */
  days: SalesDay[];
  /** אותו דבר לחודש הקודם, כולו. */
  previousDays: SalesDay[];
  /** רק בתצוגת הרשת: כל המחסנים שיש להם מכירות, עם הסיווג שלהם. */
  stores: StoreSales[];
  cellcom: CellcomSummary | null;
};

export type TrendDay = {
  date: DayKey;
  day: number;
  /** null: אין שורה ליום הזה. */
  revenue: number | null;
  /** past: יום שכבר מכוסה בנתונים. future: עוד לא הגיע. */
  when: "past" | "future";
};

export type BranchRow = {
  storeId: number;
  name: string;
  /** null: אין לסניף אף מכירה בחודש. */
  revenue: number | null;
  forecast: MonthForecast;
  /** שינוי מול אותם ימים בחודש הקודם. */
  change: number | null;
};

export type Anomaly = NetworkAnomaly | { kind: "no_recent_sales"; since: DayKey; days: number };

export type CompassView = {
  scope: CompassScope;
  month: MonthKey;
  previousMonth: MonthKey;
  /** היום האחרון בחודש שמכוסה בנתונים. null כשאין נתונים לחודש. */
  asOf: DayKey | null;
  forecast: MonthForecast;
  profit: ProfitSummary;
  comparison: PeriodComparison | null;
  /** רק בחודש שעוד רץ. */
  lastDay: LastDayComparison | null;
  trend: TrendDay[];
  /** רק בתצוגת הרשת, ממוין מהגבוה לנמוך; סניפים בלי מכירות בסוף. */
  branches: BranchRow[];
  /** מכירות של מחסנים שאינם סניפים (אונליין, מעבדה...). null כשאין. */
  otherStoresRevenue: number | null;
  anomalies: Anomaly[];
  cellcom: CellcomSummary | null;
};

/** כמה ימים אחרונים ברצף בלי מכירות נחשבים חריג בתצוגת סניף. */
export const NO_RECENT_SALES_DAYS = 2;

function total(days: SalesDay[]): number {
  return days.reduce((sum, d) => sum + d.revenue, 0);
}

function within(days: SalesDay[], month: MonthKey, asOf: DayKey | null): SalesDay[] {
  if (asOf === null) return [];
  return days.filter((d) => monthOf(d.date) === month && d.date <= asOf);
}

function trailingDaysWithoutSales(month: MonthKey, daysElapsed: number, dates: Set<DayKey>): number {
  let count = 0;
  for (let day = daysElapsed; day >= 1 && !dates.has(dayKey(month, day)); day -= 1) count += 1;
  return count;
}

export function buildCompass(input: CompassInput): CompassView {
  const { scope, month, dataThrough } = input;
  const previousMonth = addMonths(month, -1);
  const daysElapsed = daysElapsedInMonth(month, dataThrough);
  const asOf = daysElapsed > 0 ? dayKey(month, daysElapsed) : null;

  const days = within(input.days, month, asOf);
  const previousDays = input.previousDays.filter((d) => monthOf(d.date) === previousMonth);

  const forecast = forecastMonthEnd({ month, revenue: days.length > 0 ? total(days) : null, dataThrough });
  const hasData = forecast.status !== "no_data";

  // חודש שהסתיים מושווה לחודש הקודם כולו, גם כשהקודם ארוך ממנו ביום.
  const compareDays = forecast.status === "complete" ? Math.max(daysElapsed, daysInMonth(previousMonth)) : daysElapsed;
  const comparison = hasData ? compareSameDays(days, previousDays, compareDays) : null;
  const lastDay = forecast.status === "in_progress" && asOf ? compareLastDay(days, asOf) : null;

  const byDate = new Map(days.map((d) => [d.date, d.revenue]));
  const trend: TrendDay[] = Array.from({ length: daysInMonth(month) }, (_, i) => {
    const date = dayKey(month, i + 1);
    return {
      date,
      day: i + 1,
      revenue: byDate.get(date) ?? null,
      when: i + 1 <= daysElapsed ? "past" : "future",
    };
  });

  let branches: BranchRow[] = [];
  let otherStoresRevenue: number | null = null;
  let anomalies: Anomaly[] = [];

  if (scope.kind === "network") {
    branches = input.stores
      .filter((s) => s.isSalesPoint)
      .map((store) => {
        const storeDays = within(store.days, month, asOf);
        const row: BranchRow = {
          storeId: store.storeId,
          name: store.name,
          revenue: storeDays.length > 0 ? total(storeDays) : null,
          forecast: forecastMonthEnd({
            month,
            revenue: storeDays.length > 0 ? total(storeDays) : null,
            dataThrough,
          }),
          change:
            storeDays.length > 0
              ? compareSameDays(
                  storeDays,
                  store.previousDays.filter((d) => monthOf(d.date) === previousMonth),
                  compareDays,
                ).change
              : null,
        };
        return row;
      })
      .sort((a, b) => (b.revenue ?? -Infinity) - (a.revenue ?? -Infinity) || a.name.localeCompare(b.name, "he"));

    const others = input.stores.filter((s) => !s.isSalesPoint).flatMap((s) => within(s.days, month, asOf));
    otherStoresRevenue = others.length > 0 ? total(others) : null;

    if (hasData) {
      anomalies = findAnomalies({
        missingDays: findMissingDays(
          month,
          daysElapsed,
          days.map((d) => d.date),
        ),
        daysElapsed,
        networkChange: comparison?.change ?? null,
        branches: forecast.status === "in_progress" ? branches : [],
      });
    }
  } else if (forecast.status === "in_progress") {
    const quiet = trailingDaysWithoutSales(month, daysElapsed, new Set(byDate.keys()));
    if (quiet >= NO_RECENT_SALES_DAYS) {
      anomalies = [{ kind: "no_recent_sales", since: dayKey(month, daysElapsed - quiet + 1), days: quiet }];
    }
  }

  return {
    scope,
    month,
    previousMonth,
    asOf,
    forecast,
    profit: summarizeProfit(days),
    comparison,
    lastDay,
    trend,
    branches,
    otherStoresRevenue,
    anomalies: anomalies.slice(0, MAX_ANOMALIES),
    cellcom: input.cellcom && input.cellcom.units > 0 ? input.cellcom : null,
  };
}

/** החודש האחרון שיש לו נתונים. זה החודש שמוצג כשלא נבחר אחר. */
export function latestMonth(dataThrough: DayKey): MonthKey {
  return monthOf(dataThrough);
}

/**
 * לאן מותר לדפדף מהחודש המוצג: לא קדימה מעבר לחודש האחרון שיש לו נתונים,
 * ולא אחורה מעבר לחודש הראשון שיש לו נתונים.
 */
export function monthNavigation(
  month: MonthKey,
  dataThrough: DayKey,
  earliestMonth: MonthKey | null,
): { previous: MonthKey | null; next: MonthKey | null } {
  const previous = addMonths(month, -1);
  const next = addMonths(month, 1);
  return {
    previous: earliestMonth !== null && previous >= earliestMonth ? previous : null,
    next: next <= latestMonth(dataThrough) ? next : null,
  };
}
