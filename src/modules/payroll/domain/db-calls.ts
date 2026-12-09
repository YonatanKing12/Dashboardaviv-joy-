/**
 * שלוש פעולות השכר שכותבות לכמה טבלאות רצות כפונקציה אחת במסד, הכול או כלום
 * (supabase/migrations/20261209000024_payroll_functions.sql). כאן, בלי מסד:
 * איך הקלט נארז לפרמטרים של כל פונקציה, ואיך קוד שגיאה שלה הופך להודעה בעברית.
 *
 * שמות הפרמטרים ומפתחות ה-jsonb חייבים להיות זהים לאלה שב-SQL: PostgREST מזהה
 * פונקציה לפי שמות הפרמטרים, ו-jsonb_to_recordset מתעלם בשקט ממפתח שאינו מכיר
 * (העמודה יוצאת NULL). הבדיקה db-calls.test.ts קוראת את קובץ ההגירה ומשווה.
 *
 * החישוב עצמו לא כאן: התוצאות שנשלחות לסגירה הן הפלט של computePayroll, דרך
 * toResultColumns, בדיוק כמו במסך ובקובץ לרואה החשבון.
 */
import { toResultColumns, type ResultColumns } from "./frozen";
import type { PayrollOutcome, PayScope, Tier } from "./payroll";

// ───────────────────────── אריזה ─────────────────────────

/** app.open_payroll_period(p_month, p_copy_from_previous) */
export function openPeriodArgs(month: string, copyFromPrevious: boolean) {
  return { p_month: `${month.slice(0, 7)}-01`, p_copy_from_previous: copyFromPrevious };
}

/** app.save_bonus_rule(...). p_sort_order לא נשלח: כלל קיים שומר על הסדר שלו, כלל חדש מקבל 100. */
export function saveRuleArgs(rule: {
  periodId: number;
  payScope: PayScope;
  storeId: number | null;
  categoryKey: string;
  minProfitPct: number;
  tiers: readonly Tier[];
}) {
  return {
    p_period_id: rule.periodId,
    p_pay_scope: rule.payScope,
    p_store_id: rule.storeId,
    p_category_key: rule.categoryKey,
    p_min_profit_pct: rule.minProfitPct,
    p_tiers: rule.tiers.map((tier) => ({ threshold: tier.threshold, payout: tier.payout })),
  };
}

/** שורה אחת ב-p_results של app.close_payroll_period. */
export type CloseResult = { employee_id: number; pay_scope: PayScope } & ResultColumns;

export type ClosePackage =
  | { ok: true; args: { p_period_id: number; p_results: CloseResult[] } }
  /** עובדים שלא חושבו. תקופה לא נסגרת כשחסרה תוצאה של מישהו. */
  | { ok: false; failed: number };

/**
 * אורז את שורות מסך השכר לסגירה. אם עובד אחד לא חושב, אין חבילה בכלל:
 * לא שולחים חלק מהעובדים.
 */
export function closePeriodArgs(
  periodId: number,
  rows: ReadonlyArray<{ employeeId: number; payScope: PayScope; outcome: PayrollOutcome }>,
): ClosePackage {
  const results: CloseResult[] = [];
  let failed = 0;
  for (const row of rows) {
    if (!row.outcome.ok) {
      failed += 1;
      continue;
    }
    results.push({ employee_id: row.employeeId, pay_scope: row.payScope, ...toResultColumns(row.outcome) });
  }
  if (failed > 0) return { ok: false, failed };
  return { ok: true, args: { p_period_id: periodId, p_results: results } };
}

// ───────────────────────── שגיאות ─────────────────────────

/** מה שחוזר מ-PostgREST כשפונקציה נכשלת. */
export type DbError = { code?: string | null; message?: string | null };

const NOT_OWNER = "רק בעל העסק רשאי לעשות את זה. אם התחברת כבעלים, התנתקו והתחברו שוב עם קוד האימות.";
const NOTHING_SAVED = "שום דבר לא נשמר.";

