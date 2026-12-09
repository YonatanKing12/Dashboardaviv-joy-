/**
 * אימות של מדרגות לפני שמירה, והעתקת כללים לתקופה חדשה.
 *
 * כללים ומקורות:
 *  - סף חיובי, סף ייחודי, ולפחות מדרגה אחת [מיפוי 3.4: מדרגות עם סף ≤ 0 נזרקו,
 *    רשימה ריקה נדחתה]. כאן מדרגה לא תקינה היא שגיאה למשתמש, לא נזרקת בשקט.
 *  - שיעור של קטגוריית אחוז נשמר כשבר (0.03 = 3%). במערכת הישנה שיעור "חשוד"
 *    תוקן אוטומטית בזמן קריאה (מעל 15% חולק ב-10) [מיפוי 4.37]. כאן אין תיקון
 *    שקט: שיעור מעל MAX_PERCENT_RATE נדחה בשמירה עם הסבר.
 *  - תקופה חדשה מקבלת את הכללים והתעריפים של הקודמת, אבל את מספר הימים מהלוח
 *    [מיפוי 4.6: בישן החודש החדש ירש את מספר הימים של הקודם].
 */
import { daysInMonthOf, type PayoutKind, type Tier } from "./payroll";

/** שיעור בונוס מרבי בקטגוריית אחוז. מעליו כמעט בטוח שזו טעות הקלדה. */
export const MAX_PERCENT_RATE = 0.5;

export type TierCheck = { ok: true; tiers: Tier[] } | { ok: false; message: string };

export function checkTiers(input: readonly Tier[], payout: PayoutKind): TierCheck {
  if (input.length === 0) return { ok: false, message: "צריך לפחות מדרגה אחת." };
  const seen = new Set<number>();
  for (const tier of input) {
    if (!Number.isFinite(tier.threshold) || tier.threshold <= 0) {
      return { ok: false, message: "הסף של כל מדרגה חייב להיות מספר גדול מאפס." };
    }
    if (!Number.isFinite(tier.payout) || tier.payout < 0) {
      return { ok: false, message: "הבונוס של מדרגה לא יכול להיות שלילי." };
    }
    if (seen.has(tier.threshold)) {
      return { ok: false, message: "יש שתי מדרגות עם אותו סף." };
    }
    seen.add(tier.threshold);
    if (payout === "percent" && tier.payout > MAX_PERCENT_RATE) {
      return { ok: false, message: "אחוז הבונוס גבוה מ-50%. בדקו שהוקלד נכון (3 פירושו 3%)." };
    }
  }
  return { ok: true, tiers: [...input].sort((a, b) => a.threshold - b.threshold) };
}

/** החודש שאחרי, בצורת YYYY-MM-01. */
export function nextMonth(month: string): string {
  const year = Number(month.slice(0, 4));
  const monthIndex = Number(month.slice(5, 7));
  if (!Number.isInteger(year) || !(monthIndex >= 1 && monthIndex <= 12)) throw new Error(`חודש לא תקין: ${month}`);
  const next = monthIndex === 12 ? { y: year + 1, m: 1 } : { y: year, m: monthIndex + 1 };
  return `${next.y}-${String(next.m).padStart(2, "0")}-01`;
}

/** השדות של תקופה חדשה. מספר הימים תמיד מהלוח, גם כשמעתיקים מתקופה קודמת. */
export function newPeriodFields(
  month: string,
  previous: { ratioYellow: number | null; ratioRed: number | null } | null,
): { month: string; days_in_month: number; days_elapsed: number; ratio_yellow: number | null; ratio_red: number | null; status: "draft" } {
  const normalized = `${month.slice(0, 7)}-01`;
  return {
    month: normalized,
    days_in_month: daysInMonthOf(normalized),
    days_elapsed: 0,
    ratio_yellow: previous?.ratioYellow ?? null,
    ratio_red: previous?.ratioRed ?? null,
    status: "draft",
  };
}

const MONTH_NAMES = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];

/** "דצמבר 2026" */
export function monthLabel(month: string): string {
  const name = MONTH_NAMES[Number(month.slice(5, 7)) - 1];
  return name ? `${name} ${month.slice(0, 4)}` : month;
}
