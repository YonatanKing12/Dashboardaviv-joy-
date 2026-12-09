/**
 * אימות של מכירת סלקום לפני שמירה. אותה פונקציה רצה בטופס (משוב מיידי) ובשרת (הקובע).
 *
 * הכללים, מהטופס הישן (app/(app)/cellcom/sale, app/api/cellcom-sale) ומהסכמה (0010_app_cellcom.sql):
 * 1. דגם: חובה. דגם מהרשימה נשמר עם המפתח שלו; "אחר" דורש תיאור קצר ונשמר בלי מפתח
 *    (מכירה כזו אינה מפחיתה מלאי).
 * 2. סכום המכירה: מספר חיובי. הישן עיגל לשקל שלם; כאן נשמרות אגורות, כי העמודה במסד תומכת בהן.
 * 3. אופן תשלום: אשראי, מזומן או העברה. חובה (נוסף בישן ב-22/11/2026).
 * 4. IMEI: 15 ספרות וספרת ביקורת (domain/imei.ts). הישן קיבל 14 או 15 בלי בדיקה.
 * 5. תאריך: ברירת המחדל היום (שעון ישראל). לא תאריך עתידי.
 *    בחירה שלנו, לא מהישן: סוכן יכול לרשום עד 7 ימים אחורה. מעבר לזה, מנהל.
 * 6. הסוכן והסניף אינם חלק מהקלט: הם נקבעים בשרת לפי המשתמש המחובר.
 */
import { checkImei } from "./imei";
import { OTHER_MODEL } from "./model";

export const PAYMENT_TYPES = ["credit", "cash", "transfer"] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];
export const PAYMENT_LABELS: Record<PaymentType, string> = {
  credit: "אשראי",
  cash: "מזומן",
  transfer: "העברה",
};

export function isPaymentType(value: unknown): value is PaymentType {
  return typeof value === "string" && (PAYMENT_TYPES as readonly string[]).includes(value);
}

/** תווית לאופן תשלום, כולל ערכים ישנים או ריקים. */
export function paymentLabel(value: string | null | undefined): string | null {
  return isPaymentType(value) ? PAYMENT_LABELS[value] : null;
}

/** הערך שהטופס שולח כשנבחר "אחר". */
export const OTHER_MODEL_VALUE = "__other__";

/** כמה ימים אחורה סוכן רשאי לרשום מכירה. */
export const AGENT_MAX_DAYS_BACK = 7;
/** תקרת שפיות לסכום מכירה אחת, כדי לתפוס ספרה מיותרת. */
export const MAX_SALE_AMOUNT = 100_000;

export type SaleInput = {
  /** מפתח דגם מהרשימה, או OTHER_MODEL_VALUE. */
  model: string;
  /** תיאור חופשי, כשנבחר "אחר". */
  otherText?: string;
  amount: string | number;
  imei: string;
  paymentType: string;
  saleDate: string;
};

export type SaleField = "model" | "otherText" | "amount" | "imei" | "paymentType" | "saleDate";

export type ValidSale = {
  model_key: string | null;
  model_text: string;
  amount: number;
  serial: string;
  payment_type: PaymentType;
  sale_date: string;
};

export type SaleValidation =
  | { ok: true; sale: ValidSale }
  | { ok: false; errors: Partial<Record<SaleField, string>> };

export type SaleContext = {
  /** היום בשעון ישראל, YYYY-MM-DD. */
  today: string;
  /** הדגמים הפעילים: מפתח לתווית. */
  models: ReadonlyMap<string, string>;
  maxDaysBack?: number;
};

/** היום לפי שעון ישראל, YYYY-MM-DD. מכירה ב-00:30 שייכת ליום החדש גם כשהשרת ב-UTC. */
export function todayInIsrael(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** תאריך ועוד מספר ימים (שלילי = אחורה). */
export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** סכום כפי שהוקלד ("4,800", "₪ 4800.50") למספר, או null כשאינו מספר. */
export function parseAmount(raw: string | number): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const cleaned = raw.replace(/[₪,\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

export function validateSale(input: SaleInput, context: SaleContext): SaleValidation {
  const errors: Partial<Record<SaleField, string>> = {};

  let modelKey: string | null = null;
  let modelText = "";
  if (!input.model) {
    errors.model = "צריך לבחור דגם";
  } else if (input.model === OTHER_MODEL_VALUE) {
    const text = (input.otherText ?? "").trim().replace(/\s+/g, " ");
    if (text.length < 2) errors.otherText = "איזה מכשיר נמכר? כמה מילים מספיקות";
    else if (text.length > 80) errors.otherText = "התיאור ארוך מדי. עד 80 תווים";
    else modelText = text === OTHER_MODEL ? OTHER_MODEL : text;
  } else {
    const label = context.models.get(input.model);
    if (!label) errors.model = "הדגם הזה כבר לא ברשימה. צריך לבחור שוב";
    else {
      modelKey = input.model;
      modelText = label;
    }
  }

  const amount = parseAmount(input.amount);
  let roundedAmount = 0;
  if (amount === null) errors.amount = "צריך להקליד את סכום המכירה במספרים";
  else if (amount <= 0) errors.amount = "סכום המכירה חייב להיות גדול מאפס";
  else if (amount > MAX_SALE_AMOUNT) errors.amount = "הסכום גבוה מדי. כדאי לבדוק שלא נוספה ספרה";
  else roundedAmount = Math.round(amount * 100) / 100;

  if (!isPaymentType(input.paymentType)) errors.paymentType = "צריך לבחור אופן תשלום";

  const imei = checkImei(input.imei);
  if (!imei.ok) errors.imei = imei.message;

  const maxDaysBack = context.maxDaysBack ?? AGENT_MAX_DAYS_BACK;
  if (!isIsoDate(input.saleDate)) errors.saleDate = "התאריך לא תקין";
  else if (input.saleDate > context.today) errors.saleDate = "אי אפשר לרשום מכירה בתאריך עתידי";
  else if (input.saleDate < addDays(context.today, -maxDaysBack)) {
    errors.saleDate = `אפשר לרשום מכירה עד ${maxDaysBack} ימים אחורה. למכירה ישנה יותר פונים למנהל`;
  }

  if (Object.keys(errors).length > 0 || !imei.ok || !isPaymentType(input.paymentType)) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    sale: {
      model_key: modelKey,
      model_text: modelText,
      amount: roundedAmount,
      serial: imei.imei,
      payment_type: input.paymentType,
      sale_date: input.saleDate,
    },
  };
}

/** סיבת ביטול: חובה, קצרה. */
export function checkVoidReason(raw: string): { ok: true; reason: string } | { ok: false; message: string } {
  const reason = raw.trim().replace(/\s+/g, " ");
  if (reason.length < 3) return { ok: false, message: "צריך לכתוב למה המכירה מבוטלת" };
  if (reason.length > 200) return { ok: false, message: "הסיבה ארוכה מדי. עד 200 תווים" };
  return { ok: true, reason };
}
