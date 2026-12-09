/**
 * השוואות של המצפן: מול החודש הקודם, והיום האחרון מול הממוצע.
 *
 * הכללים, ומאיפה הם באו:
 * 1. חודש חלקי משווים לאותם ימים בפועל בחודש הקודם (1 עד N), ולא לחלק יחסי
 *    של החודש הקודם. חלק יחסי נתן במערכת הישנה טעות של פי 2.5.
 *    (07_docs_knowledge כלל 29, שם לגבי השנה הקודמת; כאן אותו עיקרון לחודש הקודם.)
 * 2. כשאין בסיס להשוואה (אין נתונים בחודש הקודם, או שהסכום שם אפס או שלילי)
 *    אין אחוז שינוי. מחזירים null, לא 0 ולא 100%.
 * 3. "היום האחרון מול הממוצע": הממוצע הוא לפי ימי לוח של הימים שקדמו לו בחודש,
 *    כמו בצפי. ביום הראשון בחודש אין ממוצע להשוות אליו.
 */
import { dayOfMonth, type DayKey } from "./dates";

export type DayRevenue = { date: DayKey; revenue: number };

export type PeriodComparison = {
  current: number;
  /** הסכום באותם ימים בחודש הקודם. null כשאין שם נתונים. */
  previous: number | null;
  /** שבר: 0.062 הוא עלייה של 6.2%. null כשאין בסיס להשוואה. */
  change: number | null;
  /** עד איזה יום בחודש ההשוואה (N). */
  dayCount: number;
};

function sum(days: DayRevenue[]): number {
  return days.reduce((total, d) => total + d.revenue, 0);
}

/** שינוי יחסי. null כשהבסיס אינו חיובי. */
export function relativeChange(current: number, base: number | null): number | null {
  if (base === null || !Number.isFinite(base) || base <= 0) return null;
  return (current - base) / base;
}

/**
 * מכירות החודש עד היום ה-N, מול הימים 1 עד N בחודש הקודם.
 * אם החודש הקודם קצר מ-N (מרץ מול פברואר), נלקח כולו.
 */
export function compareSameDays(days: DayRevenue[], previousDays: DayRevenue[], dayCount: number): PeriodComparison {
  const current = sum(days.filter((d) => dayOfMonth(d.date) <= dayCount));
  const base = previousDays.filter((d) => dayOfMonth(d.date) <= dayCount);
  const previous = base.length > 0 ? sum(base) : null;
  return { current, previous, change: relativeChange(current, previous), dayCount };
}

export type LastDayComparison = {
  date: DayKey;
  /** המכירות ביום האחרון שיש לו נתונים. null כשדווקא ליום הזה אין שורה. */
  revenue: number | null;
  /** ממוצע ליום לוח בימים שקדמו לו בחודש. null ביום הראשון. */
  averageBefore: number | null;
  change: number | null;
};

export function compareLastDay(days: DayRevenue[], lastDay: DayKey): LastDayComparison {
  const row = days.find((d) => d.date === lastDay);
  const revenue = row ? row.revenue : null;
  const daysBefore = dayOfMonth(lastDay) - 1;
  const averageBefore = daysBefore > 0 ? sum(days.filter((d) => d.date < lastDay)) / daysBefore : null;
  return {
    date: lastDay,
    revenue,
    averageBefore,
    change: revenue === null ? null : relativeChange(revenue, averageBefore),
  };
}