/** פתיחת תקופה. `label` הוא שם החודש ("ינואר 2027"). */
export function explainOpenError(error: DbError, label: string): string {
  switch (error.code) {
    case "23505":
      return `כבר קיימת תקופה ל${label}.`;
    case "P0002":
      return "אין תקופה קודמת להעתיק ממנה. פתחו תקופה ריקה והגדירו כללים.";
    case "22023":
      return "החודש שנבחר לא תקין. בחרו חודש ונסו שוב.";
    case "42501":
      return NOT_OWNER;
    default:
      return `פתיחת התקופה נכשלה, והיא לא נפתחה. ${NOTHING_SAVED} נסו שוב; אם זה חוזר, פנו למנהל המערכת.`;
  }
}

/** שמירת כלל בונוס עם המדרגות שלו. */
export function explainRuleError(error: DbError): string {
  switch (error.code) {
    case "P0001":
      return "התקופה נסגרה, והתוצאות שלה קפואות. אי אפשר לשנות את הכללים שלה.";
    case "P0002":
      return "התקופה לא נמצאה. רעננו את המסך ונסו שוב.";
    case "22023":
      return "צריך לפחות מדרגה אחת.";
    case "21000":
    case "23505":
      return "יש שתי מדרגות עם אותו סף.";
    case "23503":
      return "הקטגוריה או הסניף שנבחרו כבר לא קיימים. רעננו את המסך ובחרו שוב.";
    case "23514":
      return "אחד הערכים לא תקין: סף חייב להיות גדול מאפס, בונוס לא יכול להיות שלילי, ותנאי הרווחיות בין 0 ל-100 אחוז.";
    case "42501":
      return NOT_OWNER;
    default:
      return `שמירת הכלל נכשלה. ${NOTHING_SAVED} הכלל והמדרגות נשארו כמו שהיו. נסו שוב; אם זה חוזר, פנו למנהל המערכת.`;
  }
}

/**
 * סגירת תקופה. לקוד P0001 יש כאן כמה סיבות, והפונקציה במסד מבדילה ביניהן רק
 * בטקסט ההודעה; לכן מזהים לפי הטקסט, ונופלים להסבר כללי כשהוא לא מוכר.
 */
export function explainCloseError(error: DbError): string {
  const stillOpen = "התקופה לא נסגרה, ושום תוצאה לא נשמרה.";
  const text = error.message ?? "";
  switch (error.code) {
    case "P0001":
      if (text.includes("does not reach the end of the month")) {
        return "הנתונים עוד לא מגיעים עד סוף החודש. עדכנו את התאריך שעד אליו יש נתונים, ואז סגרו.";
      }
      if (text.includes("only the active")) return "רק את התקופה הפעילה אפשר לסגור. ייתכן שהיא כבר נסגרה; רעננו את המסך.";
      return `הסגירה נעצרה באמצע. ${stillOpen} רעננו את המסך ונסו שוב.`;
    case "P0002":
      return "התקופה לא נמצאה. רעננו את המסך ונסו שוב.";
    case "22023":
      return `אין תוצאות לסגור. ${stillOpen}`;
    case "23505":
      return `עובד אחד מופיע פעמיים בתוצאות. ${stillOpen} פנו למנהל המערכת.`;
    case "23503":
      return `אחד העובדים בתוצאות לא קיים ברשימת העובדים. ${stillOpen} פנו למנהל המערכת.`;
    case "23514":
    case "23502":
      return `אחת התוצאות לא תקינה (סכום שלילי או חסר). ${stillOpen} בדקו את העובדים שסומנו במסך ונסו שוב.`;
    case "42501":
      return NOT_OWNER;
    default:
      return `הסגירה נכשלה. ${stillOpen} נסו שוב; אם זה חוזר, פנו למנהל המערכת.`;
  }
}
