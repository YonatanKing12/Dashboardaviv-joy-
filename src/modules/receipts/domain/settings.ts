/**
 * הגדרות מודול הקליטות. הערכים עצמם נמצאים ב-app.settings, לא בקוד (ARCHITECTURE סעיף 8).
 *
 *   receipts.return_window_days   חלון ההחזרה, בימים מיום הכניסה (אושר: 14)
 *   receipts.alert_days_before    כמה ימים לפני סוף החלון מתריעים (אושר: 3)
 *   receipts.min_unit_cost        סף עלות היחידה (אושר: 1,000 ₪)
 *   receipts.min_sold_pct         אחוז המכירה שמתחתיו מתריעים. שאלה פתוחה מול בעל המערכת,
 *                                 ולכן אין לה עדיין שורה בהגירה. עד שתהיה, 100: כל מה שנשאר.
 *
 * שלושת הראשונים נקראים גם ב-view במסד. אם אחד מהם חסר, אין כאן ערך חלופי: המסך אומר שחסר.
 */
import { DEFAULT_MIN_SOLD_PCT } from "./receipt-status";

export const SETTING_KEYS = {
  returnWindowDays: "receipts.return_window_days",
  alertDaysBefore: "receipts.alert_days_before",
  minUnitCost: "receipts.min_unit_cost",
  minSoldPct: "receipts.min_sold_pct",
} as const;

export type SettingName = keyof typeof SETTING_KEYS;

/** מה שנכתב למסד כשיוצרים את שורת אחוז המכירה בפעם הראשונה. */
export const MIN_SOLD_PCT_DEFINITION = {
  label: "אחוז מכירה שמתחתיו מתריעים. 100 = כל שורה שנשארה ממנה יחידה",
  unit: "%",
  min: 0,
  max: 100,
} as const;

export type ReceiptSettings = {
  returnWindowDays: number | null;
  alertDaysBefore: number | null;
  minUnitCost: number | null;
  minSoldPct: number;
  /** האם לאחוז המכירה יש שורה במסד, או שזו ברירת המחדל. */
  minSoldPctStored: boolean;
};

/** בונה את ההגדרות משורות app.settings. */
export function readSettings(rows: Array<{ key: string; value_number: number | null }>): ReceiptSettings {
  const get = (key: string): number | null => {
    const value = rows.find((row) => row.key === key)?.value_number;
    return value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value);
  };
  const minSoldPct = get(SETTING_KEYS.minSoldPct);
  return {
    returnWindowDays: get(SETTING_KEYS.returnWindowDays),
    alertDaysBefore: get(SETTING_KEYS.alertDaysBefore),
    minUnitCost: get(SETTING_KEYS.minUnitCost),
    minSoldPct: minSoldPct ?? DEFAULT_MIN_SOLD_PCT,
    minSoldPctStored: minSoldPct !== null,
  };
}

/** שמות ההגדרות שחסרות במסד ושבלעדיהן אי אפשר לחשב מצב. */
export function missingSettings(settings: ReceiptSettings): string[] {
  const missing: string[] = [];
  if (settings.returnWindowDays === null) missing.push("חלון ההחזרה");
  if (settings.alertDaysBefore === null) missing.push("ימי ההתראה");
  if (settings.minUnitCost === null) missing.push("סף העלות");
  return missing;
}

export type SettingsInput = {
  returnWindowDays: number;
  alertDaysBefore: number;
  minUnitCost: number;
  minSoldPct: number;
};

/** בודק ערכים חדשים להגדרות. הגבולות זהים לאלה שבמסד (min_value, max_value). */
export function validateSettings(input: SettingsInput): { ok: true } | { ok: false; message: string } {
  const { returnWindowDays, alertDaysBefore, minUnitCost, minSoldPct } = input;
  if (!Number.isInteger(returnWindowDays) || returnWindowDays < 1 || returnWindowDays > 365) {
    return { ok: false, message: "חלון ההחזרה הוא מספר ימים שלם, בין 1 ל-365." };
  }
  if (!Number.isInteger(alertDaysBefore) || alertDaysBefore < 0 || alertDaysBefore > 60) {
    return { ok: false, message: "ימי ההתראה הם מספר שלם, בין 0 ל-60." };
  }
  if (alertDaysBefore >= returnWindowDays) {
    return { ok: false, message: "ימי ההתראה צריכים להיות פחות מחלון ההחזרה, אחרת ההתראה קופצת ביום הכניסה." };
  }
  if (!Number.isFinite(minUnitCost) || minUnitCost < 0) {
    return { ok: false, message: "סף העלות הוא סכום בשקלים, 0 ומעלה." };
  }
  if (!Number.isFinite(minSoldPct) || minSoldPct < 0 || minSoldPct > 100) {
    return { ok: false, message: "אחוז המכירה הוא מספר בין 0 ל-100." };
  }
  return { ok: true };
}

/**
 * בדיקת תאריך אחרון להחזרה שנקבע ידנית לתעודה.
 * התאריך לא יכול להיות לפני יום הכניסה, ולא יותר משנה אחריו.
 */
export function validateDeadline(
  receivedOn: string,
  deadline: string,
  reason: string,
): { ok: true } | { ok: false; message: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(Date.parse(`${deadline}T00:00:00Z`))) {
    return { ok: false, message: "בוחרים תאריך." };
  }
  if (deadline < receivedOn.slice(0, 10)) {
    return { ok: false, message: "התאריך האחרון להחזרה לא יכול להיות לפני יום הכניסה." };
  }
  const days = (Date.parse(`${deadline}T00:00:00Z`) - Date.parse(`${receivedOn.slice(0, 10)}T00:00:00Z`)) / 86_400_000;
  if (days > 365) return { ok: false, message: "התאריך רחוק מדי: עד שנה מיום הכניסה." };
  if (reason.trim().length === 0) return { ok: false, message: "כותבים בקצרה למה התאריך שונה, למשל מה סוכם עם הספק." };
  if (reason.trim().length > 200) return { ok: false, message: "הסיבה ארוכה מדי. עד 200 תווים." };
  return { ok: true };
}
