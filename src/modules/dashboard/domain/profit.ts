/**
 * רווח גולמי של תקופה, מתוך השורות היומיות.
 *
 * הכללים, ומאיפה הם באו:
 * 1. רווח ריק אינו אפס. במערכת הישנה הקליטה האוטומטית כתבה רווח 0, והרווח האמיתי
 *    הגיע רק מהעלאה ידנית. כאן יום בלי רווח ידוע מגיע עם grossProfit = null,
 *    ולא נכנס לחישוב. (DATA_MODEL 2.3 וסעיף 5; 07_docs_knowledge כלל 24.)
 * 2. כשרק לחלק מהמכירות יש עלות ידועה, הרווח מחושב על החלק הזה בלבד, והאחוז הוא
 *    רווח חלקי המכירות שיש להן עלות, לא חלקי כל המכירות. אחרת האחוז יוצא נמוך
 *    מהאמת. מחזירים גם את הכיסוי, כדי שהמסך יאמר שהנתון חלקי. (DATA_MODEL סעיף 5.)
 * 3. אומרים "רווח גולמי", לא "מארג'ין". (07_docs_knowledge כלל 26.)
 * 4. אילת בלי מע"מ: אין חלוקה ב-1.18 ואין שום התאמת מס. (07_docs_knowledge כלל 1.
 *    הנוסחה עם 1.18 שבכלל 2 שם מסומנת "לא ברור" ולא מומשה.)
 */

export type ProfitDay = {
  revenue: number;
  /** null: אין רווח ידוע ליום הזה. */
  grossProfit: number | null;
  /** החלק מהמכירות של היום שיש לו עלות ידועה. 0 כשאין רווח. */
  costedRevenue: number;
};

export type ProfitSummary =
  | { status: "none" }
  | {
      status: "full" | "partial";
      grossProfit: number;
      /** רווח חלקי המכירות שיש להן עלות. null כשאין על מה לחלק. */
      margin: number | null;
      /** איזה חלק מהמכירות מכוסה בעלות ידועה, 0 עד 1. */
      coverage: number;
    };

/** מעל הכיסוי הזה לא מטרידים את המשתמש ב"נתון חלקי". */
export const FULL_COVERAGE = 0.995;

export function summarizeProfit(days: ProfitDay[]): ProfitSummary {
  const known = days.filter((d) => d.grossProfit !== null);
  if (known.length === 0) return { status: "none" };

  const grossProfit = known.reduce((total, d) => total + (d.grossProfit ?? 0), 0);
  const costed = known.reduce((total, d) => total + d.costedRevenue, 0);
  const revenue = days.reduce((total, d) => total + d.revenue, 0);

  const coverage = revenue > 0 ? Math.min(Math.max(costed / revenue, 0), 1) : 0;
  return {
    status: coverage >= FULL_COVERAGE ? "full" : "partial",
    grossProfit,
    margin: costed > 0 ? grossProfit / costed : null,
    coverage,
  };
}
