/**
 * מה המפיץ של סלקום חייב לעסק.
 *
 * הכלל, מהמערכת הישנה (lib/cellcom/get-dynamica-owed.ts, "לפי הנוסחה מ-25/8"):
 *   זיכוי צפוי   = סכום מחירי המכירה של המכשירים שנמכרו השנה + (יחידות × עמלה ליחידה)
 *   זיכוי שהתקבל = סך הודעות הזיכוי מהמפיץ השנה (חשבוניות הספק, סוג "זיכוי", מאושרות)
 *   היתרה        = צפוי פחות התקבל. חיובי: המפיץ עוד חייב. שלילי: התקבל יותר מהצפוי.
 *
 * ההיגיון העסקי: העסק קונה את המכשיר מהמפיץ; כשהמכשיר נמכר דרך סלקום, המפיץ מזכה את העסק
 * על המכשיר ומוסיף עמלה.
 *
 * שינויים מול הישן:
 * - העמלה מגיעה מטבלת התעריפים לפי תאריך המכירה, ולא מקבוע (326 ₪) בקוד.
 *   כשאין תעריף, או שהוא חלקי, אין יתרה: מוצג מה שידוע, והיתרה מסומנת כחסרה.
 * - בישן סכום המכירות נלקח מהסיכום היומי שהוקלד ידנית; כאן מטבלת המכירות.
 * - רק זיכויים מאושרים נספרים. בישן נספרו כל הזיכויים בלי קשר למצב.
 */

export type OwedInput = {
  units: number;
  /** סכום מחירי המכירה של המכירות הפעילות בתקופה. */
  salesAmount: number;
  /** סך העמלה לפי התעריפים, או null כשאין תעריף. */
  commission: number | null;
  /** האם לחלק מהמכירות אין תעריף (העמלה חלקית). */
  commissionPartial: boolean;
  /** סך הודעות הזיכוי המאושרות מהמפיץ בתקופה. */
  creditsReceived: number;
};

export type OwedSummary = {
  units: number;
  salesAmount: number;
  commission: number | null;
  /** null כשהעמלה חסרה או חלקית: בלי העמלה המלאה אין זיכוי צפוי. */
  expected: number | null;
  received: number;
  /** חיובי: המפיץ חייב לעסק. null כשאין זיכוי צפוי. */
  balance: number | null;
  state: "owed" | "settled" | "overpaid" | "unknown";
};

const round2 = (value: number) => Math.round(value * 100) / 100;

export function summarizeOwed(input: OwedInput): OwedSummary {
  const complete = input.commission !== null && !input.commissionPartial;
  const expected = complete && input.commission !== null ? round2(input.salesAmount + input.commission) : null;
  const received = round2(input.creditsReceived);
  const balance = expected === null ? null : round2(expected - received);
  let state: OwedSummary["state"] = "unknown";
  if (balance !== null) state = Math.abs(balance) < 0.005 ? "settled" : balance > 0 ? "owed" : "overpaid";
  return {
    units: input.units,
    salesAmount: round2(input.salesAmount),
    commission: input.commission === null ? null : round2(input.commission),
    expected,
    received,
    balance,
    state,
  };
}
