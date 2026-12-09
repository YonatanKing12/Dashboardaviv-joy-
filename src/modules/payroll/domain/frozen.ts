/**
 * תקופה שנסגרה: התוצאה נשמרת כמו שחושבה ברגע הסגירה ואינה מחושבת מחדש.
 * (במערכת הישנה חודש היסטורי חושב לפי הכללים של החודש הנוכחי; מיפוי 4.13.)
 *
 * toResultColumns: מהפירוט שהמנוע החזיר אל העמודות של app.payroll_results.
 * fromFrozen: מהשורה השמורה חזרה לפירוט, בלי שום חישוב.
 */
import type { PayrollBreakdown, PayrollOutcome } from "./payroll";

export const FROZEN_FORMAT = 1;

export type ResultColumns = {
  base_amount: number;
  bonus_amount: number;
  direct_bonus: number;
  additions_amount: number;
  fines_amount: number;
  gross_amount: number;
  was_capped: boolean;
  breakdown: { format: number; result: PayrollBreakdown };
};

export function toResultColumns(result: PayrollBreakdown): ResultColumns {
  return {
    base_amount: result.base.amount,
    bonus_amount: result.bonusTotal,
    direct_bonus: result.directBonus,
    additions_amount: result.additions,
    fines_amount: result.fines,
    gross_amount: result.total,
    was_capped: result.cap.applied,
    breakdown: { format: FROZEN_FORMAT, result },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** מחזיר את הפירוט השמור. שורה שאי אפשר לקרוא היא שגיאה גלויה, לא חישוב מחדש. */
export function fromFrozen(row: { gross_amount: number | null; breakdown: unknown }): PayrollOutcome {
  const unreadable: PayrollOutcome = {
    ok: false,
    reason: "bad_period",
    message: "התוצאה השמורה של התקופה הזאת לא ניתנת לקריאה. היא לא חושבה מחדש.",
  };
  const stored = row.breakdown;
  if (!isRecord(stored) || stored.format !== FROZEN_FORMAT || !isRecord(stored.result)) return unreadable;
  const result = stored.result;
  if (
    result.ok !== true ||
    typeof result.total !== "number" ||
    !isRecord(result.base) ||
    !Array.isArray(result.components) ||
    !isRecord(result.cap) ||
    !isRecord(result.forecast)
  ) {
    return unreadable;
  }
  // העמודה והפירוט נכתבו יחד; אם הם לא מסכימים, משהו שונה ידנית במסד.
  if (row.gross_amount !== null && Math.abs(row.gross_amount - result.total) > 0.005) return unreadable;
  return result as unknown as PayrollBreakdown;
}
