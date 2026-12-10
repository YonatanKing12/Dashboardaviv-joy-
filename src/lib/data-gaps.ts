/**
 * מה חסר בנתונים, במילים: הניסוח האחד של "הנתונים לא שלמים, וזו הסיבה", לכל המסכים.
 *
 * העובדות מגיעות מהשורה היחידה של mart.data_status (lib/data-freshness.ts), שהמעטפת
 * קוראת ממילא בכל בקשה. כאן רק מנסחים אותן. הקובץ טהור: בלי שרת ובלי React.
 *
 * כלל: לא מציגים אפס או מסך ריק בלי לומר למה. אם העובדה לא ידועה (null), לא אומרים כלום
 * ולא מנחשים.
 */

/** פיגור של עד יומיים בין היום ליום המכירות האחרון הוא המצב הרגיל (כמו במסך מצב הנתונים). */
export const MAX_NORMAL_LAG_DAYS = 2;

export type FreshnessNote = {
  /** warning: כדאי לדעת. danger: הטעינה האחרונה נכשלה. */
  tone: "warning" | "danger";
  /** משפט קצר שמצטרף ל"מעודכן עד" בכותרת. */
  text: string;
};

const DAY_MS = 86_400_000;

/** התאריך בישראל ברגע נתון, בצורת YYYY-MM-DD. */
function israelDay(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(now);
}

/** כמה ימים עברו בישראל מאז היום האחרון שיש לו נתונים. null כשאין תאריך. */
export function lagDays(asOf: Date | null, now: Date): number | null {
  if (!asOf) return null;
  const from = Date.parse(`${israelDay(asOf)}T00:00:00Z`);
  const to = Date.parse(`${israelDay(now)}T00:00:00Z`);
  return Math.max(0, Math.round((to - from) / DAY_MS));
}

/**
 * ההערה שליד "מעודכן עד": רק כשיש מה לומר. טעינה שנכשלה או הצליחה בחלקה קודמת לפיגור,
 * כי היא הסיבה שלו. כשהכול תקין מוחזר null והכותרת נשארת שקטה.
 */
export function freshnessNote(input: { asOf: Date | null; lastRunStatus: string | null }, now: Date): FreshnessNote | null {
  if (input.lastRunStatus === "failed") return { tone: "danger", text: "הטעינה האחרונה נכשלה" };
  if (input.lastRunStatus === "partial") return { tone: "warning", text: "הטעינה האחרונה חלקית" };
  const lag = lagDays(input.asOf, now);
  if (lag !== null && lag > MAX_NORMAL_LAG_DAYS) return { tone: "warning", text: `פיגור של ${lag} ימים` };
  return null;
}

/** "מחסן אחד עוד לא סווג" / "30 מחסנים עוד לא סווגו". null כשאין כאלה או כשהמספר לא ידוע. */
export function unclassifiedStoresTitle(count: number | null | undefined): string | null {
  if (!count || count < 1) return null;
  return count === 1 ? "מחסן אחד עוד לא סווג" : `${count} מחסנים עוד לא סווגו`;
}

/** היכן הבעלים מסווג מחסנים. */
export const CLASSIFY_STORES_HREF = "/settings/stores";
/** היכן הבעלים רואה מה נטען ומה נכשל. */
export const DATA_STATUS_HREF = "/settings/data";
