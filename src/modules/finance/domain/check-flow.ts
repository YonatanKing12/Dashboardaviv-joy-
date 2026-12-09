/**
 * שיקים לאורך זמן: מה יוצא השבוע, בשלושים הימים הקרובים, ולפי שבוע.
 *
 * כללים:
 *   · שיק פתוח = סטטוס "ממתין" ותאריך פירעון היום או בעתיד. שיק שעבר תאריכו נחשב ששולם.
 *     המסד קובע את זה (app.checks_effective: is_open, is_paid). checkState כאן הוא אותו
 *     כלל לשימוש בנתוני הדוגמה ובתצוגה המקדימה של הייבוא, שבהם אין שורה מהמסד.
 *   · "השבוע" = היום ועוד שישה ימים. "שלושים הימים הקרובים" = היום ועוד 29.
 *     השבועות הם חלונות של שבעה ימים מהיום, כמו בטבלת הספקים במערכת הישנה
 *     (מיפוי 02 סעיף 3.5: "4 חלונות של 7 ימים קדימה"), ולא שבועות לוח.
 *     לאישור בעל המערכת: ייתכן שהוא מצפה לשבוע לוח, ראשון עד שבת.
 *   · התזרים כאן הוא שיקים בלבד. הכנסות צפויות והוצאות קבועות ירדו מההיקף.
 *   · שיק נכנס (מלקוח) מוצג בנפרד ולא מקוזז מהיוצאים.
 */
import { addDays, daysBetween, type IsoDate } from "./dates";
import { sumAmounts } from "./money";

export type CheckStatus = "pending_approval" | "pending" | "cleared" | "canceled";
export type CheckState = "open" | "paid" | "canceled" | "awaiting_approval";

/** אותו כלל כמו app.checks_effective. */
export function checkState(status: CheckStatus, dueDate: IsoDate, today: IsoDate): CheckState {
  if (status === "canceled") return "canceled";
  if (status === "pending_approval") return "awaiting_approval";
  if (status === "cleared") return "paid";
  return dueDate < today ? "paid" : "open";
}

export type FlowCheck = {
  id: string;
  amount: number;
  dueDate: IsoDate;
  direction: "outgoing" | "incoming";
};

export const WEEK_DAYS = 7;
export const MONTH_DAYS = 30;

export type UpcomingSummary = {
  week: { total: number; count: number };
  month: { total: number; count: number };
  /** היום הקרוב ביותר שיוצא בו שיק, או null כשאין שיקים פתוחים בחלון. */
  nextDueDate: IsoDate | null;
};

/** מקבל שיקים פתוחים בלבד. סופר שיקים יוצאים. */
export function summarizeUpcoming(openChecks: readonly FlowCheck[], today: IsoDate): UpcomingSummary {
  const outgoing = openChecks.filter((c) => c.direction === "outgoing" && c.dueDate >= today);
  const within = (days: number) => outgoing.filter((c) => daysBetween(today, c.dueDate) < days);
  const week = within(WEEK_DAYS);
  const month = within(MONTH_DAYS);
  const next = month.reduce<IsoDate | null>((min, c) => (min === null || c.dueDate < min ? c.dueDate : min), null);
  return {
    week: { total: sumAmounts(week.map((c) => c.amount)), count: week.length },
    month: { total: sumAmounts(month.map((c) => c.amount)), count: month.length },
    nextDueDate: next,
  };
}

export type WeekGroup<T> = {
  /** 0 = שבעת הימים הקרובים, 1 = השבוע שאחריהם, וכן הלאה. */
  index: number;
  start: IsoDate;
  end: IsoDate;
  total: number;
  checks: T[];
};

/** שיקים פתוחים לפי חלונות של שבעה ימים מהיום. שבוע בלי שיקים לא מופיע. */
export function groupByWeek<T extends { amount: number; dueDate: IsoDate }>(
  openChecks: readonly T[],
  today: IsoDate,
): Array<WeekGroup<T>> {
  const groups = new Map<number, T[]>();
  for (const check of openChecks) {
    if (check.dueDate < today) continue;
    const index = Math.floor(daysBetween(today, check.dueDate) / WEEK_DAYS);
    const list = groups.get(index) ?? [];
    list.push(check);
    groups.set(index, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, checks]) => ({
      index,
      start: addDays(today, index * WEEK_DAYS),
      end: addDays(today, index * WEEK_DAYS + WEEK_DAYS - 1),
      total: sumAmounts(checks.map((c) => c.amount)),
      checks: [...checks].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.amount - a.amount),
    }));
}

export type FlowDay = { date: IsoDate; out: number; in: number; count: number };
export type FlowWeek = { start: IsoDate; end: IsoDate; out: number; in: number; count: number; days: FlowDay[] };
export type CheckFlow = {
  from: IsoDate;
  to: IsoDate;
  totalOut: number;
  totalIn: number;
  count: number;
  /** היום עם הסכום היוצא הגדול ביותר, או null כשלא יוצא כלום. */
  peakDay: FlowDay | null;
  days: FlowDay[];
  weeks: FlowWeek[];
};

/**
 * תזרים השיקים לשלושים הימים הקרובים: שורה לכל יום, ושבועות של שבעה ימים.
 * השבוע האחרון כולל גם את הימים שנשארו עד סוף החלון (ימים 22 עד 30).
 */
export function buildCheckFlow(openChecks: readonly FlowCheck[], today: IsoDate, days = MONTH_DAYS): CheckFlow {
  const byDay: FlowDay[] = Array.from({ length: days }, (_, i) => ({ date: addDays(today, i), out: 0, in: 0, count: 0 }));
  const outAgorot = new Array<number>(days).fill(0);
  const inAgorot = new Array<number>(days).fill(0);
  for (const check of openChecks) {
    const offset = daysBetween(today, check.dueDate);
    const day = byDay[offset];
    if (offset < 0 || !day) continue;
    if (check.direction === "incoming") inAgorot[offset] = (inAgorot[offset] ?? 0) + Math.round(check.amount * 100);
    else outAgorot[offset] = (outAgorot[offset] ?? 0) + Math.round(check.amount * 100);
    day.count++;
  }
  byDay.forEach((day, i) => {
    day.out = (outAgorot[i] ?? 0) / 100;
    day.in = (inAgorot[i] ?? 0) / 100;
  });

  const weekCount = Math.max(1, Math.floor(days / WEEK_DAYS));
  const weeks: FlowWeek[] = [];
  for (let w = 0; w < weekCount; w++) {
    const slice = byDay.slice(w * WEEK_DAYS, w === weekCount - 1 ? days : (w + 1) * WEEK_DAYS);
    const first = slice[0];
    const last = slice[slice.length - 1];
    if (!first || !last) continue;
    weeks.push({
      start: first.date,
      end: last.date,
      out: sumAmounts(slice.map((d) => d.out)),
      in: sumAmounts(slice.map((d) => d.in)),
      count: slice.reduce((n, d) => n + d.count, 0),
      days: slice,
    });
  }

  const peak = byDay.reduce<FlowDay | null>((best, d) => (d.out > (best?.out ?? 0) ? d : best), null);
  return {
    from: today,
    to: addDays(today, days - 1),
    totalOut: sumAmounts(byDay.map((d) => d.out)),
    totalIn: sumAmounts(byDay.map((d) => d.in)),
    count: byDay.reduce((n, d) => n + d.count, 0),
    peakDay: peak,
    days: byDay,
    weeks,
  };
}
