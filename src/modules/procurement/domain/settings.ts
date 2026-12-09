/**
 * הגדרות הרכש: המפתחות ב-app.settings (קידומת procurement.) והפיכתם לערכים שהחישוב משתמש בהם.
 *
 * כללים:
 * - המסד קובע. הערכים כאן הם רק מה שמוצג ומשמש כשהגדרה חסרה במסד, והמסך מודיע על כך
 *   במפורש (missing). אין ברירת מחדל שקטה.
 * - ערכי ברירת המחדל הם אלה שהיו בקוד הישן (legacy-mapping/03 סעיף 3.3): אופק 14 יום,
 *   הזמנה מתחת ל-14 ימי מלאי, דחוף מתחת ל-7, עודף מעל 60, "לא זז" אחרי 180 יום בלי מכירה,
 *   חסד של 30 יום לפריט חדש.
 * - חלון התצפית לקצב המכירה הוא חלון נע של 30, 60 או 90 יום אחורה מיום הנתונים האחרון
 *   (אלה החלונות ש-mart.product_stats מחשב). במערכת הישנה היה חלון קבוע בקוד שהתיישן.
 *   המפתח procurement.velocity_window_days נזרע כ-30 (הגירה 0019), והמסד מקבל רק 30, 60 או 90.
 *   כל שבע ההגדרות קיימות אפוא במסד; "חסרה" מופיע רק אם שורה נמחקה או שערכה לא תקין.
 */

export const WINDOW_OPTIONS = [30, 60, 90] as const;
export type WindowDays = (typeof WINDOW_OPTIONS)[number];

export type ProcurementSettings = {
  /** לכמה ימים קדימה ההזמנה אמורה להספיק. */
  horizonDays: number;
  /** מזמינים כשהמלאי מספיק לפחות מזה. */
  reorderDays: number;
  /** מתחת לזה ההזמנה דחופה. */
  urgentDays: number;
  /** חלון התצפית לקצב המכירה. */
  windowDays: WindowDays;
  /** מלאי שמספיק ליותר מזה הוא עודף. */
  overstockDays: number;
  /** ימים בלי מכירה עד שפריט נחשב "לא זז". */
  deadDays: number;
  /** פריט שנקלט לראשונה לפני פחות מזה לא נכנס לרשימת העודפים. */
  newProductGraceDays: number;
};

export type SettingField = keyof ProcurementSettings;

export type SettingDef = {
  field: SettingField;
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  fallback: number;
  /** ערכים מותרים בלבד, אם יש. */
  options?: readonly number[];
};

export const SETTING_DEFS: readonly SettingDef[] = [
  { field: "horizonDays", key: "procurement.horizon_days", label: "לכמה ימים ההזמנה צריכה להספיק", unit: "ימים", min: 1, max: 180, fallback: 14 },
  { field: "reorderDays", key: "procurement.reorder_days", label: "מתי להזמין: כמה ימי מלאי נשארו", unit: "ימים", min: 1, max: 180, fallback: 14 },
  { field: "urgentDays", key: "procurement.hot_days", label: "מתי זה דחוף: כמה ימי מלאי נשארו", unit: "ימים", min: 1, max: 60, fallback: 7 },
  { field: "windowDays", key: "procurement.velocity_window_days", label: "חלון התצפית לקצב המכירה", unit: "ימים אחרונים", min: 30, max: 90, fallback: 30, options: WINDOW_OPTIONS },
  { field: "overstockDays", key: "procurement.overstock_days", label: "עודף: מלאי ליותר מכמה ימים", unit: "ימים", min: 1, max: 720, fallback: 60 },
  { field: "deadDays", key: "procurement.dead_days_without_sale", label: "לא זז: כמה ימים בלי מכירה", unit: "ימים", min: 1, max: 1095, fallback: 180 },
  { field: "newProductGraceDays", key: "procurement.new_product_grace_days", label: "כמה זמן פריט חדש לא נחשב עודף", unit: "ימים", min: 0, max: 365, fallback: 30 },
];

export type SettingValueRow = { key: string; value_number: number | null };

export type ResolvedSettings = {
  settings: ProcurementSettings;
  /** התוויות של הגדרות שלא נמצאו במסד (או שערכן לא תקין), ושבמקומן משמש הערך הרגיל. */
  missing: string[];
};

function isValid(def: SettingDef, value: number): boolean {
  if (!Number.isFinite(value) || value < def.min || value > def.max) return false;
  return def.options ? def.options.includes(value) : true;
}

export function resolveSettings(rows: readonly SettingValueRow[]): ResolvedSettings {
  const byKey = new Map(rows.map((row) => [row.key, row.value_number]));
  const missing: string[] = [];
  const values = {} as Record<SettingField, number>;
  for (const def of SETTING_DEFS) {
    const raw = byKey.get(def.key);
    const value = raw === null || raw === undefined ? Number.NaN : Number(raw);
    if (isValid(def, value)) {
      values[def.field] = value;
    } else {
      values[def.field] = def.fallback;
      missing.push(def.label);
    }
  }
  return { settings: values as ProcurementSettings, missing };
}

/** בדיקת ערך לפני שמירה. מחזיר הודעה בעברית, או null כשהערך תקין. */
export function validateSettingValue(key: string, value: number): string | null {
  const def = SETTING_DEFS.find((d) => d.key === key);
  if (!def) return "הגדרה לא מוכרת.";
  if (!Number.isFinite(value) || !Number.isInteger(value)) return "צריך מספר שלם.";
  if (def.options && !def.options.includes(value)) return `אפשר לבחור רק ${def.options.join(", ")}.`;
  if (value < def.min || value > def.max) return `הערך צריך להיות בין ${def.min} ל-${def.max}.`;
  return null;
}
