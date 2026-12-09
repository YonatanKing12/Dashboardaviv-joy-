/**
 * קטגוריות בונוס (app.bonus_categories): על מה אפשר להגדיר כלל.
 *
 * קטגוריה קושרת שם ("אביזרים") למדד אחד ממרשם המדדים ולאופן תשלום: סכום קבוע
 * למדרגה, או אחוז מהמדד. היא שייכת לסוג שכר אחד (סוכנים או מנהלים), וכלל בונוס
 * מפנה אליה. הטבלה מתחילה ריקה; הבעלים מגדיר אותה ממסך הכללים.
 *
 * הכללים כאן, ומאיפה הם באו:
 *  - קטגוריה של סוכנים נשענת על מדד של עובד, ושל מנהלים על מדד של סניף
 *    [payroll.ts כלל 4: "המדדים של מנהל הם מדדי הסניף"]. מדד שלא קיים לצד הזה
 *    היה נותן קטגוריה שתמיד "אין נתון".
 *  - המפתח נגזר מהמדד ואינו מוקלד. בעל העסק רואה רק את השם. קטגוריה שנייה על
 *    אותו מדד (למשל גם סכום קבוע וגם אחוז) מקבלת סיומת מספר.
 *  - שני שמות זהים באותו סוג שכר נדחים: בבורר הקטגוריה אי אפשר היה להבדיל.
 *  - אופן התשלום לא משתנה אחרי שיש לקטגוריה כללים [הכרעה, לאישור]: המדרגות
 *    שמורות כסכום (500) או כשיעור (0.03), והחלפה הייתה הופכת 500 ₪ ל-50,000%.
 *    שם אפשר לשנות תמיד.
 */
import type { PayoutKind, PayScope } from "./payroll";

export type MetricAppliesTo = "employee" | "store" | "both";

/** האם המדד קיים לצד שממנו סוג השכר הזה מחושב. */
export function metricFitsScope(appliesTo: MetricAppliesTo, payScope: PayScope): boolean {
  if (appliesTo === "both") return true;
  return payScope === "agent" ? appliesTo === "employee" : appliesTo === "store";
}

export const CATEGORY_LABEL_MAX = 40;

const sameLabel = (a: string, b: string) => a.trim().replace(/\s+/g, " ") === b.trim().replace(/\s+/g, " ");

export type LabelCheck = { ok: true; label: string } | { ok: false; message: string };

/**
 * שם של קטגוריה: לא ריק, לא ארוך, ולא זהה לשם של קטגוריה אחרת באותו סוג שכר.
 * `others`: שמות הקטגוריות האחרות של אותו סוג שכר (בלי הקטגוריה שנערכת).
 */
export function checkCategoryLabel(raw: string, others: readonly string[]): LabelCheck {
  const label = raw.trim().replace(/\s+/g, " ");
  if (label.length < 2) return { ok: false, message: "צריך לתת לקטגוריה שם." };
  if (label.length > CATEGORY_LABEL_MAX) return { ok: false, message: `השם ארוך מדי. עד ${CATEGORY_LABEL_MAX} תווים.` };
  if (others.some((other) => sameLabel(other, label))) return { ok: false, message: "כבר יש קטגוריה בשם הזה לאותו סוג שכר." };
  return { ok: true, label };
}

/**
 * מפתח לקטגוריה חדשה: מפתח המדד, ואם הוא תפוס באותו סוג שכר, עם סיומת _2, _3...
 * `taken`: המפתחות הקיימים של אותו סוג שכר.
 */
export function nextCategoryKey(metricKey: string, taken: readonly string[]): string {
  const used = new Set(taken);
  if (!used.has(metricKey)) return metricKey;
  for (let n = 2; ; n++) {
    const candidate = `${metricKey}_${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

export type PayoutChange = { ok: true } | { ok: false; message: string };

/** האם מותר לשנות את אופן התשלום של קטגוריה קיימת. */
export function checkPayoutChange(current: PayoutKind, next: PayoutKind, rulesUsingIt: number): PayoutChange {
  if (current === next || rulesUsingIt === 0) return { ok: true };
  return {
    ok: false,
    message:
      "לקטגוריה הזאת כבר יש כללי בונוס, ולכן אי אפשר להחליף בין סכום קבוע לאחוז: המדרגות הקיימות היו מקבלות משמעות אחרת. " +
      "אפשר לשנות את השם, או להוסיף קטגוריה חדשה עם אופן התשלום הרצוי.",
  };
}

/** סדר התצוגה של קטגוריה חדשה: אחרי האחרונה. */
export function nextSortOrder(existing: readonly number[]): number {
  return existing.length === 0 ? 100 : Math.max(...existing) + 10;
}

export const PAYOUT_LABELS: Record<PayoutKind, string> = { fixed: "סכום קבוע", percent: "אחוז מהמדד" };
