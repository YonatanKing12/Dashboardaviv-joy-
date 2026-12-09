/**
 * פורמט אחד לכסף, אחוזים, מספרים ותאריכים. כל מסך, ייצוא ופורטל עוברים דרך כאן,
 * כדי שאותו סכום ייראה אותו דבר בכל מקום.
 */

const LOCALE = "he-IL";
const TIME_ZONE = "Asia/Jerusalem";

/** מה שמוצג כשאין ערך. מקף ארוך אחד, לא 0 ולא ריק. */
export const EMPTY_VALUE = "—";

type Numeric = number | null | undefined;

function isMissing(value: Numeric): value is null | undefined {
  return value === null || value === undefined || !Number.isFinite(value);
}

const shekelWhole = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: "ILS",
  maximumFractionDigits: 0,
});
const shekelAgorot = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: "ILS",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** סכום בשקלים. ברירת המחדל בלי אגורות; `agorot: true` לכרטסות ולשכר. */
export function formatShekel(value: Numeric, options: { agorot?: boolean } = {}): string {
  if (isMissing(value)) return EMPTY_VALUE;
  return (options.agorot ? shekelAgorot : shekelWhole).format(value);
}

/** אחוז מתוך שבר: 0.324 מוצג כ-32.4%. */
export function formatPercent(fraction: Numeric, options: { digits?: number; signed?: boolean } = {}): string {
  if (isMissing(fraction)) return EMPTY_VALUE;
  const digits = options.digits ?? 1;
  return new Intl.NumberFormat(LOCALE, {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: options.signed ? "exceptZero" : "auto",
  }).format(fraction);
}

/** מספר שלם או עשרוני עם מפריד אלפים. */
export function formatNumber(value: Numeric, options: { digits?: number } = {}): string {
  if (isMissing(value)) return EMPTY_VALUE;
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: options.digits ?? 0,
    maximumFractionDigits: options.digits ?? 0,
  }).format(value);
}

type DateInput = Date | string | null | undefined;

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const dateFormat = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "numeric",
  year: "numeric",
  timeZone: TIME_ZONE,
});
const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: TIME_ZONE,
});

/** תאריך קצר: 9.12.2026, לפי שעון ישראל. */
export function formatDate(value: DateInput): string {
  const date = toDate(value);
  return date ? dateFormat.format(date) : EMPTY_VALUE;
}

/** תאריך ושעה: 9.12.2026, 06:30. */
export function formatDateTime(value: DateInput): string {
  const date = toDate(value);
  return date ? dateTimeFormat.format(date) : EMPTY_VALUE;
}
