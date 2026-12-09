/**
 * צפי לסוף החודש. הקובץ היחיד במערכת שמחשב אותו (ARCHITECTURE סעיף 7).
 *
 * הכללים, ומאיפה הם באו:
 * 1. הצפי לפי ימי לוח: מכירות חלקי הימים שעברו, כפול מספר הימים בחודש.
 *    לא ימי עבודה ולא ימים שיש בהם מכירות. (ARCHITECTURE 6.4; DATA_MODEL סעיף 9.)
 * 2. "הימים שעברו" נספרים עד התאריך האחרון שיש לו נתונים במערכת, ולא עד היום.
 *    אם הנתונים מעודכנים עד ה-8 בחודש, עברו 8 ימים, גם אם היום ה-10.
 * 3. יום חסר באמצע החודש לא משנה את החישוב: הוא נספר כיום לוח שעבר. מי שמציג
 *    את הצפי צריך לומר שיש ימים חסרים (ראו anomalies.ts), כי הצפי אז נמוך מדי.
 * 4. חודש שהסתיים: אין צפי. התוצאה היא המכירות עצמן.
 * 5. חודש בלי נתונים: אין צפי ואין אפס. מחזירים "אין נתונים".
 * 6. אילת בלי מע"מ: הסכומים נכנסים ויוצאים כמו שהם. (07_docs_knowledge כלל 1.)
 *
 * בחירה שלי, לא כלל מהמסמכים: כשעברו פחות מ-3 ימים הצפי מסומן כ"מוקדם מדי
 * לסמוך עליו" (basedOnFewDays). הוא עדיין מחושב ומוצג.
 */
import { dayOfMonth, daysInMonth, monthEnd, monthOf, monthStart, type DayKey, type MonthKey } from "./dates";

/** מתחת למספר הימים הזה הצפי מסומן כמוקדם. */
export const FEW_DAYS = 3;

export type MonthForecast =
  | { status: "no_data"; daysInMonth: number }
  | {
      status: "in_progress";
      revenue: number;
      daysElapsed: number;
      daysInMonth: number;
      /** מכירות ליום לוח עד עכשיו. */
      dailyPace: number;
      forecast: number;
      basedOnFewDays: boolean;
    }
  | { status: "complete"; revenue: number; daysInMonth: number; dailyPace: number };

export type ForecastInput = {
  month: MonthKey;
  /** סך המכירות בחודש עד עכשיו. null כשאין אף שורת מכירה בחודש. */
  revenue: number | null;
  /** התאריך האחרון שיש לו נתונים במערכת (לא רק בחודש הזה). null כשעוד לא נטען כלום. */
  dataThrough: DayKey | null;
};

/**
 * כמה ימי לוח של החודש כבר מכוסים בנתונים: 0 לפני שהחודש התחיל,
 * מספר הימים בחודש אחרי שהסתיים.
 */
export function daysElapsedInMonth(month: MonthKey, dataThrough: DayKey | null): number {
  if (dataThrough === null || dataThrough < monthStart(month)) return 0;
  if (dataThrough >= monthEnd(month)) return daysInMonth(month);
  return monthOf(dataThrough) === month ? dayOfMonth(dataThrough) : 0;
}

export function forecastMonthEnd({ month, revenue, dataThrough }: ForecastInput): MonthForecast {
  const total = daysInMonth(month);
  const elapsed = daysElapsedInMonth(month, dataThrough);

  if (revenue === null || !Number.isFinite(revenue) || elapsed === 0) {
    return { status: "no_data", daysInMonth: total };
  }

  const dailyPace = revenue / elapsed;
  if (elapsed >= total) {
    return { status: "complete", revenue, daysInMonth: total, dailyPace };
  }

  return {
    status: "in_progress",
    revenue,
    daysElapsed: elapsed,
    daysInMonth: total,
    dailyPace,
    forecast: dailyPace * total,
    basedOnFewDays: elapsed < FEW_DAYS,
  };
}
