/**
 * מה חריג החודש: עד שתי שורות, רק כשיש מה לומר.
 *
 * אין כאן "תובנות". כל חריג הוא עובדה שנגזרת ישירות מהמספרים:
 * 1. ימים בלי נתונים: יום לוח שכבר עבר ואין לו אף שורת מכירה. זה חשוב כי הצפי
 *    לפי ימי לוח יוצא אז נמוך מדי (forecast.ts כלל 3).
 * 2. סניף שיורד חד: סניף שהמכירות שלו נמוכות בהרבה מאותם ימים בחודש הקודם,
 *    ובהרבה יותר משאר הרשת (כדי לא להתריע על כל הסניפים כשכל הרשת ירדה).
 *
 * הספים הם בחירה שלי ולא כלל מהמסמכים; בעל המערכת צריך לאשר אותם:
 *   ירידה של 25% לפחות, פער של 15 נקודות אחוז לפחות מהרשת, ולא לפני היום החמישי.
 * מוצג לכל היותר סניף אחד, זה שירד הכי הרבה.
 */
import { dayKey, type DayKey, type MonthKey } from "./dates";

export const BRANCH_DROP_THRESHOLD = -0.25;
export const BRANCH_DROP_GAP_FROM_NETWORK = 0.15;
export const BRANCH_DROP_MIN_DAYS = 5;
export const MAX_ANOMALIES = 2;

export type Anomaly =
  | { kind: "missing_days"; dates: DayKey[] }
  | { kind: "branch_drop"; storeId: number; name: string; change: number };

/** ימי לוח 1 עד daysElapsed שאין להם שורה. */
export function findMissingDays(month: MonthKey, daysElapsed: number, datesWithData: DayKey[]): DayKey[] {
  const present = new Set(datesWithData);
  const missing: DayKey[] = [];
  for (let day = 1; day <= daysElapsed; day += 1) {
    const key = dayKey(month, day);
    if (!present.has(key)) missing.push(key);
  }
  return missing;
}

export type BranchChange = { storeId: number; name: string; change: number | null };

export type AnomalyInput = {
  missingDays: DayKey[];
  /** כמה ימי לוח של החודש מכוסים בנתונים. */
  daysElapsed: number;
  /** שינוי כל הרשת מול אותם ימים בחודש הקודם. null כשאין בסיס. */
  networkChange: number | null;
  branches: BranchChange[];
};

export function findAnomalies({ missingDays, daysElapsed, networkChange, branches }: AnomalyInput): Anomaly[] {
  const anomalies: Anomaly[] = [];

  if (missingDays.length > 0) anomalies.push({ kind: "missing_days", dates: missingDays });

  if (daysElapsed >= BRANCH_DROP_MIN_DAYS) {
    const worst = branches
      .filter(
        (b): b is BranchChange & { change: number } =>
          b.change !== null &&
          b.change <= BRANCH_DROP_THRESHOLD &&
          (networkChange === null || b.change <= networkChange - BRANCH_DROP_GAP_FROM_NETWORK),
      )
      .sort((a, b) => a.change - b.change)[0];
    if (worst) anomalies.push({ kind: "branch_drop", storeId: worst.storeId, name: worst.name, change: worst.change });
  }

  return anomalies.slice(0, MAX_ANOMALIES);
}
